/// <reference path="./ffi.d.ts" />
import {
  type UnlockConfig,
  defaultConfigPath,
  formatDisplayPath,
  loadConfigFile,
  parsePortsInput,
  readDiscoveredBitwardenAccounts,
  saveConfigFile,
} from "./config/index.ts";
import { type TranslationBundle, detectLocale, getTranslations } from "./i18n/index.ts";
import {
  QtUi,
  type UiEvent,
  buildIdleBanner,
  buildIdleRows,
  buildResultRows,
  buildSettingsBrowserLines,
  buildSettingsPayload,
  buildSubtitle,
  formatConfigError,
  parseCliArgs,
} from "./ui/index.ts";
import {
  BitwardenSession,
  type BrowserPortScan,
  type ProgressStep,
  configuredTargetEmails,
  discoverLocalBrowserPorts,
  evaluateBrowserProblems,
  inspectBrowsers,
  isBitwardenFlatpakRunning,
  resolveTargetPorts,
  shouldAutoClose,
} from "./unlock/index.ts";

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stepLabel(step: ProgressStep, t: TranslationBundle): string {
  if (step === "stopping") return t.messages.stepStopping;
  if (step === "starting") return t.messages.stepStarting;
  if (step === "attaching") return t.messages.stepAttaching;
  if (step === "sync-extensions") return t.messages.stepSyncExtensions;
  return t.messages.stepUnlocking;
}

