import type { DiscoveredAccount } from "../../config/core/bitwarden-data.ts";
import { ConfigParseError, type UnlockConfig } from "../../config/core/toml.ts";
import type { TranslationBundle } from "../../i18n/types.ts";
import {
  type AccountUnlockEntry,
  type AccountUnlockStatus,
  type BrowserPortScan,
  type BrowserProblem,
  collectUnlockedExtensionBrowsers,
  normalizeEmail,
} from "../../unlock/core/evaluation.ts";

export interface CliArgs {
  mode: "normal" | "settings" | "hold";
  configPath?: string;
  lang?: string;
  holdRxFd: number;
  holdTxFd: number;
  appArgs: string[];
}

export interface UiStatusRow {
  icon: string;
  kind: "idle" | "ok" | "warn" | "error";
  title: string;
  detail: string;
}

export interface UiBrowserLine {
  kind: "normal" | "warn" | "muted";
  text: string;
}

export interface UiSettingsPayload {
  discoveredAccounts: Array<{ email: string; name: string }>;
  primary: string;
  alsoOpen: string[];
  browserExtensions: boolean;
  browserPortsText: string;
}

export interface UiStatePatch {
  subtitle?: string;
  busy?: boolean;
  doneMode?: boolean;
  focusPassword?: boolean;
  clearPassword?: boolean;
  bannerText?: string;
  bannerKind?: "ok" | "info" | "warn" | "error";
  countdownText?: string;
  rows?: UiStatusRow[];
  settings?: UiSettingsPayload;
  browsers?: UiBrowserLine[];
  saveFeedback?: string;
  saveFeedbackKind?: "ok" | "error" | "";
  configPath?: string;
}

export function parseCliArgs(argv: string[]): CliArgs {
  const result: CliArgs = {
    mode: "normal",
    holdRxFd: -1,
    holdTxFd: -1,
    appArgs: [],
  };

  // Both Node (`[node, script, ...args]`) and scriptc (`["scriptc", exePath, ...args]`)
  // place user CLI flags starting at index 2.
  let afterDoubleDash = false;
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (afterDoubleDash) {
      result.appArgs.push(arg);
      continue;
    }
    if (arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (arg === "--settings") {
      result.mode = "settings";
      continue;
    }
    if (arg === "--hold") {
      result.mode = "hold";
      const rx = Number(argv[i + 1] ?? "-1");
      const tx = Number(argv[i + 2] ?? "-1");
      result.holdRxFd = Number.isInteger(rx) ? rx : -1;
      result.holdTxFd = Number.isInteger(tx) ? tx : -1;
      i += 2;
      continue;
    }
    if (arg === "--config" && i + 1 < argv.length) {
      result.configPath = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith("--config=")) {
      result.configPath = arg.slice("--config=".length);
      continue;
    }
    if (arg === "--lang" && i + 1 < argv.length) {
      result.lang = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg.startsWith("--lang=")) {
      result.lang = arg.slice("--lang=".length);
      continue;
    }
    result.appArgs.push(arg);
  }
  return result;
}

export function formatConfigError(err: unknown, t: TranslationBundle): string {
  if (err instanceof ConfigParseError) {
    if (err.code === "unknown_key") return t.messages.unknownConfigKey(err.detail);
    if (err.code === "invalid_value") return t.messages.invalidConfigValue(err.detail);
    if (err.code === "invalid_list_value") return t.messages.invalidListValue(err.detail);
    if (err.code === "invalid_port") return t.messages.invalidPortValue(err.detail);
    return t.messages.syntaxErrorAtLine(err.lineNumber);
  }
  return err instanceof Error ? err.message : String(err);
}

export function buildSubtitle(config: UnlockConfig, t: TranslationBundle): string {
  if (!config.primary) {
    return t.messages.subtitleNoConfig;
  }
  const extraCount = config.alsoOpen ? config.alsoOpen.length : 0;
  if (extraCount === 0) {
    return t.messages.subtitlePrimaryOnly(config.primary);
  }
  return t.messages.subtitleWithAlso(config.primary, extraCount);
}

export function buildIdleBanner(
  configError: string,
  appRunning: boolean,
  t: TranslationBundle,
): { text: string; kind: "ok" | "info" | "error" } {
  if (configError.length > 0) {
    return { text: configError, kind: "error" };
  }
  if (appRunning) {
    return { text: t.messages.appAlreadyRunningInfo, kind: "info" };
  }
  return { text: "", kind: "ok" };
}

function formatEmailTitle(email: string, rtl: boolean): string {
  return rtl ? `\u200F\u2066${email}\u2069` : email;
}

