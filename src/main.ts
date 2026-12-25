/// <reference path="./ffi.d.ts" />
import { createFfiPipeTransport, createPipeCdpClient, createSystemCdpClock } from "./cdp/index.ts";
import {
  createConfigStore,
  createNodeConfigFsPort,
  emptyUnlockConfig,
  parsePortsInput,
} from "./config/index.ts";
import type { UiEvent, UnlockConfig } from "./contract/index.ts";
import { detectLocale, getTranslations } from "./i18n/index.ts";
import {
  buildInitialIdlePatch,
  buildProgressPatch,
  createInitialAppState,
  createNativeUi,
  decideBrowserRefresh,
  decideCountdownTick,
  decideExitCode,
  decideSaveConfigFailure,
  decideSaveConfigSuccess,
  decideSaveConfigValidation,
  decideStartUnlock,
  decideStayOpen,
  decideUnlockException,
  decideUnlockResult,
  formatConfigError,
  parseCliArgs,
} from "./ui/index.ts";
import {
  configuredTargetEmails,
  createBitwardenSession,
  createBrowserSync,
  createDefaultBrowserCdpPort,
  createLinuxBrowserDiscovery,
  createLinuxDesktopApp,
  createMacosBrowserDiscovery,
  createMacosDesktopApp,
  evaluateBrowserProblems,
  resolveTargetPorts,
  shouldAutoClose,
} from "./unlock/index.ts";

