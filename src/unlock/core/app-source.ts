import type { BitwardenInstall, BitwardenInstallKind } from "../../contract/index.ts";

export const BITWARDEN_FLATPAK_APP = "com.bitwarden.desktop";

export interface ProcessEntry {
  pid: number;
  uid: number;
  command: string;
}

export interface InstallCandidate {
  kind: BitwardenInstallKind;
  command: string[];
  dataJsonPath: string;
  label: string;
  dataJsonExists: boolean;
  dataJsonMtimeMs: number;
}

function kindPriority(kind: BitwardenInstallKind): number {
  if (kind === "custom") return 0;
  if (kind === "macos-app") return 1;
  if (kind === "native") return 2;
  if (kind === "flatpak") return 3;
  if (kind === "snap") return 4;
  return 5;
}

function trimTrailingSlash(p: string): string {
  let end = p.length;
  while (end > 1 && p.charAt(end - 1) === "/") {
    end -= 1;
  }
  return p.slice(0, end);
}

function defaultDataJsonForCustom(
  platform: string,
  home: string,
  xdgConfigHome: string | undefined,
): string {
  const cleanHome = trimTrailingSlash(home);
  if (platform === "darwin") {
    return `${cleanHome}/Library/Application Support/Bitwarden/data.json`;
  }
  const xdg = (xdgConfigHome ?? "").trim();
  const root = xdg.length > 0 ? trimTrailingSlash(xdg) : `${cleanHome}/.config`;
  return `${root}/Bitwarden/data.json`;
}

/**
 * Resolves which Bitwarden Desktop installation to launch:
 * 1. Explicit `--app` / `BITWARDEN_APP_PATH` / `config.app_path` override.
 * 2. Among detected sources, prefers one with an existing `data.json`
 *    (most recently modified first) so machines with multiple installs open
 *    the user's active profile.
 * 3. Falls back to platform priority order (native/macos-app > flatpak > snap > appimage).
 */
export function selectBitwardenInstall(
  explicitPath: string | undefined,
  candidates: InstallCandidate[],
  platform: string,
  home: string,
  xdgConfigHome: string | undefined,
): BitwardenInstall | null {
  const explicit = (explicitPath ?? "").trim();
  if (explicit.length > 0) {
    if (explicit === "flatpak" || explicit === BITWARDEN_FLATPAK_APP) {
      const cleanHome = trimTrailingSlash(home);
      return {
        kind: "flatpak",
        command: ["flatpak", "run", BITWARDEN_FLATPAK_APP],
        dataJsonPath: `${cleanHome}/.var/app/${BITWARDEN_FLATPAK_APP}/config/Bitwarden/data.json`,
        label: "Flatpak",
      };
    }
    const cleanExplicit = trimTrailingSlash(explicit);
    const executable =
      platform === "darwin" && cleanExplicit.toLowerCase().endsWith(".app")
        ? `${cleanExplicit}/Contents/MacOS/Bitwarden`
        : cleanExplicit;
    return {
      kind: "custom",
      command: [executable],
      dataJsonPath: defaultDataJsonForCustom(platform, home, xdgConfigHome),
      label: executable,
    };
  }

  if (candidates.length === 0) {
    return null;
  }

  const sorted = candidates.slice().sort((a, b) => {
    if (a.dataJsonExists !== b.dataJsonExists) {
      return a.dataJsonExists ? -1 : 1;
    }
    if (a.dataJsonExists && b.dataJsonExists && a.dataJsonMtimeMs !== b.dataJsonMtimeMs) {
      return b.dataJsonMtimeMs - a.dataJsonMtimeMs;
    }
    return kindPriority(a.kind) - kindPriority(b.kind);
  });

  const best = sorted[0];
  if (!best) return null;
  return {
    kind: best.kind,
    command: best.command.slice(),
    dataJsonPath: best.dataJsonPath,
    label: best.label,
  };
}

