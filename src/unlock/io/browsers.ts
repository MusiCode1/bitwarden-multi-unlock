import {
  connectWsCdpClient,
  createFetchHttpTextPort,
  fetchBrowserVersion,
} from "../../cdp/index.ts";
import type { BrowserPortScan, BrowserProfileState } from "../../contract/index.ts";
import { extractExtensionTargetIds, parseExtensionReply } from "../core/evaluation.ts";
import type { BrowserCdpConnectPort, BrowserSyncService, UnlockCdpChannel } from "../ports.ts";
import {
  JS_INSPECT_EXTENSION,
  JS_SET_EXTENSION_FLAG,
  SHARED_UNLOCK_FLAG,
} from "./remote-scripts.ts";

export function createDefaultBrowserCdpPort(): BrowserCdpConnectPort {
  const http = createFetchHttpTextPort();
  return {
    fetchVersion: (port: number, timeoutMs: number) => fetchBrowserVersion(port, http, timeoutMs),
    connect: (wsUrl: string, timeoutMs: number) => connectWsCdpClient(wsUrl, timeoutMs),
  };
}

async function scanOrApplyPort(
  cdpPort: BrowserCdpConnectPort,
  port: number,
  mode: { kind: "inspect" } | { kind: "apply"; shareOn: boolean },
  onTick?: () => void,
): Promise<BrowserPortScan> {
  if (onTick !== undefined) onTick();
  const ver = await cdpPort.fetchVersion(port, 2500);
  if (ver === null) {
    return { port, running: false, browserName: "", profiles: [] };
  }

  let client: UnlockCdpChannel | null = null;
  try {
    client = await cdpPort.connect(ver.wsUrl, 3000);
    if (onTick !== undefined) onTick();
    const targetsRes = await client.call("Target.getTargets", {}, 5000);
    const targetIds = extractExtensionTargetIds(targetsRes);
    const profiles: BrowserProfileState[] = [];

    for (let i = 0; i < targetIds.length; i++) {
      if (onTick !== undefined) onTick();
      const targetId = targetIds[i];
      if (!targetId) continue;

      const attachRes = await client.call(
        "Target.attachToTarget",
        { targetId, flatten: true },
        5000,
      );
      const sessionId = typeof attachRes["sessionId"] === "string" ? attachRes["sessionId"] : "";
      if (sessionId.length === 0) continue;

      client.setSession(sessionId);
      try {
        const reply =
          mode.kind === "apply"
            ? await client.runFunction(
                JS_SET_EXTENSION_FLAG,
                [SHARED_UNLOCK_FLAG, mode.shareOn],
                8000,
              )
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

export function createBrowserSync(cdpPort: BrowserCdpConnectPort): BrowserSyncService {
  return {
    async inspect(ports: number[], onTick?: () => void): Promise<BrowserPortScan[]> {
      const results: BrowserPortScan[] = [];
      for (let i = 0; i < ports.length; i++) {
        const port = ports[i];
        if (port === undefined) continue;
        results.push(await scanOrApplyPort(cdpPort, port, { kind: "inspect" }, onTick));
      }
      return results;
    },

    async apply(
      ports: number[],
      shareOn: boolean,
      onTick?: () => void,
    ): Promise<BrowserPortScan[]> {
      const results: BrowserPortScan[] = [];
      for (let i = 0; i < ports.length; i++) {
        const port = ports[i];
        if (port === undefined) continue;
        results.push(await scanOrApplyPort(cdpPort, port, { kind: "apply", shareOn }, onTick));
      }
      return results;
    },
  };
}
