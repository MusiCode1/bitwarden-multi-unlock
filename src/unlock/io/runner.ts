/// <reference path="../../ffi.d.ts" />
import { PipeCdpClient } from "../../cdp/index.ts";
import type { UnlockConfig } from "../../config/index.ts";
import {
  type BrowserPortScan,
  type UnlockRunResult,
  parseUnlockRawResult,
} from "../core/evaluation.ts";
import { resolveTargetPorts } from "../core/port-discovery.ts";
import { JS_SET_APP_FLAG, JS_UNLOCK, SHARED_UNLOCK_FLAG } from "../core/scripts.ts";
import { applyBrowserExtensions } from "./browsers.ts";
import { stopBitwardenFlatpak } from "./flatpak.ts";
import { discoverLocalBrowserPorts } from "./port-discovery.ts";

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type ProgressStep = "stopping" | "starting" | "attaching" | "sync-extensions" | "unlocking";

export class BitwardenSession {
  private client: PipeCdpClient | null = null;
  private syncedShareState = false;
  private lastBrowserScans: BrowserPortScan[] = [];
  private readonly extraArgs: string[];
  private readonly onTick: () => void;

  constructor(extraArgs: string[], onTick: () => void) {
    this.extraArgs = extraArgs;
    this.onTick = onTick;
  }

  hasLiveApp(): boolean {
    return bwAppAlive() === 1;
  }

  getLastBrowserScans(): BrowserPortScan[] {
    return this.lastBrowserScans;
  }

  async ensureStartedAndAttached(
    config: UnlockConfig,
    onStep: (step: ProgressStep) => void,
  ): Promise<void> {
    if (this.client === null || bwAppAlive() !== 1) {
      onStep("stopping");
      await stopBitwardenFlatpak(this.onTick);

      onStep("starting");
      const packedArgs = this.extraArgs.join("\0");
      const pid = bwSpawnApp(packedArgs);
      if (pid <= 0) {
        throw new Error("failed to launch Bitwarden Flatpak");
      }
      this.client = new PipeCdpClient(this.onTick);
      this.syncedShareState = false;

      onStep("attaching");
      await this.attachToMainPage(this.client);
    }

    if (!this.syncedShareState && config.browserExtensions !== undefined) {
      onStep("sync-extensions");
      await this.client.runFunction(
        JS_SET_APP_FLAG,
        [SHARED_UNLOCK_FLAG, config.browserExtensions],
        15000,
      );
      const resolved = resolveTargetPorts(config.browserPorts, discoverLocalBrowserPorts());
      this.lastBrowserScans = await applyBrowserExtensions(
        resolved.ports,
        config.browserExtensions,
        this.onTick,
      );
      this.syncedShareState = true;
    }
  }

  async unlockWithPassword(
    password: string,
    config: UnlockConfig,
    onStep: (step: ProgressStep) => void,
  ): Promise<UnlockRunResult> {
    await this.ensureStartedAndAttached(config, onStep);
    if (this.client === null) {
      throw new Error("Bitwarden channel not connected");
    }
    onStep("unlocking");
    const raw = await this.client.runFunction(
      JS_UNLOCK,
      [password, config.primary ?? null, config.alsoOpen ?? null],
      90000,
      true,
    );
    return parseUnlockRawResult(raw);
  }

  async detachBeforeHandOver(): Promise<void> {
    if (this.client === null || bwAppAlive() !== 1) {
      return;
    }
    const sess = this.client.getSession();
    if (sess !== null) {
      this.client.setSession(null);
      try {
        await this.client.call("Target.detachFromTarget", { sessionId: sess }, 3000);
      } catch {
        // Detach errors during shutdown are non-fatal
      }
    }
  }

  private async attachToMainPage(client: PipeCdpClient): Promise<void> {
    const deadline = Date.now() + 40000;
    while (Date.now() < deadline) {
      this.onTick();
      client.setSession(null);
      const res = await client.call("Target.getTargets", {}, 10000);
      const infos = Array.isArray(res["targetInfos"]) ? res["targetInfos"] : [];
      let mainTargetId = "";
      for (let i = 0; i < infos.length; i++) {
        const raw = infos[i];
        if (typeof raw !== "object" || raw === null) continue;
        const t = raw as Record<string, unknown>;
        const type = typeof t["type"] === "string" ? t["type"] : "";
        const url = typeof t["url"] === "string" ? t["url"] : "";
        const id = typeof t["targetId"] === "string" ? t["targetId"] : "";
        if (type === "page" && url.includes("/app.asar/index.html") && id.length > 0) {
          mainTargetId = id;
          break;
        }
      }

      if (mainTargetId.length > 0) {
        const attach = await client.call(
          "Target.attachToTarget",
          { targetId: mainTargetId, flatten: true },
          10000,
        );
        const sessionId = typeof attach["sessionId"] === "string" ? attach["sessionId"] : "";
        if (sessionId.length > 0) {
          client.setSession(sessionId);
          const ready = await client.call(
            "Runtime.evaluate",
            {
              expression:
                "globalThis.bitwardenAutomationDriver?.get('lock')?.listUsers().then(u=>u.length)??0",
              awaitPromise: true,
              returnByValue: true,
            },
            10000,
          );
          const inner = ready["result"] as Record<string, unknown> | undefined;
          const count = inner && typeof inner["value"] === "number" ? inner["value"] : 0;
          if (count > 0) {
            return;
          }
        }
      }
      await sleepMs(400);
    }
    throw new Error("Bitwarden did not become ready");
  }
}
