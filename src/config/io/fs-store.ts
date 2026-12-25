import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type DiscoveredAccount, parseBitwardenAccountsJson } from "../core/bitwarden-data.ts";
import {
  type TomlCommentSet,
  type UnlockConfig,
  parseConfigToml,
  serializeConfigToml,
} from "../core/toml.ts";

export function defaultConfigPath(): string {
  return join(homedir(), ".config", "bitwarden-unlock-both", "config.toml");
}

export function formatDisplayPath(path: string): string {
  const home = homedir();
  if (path === home) return "~";
  if (path.startsWith(`${home}/`)) {
    return `~${path.slice(home.length)}`;
  }
  return path;
}

export function defaultBitwardenDataPath(): string {
  return join(homedir(), ".var", "app", "com.bitwarden.desktop", "config", "Bitwarden", "data.json");
}

export function loadConfigFile(path: string): UnlockConfig {
  if (!existsSync(path)) {
    return {
      primary: undefined,
      alsoOpen: undefined,
      browserExtensions: undefined,
      browserPorts: undefined,
    };
  }
  const raw = readFileSync(path, "utf8");
  return parseConfigToml(raw);
}

export function saveConfigFile(
  path: string,
  config: UnlockConfig,
  comments: TomlCommentSet,
): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const content = serializeConfigToml(config, comments);
  const tmpPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
  chmodSync(tmpPath, 0o600);
  renameSync(tmpPath, path);
}

export function readDiscoveredBitwardenAccounts(dataPath?: string): DiscoveredAccount[] {
  const target = dataPath ?? defaultBitwardenDataPath();
  if (!existsSync(target)) {
    return [];
  }
  try {
    const raw = readFileSync(target, "utf8");
    return parseBitwardenAccountsJson(raw);
  } catch {
    return [];
  }
}
