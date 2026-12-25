export interface UnlockConfig {
  primary?: string;
  alsoOpen?: string[];
  browserExtensions?: boolean;
  browserPorts?: number[];
}

export type ConfigErrorCode =
  | "syntax"
  | "unknown_key"
  | "invalid_value"
  | "invalid_list_value"
  | "invalid_port";

export class ConfigParseError extends Error {
  readonly code: ConfigErrorCode;
  readonly detail: string;
  readonly lineNumber: number;

  constructor(code: ConfigErrorCode, detail: string, lineNumber: number) {
    super(`${code}:${detail}:${lineNumber}`);
    this.name = "ConfigParseError";
    this.code = code;
    this.detail = detail;
    this.lineNumber = lineNumber;
  }
}

export interface TomlCommentSet {
  header: string;
  primary: string;
  alsoOpen1: string;
  alsoOpen2: string;
  browserExtensions: string;
  browserPorts: string;
}

function stripInlineComment(line: string): string {
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (inQuotes) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === "#") {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

function parseQuotedString(raw: string, lineNumber: number): string {
  const s = raw.trim();
  if (s.length < 2 || s.charAt(0) !== '"' || s.charAt(s.length - 1) !== '"') {
    throw new ConfigParseError("syntax", s, lineNumber);
  }
  let out = "";
  let i = 1;
  const end = s.length - 1;
  while (i < end) {
    const ch = s.charAt(i);
    if (ch === "\\") {
      i++;
      if (i >= end) {
        throw new ConfigParseError("syntax", s, lineNumber);
      }
      const esc = s.charAt(i);
      if (esc === '"') out += '"';
      else if (esc === "\\") out += "\\";
      else if (esc === "n") out += "\n";
      else if (esc === "t") out += "\t";
      else if (esc === "r") out += "\r";
      else throw new ConfigParseError("syntax", s, lineNumber);
    } else if (ch === '"') {
      throw new ConfigParseError("syntax", s, lineNumber);
    } else {
      out += ch;
    }
    i++;
  }
  return out;
}

function splitArrayItems(inner: string, lineNumber: number): string[] {
  const items: string[] = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner.charAt(i);
    if (inQuotes) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
        current += ch;
      } else if (ch === ",") {
        items.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
  }
  if (inQuotes) {
    throw new ConfigParseError("syntax", inner, lineNumber);
  }
  const tail = current.trim();
  if (tail.length > 0) {
    items.push(tail);
  }
  return items;
}

function parseArrayRaw(raw: string, lineNumber: number): string[] {
  const s = raw.trim();
  if (s.length < 2 || s.charAt(0) !== "[" || s.charAt(s.length - 1) !== "]") {
    throw new ConfigParseError("syntax", s, lineNumber);
  }
  const inner = s.slice(1, s.length - 1).trim();
  if (inner.length === 0) {
    return [];
  }
  const items = splitArrayItems(inner, lineNumber);
  for (let i = 0; i < items.length; i++) {
    if (items[i] === "") {
      throw new ConfigParseError("syntax", s, lineNumber);
    }
  }
  return items;
}

function parseStrictInt(raw: string): number | null {
  const s = raw.trim();
  if (s.length === 0) return null;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 48 || code > 57) return null;
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n)) return null;
  return n;
}

function countUnquotedBrackets(s: string): number {
  let balance = 0;
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (inQuotes) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inQuotes = false;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === "[") balance++;
      else if (ch === "]") balance--;
    }
  }
  return balance;
}

