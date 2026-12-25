/// <reference path="../../ffi.d.ts" />
import { CdpError } from "../../contract/index.ts";
import {
  buildCallFunctionParams,
  buildCdpRequestJson,
  extractCallFunctionValue,
  extractEvalObjectId,
  parseCdpReply,
  splitNulFrames,
} from "../core/framing.ts";
import type { CdpClockPort, CdpSessionClient, PipeTransportPort } from "../ports.ts";

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

export function createFfiPipeTransport(): PipeTransportPort {
  return {
    send: (data: Uint8Array): number => bwChanSend(data),
    recv: (out: Uint8Array): number => bwChanRecv(out),
    zero: (buf: Uint8Array): void => {
      bwZeroBytes(buf);
    },
  };
}

export function createSystemCdpClock(): CdpClockPort {
  return {
    now: (): number => Date.now(),
    sleep: (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

export interface PipeCdpClientPorts {
  transport: PipeTransportPort;
  clock: CdpClockPort;
  onTick?: () => void;
}

export function createPipeCdpClient(ports: PipeCdpClientPorts): CdpSessionClient {
  let nextId = 0;
  let sessionId: string | null = null;
  let remainder: Uint8Array = new Uint8Array(0);
  const recvBuf = new Uint8Array(65536);

  const call = async (
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 20000,
    wipePayload = false,
  ): Promise<Record<string, unknown>> => {
    nextId += 1;
    const id = nextId;
    const json = buildCdpRequestJson(id, method, params, sessionId);
    const bytes = ENCODER.encode(json);
    const rc = ports.transport.send(bytes);
    if (wipePayload) {
      ports.transport.zero(bytes);
    }
    if (rc !== 0) {
      throw new CdpError("send_failed", `${method}: channel send failed`);
    }

    const deadline = ports.clock.now() + timeoutMs;
    const queued: string[] = [];

    while (ports.clock.now() < deadline) {
      if (ports.onTick !== undefined) {
        ports.onTick();
      }
      const n = ports.transport.recv(recvBuf);
      if (n > 0) {
        const chunk = recvBuf.subarray(0, n);
        const split = splitNulFrames(remainder, chunk);
        remainder = split.remainder;
        for (let i = 0; i < split.frames.length; i++) {
          const frame = split.frames[i];
          if (frame && frame.length > 0) {
            queued.push(DECODER.decode(frame));
          }
        }
      } else if (n === -1) {
        throw new CdpError("app_exited", "Bitwarden exited");
      } else if (n < -1) {
        throw new CdpError("read_error", `${method}: channel read error`);
      }

      while (queued.length > 0) {
        const text = queued.shift();
        if (text === undefined) break;
        const reply = parseCdpReply(text);
        if (reply !== null && reply.id === id) {
          if (reply.error !== undefined) {
            throw new CdpError("rpc_failed", `${method} failed`);
          }
          return reply.result ?? {};
        }
      }

      if (n === 0) {
        await ports.clock.sleep(10);
      }
    }
    throw new CdpError("timeout", `${method}: timeout`);
  };

  const runFunction = async (
    fnDeclaration: string,
    args: unknown[],
    timeoutMs = 20000,
    wipePayload = false,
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
      wipePayload,
    );
    const extracted = extractCallFunctionValue(reply);
    if (!extracted.ok) {
      throw new CdpError("script_failed", "script failed; Bitwarden may have changed");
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
      // Pipe transport lifetime is owned by the OS socketpair handover.
    },
  };
}