export function buildIdleRows(
  config: UnlockConfig,
  scans: BrowserPortScan[],
  t: TranslationBundle,
): UiStatusRow[] {
  const rows: UiStatusRow[] = [];
  const unlockedInExt = collectUnlockedExtensionBrowsers(scans);

  const pushAccountRow = (email: string): void => {
    const browsers = unlockedInExt.get(normalizeEmail(email));
    if (browsers !== undefined) {
      rows.push({
        icon: "✓",
        kind: "ok",
        title: formatEmailTitle(email, t.rtl),
        detail: t.messages.statusOpenInExtension(browsers),
      });
    } else {
      rows.push({
        icon: "•",
        kind: "idle",
        title: formatEmailTitle(email, t.rtl),
        detail: t.messages.statusPending,
      });
    }
  };

  if (config.primary) {
    pushAccountRow(config.primary);
  }
  if (config.alsoOpen) {
    for (let i = 0; i < config.alsoOpen.length; i++) {
      const email = config.alsoOpen[i];
      if (!email) continue;
      pushAccountRow(email);
    }
  }
  if (config.browserExtensions !== false) {
    for (let i = 0; i < scans.length; i++) {
      const scan = scans[i];
      if (!scan || !scan.running) continue;
      if (scan.error !== undefined) {
        rows.push({
          icon: "⚠",
          kind: "warn",
          title: t.messages.browserWarningError(scan.port, scan.error),
          detail: "",
        });
      } else if (scan.profiles.length > 0) {
        rows.push({
          icon: "•",
          kind: "idle",
          title: t.messages.browserRowReady(scan.browserName, scan.port, scan.profiles.length),
          detail: "",
        });
      }
    }
  }
  return rows;
}

function statusDetailText(status: AccountUnlockStatus, t: TranslationBundle): string {
  if (status === "open") return t.messages.statusOpen;
  if (status === "no-item") return t.messages.statusNoItem;
  if (status === "wrong-password") return t.messages.statusWrongPassword;
  return t.messages.statusLoggedOut;
}

export function buildResultRows(
  accounts: AccountUnlockEntry[],
  problems: BrowserProblem[],
  t: TranslationBundle,
): UiStatusRow[] {
  const rows: UiStatusRow[] = [];
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i];
    if (!a) continue;
    const ok = a.status === "open";
    rows.push({
      icon: ok ? "✓" : "✗",
      kind: ok ? "ok" : "error",
      title: formatEmailTitle(a.email, t.rtl),
      detail: statusDetailText(a.status, t),
    });
  }
  for (let i = 0; i < problems.length; i++) {
    const p = problems[i];
    if (!p) continue;
    const text =
      p.kind === "missing-native"
        ? t.messages.browserWarningMissingNative(p.port, p.matchingEmails)
        : t.messages.browserWarningError(p.port, p.detail);
    rows.push({
      icon: "⚠",
      kind: "warn",
      title: text,
      detail: "",
    });
  }
  return rows;
}

export function buildSettingsBrowserLines(
  scans: BrowserPortScan[],
  t: TranslationBundle,
): UiBrowserLine[] {
  if (scans.length === 0) {
    return [{ kind: "muted", text: t.messages.noBrowsersDetected }];
  }
  const lines: UiBrowserLine[] = [];
  for (let i = 0; i < scans.length; i++) {
    const scan = scans[i];
    if (!scan) continue;
    if (!scan.running) {
      lines.push({ kind: "muted", text: t.messages.browserRowNotRunning(scan.port) });
      continue;
    }
    if (scan.error !== undefined) {
      lines.push({ kind: "warn", text: t.messages.browserWarningError(scan.port, scan.error) });
      continue;
    }
    if (scan.profiles.length === 0) {
      lines.push({
        kind: "muted",
        text: t.messages.browserRowNoExtensions(scan.browserName, scan.port),
      });
      continue;
    }
    for (let j = 0; j < scan.profiles.length; j++) {
      const prof = scan.profiles[j];
      if (!prof) continue;
      lines.push({
        kind: prof.nativeAllowed ? "normal" : "warn",
        text: t.messages.browserProfileSummary(
          prof.browserName,
          prof.port,
          prof.emails,
          prof.nativeAllowed,
        ),
      });
    }
  }
  return lines;
}

export function buildSettingsPayload(
  config: UnlockConfig,
  discovered: DiscoveredAccount[],
): UiSettingsPayload {
  const ports = config.browserPorts ?? [];
  return {
    discoveredAccounts: discovered.map((a) => ({ email: a.email, name: a.name })),
    primary: config.primary ?? "",
    alsoOpen: config.alsoOpen ? config.alsoOpen.slice() : [],
    browserExtensions: config.browserExtensions !== false,
    browserPortsText: ports.map((p) => String(p)).join(", "),
  };
}
