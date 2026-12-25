import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserPortScan } from "../src/contract/index.ts";
import {
  collectUnlockedExtensionBrowsers,
  configuredTargetEmails,
  evaluateBrowserProblems,
  parseUnlockRawResult,
  shouldAutoClose,
} from "../src/unlock/core/evaluation.ts";

test("filters missing-native warnings to profiles containing configured accounts", () => {
  const targets = configuredTargetEmails({
    primary: "me@example.com",
    alsoOpen: ["work@example.com", "family@example.com"],
  });

  const scans: BrowserPortScan[] = [
    {
      port: 9222,
      running: true,
      browserName: "Edge",
      profiles: [
        {
          port: 9222,
          browserName: "Edge",
          emails: ["me@example.com"],
          unlockedEmails: ["me@example.com"],
          nativeAllowed: true,
        },
        {
          port: 9222,
          browserName: "Edge",
          emails: ["me@example.com", "work@example.com"],
          unlockedEmails: ["me@example.com", "work@example.com"],
          nativeAllowed: true,
        },
      ],
    },
    {
      port: 9223,
      running: true,
      browserName: "Chrome",
      profiles: [
        // Unrelated account without native permission should NOT trigger unlock warning
        {
          port: 9223,
          browserName: "Chrome",
          emails: ["unrelated@example.com"],
          unlockedEmails: [],
          nativeAllowed: false,
        },
      ],
    },
  ];

  assert.deepEqual(evaluateBrowserProblems(scans, targets, true), []);

  // When a profile WITH a configured account lacks native permission, it MUST warn
  scans[1]?.profiles.push({
    port: 9223,
    browserName: "Chrome",
    emails: ["WORK@example.com"],
    unlockedEmails: ["WORK@example.com"],
    nativeAllowed: false,
  });
  assert.deepEqual(evaluateBrowserProblems(scans, targets, true), [
    { kind: "missing-native", port: 9223, matchingEmails: ["WORK@example.com"] },
  ]);

  const unlocked = collectUnlockedExtensionBrowsers(scans);
  assert.deepEqual(unlocked.get("me@example.com"), ["Edge"]);
  assert.deepEqual(unlocked.get("work@example.com"), ["Edge", "Chrome"]);
  assert.equal(unlocked.get("family@example.com"), undefined);

  // When browser sharing is disabled, missing native permission does not warn
  assert.deepEqual(evaluateBrowserProblems(scans, targets, false), []);
});

test("shouldAutoClose requires all accounts open and zero browser problems", () => {
  assert.equal(
    shouldAutoClose(
      [
        { email: "a@example.com", status: "open" },
        { email: "b@example.com", status: "open" },
      ],
      [],
    ),
    true,
  );
  assert.equal(
    shouldAutoClose(
      [
        { email: "a@example.com", status: "open" },
        { email: "b@example.com", status: "wrong-password" },
      ],
      [],
    ),
    false,
  );
  assert.equal(
    shouldAutoClose(
      [{ email: "a@example.com", status: "open" }],
      [{ kind: "error", port: 9222, detail: "boom" }],
    ),
    false,
  );
});

test("parseUnlockRawResult handles all valid shapes", () => {
  assert.deepEqual(parseUnlockRawResult({ error: "primary-failed" }), { kind: "primary-failed" });
  assert.deepEqual(parseUnlockRawResult({ error: "no-primary" }), { kind: "no-primary" });
  assert.deepEqual(
    parseUnlockRawResult({
      accounts: [
        { email: "a@x.com", status: "open" },
        { email: "b@x.com", status: "no-item" },
      ],
    }),
    {
      kind: "accounts",
      accounts: [
        { email: "a@x.com", status: "open" },
        { email: "b@x.com", status: "no-item" },
      ],
    },
  );
});
