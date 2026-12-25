import {
  type AccountUnlockEntry,
  type BrowserPortScan,
  type BrowserProblem,
  type BrowserProfileState,
  type UnlockConfig,
  UnlockError,
  type UnlockRunResult,
} from "../../contract/index.ts";

export const BITWARDEN_EXTENSION_IDS: readonly string[] = [
  "nngceckbapebfimnlniiiahkandclblb",
  "jbkfoedolllekgbhcbcoahefnbanhhlh",
];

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
    if (!scan?.running) continue;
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
    throw new UnlockError("unexpected_result", "unexpected unlock result");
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
    throw new UnlockError("unexpected_result", "missing accounts in unlock result");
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

export function parseExtensionReply(
  port: number,
  browserName: string,
  val: unknown,
): BrowserProfileState {
  const emails: string[] = [];
  const unlockedEmails: string[] = [];
  let nativeAllowed = false;
  if (typeof val === "object" && val !== null) {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj["emails"])) {
      for (let i = 0; i < obj["emails"].length; i++) {
        const e = obj["emails"][i];
        if (typeof e === "string" && e.length > 0) {
          emails.push(e);
        }
      }
    }
    if (Array.isArray(obj["unlockedEmails"])) {
      for (let i = 0; i < obj["unlockedEmails"].length; i++) {
        const e = obj["unlockedEmails"][i];
        if (typeof e === "string" && e.length > 0) {
          unlockedEmails.push(e);
        }
      }
    }
    nativeAllowed = obj["native"] === true;
  }
  return { port, browserName, emails, unlockedEmails, nativeAllowed };
}

export function isBitwardenExtensionServiceWorker(type: string, url: string): boolean {
  if (type !== "service_worker") {
    return false;
  }
  for (let i = 0; i < BITWARDEN_EXTENSION_IDS.length; i++) {
    const id = BITWARDEN_EXTENSION_IDS[i];
    if (id && url.startsWith(`chrome-extension://${id}/`)) {
      return true;
    }
  }
  return false;
}

export function extractExtensionTargetIds(targetsRes: Record<string, unknown>): string[] {
  const infos = Array.isArray(targetsRes["targetInfos"]) ? targetsRes["targetInfos"] : [];
  const ids: string[] = [];
  for (let i = 0; i < infos.length; i++) {
    const rawTarget = infos[i];
    if (typeof rawTarget !== "object" || rawTarget === null) continue;
    const target = rawTarget as Record<string, unknown>;
    const type = typeof target["type"] === "string" ? target["type"] : "";
    const url = typeof target["url"] === "string" ? target["url"] : "";
    const targetId = typeof target["targetId"] === "string" ? target["targetId"] : "";
    if (isBitwardenExtensionServiceWorker(type, url) && targetId.length > 0) {
      ids.push(targetId);
    }
  }
  return ids;
}

export function findBitwardenMainTargetId(targetsRes: Record<string, unknown>): string {
  const infos = Array.isArray(targetsRes["targetInfos"]) ? targetsRes["targetInfos"] : [];
  for (let i = 0; i < infos.length; i++) {
    const raw = infos[i];
    if (typeof raw !== "object" || raw === null) continue;
    const t = raw as Record<string, unknown>;
    const type = typeof t["type"] === "string" ? t["type"] : "";
    const url = typeof t["url"] === "string" ? t["url"] : "";
    const id = typeof t["targetId"] === "string" ? t["targetId"] : "";
    if (type === "page" && url.includes("/app.asar/index.html") && id.length > 0) {
      return id;
    }
  }
  return "";
}

export function extractReadyUserCount(evalRes: Record<string, unknown>): number {
  const inner = evalRes["result"] as Record<string, unknown> | undefined;
  return inner && typeof inner["value"] === "number" ? inner["value"] : 0;
}

export function collectUnlockedExtensionBrowsers(scans: BrowserPortScan[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (let i = 0; i < scans.length; i++) {
    const scan = scans[i];
    if (!scan?.running || scan.error !== undefined) continue;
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

export function shouldAutoClose(
  accounts: AccountUnlockEntry[],
  problems: BrowserProblem[],
): boolean {
  if (problems.length > 0 || accounts.length === 0) {
    return false;
  }
  for (let i = 0; i < accounts.length; i++) {
    const acc = accounts[i];
    if (acc?.status !== "open") {
      return false;
    }
  }
  return true;
}
