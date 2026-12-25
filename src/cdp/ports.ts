export interface PipeTransportPort {
  send(data: Uint8Array): number;
  recv(out: Uint8Array): number;
  zero(buf: Uint8Array): void;
}

export interface CdpClockPort {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface HttpTextPort {
  getText(url: string, timeoutMs: number): Promise<string | null>;
}

export interface CdpSessionClient {
  setSession(sessionId: string | null): void;
  getSession(): string | null;
  call(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs?: number,
    wipePayload?: boolean,
  ): Promise<Record<string, unknown>>;
  runFunction(
    fnDeclaration: string,
    args: unknown[],
    timeoutMs?: number,
    wipePayload?: boolean,
  ): Promise<unknown>;
  close(): void;
}
