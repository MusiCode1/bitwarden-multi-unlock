import { buildCdpRequestJson, parseCdpReply } from "../core/framing.ts";

export interface BrowserVersionInfo {
  browserName: string;
  wsUrl: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label}: timeout`));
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

export async function fetchBrowserVersion(port: number, timeoutMs = 2500): Promise<BrowserVersionInfo | null> {
  try {
    const resp = await withTimeout(
      fetch(`http://127.0.0.1:${port}/json/version`),
      timeoutMs,
      `port ${port} version`,
    );
    if (!resp.ok) {
      return null;
    }
    const text = await withTimeout(resp.text(), timeoutMs, `port ${port} body`);
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const wsUrl = typeof obj["webSocketDebuggerUrl"] === "string" ? obj["webSocketDebuggerUrl"] : "";
    const browserRaw = typeof obj["Browser"] === "string" ? obj["Browser"] : `Browser`;
    if (wsUrl.length === 0) {
      return null;
    }
    const browserName = browserRaw.startsWith("Edg/")
      ? "Edge"
      : browserRaw.startsWith("Chrome/")
        ? "Chrome"
        : browserRaw.split("/")[0] ?? "Browser";
    return { browserName, wsUrl };
  } catch {
    return null;
  }
}

interface PendingCall {
  resolve: (result: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
}

export class WsCdpClient {
  private readonly ws: WebSocket;
  private nextId = 0;
  private sessionId: string | null = null;
  private readonly pending = new Map<number, PendingCall>();
  private closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.onmessage = (ev: MessageEvent) => {
      const raw: unknown = ev.data;
      const data = typeof raw === "string" ? raw : String(raw);
      const reply = parseCdpReply(data);
      if (reply === null || reply.id === undefined) {
        return;
      }
      const entry = this.pending.get(reply.id);
      if (!entry) return;
      this.pending.delete(reply.id);
      clearTimeout(entry.timer);
      if (reply.error !== undefined) {
        entry.reject(new Error(`${entry.method} failed`));
      } else {
        entry.resolve(reply.result ?? {});
      }
    };
    this.ws.onclose = () => {
      this.failAll(new Error("browser closed the connection"));
    };
    this.ws.onerror = () => {
      this.failAll(new Error("browser websocket error"));
    };
  }

  static connect(wsUrl: string, timeoutMs = 3000): Promise<WsCdpClient> {
    return new Promise<WsCdpClient>((resolve, reject) => {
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
        reject(new Error("browser websocket connect timeout"));
      }, timeoutMs);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(new WsCdpClient(ws));
      };
      ws.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error("browser websocket refused"));
      };
    });
  }

  private failAll(err: Error): void {
    this.closed = true;
    this.pending.forEach((entry) => {
      clearTimeout(entry.timer);
      entry.reject(err);
    });
    this.pending.clear();
  }

  setSession(sessionId: string | null): void {
    this.sessionId = sessionId;
  }

  call(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 10000,
  ): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error("browser connection closed"));
    }
    this.nextId += 1;
    const id = this.nextId;
    const payload = buildCdpRequestJson(id, method, params, this.sessionId);

    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method}: timeout`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.ws.send(payload);
      } catch (err: unknown) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async runFunction(fnDeclaration: string, args: unknown[], timeoutMs = 10000): Promise<unknown> {
    const evalRes = await this.call("Runtime.evaluate", { expression: "globalThis" }, timeoutMs);
    const evalInner = evalRes["result"] as Record<string, unknown> | undefined;
    const objectId = evalInner && typeof evalInner["objectId"] === "string" ? evalInner["objectId"] : "";
    if (objectId.length === 0) {
      throw new Error("Runtime.evaluate did not return objectId");
    }

    const argList: Array<Record<string, unknown>> = [];
    for (let i = 0; i < args.length; i++) {
      argList.push({ value: args[i] });
    }
    const reply = await this.call(
      "Runtime.callFunctionOn",
      {
        objectId,
        functionDeclaration: fnDeclaration,
        awaitPromise: true,
        returnByValue: true,
        arguments: argList,
      },
      timeoutMs,
    );
    if (reply["exceptionDetails"] !== undefined) {
      throw new Error("extension script failed");
    }
    const inner = reply["result"] as Record<string, unknown> | undefined;
    return inner ? inner["value"] : undefined;
  }

  close(): void {
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}
