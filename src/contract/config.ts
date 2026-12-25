export interface UnlockConfig {
  primary?: string;
  alsoOpen?: string[];
  browserExtensions?: boolean;
  browserPorts?: number[];
  appPath?: string;
}

export type ConfigErrorCode =
  "syntax" | "unknown_key" | "invalid_value" | "invalid_list_value" | "invalid_port";

export class ConfigParseError extends Error {
  readonly code: ConfigErrorCode;
  readonly detail: string;
  readonly lineNumber: number;

  constructor(code: ConfigErrorCode, detail: string, lineNumber: number) {
    super(`${code}:${detail}:${lineNumber}`);
    this.name = "ConfigParseError";
    this.code = code;
    this.detail = detail;
    this.lineNumber = lineNumber;
  }
}

export interface TomlCommentSet {
  header: string;
  primary: string;
  alsoOpen1: string;
  alsoOpen2: string;
  browserExtensions: string;
  browserPorts: string;
  appPath: string;
}

export interface DiscoveredAccount {
  email: string;
  name: string;
}
