/// <reference path="../../ffi.d.ts" />
import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type BitwardenInstall, UnlockError } from "../../contract/index.ts";
import {
  findBitwardenPidsFromProcessList,
  type InstallCandidate,
  packArgvNul,
  parsePsPidUidCommandLines,
  selectBitwardenInstall,
} from "../core/app-source.ts";
import type { DesktopAppPort, UnlockClockPort } from "../ports.ts";

function isExecutableFile(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function statDataJson(path: string): { exists: boolean; mtimeMs: number } {
  try {
    const st = statSync(path);
    return { exists: st.isFile(), mtimeMs: st.mtimeMs };
  } catch {
    return { exists: false, mtimeMs: 0 };
  }
}

function discoverMacosCandidates(): InstallCandidate[] {
  const home = homedir();
  const dataPath = join(home, "Library", "Application Support", "Bitwarden", "data.json");
  const st = statDataJson(dataPath);
  const paths = [
    "/Applications/Bitwarden.app/Contents/MacOS/Bitwarden",
    join(home, "Applications", "Bitwarden.app", "Contents", "MacOS", "Bitwarden"),
  ];
  const candidates: InstallCandidate[] = [];
  for (let i = 0; i < paths.length; i++) {
    const bin = paths[i];
    if (bin && isExecutableFile(bin)) {
      candidates.push({
        kind: "macos-app",
        command: [bin],
        dataJsonPath: dataPath,
        label: "Bitwarden.app",
        dataJsonExists: st.exists,
        dataJsonMtimeMs: st.mtimeMs,
      });
    }
  }
  return candidates;
}

function findRunningMacosBitwardenPids(): number[] {
  const myUid = typeof process.getuid === "function" ? process.getuid() : -1;
  try {
    const res = spawnSync("ps", ["-axo", "pid=,uid=,command="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const out = typeof res.stdout === "string" ? res.stdout : "";
    const procs = parsePsPidUidCommandLines(out);
    return findBitwardenPidsFromProcessList(procs, process.pid, myUid);
  } catch {
    return [];
  }
}

export function createMacosDesktopApp(clock: UnlockClockPort): DesktopAppPort {
  return {
    resolveInstall(explicitPath?: string): BitwardenInstall | null {
      const envOverride = (process.env["BITWARDEN_APP_PATH"] ?? "").trim();
      const chosenExplicit =
        explicitPath !== undefined && explicitPath.trim().length > 0
          ? explicitPath
          : envOverride.length > 0
            ? envOverride
            : undefined;
      return selectBitwardenInstall(
        chosenExplicit,
        discoverMacosCandidates(),
        "darwin",
        homedir(),
        process.env["XDG_CONFIG_HOME"],
      );
    },

    isRunning(): boolean {
      return findRunningMacosBitwardenPids().length > 0;
    },

    async stop(_install: BitwardenInstall | null, onTick?: () => void): Promise<void> {
      let pids = findRunningMacosBitwardenPids();
      if (pids.length === 0) {
        return;
      }

      spawnSync("osascript", ["-e", 'tell application "Bitwarden" to quit'], {
        stdio: ["ignore", "ignore", "ignore"],
      });

      const graceDeadline = clock.now() + 2500;
      while (clock.now() < graceDeadline) {
        if (onTick !== undefined) onTick();
        pids = findRunningMacosBitwardenPids();
        if (pids.length === 0) return;
        await clock.sleep(150);
      }

      for (let i = 0; i < pids.length; i++) {
        const pid = pids[i];
        if (pid === undefined) continue;
        try {
          process.kill(pid, "SIGTERM");
        } catch {
          // Process already exited
        }
      }

      const deadline = clock.now() + 7500;
      while (findRunningMacosBitwardenPids().length > 0) {
        if (onTick !== undefined) onTick();
        if (clock.now() > deadline) {
          throw new UnlockError("stop_timeout", "Bitwarden did not stop");
        }
        await clock.sleep(150);
      }
    },

    spawn(argv: string[]): number {
      return bwSpawnApp(packArgvNul(argv));
    },

    isChildAlive(): boolean {
      return bwAppAlive() === 1;
    },

    handOver(): number {
      return bwHandOver();
    },
  };
}
