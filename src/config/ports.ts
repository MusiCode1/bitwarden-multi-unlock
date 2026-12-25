import type { DiscoveredAccount, TomlCommentSet, UnlockConfig } from "../contract/index.ts";

export interface ConfigFsPort {
  readonly platform: string;
  readonly homeDir: string;
  readonly xdgConfigHome: string | undefined;
  readonly pid: number;
  exists(path: string): boolean;
  readUtf8(path: string): string;
  mkdirPrivate(dirPath: string): void;
  writePrivateAtomic(targetPath: string, tmpPath: string, content: string): void;
  dirname(path: string): string;
}

export interface ConfigStore {
  defaultConfigPath(): string;
  formatDisplayPath(path: string): string;
  loadConfig(path: string): UnlockConfig;
  saveConfig(path: string, config: UnlockConfig, comments: TomlCommentSet): void;
  readDiscoveredAccounts(preferredDataPath?: string): DiscoveredAccount[];
}
