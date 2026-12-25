import assert from "node:assert/strict";
import test from "node:test";
import { EN_BUNDLE } from "../src/i18n/index.ts";
import {
  AUTO_CLOSE_DELAY_MS,
  createInitialAppState,
  decideCountdownTick,
  decideExitCode,
  decideSaveConfigValidation,
  decideStartUnlock,
  decideStayOpen,
  decideUnlockResult,
} from "../src/ui/core/controller.ts";
import { parseUiEvent } from "../src/ui/core/events.ts";

test("parseUiEvent validates known JSON payloads and rejects malformed input", () => {
  assert.deepEqual(parseUiEvent('{"type":"unlock"}'), { type: "unlock" });
  assert.deepEqual(
    parseUiEvent(
      JSON.stringify({
        type: "save_config",
        primary: "me@example.com",
        alsoOpen: ["work@example.com", "  "],
        browserExtensions: true,
        browserPortsText: "9222",
      }),
    ),
    {
      type: "save_config",
      primary: "me@example.com",
      alsoOpen: ["work@example.com"],
      browserExtensions: true,
      browserPortsText: "9222",
    },
  );
  assert.equal(parseUiEvent("not json"), null);
  assert.equal(parseUiEvent('{"type":"unknown"}'), null);
});

test("decideStartUnlock handles empty, too-long, busy, and valid password attempts", () => {
  const initial = createInitialAppState({ primary: "me@example.com" }, "", []);

  const empty = decideStartUnlock(initial, { ok: true, value: "" }, EN_BUNDLE);
  assert.equal(empty.kind, "reject");

  const tooLong = decideStartUnlock(initial, { ok: false, tooLong: true }, EN_BUNDLE);
  assert.equal(tooLong.kind, "reject");
  assert.equal(tooLong.patch.bannerText, EN_BUNDLE.messages.passwordTooLongError);

  const ok = decideStartUnlock(initial, { ok: true, value: "s3cr3t" }, EN_BUNDLE);
  assert.equal(ok.kind, "proceed");
  assert.equal(ok.nextState.busyUnlock, true);

  const whileBusy = decideStartUnlock(ok.nextState, { ok: true, value: "again" }, EN_BUNDLE);
  assert.equal(whileBusy.kind, "ignore");
});

test("decideUnlockResult arms countdown on full success and allows stay_open cancellation", () => {
  const initial = createInitialAppState({ primary: "me@example.com" }, "", []);
  const now = 10_000;
  const { nextState, patch } = decideUnlockResult(
    initial,
    { kind: "accounts", accounts: [{ email: "me@example.com", status: "open" }] },
    [],
    [],
    true,
    now,
    EN_BUNDLE,
  );
  assert.equal(nextState.completedSuccessfully, true);
  assert.equal(nextState.autoCloseAtMs, now + AUTO_CLOSE_DELAY_MS);
  assert.equal(patch.bannerKind, "ok");

  // 1.1s elapsed -> 1 second remaining
  const tick1 = decideCountdownTick(nextState, now + 1100, EN_BUNDLE);
  assert.equal(tick1.action, "update");
  if (tick1.action === "update") {
    assert.equal(tick1.nextState.lastCountdownSecs, 1);
  }

  // After delay -> close
  const tickDone = decideCountdownTick(nextState, now + AUTO_CLOSE_DELAY_MS, EN_BUNDLE);
  assert.equal(tickDone.action, "close");

  // Staying open cancels countdown
  const stayed = decideStayOpen(nextState);
  assert.equal(stayed.nextState.autoCloseAtMs, null);
  assert.equal(decideCountdownTick(stayed.nextState, now + 5000, EN_BUNDLE).action, "none");
});

test("decideSaveConfigValidation rejects empty primary/bad ports and deduplicates primary from alsoOpen", () => {
  const initial = createInitialAppState(
    { primary: "old@example.com", appPath: "/opt/Bitwarden/bitwarden" },
    "",
    [],
  );

  const missingPrimary = decideSaveConfigValidation(
    initial,
    {
      type: "save_config",
      primary: "   ",
      alsoOpen: [],
      browserExtensions: true,
      browserPortsText: "",
    },
    { ok: true, ports: [] },
    EN_BUNDLE,
  );
  assert.equal(missingPrimary.ok, false);

  const badPort = decideSaveConfigValidation(
    initial,
    {
      type: "save_config",
      primary: "me@example.com",
      alsoOpen: [],
      browserExtensions: true,
      browserPortsText: "abc",
    },
    { ok: false, badToken: "abc" },
    EN_BUNDLE,
  );
  assert.equal(badPort.ok, false);

  const valid = decideSaveConfigValidation(
    initial,
    {
      type: "save_config",
      primary: "me@example.com",
      alsoOpen: ["ME@example.com", "work@example.com"],
      browserExtensions: false,
      browserPortsText: "9222",
    },
    { ok: true, ports: [9222] },
    EN_BUNDLE,
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.deepEqual(valid.nextConfig, {
      primary: "me@example.com",
      alsoOpen: ["work@example.com"],
      browserExtensions: false,
      browserPorts: [9222],
      appPath: "/opt/Bitwarden/bitwarden",
    });
  }
});

test("decideExitCode returns 0 on success or settings mode, 1 on incomplete normal exit", () => {
  assert.equal(decideExitCode(true, "normal"), 0);
  assert.equal(decideExitCode(false, "settings"), 0);
  assert.equal(decideExitCode(false, "normal"), 1);
});
