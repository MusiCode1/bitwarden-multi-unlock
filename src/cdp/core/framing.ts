export interface CdpRequest {
  id: number;
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
}

export interface CdpReply {
  id?: number;
  result?: Record<string, unknown>;
  error?: Record<string, unknown>;
}

export interface BrowserVersionInfo {
  browserName: string;
  wsUrl: string;
}

/**
 * Splits a stream of NUL-delimited byte chunks (Chromium `--remote-debugging-pipe`
 * wire format) into complete UTF-8 frames plus the remaining incomplete tail.
 */
export function splitNulFrames(
  pending: Uint8Array,
  chunk: Uint8Array,
): { frames: Uint8Array[]; remainder: Uint8Array } {
  const combined = new Uint8Array(pending.length + chunk.length);
  combined.set(pending, 0);
  combined.set(chunk, pending.length);

  const frames: Uint8Array[] = [];
  let start = 0;
  for (let i = 0; i < combined.length; i++) {
    if (combined[i] === 0) {
      frames.push(combined.slice(start, i));
      start = i + 1;
    }
  }
  const remainder = start < combined.length ? combined.slice(start) : new Uint8Array(0);
  return { frames, remainder };
}

export function buildCdpRequestJson(
  id: number,
  method: string,
  params: Record<string, unknown>,
  sessionId: string | null,
): string {
  const msg: Record<string, unknown> = { id, method, params };
  if (sessionId !== null) {
    msg["sessionId"] = sessionId;
  }
  return JSON.stringify(msg);
}

export function parseCdpReply(rawText: string): CdpReply | null {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const reply: CdpReply = {};
    if (typeof obj["id"] === "number") {
      reply.id = obj["id"];
    }
    if (typeof obj["result"] === "object" && obj["result"] !== null) {
      reply.result = obj["result"] as Record<string, unknown>;
    }
    if (typeof obj["error"] === "object" && obj["error"] !== null) {
      reply.error = obj["error"] as Record<string, unknown>;
    }
    return reply;
  } catch {
    return null;
  }
}

export function parseBrowserVersionJson(rawText: string): BrowserVersionInfo | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  const wsUrl = typeof obj["webSocketDebuggerUrl"] === "string" ? obj["webSocketDebuggerUrl"] : "";
  if (wsUrl.length === 0) {
    return null;
  }
  const browserRaw = typeof obj["Browser"] === "string" ? obj["Browser"] : "Browser";
  const browserName = browserRaw.startsWith("Edg/")
    ? "Edge"
    : browserRaw.startsWith("Chrome/")
      ? "Chrome"
      : (browserRaw.split("/")[0] ?? "Browser");
  return { browserName, wsUrl };
}

export function extractEvalObjectId(evalRes: Record<string, unknown>): string {
  const inner = evalRes["result"] as Record<string, unknown> | undefined;
  return inner && typeof inner["objectId"] === "string" ? inner["objectId"] : "";
}

export function buildCallFunctionParams(
  objectId: string,
  fnDeclaration: string,
  args: unknown[],
): Record<string, unknown> {
  const argList: Array<Record<string, unknown>> = [];
  for (let i = 0; i < args.length; i++) {
    argList.push({ value: args[i] });
  }
  return {
    objectId,
    functionDeclaration: fnDeclaration,
    awaitPromise: true,
    returnByValue: true,
    arguments: argList,
  };
}

export function extractCallFunctionValue(
  reply: Record<string, unknown>,
): { ok: true; value: unknown } | { ok: false } {
  if (reply["exceptionDetails"] !== undefined) {
    return { ok: false };
  }
  const inner = reply["result"] as Record<string, unknown> | undefined;
  return { ok: true, value: inner ? inner["value"] : undefined };
}
