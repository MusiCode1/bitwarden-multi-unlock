import assert from "node:assert/strict";
import test from "node:test";
import { detectLocale, EN_BUNDLE, HE_BUNDLE } from "../src/i18n/index.ts";
import { buildIdleBanner, buildIdleRows, parseCliArgs } from "../src/ui/core/state.ts";

test("parseCliArgs handles scriptc and node argv layouts without leaking exe path", () => {
  assert.deepEqual(parseCliArgs(["scriptc", "/usr/local/bin/bitwarden-unlock-both"]), {
    mode: "normal",
    configPath: undefined,
    appPath: undefined,
    lang: undefined,
    holdRxFd: -1,
    holdTxFd: -1,
    appArgs: [],
  });

  assert.deepEqual(
    parseCliArgs([
      "scriptc",
      "/usr/local/bin/bitwarden-unlock-both",
      "--settings",
      "--lang",
      "en",
      "--app",
      "/opt/Bitwarden/bitwarden",
    ]),
    {
      mode: "settings",
      configPath: undefined,
      appPath: "/opt/Bitwarden/bitwarden",
      lang: "en",
      holdRxFd: -1,
      holdTxFd: -1,
      appArgs: [],
    },
  );

  assert.deepEqual(
    parseCliArgs([
      "node",
      "src/main.ts",
      "--config",
      "/tmp/c.toml",
      "--",
      "--ozone-platform=wayland",
    ]),
    {
      mode: "normal",
      configPath: "/tmp/c.toml",
      appPath: undefined,
      lang: undefined,
      holdRxFd: -1,
      holdTxFd: -1,
      appArgs: ["--ozone-platform=wayland"],
    },
  );

  assert.deepEqual(parseCliArgs(["scriptc", "bitwarden-unlock-holder", "--hold", "7", "6"]), {
    mode: "hold",
    configPath: undefined,
    appPath: undefined,
    lang: undefined,
    holdRxFd: 7,
    holdTxFd: 6,
    appArgs: [],
  });
});

test("detectLocale selects Hebrew for he_* env or explicit flag and defaults to English", () => {
  assert.equal(detectLocale(undefined, "he_IL.UTF-8"), "he");
  assert.equal(detectLocale(undefined, "en_US.UTF-8"), "en");
  assert.equal(detectLocale(undefined, undefined), "en");
  assert.equal(detectLocale("en", "he_IL.UTF-8"), "en");
  assert.equal(detectLocale("he", "en_US.UTF-8"), "he");
});

test("buildIdleBanner shows info when Bitwarden is running and prioritizes config errors", () => {
  assert.equal(buildIdleBanner("", false, EN_BUNDLE).text, "");
  const info = buildIdleBanner("", true, EN_BUNDLE);
  assert.equal(info.kind, "info");
  assert.ok(info.text.includes("Bitwarden"));
  const err = buildIdleBanner("bad config", true, HE_BUNDLE);
  assert.equal(err.kind, "error");
  assert.equal(err.text, "bad config");
});

test("buildIdleRows marks accounts already unlocked in a browser extension", () => {
  const rows = buildIdleRows(
    {
      primary: "me@example.com",
      alsoOpen: ["work@example.com", "family@example.com"],
      browserExtensions: true,
    },
    [
      {
        port: 9222,
        running: true,
        browserName: "Edge",
        profiles: [
          {
            port: 9222,
            browserName: "Edge",
            emails: ["me@example.com", "work@example.com"],
            unlockedEmails: ["me@example.com", "work@example.com"],
            nativeAllowed: true,
          },
        ],
      },
    ],
    EN_BUNDLE,
  );
  assert.equal(rows[0]?.kind, "ok");
  assert.equal(rows[0]?.icon, "✓");
  assert.ok(rows[0]?.detail.includes("Edge"));
  assert.equal(rows[1]?.kind, "ok");
  assert.equal(rows[2]?.kind, "idle");
  assert.equal(rows[2]?.icon, "•");
});
