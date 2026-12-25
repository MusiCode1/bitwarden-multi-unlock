import type { UnlockConfig } from "../../config/core/toml.ts";

export type AccountUnlockStatus = "open" | "no-item" | "wrong-password" | "logged-out";

export interface AccountUnlockEntry {
  email: string;
  status: AccountUnlockStatus;
}

export type UnlockRunResult =
  | { kind: "no-primary" }
  | { kind: "primary-failed" }
  | { kind: "accounts"; accounts: AccountUnlockEntry[] };

export interface BrowserProfileState {
  port: number;
  browserName: string;
  emails: string[];
  unlockedEmails: string[];
  nativeAllowed: boolean;
}

export interface BrowserPortScan {
  port: number;
  running: boolean;
  browserName: string;
  profiles: BrowserProfileState[];
  error?: string;
}

export type BrowserProblem =
  | { kind: "missing-native"; port: number; matchingEmails: string[] }
  | { kind: "error"; port: number; detail: string };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function configuredTargetEmails(config: UnlockConfig): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (email: string): void => {
    const trimmed = email.trim();
    if (trimmed.length === 0) return;
    const norm = trimmed.toLowerCase();
    if (seen.has(norm)) return;
    seen.add(norm);
    out.push(trimmed);
  };
  if (config.primary !== undefined) {
    add(config.primary);
  }
  if (config.alsoOpen !== undefined) {
    for (let i = 0; i < config.alsoOpen.length; i++) {
      const e = config.alsoOpen[i];
      if (e !== undefined) add(e);
    }
  }
  return out;
}

/**
 * Filters browser extension problems during unlock:
 * - Connection/CDP errors on a running browser port are always reported.
 * - Missing `nativeMessaging` permission is ONLY reported when the profile holds
 *   at least one account targeted by the user's config (or any account if no explicit
 *   account list is configured).
 */
export function evaluateBrowserProblems(
  scans: BrowserPortScan[],
  targetEmails: string[],
  shareEnabled: boolean,
): BrowserProblem[] {
  const problems: BrowserProblem[] = [];
  const targetSet = new Set<string>();
  for (let i = 0; i < targetEmails.length; i++) {
    const e = targetEmails[i];
    if (e !== undefined) {
      targetSet.add(normalizeEmail(e));
    }
  }

  for (let i = 0; i < scans.length; i++) {
    const scan = scans[i];
    if (!scan || !scan.running) continue;
    if (scan.error !== undefined) {
      problems.push({ kind: "error", port: scan.port, detail: scan.error });
      continue;
    }
    if (!shareEnabled) continue;

    for (let j = 0; j < scan.profiles.length; j++) {
      const prof = scan.profiles[j];
      if (!prof || prof.nativeAllowed || prof.emails.length === 0) continue;

      if (targetSet.size === 0) {
        problems.push({
          kind: "missing-native",
          port: scan.port,
          matchingEmails: prof.emails.slice(),
        });
      } else {
        const matching: string[] = [];
        for (let k = 0; k < prof.emails.length; k++) {
          const email = prof.emails[k];
          if (email !== undefined && targetSet.has(normalizeEmail(email))) {
            matching.push(email);
          }
        }
        if (matching.length > 0) {
          problems.push({
            kind: "missing-native",
            port: scan.port,
            matchingEmails: matching,
          });
        }
      }
    }
  }
  return problems;
}

export function parseUnlockRawResult(raw: unknown): UnlockRunResult {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("unexpected unlock result");
  }
  const obj = raw as Record<string, unknown>;
  if (obj["error"] === "no-primary") {
    return { kind: "no-primary" };
  }
  if (obj["error"] === "primary-failed") {
    return { kind: "primary-failed" };
  }
  const rawAccounts = obj["accounts"];
  if (!Array.isArray(rawAccounts)) {
    throw new Error("missing accounts in unlock result");
  }
  const accounts: AccountUnlockEntry[] = [];
  for (let i = 0; i < rawAccounts.length; i++) {
    const item = rawAccounts[i];
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const email = typeof rec["email"] === "string" ? rec["email"] : "";
    const status = rec["status"];
    if (
      status === "open" ||
      status === "no-item" ||
      status === "wrong-password" ||
      status === "logged-out"
    ) {
      accounts.push({ email, status });
    }
  }
  return { kind: "accounts", accounts };
}

export function collectUnlockedExtensionBrowsers(scans: BrowserPortScan[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (let i = 0; i < scans.length; i++) {
    const scan = scans[i];
    if (!scan || !scan.running || scan.error !== undefined) continue;
    for (let j = 0; j < scan.profiles.length; j++) {
      const prof = scan.profiles[j];
      if (!prof) continue;
      for (let k = 0; k < prof.unlockedEmails.length; k++) {
        const email = prof.unlockedEmails[k];
        if (!email) continue;
        const norm = normalizeEmail(email);
        let list = map.get(norm);
        if (!list) {
          list = [];
          map.set(norm, list);
        }
        if (prof.browserName.length > 0 && !list.includes(prof.browserName)) {
          list.push(prof.browserName);
        }
      }
    }
  }
  return map;
}

export function shouldAutoClose(accounts: AccountUnlockEntry[], problems: BrowserProblem[]): boolean {
  if (problems.length > 0 || accounts.length === 0) {
    return false;
  }
  for (let i = 0; i < accounts.length; i++) {
    const acc = accounts[i];
    if (!acc || acc.status !== "open") {
      return false;
    }
  }
  return true;
}
