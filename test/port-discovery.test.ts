import assert from "node:assert/strict";
import test from "node:test";
import {
  extractDebugPortsFromCmdline,
  parseDevToolsActivePort,
  parsePsUidCommandLines,
  resolveTargetPorts,
} from "../src/unlock/core/port-discovery.ts";

test("extractDebugPortsFromCmdline handles space-joined Chromium cmdline with trailing space", () => {
  const raw =
    "/opt/microsoft/msedge/msedge --user-data-dir=/tmp/edge-dbg --remote-debugging-port=9222 \0";
  assert.deepEqual(extractDebugPortsFromCmdline(raw), {
    ports: [9222],
    userDataDir: "/tmp/edge-dbg",
    dynamicPort: false,
  });
});

test("extractDebugPortsFromCmdline handles NUL-delimited and separate flag forms", () => {
  const nulJoined = "/app/extra/chrome\0--remote-debugging-port=9223\0";
  assert.deepEqual(extractDebugPortsFromCmdline(nulJoined).ports, [9223]);

  const separateArg = "/usr/bin/chromium\x00--remote-debugging-port\x009224\x00";
  assert.deepEqual(extractDebugPortsFromCmdline(separateArg).ports, [9224]);
});

test("extractDebugPortsFromCmdline ignores Bitwarden processes and detects dynamic port 0", () => {
  assert.deepEqual(
    extractDebugPortsFromCmdline("/app/Bitwarden/bitwarden-app\0--remote-debugging-port=9222\0")
      .ports,
    [],
  );

  const dyn = extractDebugPortsFromCmdline(
    "/usr/bin/chromium\0--user-data-dir=/tmp/prof\0--remote-debugging-port=0\0",
  );
  assert.deepEqual(dyn, {
    ports: [],
    userDataDir: "/tmp/prof",
    dynamicPort: true,
  });
});

test("parseDevToolsActivePort parses first line port cleanly", () => {
  assert.equal(parseDevToolsActivePort("41234\n/devtools/browser/abc\n"), 41234);
  assert.equal(parseDevToolsActivePort("not-a-port\n"), null);
  assert.equal(parseDevToolsActivePort("0\n"), null);
});

test("resolveTargetPorts prefers explicit config ports and falls back to discovered ports", () => {
  assert.deepEqual(resolveTargetPorts([9222], [9223, 9224]), {
    ports: [9222],
    autoDetected: false,
  });
  assert.deepEqual(resolveTargetPorts([], [9223, 9224]), {
    ports: [9223, 9224],
    autoDetected: true,
  });
  assert.deepEqual(resolveTargetPorts(undefined, [9223]), {
    ports: [9223],
    autoDetected: true,
  });
});

test("extractDebugPortsFromCmdline preserves macOS user-data-dir paths containing spaces", () => {
  const macCmd =
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/alice/Library/Application Support/Google/Chrome --remote-debugging-port=0 --flag";
  assert.deepEqual(extractDebugPortsFromCmdline(macCmd), {
    ports: [],
    userDataDir: "/Users/alice/Library/Application Support/Google/Chrome",
    dynamicPort: true,
  });
});

test("parsePsUidCommandLines filters by UID and remote-debugging-port", () => {
  const ps = [
    "  501 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9222",
    "  502 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9333",
    "  501 /usr/bin/zsh",
  ].join("\n");
  assert.deepEqual(parsePsUidCommandLines(ps, 501), [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9222",
  ]);
});
