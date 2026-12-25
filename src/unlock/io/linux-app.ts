/// <reference path="../../ffi.d.ts" />
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type BitwardenInstall, UnlockError } from "../../contract/index.ts";
import {
  BITWARDEN_FLATPAK_APP,
  findBitwardenPidsFromProcessList,
  type InstallCandidate,
  isAppImageFilename,
  type ProcessEntry,
  packArgvNul,
  selectBitwardenInstall,
} from "../core/app-source.ts";
import type { DesktopAppPort, UnlockClockPort } from "../ports.ts";

function isDigitsOnly(name: string): boolean {
  if (name.length === 0) return false;
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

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

function isFlatpakAppInstalled(home: string): boolean {
  if (
    existsSync(`/var/lib/flatpak/app/${BITWARDEN_FLATPAK_APP}`) ||
    existsSync(join(home, ".local", "share", "flatpak", "app", BITWARDEN_FLATPAK_APP))
  ) {
    return true;
  }
  try {
    const res = spawnSync("flatpak", ["info", BITWARDEN_FLATPAK_APP], {
      stdio: ["ignore", "ignore", "ignore"],
    });
    return res.status === 0;
  } catch {
    return false;
  }
}

function findNativeLinuxBinary(): string | null {
  const fixed = [
    "/opt/Bitwarden/bitwarden",
    "/usr/bin/bitwarden",
    "/usr/bin/bitwarden-desktop",
    "/usr/lib/bitwarden/bitwarden",
    "/usr/share/bitwarden/bitwarden",
  ];
  for (let i = 0; i < fixed.length; i++) {
    const p = fixed[i];
    if (p && isExecutableFile(p)) {
      return p;
    }
  }
  const envPath = process.env["PATH"] ?? "";
  const dirs = envPath.split(":");
  const names = ["bitwarden", "bitwarden-desktop"];
  for (let i = 0; i < dirs.length; i++) {
    const dir = dirs[i];
    if (!dir || dir.startsWith("/snap/")) continue;
    for (let j = 0; j < names.length; j++) {
      const name = names[j];
      if (!name) continue;
      const full = join(dir, name);
      if (isExecutableFile(full)) {
        return full;
      }
    }
  }
  return null;
}

function findAppImageBinary(home: string): string | null {
  const dirs = [join(home, "Applications"), join(home, ".local", "bin")];
  for (let i = 0; i < dirs.length; i++) {
    const dir = dirs[i];
    if (!dir || !existsSync(dir)) continue;
    try {
      const entries = readdirSync(dir)
        .filter((n) => isAppImageFilename(n))
        .sort()
        .reverse();
      for (let j = 0; j < entries.length; j++) {
        const name = entries[j];
        if (!name) continue;
        const full = join(dir, name);
        if (isExecutableFile(full)) {
          return full;
        }
      }
    } catch {
      // ignore unreadable directory
    }
  }
  return null;
}

function discoverLinuxCandidates(): InstallCandidate[] {
  const home = homedir();
  const xdg = (process.env["XDG_CONFIG_HOME"] ?? "").trim();
  const nativeDataPath = join(
    xdg.length > 0 ? xdg : join(home, ".config"),
    "Bitwarden",
    "data.json",
  );
  const flatpakDataPath = join(
    home,
    ".var",
    "app",
    BITWARDEN_FLATPAK_APP,
    "config",
    "Bitwarden",
    "data.json",
  );
  const snapDataPath = join(
    home,
    "snap",
    "bitwarden",
    "current",
    ".config",
    "Bitwarden",
    "data.json",
  );

  const candidates: InstallCandidate[] = [];

  if (isFlatpakAppInstalled(home)) {
    const st = statDataJson(flatpakDataPath);
    candidates.push({
      kind: "flatpak",
      command: ["flatpak", "run", BITWARDEN_FLATPAK_APP],
      dataJsonPath: flatpakDataPath,
      label: "Flatpak",
      dataJsonExists: st.exists,
      dataJsonMtimeMs: st.mtimeMs,
    });
  }

  const nativeBin = findNativeLinuxBinary();
  if (nativeBin !== null) {
    const st = statDataJson(nativeDataPath);
    candidates.push({
      kind: "native",
      command: [nativeBin],
      dataJsonPath: nativeDataPath,
      label: nativeBin,
      dataJsonExists: st.exists,
      dataJsonMtimeMs: st.mtimeMs,
    });
  }

  if (isExecutableFile("/snap/bin/bitwarden")) {
    const st = statDataJson(snapDataPath);
    candidates.push({
      kind: "snap",
      command: ["/snap/bin/bitwarden"],
      dataJsonPath: snapDataPath,
      label: "Snap",
      dataJsonExists: st.exists,
      dataJsonMtimeMs: st.mtimeMs,
    });
  }

  const appImage = findAppImageBinary(home);
  if (appImage !== null) {
    const st = statDataJson(nativeDataPath);
    candidates.push({
      kind: "appimage",
      command: [appImage],
      dataJsonPath: nativeDataPath,
      label: appImage,
      dataJsonExists: st.exists,
      dataJsonMtimeMs: st.mtimeMs,
    });
  }

  return candidates;
}

function isFlatpakRunning(): boolean {
  try {
    const res = spawnSync("flatpak", ["ps", "--columns=application"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const out = typeof res.stdout === "string" ? res.stdout : "";
    const tokens = out.split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i] === BITWARDEN_FLATPAK_APP) {
        return true;
      }
    }
  } catch {
    // flatpak not installed
  }
  return false;
}

function scanProcProcesses(): ProcessEntry[] {
  let entries: string[];
  try {
    entries = readdirSync("/proc");
  } catch {
    return [];
  }
  const out: ProcessEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    const name = entries[i] ?? "";
    if (!isDigitsOnly(name)) continue;
    const pid = Number(name);
    const procDir = `/proc/${name}`;
    try {
      const uid = statSync(procDir).uid;
      const command = readFileSync(`${procDir}/cmdline`, "utf8");
      if (command.length > 0) {
        out.push({ pid, uid, command });
      }
    } catch {
      // Process exited or inaccessible
    }
  }
  return out;
}

function findRunningLinuxBitwardenPids(): number[] {
  const myUid = typeof process.getuid === "function" ? process.getuid() : -1;
  return findBitwardenPidsFromProcessList(scanProcProcesses(), process.pid, myUid);
}

export function createLinuxDesktopApp(clock: UnlockClockPort): DesktopAppPort {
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
        discoverLinuxCandidates(),
        "linux",
        homedir(),
        process.env["XDG_CONFIG_HOME"],
      );
    },

    isRunning(install: BitwardenInstall | null): boolean {
      if (install === null || install.kind === "flatpak") {
        if (isFlatpakRunning()) return true;
      }
      return findRunningLinuxBitwardenPids().length > 0;
    },

    async stop(install: BitwardenInstall | null, onTick?: () => void): Promise<void> {
      const flatpakActive = (install === null || install.kind === "flatpak") && isFlatpakRunning();
      const pids = findRunningLinuxBitwardenPids();
      if (!flatpakActive && pids.length === 0) {
        return;
      }

      if (flatpakActive) {
        spawnSync("flatpak", ["kill", BITWARDEN_FLATPAK_APP], {
          stdio: ["ignore", "ignore", "ignore"],
        });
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

      const deadline = clock.now() + 10000;
      while (
        ((install === null || install.kind === "flatpak") && isFlatpakRunning()) ||
        findRunningLinuxBitwardenPids().length > 0
      ) {
        if (onTick !== undefined) {
          onTick();
        }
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
