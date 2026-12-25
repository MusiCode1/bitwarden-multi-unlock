import {
  type BrowserPortScan,
  type ProgressStep,
  type UnlockConfig,
  UnlockError,
  type UnlockRunResult,
} from "../../contract/index.ts";
import { buildLaunchArgv } from "../core/app-source.ts";
import {
  extractReadyUserCount,
  findBitwardenMainTargetId,
  parseUnlockRawResult,
} from "../core/evaluation.ts";
import { resolveTargetPorts } from "../core/port-discovery.ts";
import type {
  BrowserDiscoveryPort,
  BrowserSyncService,
  DesktopAppPort,
  UnlockCdpChannel,
  UnlockClockPort,
  UnlockSession,
} from "../ports.ts";
import {
  JS_READY_USERS_COUNT,
  JS_SET_APP_FLAG,
  JS_UNLOCK,
  SHARED_UNLOCK_FLAG,
} from "./remote-scripts.ts";

export interface BitwardenSessionPorts {
  desktopApp: DesktopAppPort;
  browserDiscovery: BrowserDiscoveryPort;
  browserSync: BrowserSyncService;
  createPipeChannel: () => UnlockCdpChannel;
  clock: UnlockClockPort;
  extraArgs: string[];
  onTick: () => void;
}

export function createBitwardenSession(ports: BitwardenSessionPorts): UnlockSession {
  let client: UnlockCdpChannel | null = null;
  let syncedShareState = false;
  let lastBrowserScans: BrowserPortScan[] = [];

  const attachToMainPage = async (channel: UnlockCdpChannel): Promise<void> => {
    const deadline = ports.clock.now() + 40000;
    while (ports.clock.now() < deadline) {
      ports.onTick();
      channel.setSession(null);
      const res = await channel.call("Target.getTargets", {}, 10000);
      const mainTargetId = findBitwardenMainTargetId(res);

      if (mainTargetId.length > 0) {
        const attach = await channel.call(
          "Target.attachToTarget",
          { targetId: mainTargetId, flatten: true },
          10000,
        );
        const sessionId = typeof attach["sessionId"] === "string" ? attach["sessionId"] : "";
        if (sessionId.length > 0) {
          channel.setSession(sessionId);
          const ready = await channel.call(
            "Runtime.evaluate",
            {
              expression: JS_READY_USERS_COUNT,
              awaitPromise: true,
              returnByValue: true,
            },
            10000,
          );
          if (extractReadyUserCount(ready) > 0) {
            return;
          }
        }
      }
      await ports.clock.sleep(400);
    }
    throw new UnlockError("attach_timeout", "Bitwarden did not become ready");
  };

  const ensureStartedAndAttached = async (
    config: UnlockConfig,
    explicitAppPath: string | undefined,
    onStep: (step: ProgressStep) => void,
  ): Promise<void> => {
    if (client === null || !ports.desktopApp.isChildAlive()) {
      const overridePath = explicitAppPath ?? config.appPath;
      const install = ports.desktopApp.resolveInstall(overridePath);
      if (install === null) {
        throw new UnlockError(
          "app_not_found",
          "Bitwarden Desktop installation not found (checked Flatpak, native packages, Snap, AppImage, and macOS Applications; pass --app <path> or set app_path in config.toml)",
        );
      }

      onStep("stopping");
      await ports.desktopApp.stop(install, ports.onTick);

      onStep("starting");
      const argv = buildLaunchArgv(install, ports.extraArgs);
      const pid = ports.desktopApp.spawn(argv);
      if (pid <= 0) {
        throw new UnlockError("launch_failed", `failed to launch Bitwarden (${install.label})`);
      }
      client = ports.createPipeChannel();
      syncedShareState = false;

      onStep("attaching");
      await attachToMainPage(client);
    }

    if (!syncedShareState && config.browserExtensions !== undefined) {
      onStep("sync-extensions");
      await client.runFunction(
        JS_SET_APP_FLAG,
        [SHARED_UNLOCK_FLAG, config.browserExtensions],
        15000,
      );
      const resolved = resolveTargetPorts(
        config.browserPorts,
        ports.browserDiscovery.discoverPorts(),
      );
      lastBrowserScans = await ports.browserSync.apply(
        resolved.ports,
        config.browserExtensions,
        ports.onTick,
      );
      syncedShareState = true;
    }
  };

  return {
    hasLiveApp(): boolean {
      return ports.desktopApp.isChildAlive();
    },

    getLastBrowserScans(): BrowserPortScan[] {
      return lastBrowserScans;
    },

    async unlockWithPassword(
      password: string,
      config: UnlockConfig,
      explicitAppPath: string | undefined,
      onStep: (step: ProgressStep) => void,
    ): Promise<UnlockRunResult> {
      await ensureStartedAndAttached(config, explicitAppPath, onStep);
      if (client === null) {
        throw new UnlockError("not_connected", "Bitwarden channel not connected");
      }
      onStep("unlocking");
      const raw = await client.runFunction(
        JS_UNLOCK,
        [password, config.primary ?? null, config.alsoOpen ?? null],
        90000,
        true,
      );
      return parseUnlockRawResult(raw);
    },

    async detachBeforeHandOver(): Promise<void> {
      if (client === null || !ports.desktopApp.isChildAlive()) {
        return;
      }
      const sess = client.getSession();
      if (sess !== null) {
        client.setSession(null);
        try {
          await client.call("Target.detachFromTarget", { sessionId: sess }, 3000);
        } catch {
          // Detach errors during shutdown are non-fatal
        }
      }
    },
  };
}