async function main(): Promise<void> {
  const cli = parseCliArgs(process.argv);

  // Clean holder mode: never initializes Qt6, holds socketpair until Bitwarden exits.
  if (cli.mode === "hold") {
    bwHoldForever(cli.holdRxFd, cli.holdTxFd);
    return;
  }

  bwHarden();

  const envLang = process.env["LC_ALL"] ?? process.env["LC_MESSAGES"] ?? process.env["LANG"];
  const t = getTranslations(detectLocale(cli.lang, envLang));

  const configPath = cli.configPath ?? defaultConfigPath();
  let config: UnlockConfig = {
    primary: undefined,
    alsoOpen: undefined,
    browserExtensions: undefined,
    browserPorts: undefined,
  };
  let configError = "";
  try {
    config = loadConfigFile(configPath);
  } catch (err: unknown) {
    configError = `${t.messages.configErrorPrefix} ${formatConfigError(err, t)}`;
  }

  const discovered = readDiscoveredBitwardenAccounts();
  const ui = new QtUi();
  ui.init(cli.mode === "settings", t);

  let latestScans: BrowserPortScan[] = [];
  const pendingEvents: UiEvent[] = [];

  const pumpAndBuffer = (): void => {
    while (ui.isOpen()) {
      const ev = ui.pump();
      if (ev === null) break;
      pendingEvents.push(ev);
      if (ev.type === "closed") break;
    }
  };

  const session = new BitwardenSession(cli.appArgs, pumpAndBuffer);

  const renderIdle = (): void => {
    const banner = buildIdleBanner(configError, isBitwardenFlatpakRunning(), t);
    ui.setState({
      subtitle: buildSubtitle(config, t),
      busy: false,
      doneMode: false,
      bannerText: banner.text,
      bannerKind: banner.kind,
      countdownText: "",
      rows: buildIdleRows(config, latestScans, t),
      settings: buildSettingsPayload(config, discovered),
      browsers: buildSettingsBrowserLines(latestScans, t),
      configPath: t.messages.configPathPrefix(formatDisplayPath(configPath)),
    });
  };

  renderIdle();

  let autoCloseAtMs: number | null = null;
  let lastCountdownSecs = -1;
  let completedSuccessfully = false;
  let busyUnlock = false;

  const refreshBrowsers = async (): Promise<void> => {
    const resolved = resolveTargetPorts(config.browserPorts, discoverLocalBrowserPorts());
    latestScans = await inspectBrowsers(resolved.ports, pumpAndBuffer);
    if (!busyUnlock && !completedSuccessfully) {
      ui.setState({
        browsers: buildSettingsBrowserLines(latestScans, t),
        rows: buildIdleRows(config, latestScans, t),
      });
    } else {
      ui.setState({
        browsers: buildSettingsBrowserLines(latestScans, t),
      });
    }
  };

  // Non-blocking initial browser probe so the user sees live browser/extension status right away.
  await refreshBrowsers();

  const handleUnlock = async (): Promise<void> => {
    if (busyUnlock || completedSuccessfully) {
      return;
    }
    autoCloseAtMs = null;
    const pw = ui.takePassword();
    if (!pw.ok) {
      ui.setState({
        bannerText: pw.tooLong ? t.messages.passwordTooLongError : t.messages.emptyPasswordError,
        bannerKind: "error",
        focusPassword: true,
      });
      return;
    }
    if (pw.value.length === 0) {
      ui.setState({
        bannerText: t.messages.emptyPasswordError,
        bannerKind: "error",
        focusPassword: true,
      });
      return;
    }

    busyUnlock = true;
    ui.setState({
      busy: true,
      bannerText: "",
      countdownText: "",
      rows: [{ icon: "⏳", kind: "idle", title: t.messages.stepStarting, detail: "" }],
    });

    try {
      const res = await session.unlockWithPassword(pw.value, config, (step) => {
        ui.setState({
          rows: [{ icon: "⏳", kind: "idle", title: stepLabel(step, t), detail: "" }],
        });
      });

      if (res.kind === "primary-failed") {
        busyUnlock = false;
        ui.setState({
          busy: false,
          doneMode: false,
          bannerText: t.messages.wrongPrimaryPassword,
          bannerKind: "error",
          clearPassword: true,
          focusPassword: true,
          rows: buildIdleRows(config, latestScans, t),
        });
        return;
      }

      if (res.kind === "no-primary") {
        busyUnlock = false;
        ui.setState({
          busy: false,
          doneMode: true,
          bannerText: t.messages.noPrimaryAccount,
          bannerKind: "error",
          rows: [],
        });
        return;
      }

      const scans =
        config.browserExtensions !== undefined ? session.getLastBrowserScans() : latestScans;
      latestScans = scans;
      const targets = configuredTargetEmails(config);
      const problems = evaluateBrowserProblems(
        scans,
        targets,
        config.browserExtensions === true,
      );
      const allOk = shouldAutoClose(res.accounts, problems);
      completedSuccessfully = allOk;
      busyUnlock = false;

      ui.setState({
        busy: false,
        doneMode: true,
        bannerText: allOk ? t.messages.allOpenSuccess : t.messages.partialUnlockWarning,
        bannerKind: allOk ? "ok" : "warn",
        rows: buildResultRows(res.accounts, problems, t),
        browsers: buildSettingsBrowserLines(scans, t),
        countdownText: allOk ? t.messages.countdownSeconds(2) : "",
      });

      if (allOk) {
        autoCloseAtMs = Date.now() + 2000;
        lastCountdownSecs = 2;
      }
    } catch (err: unknown) {
      busyUnlock = false;
      const detail = err instanceof Error ? err.message : String(err);
      ui.setState({
        busy: false,
        doneMode: false,
        bannerText: `${t.messages.unlockFailedPrefix} ${detail}`,
        bannerKind: "error",
        focusPassword: true,
        rows: buildIdleRows(config, latestScans, t),
      });
    }
  };

  const handleSaveConfig = async (
    ev: Extract<UiEvent, { type: "save_config" }>,
  ): Promise<void> => {
    autoCloseAtMs = null;
    const primary = ev.primary.trim();
    if (primary.length === 0) {
      ui.setState({
        saveFeedback: t.messages.settingsPrimaryRequired,
        saveFeedbackKind: "error",
        countdownText: "",
      });
      return;
    }
    const parsedPorts = parsePortsInput(ev.browserPortsText);
    if (!parsedPorts.ok) {
      ui.setState({
        saveFeedback: t.messages.invalidPortValue(parsedPorts.badToken),
        saveFeedbackKind: "error",
        countdownText: "",
      });
      return;
    }

    const nextConfig: UnlockConfig = {
      primary,
      alsoOpen: ev.alsoOpen.filter((e) => e.toLowerCase() !== primary.toLowerCase()),
      browserExtensions: ev.browserExtensions,
      browserPorts: parsedPorts.ports.length > 0 ? parsedPorts.ports : undefined,
    };

    try {
      saveConfigFile(configPath, nextConfig, t.tomlComments);
      config = nextConfig;
      configError = "";
      ui.setState({
        subtitle: buildSubtitle(config, t),
        saveFeedback: t.messages.settingsSaved,
        saveFeedbackKind: "ok",
        countdownText: "",
      });
      await refreshBrowsers();
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      ui.setState({
        saveFeedback: t.messages.settingsSaveFailed(detail),
        saveFeedbackKind: "error",
      });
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
        autoCloseAtMs = null;
        ui.setState({ countdownText: "" });
        continue;
      }
      if (ev.type === "refresh_browsers") {
        await refreshBrowsers();
        continue;
      }
      if (ev.type === "save_config") {
        await handleSaveConfig(ev);
        continue;
      }
      if (ev.type === "unlock") {
        await handleUnlock();
        continue;
      }
    }

    if (autoCloseAtMs !== null && ui.isOpen()) {
      const remainingMs = autoCloseAtMs - Date.now();
      if (remainingMs <= 0) {
        ui.close();
        break;
      }
      const secs = Math.max(1, Math.ceil(remainingMs / 1000));
      if (secs !== lastCountdownSecs) {
        lastCountdownSecs = secs;
        ui.setState({ countdownText: t.messages.countdownSeconds(secs) });
      }
    }

    if (ui.isOpen()) {
      await sleepMs(16);
    }
  }

  ui.close();

  if (session.hasLiveApp()) {
    await session.detachBeforeHandOver();
    bwHandOver();
    process.exit(1);
  }
  process.exit(completedSuccessfully || cli.mode === "settings" ? 0 : 1);
}

main().catch((err: unknown) => {
  const detail = err instanceof Error ? err.message : String(err);
  process.stderr.write(`bitwarden-unlock-both: ${detail}\n`);
  process.exit(1);
});
