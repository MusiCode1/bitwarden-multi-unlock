import assert from "node:assert/strict";
import test from "node:test";
import { createPipeCdpClient } from "../src/cdp/index.ts";
import { type ConfigFsPort, createConfigStore } from "../src/config/index.ts";
import type { BitwardenInstall, ProgressStep } from "../src/contract/index.ts";
import { EN_BUNDLE } from "../src/i18n/index.ts";
import {
  type BrowserCdpConnectPort,
  createBitwardenSession,
  createBrowserSync,
  type DesktopAppPort,
  type UnlockCdpChannel,
} from "../src/unlock/index.ts";

test("createConfigStore loads, saves atomically, and discovers accounts across Bitwarden sources", () => {
  const files = new Map<string, string>();
  files.set(
    "/home/alice/.config/Bitwarden/data.json",
    JSON.stringify({
      global_account_activeAccountId: "u1",
      global_account_accounts: {
        u1: { email: "me@example.com", name: "Alice" },
      },
    }),
  );
  const dirsCreated: string[] = [];
  let atomicTmp = "";
  let atomicTarget = "";

  const fakeFs: ConfigFsPort = {
    platform: "linux",
    homeDir: "/home/alice",
    xdgConfigHome: undefined,
    pid: 4242,
    exists: (p) => files.has(p),
    readUtf8: (p) => files.get(p) ?? "",
    mkdirPrivate: (d) => {
      dirsCreated.push(d);
    },
    writePrivateAtomic: (target, tmp, content) => {
      atomicTarget = target;
      atomicTmp = tmp;
      files.set(target, content);
    },
    dirname: (p) => p.slice(0, p.lastIndexOf("/")),
  };

  const store = createConfigStore(fakeFs);
  assert.equal(store.defaultConfigPath(), "/home/alice/.config/bitwarden-unlock-both/config.toml");
  assert.equal(
    store.formatDisplayPath("/home/alice/.config/bitwarden-unlock-both/config.toml"),
    "~/.config/bitwarden-unlock-both/config.toml",
  );
  assert.deepEqual(store.readDiscoveredAccounts(), [{ email: "me@example.com", name: "Alice" }]);

  store.saveConfig(
    "/home/alice/.config/bitwarden-unlock-both/config.toml",
    { primary: "me@example.com", alsoOpen: ["work@example.com"], browserExtensions: true },
    EN_BUNDLE.tomlComments,
  );
  assert.deepEqual(dirsCreated, ["/home/alice/.config/bitwarden-unlock-both"]);
  assert.equal(atomicTmp, "/home/alice/.config/bitwarden-unlock-both/config.toml.tmp.4242");
  assert.equal(atomicTarget, "/home/alice/.config/bitwarden-unlock-both/config.toml");
  assert.equal(
    store.loadConfig("/home/alice/.config/bitwarden-unlock-both/config.toml").primary,
    "me@example.com",
  );
});

test("createPipeCdpClient frames NUL replies and wipes request bytes when wipePayload is true", async () => {
  const sent: Uint8Array[] = [];
  let zeroedCount = 0;
  let nowMs = 0;
  const encoder = new TextEncoder();
  const pendingReplies: Uint8Array[] = [];

  const client = createPipeCdpClient({
    transport: {
      send(data) {
        sent.push(data.slice());
        const req = JSON.parse(new TextDecoder().decode(data)) as { id: number };
        const replyBytes = encoder.encode(
          `${JSON.stringify({ id: req.id, result: { ok: true } })}\0`,
        );
        // Deliver in two split chunks to verify NUL framing reassembly.
        pendingReplies.push(replyBytes.slice(0, 10), replyBytes.slice(10));
        return 0;
      },
      recv(out) {
        const next = pendingReplies.shift();
        if (!next) return 0;
        out.set(next, 0);
        return next.length;
      },
      zero(buf) {
        buf.fill(0);
        zeroedCount += 1;
      },
    },
    clock: {
      now: () => nowMs,
      sleep: async (ms) => {
        nowMs += ms;
      },
    },
  });

  const result = await client.call("Runtime.evaluate", { expression: "secret" }, 5000, true);
  assert.deepEqual(result, { ok: true });
  assert.equal(sent.length, 1);
  assert.equal(zeroedCount, 1);
});

