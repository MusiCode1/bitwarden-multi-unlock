export interface CmdlineDebugInfo {
  ports: number[];
  userDataDir: string | null;
  dynamicPort: boolean;
}

function parseValidPort(raw: string): number | null {
  const s = raw.trim();
  if (s.length === 0) return null;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return null;
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 1 || n > 65535) return null;
  return n;
}

function extractUserDataDirFromSpaceJoined(raw: string): string | null {
  const marker = "--user-data-dir=";
  const idx = raw.indexOf(marker);
  if (idx < 0) return null;
  const rest = raw.slice(idx + marker.length);
  const nextFlag = rest.indexOf(" --");
  const candidate = (nextFlag >= 0 ? rest.slice(0, nextFlag) : rest).replace(/\0.*$/, "").trim();
  return candidate.length > 0 ? candidate : null;
}

/**
 * Extracts Chromium/Edge/Chrome/Brave `--remote-debugging-port` values from
 * either Linux `/proc/<pid>/cmdline` (NUL-delimited or space-joined) or
 * macOS `ps -axo command=` lines. Preserves paths containing spaces (such as
 * `~/Library/Application Support/...`) and ignores Bitwarden's own processes.
 */
export function extractDebugPortsFromCmdline(rawCmdline: string): CmdlineDebugInfo {
  const nulParts = rawCmdline.split("\0").filter((t) => t.length > 0);
  if (nulParts.length === 0) {
    return { ports: [], userDataDir: null, dynamicPort: false };
  }

  let userDataDir: string | null = null;
  const tokens: string[] = [];

  for (let i = 0; i < nulParts.length; i++) {
    const part = nulParts[i] ?? "";
    // Preserve exact NUL-separated `--user-data-dir=...` when no subsequent `--flag` is embedded.
    if (part.startsWith("--user-data-dir=") && !part.includes(" --")) {
      const dir = part.slice("--user-data-dir=".length).trim();
      if (dir.length > 0) userDataDir = dir;
      tokens.push(part);
      continue;
    }
    const sub = part.split(/\s+/).filter((t) => t.length > 0);
    for (let j = 0; j < sub.length; j++) {
      const s = sub[j];
      if (s !== undefined) tokens.push(s);
    }
  }

  if (tokens.length === 0) {
    return { ports: [], userDataDir: null, dynamicPort: false };
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i] ?? "";
    if (tok.toLowerCase().includes("bitwarden")) {
      return { ports: [], userDataDir: null, dynamicPort: false };
    }
  }

  if (userDataDir === null) {
    userDataDir = extractUserDataDirFromSpaceJoined(rawCmdline);
  }

  const ports: number[] = [];
  const seen = new Set<number>();
  let dynamicPort = false;

  const addPort = (rawVal: string): void => {
    const trimmed = rawVal.trim();
    if (trimmed === "0") {
      dynamicPort = true;
      return;
    }
    const p = parseValidPort(trimmed);
    if (p !== null && !seen.has(p)) {
      seen.add(p);
      ports.push(p);
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i] ?? "";
    if (tok.startsWith("--remote-debugging-port=")) {
      addPort(tok.slice("--remote-debugging-port=".length));
    } else if (tok === "--remote-debugging-port" && i + 1 < tokens.length) {
      addPort(tokens[i + 1] ?? "");
      i += 1;
    } else if (tok === "--user-data-dir" && i + 1 < tokens.length && userDataDir === null) {
      const dir = (tokens[i + 1] ?? "").trim();
      if (dir.length > 0) userDataDir = dir;
      i += 1;
    }
  }

  return { ports, userDataDir, dynamicPort };
}

export function parseDevToolsActivePort(content: string): number | null {
  const firstLine = (content.split(/\r?\n/)[0] ?? "").trim();
  return parseValidPort(firstLine);
}

export function parsePsUidCommandLines(psStdout: string, myUid: number): string[] {
  const lines = psStdout.split(/\r?\n/);
  const commands: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (line.length === 0) continue;
    const match = /^(\d+)\s+(.+)$/.exec(line);
    if (!match) continue;
    const uid = Number(match[1]);
    const cmd = match[2] ?? "";
    if (myUid >= 0 && uid !== myUid) continue;
    if (cmd.includes("remote-debugging-port")) {
      commands.push(cmd);
    }
  }
  return commands;
}

export function defaultBrowserProfileDirs(platform: string, home: string): string[] {
  const cleanHome = home.endsWith("/") && home.length > 1 ? home.slice(0, -1) : home;
  if (platform === "darwin") {
    return [
      `${cleanHome}/Library/Application Support/Google/Chrome`,
      `${cleanHome}/Library/Application Support/Microsoft Edge`,
      `${cleanHome}/Library/Application Support/BraveSoftware/Brave-Browser`,
      `${cleanHome}/Library/Application Support/Chromium`,
      `${cleanHome}/Library/Application Support/Vivaldi`,
      `${cleanHome}/Library/Application Support/Arc/User Data`,
    ];
  }
  return [
    `${cleanHome}/.config/google-chrome`,
    `${cleanHome}/.config/microsoft-edge`,
    `${cleanHome}/.config/BraveSoftware/Brave-Browser`,
    `${cleanHome}/.config/chromium`,
    `${cleanHome}/.config/vivaldi`,
  ];
}

export function resolveTargetPorts(
  configuredPorts: number[] | undefined,
  discoveredPorts: number[],
): { ports: number[]; autoDetected: boolean } {
  if (configuredPorts !== undefined && configuredPorts.length > 0) {
    return { ports: configuredPorts.slice(), autoDetected: false };
  }
  return { ports: discoveredPorts.slice(), autoDetected: true };
}
