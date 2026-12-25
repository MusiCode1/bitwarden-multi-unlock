import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  extractDebugPortsFromCmdline,
  parseDevToolsActivePort,
} from "../core/port-discovery.ts";

function isDigitsOnly(name: string): boolean {
  if (name.length === 0) return false;
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

/**
 * Discovers local Chromium-based browsers currently listening on a CDP debugging
 * port by scanning `/proc/<pid>/cmdline` for processes owned by the current user.
 */
export function discoverLocalBrowserPorts(): number[] {
  const myUid = typeof process.getuid === "function" ? process.getuid() : -1;
  let entries: string[];
  try {
    entries = readdirSync("/proc");
  } catch {
    return [];
  }

  const found = new Set<number>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? "";
    if (!isDigitsOnly(entry)) continue;
    const procDir = `/proc/${entry}`;
    try {
      if (myUid >= 0 && statSync(procDir).uid !== myUid) {
        continue;
      }
      const raw = readFileSync(`${procDir}/cmdline`, "utf8");
      if (!raw.includes("remote-debugging-port")) {
        continue;
      }
      const info = extractDebugPortsFromCmdline(raw);
      for (let j = 0; j < info.ports.length; j++) {
        const p = info.ports[j];
        if (p !== undefined) found.add(p);
      }
      if (info.dynamicPort && info.userDataDir !== null) {
        const activePortFile = join(info.userDataDir, "DevToolsActivePort");
        if (existsSync(activePortFile)) {
          const dynPort = parseDevToolsActivePort(readFileSync(activePortFile, "utf8"));
          if (dynPort !== null) found.add(dynPort);
        }
      }
    } catch {
      // Process may have exited or denied access between readdir and read
    }
  }

  const sorted = Array.from(found);
  sorted.sort((a, b) => a - b);
  return sorted;
}