export function buildLaunchArgv(install: BitwardenInstall, extraArgs: string[]): string[] {
  const argv: string[] = [];
  for (let i = 0; i < install.command.length; i++) {
    const part = install.command[i];
    if (part !== undefined) argv.push(part);
  }
  argv.push("--remote-debugging-pipe");
  for (let i = 0; i < extraArgs.length; i++) {
    const arg = extraArgs[i];
    if (arg !== undefined) argv.push(arg);
  }
  return argv;
}

export function packArgvNul(argv: string[]): string {
  return argv.join("\0");
}

function extractExecutableToken(rawCommand: string): string {
  const trimmed = rawCommand.trim();
  if (trimmed.length === 0) return "";
  if (trimmed.includes("\0")) {
    return (trimmed.split("\0")[0] ?? "").trim();
  }
  // macOS `ps -axo command=` uses spaces; match up to the first flag (` --` or ` -`).
  const flagIdx = trimmed.search(/\s+-/);
  const head = flagIdx >= 0 ? trimmed.slice(0, flagIdx).trim() : trimmed;
  return head;
}

/**
 * Identifies Bitwarden Desktop processes strictly from their executable path,
 * avoiding false positives on browsers, bitwarden-cli (`bw`), or our own binary.
 */
export function isBitwardenDesktopCommand(rawCommand: string): boolean {
  const lowerFull = rawCommand.toLowerCase();
  if (
    lowerFull.includes("bitwarden-unlock-both") ||
    lowerFull.includes("bitwarden-unlock-holder") ||
    lowerFull.includes("bitwarden-multi-unlock")
  ) {
    return false;
  }

  const exe = extractExecutableToken(rawCommand).toLowerCase();
  if (exe.length === 0) return false;

  if (exe.includes("/bitwarden.app/contents/macos/bitwarden")) return true;
  if (exe.includes("/opt/bitwarden/bitwarden")) return true;
  if (exe.includes("/app/bitwarden/bitwarden")) return true;
  if (exe.includes("/usr/lib/bitwarden/bitwarden")) return true;
  if (exe.includes("/usr/share/bitwarden/bitwarden")) return true;
  if (exe.includes("/snap/bitwarden/")) return true;
  if (exe.includes("/tmp/.mount_bitwar")) return true;
  if (
    exe === "bitwarden" ||
    exe === "bitwarden-desktop" ||
    exe.endsWith("/bitwarden") ||
    exe.endsWith("/bitwarden-desktop") ||
    exe.endsWith("/bitwarden-app")
  ) {
    return true;
  }
  const baseName = exe.slice(exe.lastIndexOf("/") + 1);
  if (baseName.startsWith("bitwarden") && baseName.endsWith(".appimage")) {
    return true;
  }
  return false;
}

export function parsePsPidUidCommandLines(psStdout: string): ProcessEntry[] {
  const lines = psStdout.split(/\r?\n/);
  const entries: ProcessEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (line.length === 0) continue;
    const match = /^(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    const uid = Number(match[2]);
    const command = match[3] ?? "";
    if (Number.isSafeInteger(pid) && Number.isSafeInteger(uid)) {
      entries.push({ pid, uid, command });
    }
  }
  return entries;
}

export function findBitwardenPidsFromProcessList(
  processes: ProcessEntry[],
  myPid: number,
  myUid: number,
): number[] {
  const pids: number[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < processes.length; i++) {
    const proc = processes[i];
    if (!proc) continue;
    if (proc.pid <= 0 || proc.pid === myPid) continue;
    if (myUid >= 0 && proc.uid !== myUid) continue;
    if (!isBitwardenDesktopCommand(proc.command)) continue;
    if (!seen.has(proc.pid)) {
      seen.add(proc.pid);
      pids.push(proc.pid);
    }
  }
  return pids;
}

export function isAppImageFilename(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("bitwarden") && lower.endsWith(".appimage");
}