async function main(): Promise<void> {
  const cli = parseCliArgs(process.argv);

  // Clean holder mode: never initializes GUI, holds socketpair until Bitwarden exits.
  if (cli.mode === "hold") {
    bwHoldForever(cli.holdRxFd, cli.holdTxFd);
    return;
  }

  bwHarden();

  const envLang = process.env["LC_ALL"] ?? process.env["LC_MESSAGES"] ?? process.env["LANG"];
  const t = getTranslations(detectLocale(cli.lang, envLang));

  const clock = createSystemCdpClock();
  const configStore = createConfigStore(createNodeConfigFsPort());
  const isMac = process.platform === "darwin";
  const desktopApp = isMac ? createMacosDesktopApp(clock) : createLinuxDesktopApp(clock);
  const browserDiscovery = isMac ? createMacosBrowserDiscovery() : createLinuxBrowserDiscovery();
  const browserSync = createBrowserSync(createDefaultBrowserCdpPort());

  const configPath = cli.configPath ?? configStore.defaultConfigPath();
  let initialConfig: UnlockConfig = emptyUnlockConfig();
  let configError = "";
  try {
    initialConfig = configStore.loadConfig(configPath);
  } catch (err: unknown) {
    configError = `${t.messages.configErrorPrefix} ${formatConfigError(err, t)}`;
  }

  const resolvedInstall = desktopApp.resolveInstall(cli.appPath ?? initialConfig.appPath);
  const discovered = configStore.readDiscoveredAccounts(resolvedInstall?.dataJsonPath);
  const ui = createNativeUi();
  ui.init(cli.mode === "settings", t);

  const pendingEvents: UiEvent[] = [];
  const pumpAndBuffer = (): void => {
    while (ui.isOpen()) {
      const ev = ui.pump();
      if (ev === null) break;
      pendingEvents.push(ev);
      if (ev.type === "closed") break;
    }
  };

  const pipeTransport = createFfiPipeTransport();
  const session = createBitwardenSession({
    desktopApp,
    browserDiscovery,
    browserSync,
    createPipeChannel: () =>
      createPipeCdpClient({ transport: pipeTransport, clock, onTick: pumpAndBuffer }),
    clock,
    extraArgs: cli.appArgs,
    onTick: pumpAndBuffer,
  });

  let state = createInitialAppState(initialConfig, configError, discovered);
  ui.setState(
    buildInitialIdlePatch(
      state,
      desktopApp.isRunning(resolvedInstall),
      configStore.formatDisplayPath(configPath),
      t,
    ),
  );

  const refreshBrowsers = async (): Promise<void> => {
    const resolved = resolveTargetPorts(
      state.config.browserPorts,
      browserDiscovery.discoverPorts(),
    );
    const scans = await browserSync.inspect(resolved.ports, pumpAndBuffer);
    const update = decideBrowserRefresh(state, scans, t);
    state = update.nextState;
    ui.setState(update.patch);
  };

  await refreshBrowsers();

  const executeUnlock = async (): Promise<void> => {
    const start = decideStartUnlock(state, ui.takePassword(), t);
    if (start.kind === "ignore") return;
    if (start.kind === "reject") {
      state = start.nextState;
      ui.setState(start.patch);
      return;
    }
    state = start.nextState;
    ui.setState(start.patch);

    try {
      const res = await session.unlockWithPassword(
        start.password,
        state.config,
        cli.appPath,
        (step) => {
          ui.setState(buildProgressPatch(step, t));
        },
      );
      const scans =
        state.config.browserExtensions !== undefined
          ? session.getLastBrowserScans()
          : state.latestScans;
      const problems =
        res.kind === "accounts"
          ? evaluateBrowserProblems(
              scans,
              configuredTargetEmails(state.config),
              state.config.browserExtensions === true,
            )
          : [];
      const allOk = res.kind === "accounts" && shouldAutoClose(res.accounts, problems);
      const outcome = decideUnlockResult(state, res, scans, problems, allOk, clock.now(), t);
      state = outcome.nextState;
      ui.setState(outcome.patch);
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      const failed = decideUnlockException(state, detail, t);
      state = failed.nextState;
      ui.setState(failed.patch);
    }
  };

  const executeSaveConfig = async (
    ev: Extract<UiEvent, { type: "save_config" }>,
  ): Promise<void> => {
    const validation = decideSaveConfigValidation(
      state,
      ev,
      parsePortsInput(ev.browserPortsText),
      t,
    );
    state = validation.nextState;
    if (!validation.ok) {
      ui.setState(validation.patch);
      return;
    }
    try {
      configStore.saveConfig(configPath, validation.nextConfig, t.tomlComments);
      const saved = decideSaveConfigSuccess(state, validation.nextConfig, t);
      state = saved.nextState;
      ui.setState(saved.patch);
      await refreshBrowsers();
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      ui.setState(decideSaveConfigFailure(detail, t));
    }
  };

  while (ui.isOpen()) {
    pumpAndBuffer();

    while (pendingEvents.length > 0) {
      const ev = pendingEvents.shift();
      if (!ev) break;
      if (ev.type === "closed" || ev.type === "cancel" || ev.type === "close_requested") {
        ui.close();
        break;
      }
      if (ev.type === "stay_open") {
        const kept = decideStayOpen(state);
        state = kept.nextState;
        ui.setState(kept.patch);
        continue;
      }
      if (ev.type === "refresh_browsers") {
        await refreshBrowsers();
        continue;
      }
      if (ev.type === "save_config") {
        await executeSaveConfig(ev);
        continue;
      }
      if (ev.type === "unlock") {
        await executeUnlock();
      }
    }

    if (ui.isOpen()) {
      const tick = decideCountdownTick(state, clock.now(), t);
      if (tick.action === "close") {
        ui.close();
        break;
      }
      if (tick.action === "update") {
        state = tick.nextState;
        ui.setState(tick.patch);
      }
    }

    if (ui.isOpen()) {
      await clock.sleep(16);
    }
  }

  ui.close();

  if (session.hasLiveApp()) {
    await session.detachBeforeHandOver();
    desktopApp.handOver();
    process.exit(1);
  }
  process.exit(decideExitCode(state.completedSuccessfully, cli.mode));
}

main().catch((err: unknown) => {
  const detail = err instanceof Error ? err.message : String(err);
  process.stderr.write(`bitwarden-unlock-both: ${detail}\n`);
  process.exit(1);
});
