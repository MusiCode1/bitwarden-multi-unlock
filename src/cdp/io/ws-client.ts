import { CdpError } from "../../contract/index.ts";
import {
  type BrowserVersionInfo,
  buildCallFunctionParams,
  buildCdpRequestJson,
  extractCallFunctionValue,
  extractEvalObjectId,
  parseBrowserVersionJson,
  parseCdpReply,
} from "../core/framing.ts";
import type { CdpSessionClient, HttpTextPort } from "../ports.ts";

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new CdpError("timeout", `${label}: timeout`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function createFetchHttpTextPort(): HttpTextPort {
  return {
    async getText(url: string, timeoutMs: number): Promise<string | null> {
      try {
        const resp = await withTimeout(fetch(url), timeoutMs, "http get");
        if (!resp.ok) {
          return null;
        }
        return await withTimeout(resp.text(), timeoutMs, "http body");
      } catch {
        return null;
      }
    },
  };
}

export async function fetchBrowserVersion(
  port: number,
  http: HttpTextPort,
  timeoutMs = 2500,
): Promise<BrowserVersionInfo | null> {
  const text = await http.getText(`http://127.0.0.1:${port}/json/version`, timeoutMs);
  if (text === null) {
    return null;
  }
  return parseBrowserVersionJson(text);
}

interface PendingCall {
  resolve: (result: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
}

export function connectWsCdpClient(wsUrl: string, timeoutMs = 3000): Promise<CdpSessionClient> {
  return new Promise<CdpSessionClient>((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        // ignore
      }
      reject(new CdpError("timeout", "browser websocket connect timeout"));
    }, timeoutMs);

    ws.onopen = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(wrapWebSocketClient(ws));
    };
    ws.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new CdpError("ws_refused", "browser websocket refused"));
    };
  });
}

function wrapWebSocketClient(ws: WebSocket): CdpSessionClient {
  let nextId = 0;
  let sessionId: string | null = null;
  let closed = false;
  const pending = new Map<number, PendingCall>();

  const failAll = (err: Error): void => {
    closed = true;
    pending.forEach((entry) => {
      clearTimeout(entry.timer);
      entry.reject(err);
    });
    pending.clear();
  };

  ws.onmessage = (ev: MessageEvent) => {
    const raw: unknown = ev.data;
    const data = typeof raw === "string" ? raw : String(raw);
    const reply = parseCdpReply(data);
    if (reply === null || reply.id === undefined) {
      return;
    }
    const entry = pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id);
    clearTimeout(entry.timer);
    if (reply.error !== undefined) {
      entry.reject(new CdpError("rpc_failed", `${entry.method} failed`));
    } else {
      entry.resolve(reply.result ?? {});
    }
  };
  ws.onclose = () => {
    failAll(new CdpError("ws_closed", "browser closed the connection"));
  };
  ws.onerror = () => {
    failAll(new CdpError("ws_error", "browser websocket error"));
  };

  const call = (
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 10000,
  ): Promise<Record<string, unknown>> => {
    if (closed) {
      return Promise.reject(new CdpError("ws_closed", "browser connection closed"));
    }
    nextId += 1;
    const id = nextId;
    const payload = buildCdpRequestJson(id, method, params, sessionId);

    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new CdpError("timeout", `${method}: timeout`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer, method });
      try {
        ws.send(payload);
      } catch (err: unknown) {
        pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new CdpError("ws_error", String(err)));
      }
    });
  };

  const runFunction = async (
    fnDeclaration: string,
    args: unknown[],
    timeoutMs = 10000,
  ): Promise<unknown> => {
    const evalRes = await call("Runtime.evaluate", { expression: "globalThis" }, timeoutMs);
    const objectId = extractEvalObjectId(evalRes);
    if (objectId.length === 0) {
      throw new CdpError("missing_object_id", "Runtime.evaluate did not return objectId");
    }

    const reply = await call(
      "Runtime.callFunctionOn",
      buildCallFunctionParams(objectId, fnDeclaration, args),
      timeoutMs,
    );
    const extracted = extractCallFunctionValue(reply);
    if (!extracted.ok) {
      throw new CdpError("script_failed", "extension script failed");
    }
    return extracted.value;
  };

  return {
    setSession: (next: string | null): void => {
      sessionId = next;
    },
    getSession: (): string | null => sessionId,
    call,
    runFunction,
    close: (): void => {
      closed = true;
      try {
        ws.close();
      } catch {
        // ignore
      }
    },
  };
}
