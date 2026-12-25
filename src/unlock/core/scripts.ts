export const BITWARDEN_FLATPAK_APP = "com.bitwarden.desktop";
export const SHARED_UNLOCK_FLAG = "innovation-sprint-shared-unlock-part-2";
export const BITWARDEN_EXTENSION_IDS: readonly string[] = [
  "nngceckbapebfimnlniiiahkandclblb",
  "jbkfoedolllekgbhcbcoahefnbanhhlh",
];

/** Runs inside Bitwarden Desktop renderer. Returns statuses only, never secrets. */
export const JS_UNLOCK = `async function (password, primaryEmail, wanted) {
  const lock = globalThis.bitwardenAutomationDriver.get("lock");
  const ciphers = lock.lockService.cipherService;
  const envs = lock.authService.apiService.environmentService;
  const first = (obs) => new Promise((res, rej) => {
    let sub, done = false;
    sub = obs.subscribe({ next: (v) => { if (!done) { done = true; res(v); setTimeout(() => sub?.unsubscribe()); } }, error: rej });
  });
  const host = (u) => { try { return new URL(u.includes("://") ? u : "https://" + u).host.toLowerCase(); } catch { return ""; } };
  const hostOf = async (id) => host((await first(envs.getEnvironment$(id))).getWebVaultUrl());
  const same = (a, b) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
  const isOpen = async (id) => (await lock.listUsers()).find((u) => u.userId === id)?.status === "Unlocked";

  const users = (await lock.listUsers()).filter((u) => u.status !== "LoggedOut");
  let primary;
  for (const u of users) {
    if (primaryEmail ? same(u.email, primaryEmail) : /(^|\\.)bitwarden\\.(com|eu)$/.test(await hostOf(u.userId))) { primary = u; break; }
  }
  if (!primary) return { error: "no-primary" };
  if (!(await isOpen(primary.userId))) {
    try { await lock.unlockWithMasterPassword(primary.userId, password); } catch { return { error: "primary-failed" }; }
    if (!(await isOpen(primary.userId))) return { error: "primary-failed" };
  }
  const items = await ciphers.getAllDecrypted(primary.userId);
  const accounts = [{ email: primary.email, status: "open" }];
  for (const w of wanted ?? []) if (!users.some((u) => same(w, u.email))) accounts.push({ email: w, status: "logged-out" });
  for (const u of users) {
    if (u.userId === primary.userId) continue;
    if (wanted && !wanted.some((w) => same(w, u.email))) continue;
    let status = (await isOpen(u.userId)) ? "open" : "no-item";
    if (status !== "open") {
      const server = await hostOf(u.userId);
      const found = items.filter((c) => !c.isDeleted && c.login?.password && same(c.login.username, u.email) &&
        (c.login.uris ?? []).some((x) => host(x.uri ?? "") === server));
      for (const c of found) {
        status = "wrong-password";
        try { await lock.unlockWithMasterPassword(u.userId, c.login.password); } catch { continue; }
        if (await isOpen(u.userId)) { status = "open"; break; }
      }
    }
    accounts.push({ email: u.email, status });
  }
  if (location.hash.startsWith("#/lock")) {
    await lock.accountService.switchAccount(primary.userId);
    location.hash = "#/vault";
  }
  return { accounts };
}`;

/** Runs inside Bitwarden Desktop renderer to enable/disable the shared unlock feature flag. */
export const JS_SET_APP_FLAG = `async function (flag, on) {
  await globalThis.bitwardenAutomationDriver.get("featureFlags").set(flag, on);
  return true;
}`;

/** Runs inside each Bitwarden extension service worker to set the flag and return non-secret metadata. */
export const JS_SET_EXTENSION_FLAG = `async function (flag, on) {
  const area = chrome.storage.local;
  const read = async (key) => {
    const v = (await area.get(key))[key];
    return { wrapped: v?.__json__ === true, value: v?.__json__ === true ? JSON.parse(v.value) : v };
  };
  const accounts = await read("global_account_accounts");
  const map = accounts.value ?? {};
  const ids = Object.keys(map);
  const emails = ids.map((id) => map[id]?.email).filter((e) => typeof e === "string" && e.length > 0);
  let sessionKeys = [];
  try { sessionKeys = Object.keys((await chrome.storage.session?.get(null)) ?? {}); } catch {}
  const unlockedEmails = ids
    .filter((id) => typeof map[id]?.email === "string" && sessionKeys.some((k) => k.includes(id) && k.toLowerCase().includes("key")))
    .map((id) => map[id].email);
  let changed = false;
  const write = async (key, value) => {
    if (JSON.stringify((await read(key)).value) === JSON.stringify(value)) return;
    await area.set({ [key]: accounts.wrapped ? { __json__: true, value: JSON.stringify(value) } : value });
    changed = true;
  };
  const key = "global_config_featureFlagOverrides";
  await write(key, { ...((await read(key)).value ?? {}), [flag]: on });
  if (on) for (const id of ids) await write("user_" + id + "_sharedUnlockSettings_allowSharingUnlockStateWithDesktop", true);
  return { changed, emails, unlockedEmails, native: await chrome.permissions.contains({ permissions: ["nativeMessaging"] }) };
}`;

/** Read-only inspection of a Bitwarden extension service worker for the status panels. */
export const JS_INSPECT_EXTENSION = `async function () {
  const area = chrome.storage.local;
  const read = async (key) => {
    const v = (await area.get(key))[key];
    return v?.__json__ === true ? JSON.parse(v.value) : v;
  };
  const map = (await read("global_account_accounts")) ?? {};
  const ids = Object.keys(map);
  const emails = ids.map((id) => map[id]?.email).filter((e) => typeof e === "string" && e.length > 0);
  let sessionKeys = [];
  try { sessionKeys = Object.keys((await chrome.storage.session?.get(null)) ?? {}); } catch {}
  const unlockedEmails = ids
    .filter((id) => typeof map[id]?.email === "string" && sessionKeys.some((k) => k.includes(id) && k.toLowerCase().includes("key")))
    .map((id) => map[id].email);
  const native = await chrome.permissions.contains({ permissions: ["nativeMessaging"] });
  return { emails, unlockedEmails, native };
}`;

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
