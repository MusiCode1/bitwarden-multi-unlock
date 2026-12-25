import type {
  BitwardenInstall,
  BrowserPortScan,
  ProgressStep,
  UnlockConfig,
  UnlockRunResult,
} from "../contract/index.ts";

export interface UnlockClockPort {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface UnlockCdpChannel {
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

export interface DesktopAppPort {
  resolveInstall(explicitPath?: string): BitwardenInstall | null;
  isRunning(install: BitwardenInstall | null): boolean;
  stop(install: BitwardenInstall | null, onTick?: () => void): Promise<void>;
  spawn(argv: string[]): number;
  isChildAlive(): boolean;
  handOver(): number;
}

export interface BrowserDiscoveryPort {
  discoverPorts(): number[];
}

export interface BrowserCdpConnectPort {
  fetchVersion(
    port: number,
    timeoutMs: number,
  ): Promise<{ browserName: string; wsUrl: string } | null>;
  connect(wsUrl: string, timeoutMs: number): Promise<UnlockCdpChannel>;
}

export interface BrowserSyncService {
  inspect(ports: number[], onTick?: () => void): Promise<BrowserPortScan[]>;
  apply(ports: number[], shareOn: boolean, onTick?: () => void): Promise<BrowserPortScan[]>;
}

export interface UnlockSession {
  hasLiveApp(): boolean;
  getLastBrowserScans(): BrowserPortScan[];
  unlockWithPassword(
    password: string,
    config: UnlockConfig,
    explicitAppPath: string | undefined,
    onStep: (step: ProgressStep) => void,
  ): Promise<UnlockRunResult>;
  detachBeforeHandOver(): Promise<void>;
}
