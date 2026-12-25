import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import type { DiscoveredAccount, TomlCommentSet, UnlockConfig } from "../../contract/index.ts";
import { parseBitwardenAccountsJson } from "../core/bitwarden-data.ts";
import {
  candidateBitwardenDataPaths,
  defaultConfigPathFor,
  formatDisplayPathWithHome,
} from "../core/paths.ts";
import { emptyUnlockConfig, parseConfigToml, serializeConfigToml } from "../core/toml.ts";
import type { ConfigFsPort, ConfigStore } from "../ports.ts";

export function createNodeConfigFsPort(): ConfigFsPort {
  return {
    platform: process.platform,
    homeDir: homedir(),
    xdgConfigHome: process.env["XDG_CONFIG_HOME"],
    pid: process.pid,
    exists: (path: string): boolean => existsSync(path),
    readUtf8: (path: string): string => readFileSync(path, "utf8"),
    mkdirPrivate: (dirPath: string): void => {
      mkdirSync(dirPath, { recursive: true, mode: 0o700 });
    },
    writePrivateAtomic: (targetPath: string, tmpPath: string, content: string): void => {
      writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
      chmodSync(tmpPath, 0o600);
      renameSync(tmpPath, targetPath);
    },
    dirname: (path: string): string => dirname(path),
  };
}

export function createConfigStore(fs: ConfigFsPort): ConfigStore {
  return {
    defaultConfigPath(): string {
      return defaultConfigPathFor(fs.platform, fs.homeDir, fs.xdgConfigHome);
    },

    formatDisplayPath(path: string): string {
      return formatDisplayPathWithHome(path, fs.homeDir);
    },

    loadConfig(path: string): UnlockConfig {
      if (!fs.exists(path)) {
        return emptyUnlockConfig();
      }
      return parseConfigToml(fs.readUtf8(path));
    },

    saveConfig(path: string, config: UnlockConfig, comments: TomlCommentSet): void {
      fs.mkdirPrivate(fs.dirname(path));
      const content = serializeConfigToml(config, comments);
      const tmpPath = `${path}.tmp.${fs.pid}`;
      fs.writePrivateAtomic(path, tmpPath, content);
    },

    readDiscoveredAccounts(preferredDataPath?: string): DiscoveredAccount[] {
      const candidates: string[] = [];
      if (preferredDataPath !== undefined && preferredDataPath.length > 0) {
        candidates.push(preferredDataPath);
      }
      const defaults = candidateBitwardenDataPaths(fs.platform, fs.homeDir, fs.xdgConfigHome);
      for (let i = 0; i < defaults.length; i++) {
        const p = defaults[i];
        if (p !== undefined && !candidates.includes(p)) {
          candidates.push(p);
        }
      }

      for (let i = 0; i < candidates.length; i++) {
        const target = candidates[i];
        if (!target || !fs.exists(target)) continue;
        try {
          const accounts = parseBitwardenAccountsJson(fs.readUtf8(target));
          if (accounts.length > 0) {
            return accounts;
          }
        } catch {
          // Try next Bitwarden installation source
        }
      }
      return [];
    },
  };
}
