import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  defaultBrowserProfileDirs,
  extractDebugPortsFromCmdline,
  parseDevToolsActivePort,
  parsePsUidCommandLines,
} from "../core/port-discovery.ts";
import type { BrowserDiscoveryPort } from "../ports.ts";

function isDigitsOnly(name: string): boolean {
  if (name.length === 0) return false;
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function collectPortsFromCommands(commands: string[], platform: string, home: string): number[] {
  const found = new Set<number>();
  let sawDefaultDynamicPort = false;

  for (let i = 0; i < commands.length; i++) {
    const raw = commands[i];
    if (!raw?.includes("remote-debugging-port")) continue;
    const info = extractDebugPortsFromCmdline(raw);
    for (let j = 0; j < info.ports.length; j++) {
      const p = info.ports[j];
      if (p !== undefined) found.add(p);
    }
    if (info.dynamicPort) {
      if (info.userDataDir !== null) {
        try {
          const activePortFile = join(info.userDataDir, "DevToolsActivePort");
          if (existsSync(activePortFile)) {
            const dynPort = parseDevToolsActivePort(readFileSync(activePortFile, "utf8"));
            if (dynPort !== null) found.add(dynPort);
          }
        } catch {
          // ignore unreadable profile
        }
      } else {
        sawDefaultDynamicPort = true;
      }
    }
  }

  if (sawDefaultDynamicPort) {
    const dirs = defaultBrowserProfileDirs(platform, home);
    for (let i = 0; i < dirs.length; i++) {
      const dir = dirs[i];
      if (!dir) continue;
      try {
        const activePortFile = join(dir, "DevToolsActivePort");
        if (existsSync(activePortFile)) {
          const dynPort = parseDevToolsActivePort(readFileSync(activePortFile, "utf8"));
          if (dynPort !== null) found.add(dynPort);
        }
      } catch {
        // ignore
      }
    }
  }

  const sorted = Array.from(found);
  sorted.sort((a, b) => a - b);
  return sorted;
}

export function createLinuxBrowserDiscovery(): BrowserDiscoveryPort {
  return {
    discoverPorts(): number[] {
      const myUid = typeof process.getuid === "function" ? process.getuid() : -1;
      let entries: string[];
      try {
        entries = readdirSync("/proc");
      } catch {
        return [];
      }
      const commands: string[] = [];
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i] ?? "";
        if (!isDigitsOnly(entry)) continue;
        const procDir = `/proc/${entry}`;
        try {
          if (myUid >= 0 && statSync(procDir).uid !== myUid) {
            continue;
          }
          const raw = readFileSync(`${procDir}/cmdline`, "utf8");
          if (raw.includes("remote-debugging-port")) {
            commands.push(raw);
          }
        } catch {
          // Process may have exited or denied access between readdir and read
        }
      }
      return collectPortsFromCommands(commands, "linux", homedir());
    },
  };
}

export function createMacosBrowserDiscovery(): BrowserDiscoveryPort {
  return {
    discoverPorts(): number[] {
      const myUid = typeof process.getuid === "function" ? process.getuid() : -1;
      try {
        const res = spawnSync("ps", ["-axo", "uid=,command="], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        });
        const out = typeof res.stdout === "string" ? res.stdout : "";
        const commands = parsePsUidCommandLines(out, myUid);
        return collectPortsFromCommands(commands, "darwin", homedir());
      } catch {
        return [];
      }
    },
  };
}
