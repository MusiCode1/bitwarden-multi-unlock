/// <reference path="../../ffi.d.ts" />
import { buildCdpRequestJson, parseCdpReply, splitNulFrames } from "../core/framing.ts";

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class PipeCdpClient {
  private nextId = 0;
  private sessionId: string | null = null;
  private remainder: Uint8Array = new Uint8Array(0);
  private readonly recvBuf: Uint8Array = new Uint8Array(65536);
  private readonly onTick: (() => void) | null;

  constructor(onTick?: () => void) {
    this.onTick = onTick ?? null;
  }

  setSession(sessionId: string | null): void {
    this.sessionId = sessionId;
  }

  getSession(): string | null {
    return this.sessionId;
  }

  async call(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 20000,
    wipePayload = false,
  ): Promise<Record<string, unknown>> {
    this.nextId += 1;
    const id = this.nextId;
    const json = buildCdpRequestJson(id, method, params, this.sessionId);
    const bytes = ENCODER.encode(json);
    const rc = bwChanSend(bytes);
    if (wipePayload) {
      bwZeroBytes(bytes);
    }
    if (rc !== 0) {
      throw new Error(`${method}: channel send failed`);
    }

    const deadline = Date.now() + timeoutMs;
    const queued: string[] = [];

    while (Date.now() < deadline) {
      if (this.onTick !== null) {
        this.onTick();
      }
      const n = bwChanRecv(this.recvBuf);
      if (n > 0) {
        const chunk = this.recvBuf.subarray(0, n);
        const split = splitNulFrames(this.remainder, chunk);
        this.remainder = split.remainder;
        for (let i = 0; i < split.frames.length; i++) {
          const frame = split.frames[i];
          if (frame && frame.length > 0) {
            queued.push(DECODER.decode(frame));
          }
        }
      } else if (n === -1) {
        throw new Error("Bitwarden exited");
      } else if (n < -1) {
        throw new Error(`${method}: channel read error`);
      }

      while (queued.length > 0) {
        const text = queued.shift();
        if (text === undefined) break;
        const reply = parseCdpReply(text);
        if (reply !== null && reply.id === id) {
          if (reply.error !== undefined) {
            throw new Error(`${method} failed`);
          }
          return reply.result ?? {};
        }
      }

      if (n === 0) {
        await sleepMs(10);
      }
    }
    throw new Error(`${method}: timeout`);
  }

  async runFunction(
    fnDeclaration: string,
    args: unknown[],
    timeoutMs = 20000,
    wipePayload = false,
  ): Promise<unknown> {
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
      wipePayload,
    );

    if (reply["exceptionDetails"] !== undefined) {
      throw new Error("script failed; Bitwarden may have changed");
    }
    const inner = reply["result"] as Record<string, unknown> | undefined;
    return inner ? inner["value"] : undefined;
  }
}
