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

/**
 * Extracts Chromium/Edge/Chrome `--remote-debugging-port` values from a Linux
 * `/proc/<pid>/cmdline` payload (which may be NUL-delimited or space-joined).
 * Ignores Bitwarden's own processes.
 */
export function extractDebugPortsFromCmdline(rawCmdline: string): CmdlineDebugInfo {
  const tokens = rawCmdline.split(/[\0\s]+/).filter((t) => t.length > 0);
  if (tokens.length === 0) {
    return { ports: [], userDataDir: null, dynamicPort: false };
  }

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i] ?? "";
    if (tok.toLowerCase().includes("bitwarden")) {
      return { ports: [], userDataDir: null, dynamicPort: false };
    }
  }

  const ports: number[] = [];
  const seen = new Set<number>();
  let userDataDir: string | null = null;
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
    } else if (tok.startsWith("--user-data-dir=")) {
      const dir = tok.slice("--user-data-dir=".length).trim();
      if (dir.length > 0) userDataDir = dir;
    } else if (tok === "--user-data-dir" && i + 1 < tokens.length) {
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

export function resolveTargetPorts(
  configuredPorts: number[] | undefined,
  discoveredPorts: number[],
): { ports: number[]; autoDetected: boolean } {
  if (configuredPorts !== undefined && configuredPorts.length > 0) {
    return { ports: configuredPorts.slice(), autoDetected: false };
  }
  return { ports: discoveredPorts.slice(), autoDetected: true };
}