test("createBrowserSync inspects and applies flags via fake CDP port", async () => {
  let detached = false;
  const fakeChannel: UnlockCdpChannel = {
    setSession() {},
    getSession: () => null,
    async call(method) {
      if (method === "Target.getTargets") {
        return {
          targetInfos: [
            {
              type: "service_worker",
              url: "chrome-extension://nngceckbapebfimnlniiiahkandclblb/background.js",
              targetId: "sw-1",
            },
            {
              type: "page",
              url: "https://example.com",
              targetId: "page-ignored",
            },
          ],
        };
      }
      if (method === "Target.attachToTarget") {
        return { sessionId: "sess-1" };
      }
      if (method === "Target.detachFromTarget") {
        detached = true;
        return {};
      }
      return {};
    },
    async runFunction() {
      return {
        emails: ["me@example.com"],
        unlockedEmails: ["me@example.com"],
        native: true,
      };
    },
    close() {},
  };

  const fakeCdp: BrowserCdpConnectPort = {
    async fetchVersion(port) {
      if (port === 9222) return { browserName: "Chrome", wsUrl: "ws://127.0.0.1:9222/browser" };
      return null;
    },
    async connect() {
      return fakeChannel;
    },
  };

  const sync = createBrowserSync(fakeCdp);
  const scans = await sync.inspect([9222, 9223]);
  assert.equal(scans.length, 2);
  assert.equal(scans[0]?.running, true);
  assert.deepEqual(scans[0]?.profiles[0]?.unlockedEmails, ["me@example.com"]);
  assert.equal(scans[1]?.running, false);
  assert.equal(detached, true);
});

test("createBitwardenSession orchestrates stop, spawn, attach, extension sync, and wrong-password retry without relaunching", async () => {
  let spawnCount = 0;
  let stopCount = 0;
  let alive = false;
  let spawnedArgv: string[] = [];
  let unlockAttempt = 0;
  const steps: ProgressStep[] = [];
  let nowMs = 0;

  const install: BitwardenInstall = {
    kind: "native",
    command: ["/opt/Bitwarden/bitwarden"],
    dataJsonPath: "/home/alice/.config/Bitwarden/data.json",
    label: "/opt/Bitwarden/bitwarden",
  };

  const desktopApp: DesktopAppPort = {
    resolveInstall: () => install,
    isRunning: () => false,
    async stop() {
      stopCount += 1;
    },
    spawn(argv) {
      spawnCount += 1;
      spawnedArgv = argv;
      alive = true;
      return 9999;
    },
    isChildAlive: () => alive,
    handOver: () => 0,
  };

  let sessionId: string | null = null;
  const fakePipeChannel: UnlockCdpChannel = {
    setSession(id) {
      sessionId = id;
    },
    getSession: () => sessionId,
    async call(method) {
      if (method === "Target.getTargets") {
        return {
          targetInfos: [
            {
              type: "page",
              url: "file:///opt/Bitwarden/resources/app.asar/index.html",
              targetId: "bw-main",
            },
          ],
        };
      }
      if (method === "Target.attachToTarget") {
        return { sessionId: "bw-sess" };
      }
      if (method === "Runtime.evaluate") {
        return { result: { value: 2 } };
      }
      return {};
    },
    async runFunction(_fn, args) {
      if (args.length === 2) {
        return true; // JS_SET_APP_FLAG
      }
      unlockAttempt += 1;
      if (unlockAttempt === 1) {
        return { error: "primary-failed" };
      }
      return {
        accounts: [
          { email: "me@example.com", status: "open" },
          { email: "work@example.com", status: "open" },
        ],
      };
    },
    close() {},
  };

  const session = createBitwardenSession({
    desktopApp,
    browserDiscovery: { discoverPorts: () => [9222] },
    browserSync: {
      inspect: async () => [],
      apply: async (ports) =>
        ports.map((port) => ({
          port,
          running: true,
          browserName: "Chrome",
          profiles: [
            {
              port,
              browserName: "Chrome",
              emails: ["me@example.com"],
              unlockedEmails: [],
              nativeAllowed: true,
            },
          ],
        })),
    },
    createPipeChannel: () => fakePipeChannel,
    clock: {
      now: () => nowMs,
      sleep: async (ms) => {
        nowMs += ms;
      },
    },
    extraArgs: ["--ozone-platform=wayland"],
    onTick: () => {},
  });

  const cfg = {
    primary: "me@example.com",
    alsoOpen: ["work@example.com"],
    browserExtensions: true,
  };

  // First attempt: wrong password
  const first = await session.unlockWithPassword("wrong", cfg, undefined, (s) => steps.push(s));
  assert.deepEqual(first, { kind: "primary-failed" });
  assert.equal(stopCount, 1);
  assert.equal(spawnCount, 1);
  assert.deepEqual(spawnedArgv, [
    "/opt/Bitwarden/bitwarden",
    "--remote-debugging-pipe",
    "--ozone-platform=wayland",
  ]);
  assert.deepEqual(steps, ["stopping", "starting", "attaching", "sync-extensions", "unlocking"]);

  // Second attempt: right password reuses existing Bitwarden process without restarting!
  steps.length = 0;
  const second = await session.unlockWithPassword("correct", cfg, undefined, (s) => steps.push(s));
  assert.equal(second.kind, "accounts");
  assert.equal(spawnCount, 1);
  assert.deepEqual(steps, ["unlocking"]);
});
