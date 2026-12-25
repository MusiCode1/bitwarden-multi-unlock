export type AccountUnlockStatus = "open" | "no-item" | "wrong-password" | "logged-out";

export interface AccountUnlockEntry {
  email: string;
  status: AccountUnlockStatus;
}

export type UnlockRunResult =
  | { kind: "no-primary" }
  | { kind: "primary-failed" }
  | { kind: "accounts"; accounts: AccountUnlockEntry[] };

export interface BrowserProfileState {
  port: number;
  browserName: string;
  emails: string[];
  unlockedEmails: string[];
  nativeAllowed: boolean;
}

export interface BrowserPortScan {
  port: number;
  running: boolean;
  browserName: string;
  profiles: BrowserProfileState[];
  error?: string;
}

export type BrowserProblem =
  | { kind: "missing-native"; port: number; matchingEmails: string[] }
  | { kind: "error"; port: number; detail: string };

export type ProgressStep = "stopping" | "starting" | "attaching" | "sync-extensions" | "unlocking";

export type BitwardenInstallKind =
  "flatpak" | "native" | "snap" | "appimage" | "macos-app" | "custom";

export interface BitwardenInstall {
  kind: BitwardenInstallKind;
  command: string[];
  dataJsonPath: string;
  label: string;
}

export type CdpErrorCode =
  | "send_failed"
  | "app_exited"
  | "read_error"
  | "rpc_failed"
  | "timeout"
  | "missing_object_id"
  | "script_failed"
  | "ws_closed"
  | "ws_error"
  | "ws_refused";

export class CdpError extends Error {
  readonly code: CdpErrorCode;

  constructor(code: CdpErrorCode, message: string) {
    super(message);
    this.name = "CdpError";
    this.code = code;
  }
}

export type UnlockErrorCode =
  | "app_not_found"
  | "stop_timeout"
  | "launch_failed"
  | "not_connected"
  | "attach_timeout"
  | "unexpected_result";

export class UnlockError extends Error {
  readonly code: UnlockErrorCode;

  constructor(code: UnlockErrorCode, message: string) {
    super(message);
    this.name = "UnlockError";
    this.code = code;
  }
}
