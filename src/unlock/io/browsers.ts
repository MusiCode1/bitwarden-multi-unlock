import { WsCdpClient, fetchBrowserVersion } from "../../cdp/index.ts";
import type { BrowserPortScan, BrowserProfileState } from "../core/evaluation.ts";
import {
  JS_INSPECT_EXTENSION,
  JS_SET_EXTENSION_FLAG,
  SHARED_UNLOCK_FLAG,
  isBitwardenExtensionServiceWorker,
} from "../core/scripts.ts";

function parseExtensionReply(
  port: number,
  browserName: string,
  val: unknown,
): BrowserProfileState {
  const emails: string[] = [];
  const unlockedEmails: string[] = [];
  let nativeAllowed = false;
  if (typeof val === "object" && val !== null) {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj["emails"])) {
      for (let i = 0; i < obj["emails"].length; i++) {
        const e = obj["emails"][i];
        if (typeof e === "string" && e.length > 0) {
          emails.push(e);
        }
      }
    }
    if (Array.isArray(obj["unlockedEmails"])) {
      for (let i = 0; i < obj["unlockedEmails"].length; i++) {
        const e = obj["unlockedEmails"][i];
        if (typeof e === "string" && e.length > 0) {
          unlockedEmails.push(e);
        }
      }
    }
    nativeAllowed = obj["native"] === true;
  }
  return { port, browserName, emails, unlockedEmails, nativeAllowed };
}

async function scanOrApplyPort(
  port: number,
  mode: { kind: "inspect" } | { kind: "apply"; shareOn: boolean },
  onTick?: () => void,
): Promise<BrowserPortScan> {
  if (onTick !== undefined) onTick();
  const ver = await fetchBrowserVersion(port, 2500);
  if (ver === null) {
    return { port, running: false, browserName: "", profiles: [] };
  }

  let client: WsCdpClient | null = null;
  try {
    client = await WsCdpClient.connect(ver.wsUrl, 3000);
    if (onTick !== undefined) onTick();
    const targetsRes = await client.call("Target.getTargets", {}, 5000);
    const infos = Array.isArray(targetsRes["targetInfos"]) ? targetsRes["targetInfos"] : [];
    const profiles: BrowserProfileState[] = [];

    for (let i = 0; i < infos.length; i++) {
      if (onTick !== undefined) onTick();
      const rawTarget = infos[i];
      if (typeof rawTarget !== "object" || rawTarget === null) continue;
      const target = rawTarget as Record<string, unknown>;
      const type = typeof target["type"] === "string" ? target["type"] : "";
      const url = typeof target["url"] === "string" ? target["url"] : "";
      const targetId = typeof target["targetId"] === "string" ? target["targetId"] : "";
      if (!isBitwardenExtensionServiceWorker(type, url) || targetId.length === 0) {
        continue;
      }

      const attachRes = await client.call(
        "Target.attachToTarget",
        { targetId, flatten: true },
        5000,
      );
      const sessionId =
        typeof attachRes["sessionId"] === "string" ? attachRes["sessionId"] : "";
      if (sessionId.length === 0) continue;

      client.setSession(sessionId);
      try {
        const reply =
          mode.kind === "apply"
            ? await client.runFunction(JS_SET_EXTENSION_FLAG, [SHARED_UNLOCK_FLAG, mode.shareOn], 8000)
            : await client.runFunction(JS_INSPECT_EXTENSION, [], 8000);
        profiles.push(parseExtensionReply(port, ver.browserName, reply));
      } finally {
        client.setSession(null);
        await client.call("Target.detachFromTarget", { sessionId }, 3000).catch(() => undefined);
      }
    }

    return { port, running: true, browserName: ver.browserName, profiles };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      port,
      running: true,
      browserName: ver.browserName,
      profiles: [],
      error: detail,
    };
  } finally {
    if (client !== null) {
      client.close();
    }
  }
}

export async function inspectBrowsers(
  ports: number[],
  onTick?: () => void,
): Promise<BrowserPortScan[]> {
  const results: BrowserPortScan[] = [];
  for (let i = 0; i < ports.length; i++) {
    const port = ports[i];
    if (port === undefined) continue;
    results.push(await scanOrApplyPort(port, { kind: "inspect" }, onTick));
  }
  return results;
}

export async function applyBrowserExtensions(
  ports: number[],
  shareOn: boolean,
  onTick?: () => void,
): Promise<BrowserPortScan[]> {
  const results: BrowserPortScan[] = [];
  for (let i = 0; i < ports.length; i++) {
    const port = ports[i];
    if (port === undefined) continue;
    results.push(await scanOrApplyPort(port, { kind: "apply", shareOn }, onTick));
  }
  return results;
}