export function parseConfigToml(content: string): UnlockConfig {
  let primary: string | undefined;
  let alsoOpen: string[] | undefined;
  let browserExtensions: boolean | undefined;
  let browserPorts: number[] | undefined;
  const seenKeys = new Set<string>();
  const lines = content.split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    const startLine = i + 1;
    const stripped = stripInlineComment(lines[i] ?? "").trim();
    i++;
    if (stripped.length === 0) {
      continue;
    }

    const eqIdx = stripped.indexOf("=");
    if (eqIdx <= 0) {
      throw new ConfigParseError("syntax", stripped, startLine);
    }
    const key = stripped.slice(0, eqIdx).trim();
    let valueStr = stripped.slice(eqIdx + 1).trim();

    if (valueStr.startsWith("[")) {
      let balance = countUnquotedBrackets(valueStr);
      while (balance > 0 && i < lines.length) {
        const nextStripped = stripInlineComment(lines[i] ?? "").trim();
        i++;
        if (nextStripped.length > 0) {
          valueStr += " " + nextStripped;
          balance = countUnquotedBrackets(valueStr);
        }
      }
      if (balance !== 0) {
        throw new ConfigParseError("syntax", valueStr, startLine);
      }
    }

    if (seenKeys.has(key)) {
      throw new ConfigParseError("syntax", key, startLine);
    }
    seenKeys.add(key);

    if (key === "primary") {
      if (!valueStr.startsWith('"')) {
        throw new ConfigParseError("invalid_value", key, startLine);
      }
      primary = parseQuotedString(valueStr, startLine);
    } else if (key === "also_open") {
      if (!valueStr.startsWith("[")) {
        throw new ConfigParseError("invalid_value", key, startLine);
      }
      const rawItems = parseArrayRaw(valueStr, startLine);
      const emails: string[] = [];
      for (let j = 0; j < rawItems.length; j++) {
        const item = rawItems[j] ?? "";
        if (!item.startsWith('"')) {
          throw new ConfigParseError("invalid_list_value", key, startLine);
        }
        emails.push(parseQuotedString(item, startLine));
      }
      alsoOpen = emails;
    } else if (key === "browser_extensions") {
      if (valueStr === "true") {
        browserExtensions = true;
      } else if (valueStr === "false") {
        browserExtensions = false;
      } else {
        throw new ConfigParseError("invalid_value", key, startLine);
      }
    } else if (key === "browser_ports") {
      if (!valueStr.startsWith("[")) {
        throw new ConfigParseError("invalid_value", key, startLine);
      }
      const rawItems = parseArrayRaw(valueStr, startLine);
      const ports: number[] = [];
      for (let j = 0; j < rawItems.length; j++) {
        const item = rawItems[j] ?? "";
        const num = parseStrictInt(item);
        if (num === null) {
          throw new ConfigParseError("invalid_list_value", key, startLine);
        }
        if (num < 1 || num > 65535) {
          throw new ConfigParseError("invalid_port", item, startLine);
        }
        ports.push(num);
      }
      browserPorts = ports;
    } else {
      throw new ConfigParseError("unknown_key", key, startLine);
    }
  }

  const result: UnlockConfig = {
    primary,
    alsoOpen,
    browserExtensions,
    browserPorts,
  };
  return result;
}

function escapeTomlString(value: string): string {
  let out = '"';
  for (let i = 0; i < value.length; i++) {
    const ch = value.charAt(i);
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else out += ch;
  }
  return out + '"';
}

export function serializeConfigToml(config: UnlockConfig, comments: TomlCommentSet): string {
  const lines: string[] = [];
  lines.push(comments.header);
  lines.push("");

  if (config.primary !== undefined && config.primary.trim().length > 0) {
    lines.push(comments.primary);
    lines.push(`primary = ${escapeTomlString(config.primary.trim())}`);
    lines.push("");
  }

  if (config.alsoOpen !== undefined) {
    lines.push(comments.alsoOpen1);
    lines.push(comments.alsoOpen2);
    const serialized = config.alsoOpen.map((e) => escapeTomlString(e.trim())).join(", ");
    lines.push(`also_open = [${serialized}]`);
    lines.push("");
  }

  if (config.browserExtensions !== undefined) {
    lines.push(comments.browserExtensions);
    lines.push(`browser_extensions = ${config.browserExtensions ? "true" : "false"}`);
    lines.push("");
  }

  if (config.browserPorts !== undefined) {
    lines.push(comments.browserPorts);
    const serializedPorts = config.browserPorts.map((p) => String(p)).join(", ");
    lines.push(`browser_ports = [${serializedPorts}]`);
    lines.push("");
  }

  return lines.join("\n");
}

export function parsePortsInput(raw: string): { ok: true; ports: number[] } | { ok: false; badToken: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, ports: [] };
  }
  const tokens = trimmed.split(/[\s,;]+/);
  const ports: number[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < tokens.length; i++) {
    const tok = (tokens[i] ?? "").trim();
    if (tok.length === 0) continue;
    const n = parseStrictInt(tok);
    if (n === null || n < 1 || n > 65535) {
      return { ok: false, badToken: tok };
    }
    if (!seen.has(n)) {
      seen.add(n);
      ports.push(n);
    }
  }
  return { ok: true, ports };
}
