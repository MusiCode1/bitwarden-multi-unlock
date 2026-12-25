import assert from "node:assert/strict";
import test from "node:test";
import { parseConfigToml, parsePortsInput, serializeConfigToml } from "../src/config/core/toml.ts";
import { ConfigParseError } from "../src/contract/index.ts";
import { EN_BUNDLE } from "../src/i18n/en.ts";

test("parses standard config.toml format verbatim", () => {
  const sample = `
# Settings for bitwarden-unlock-both.

primary = "me@example.com"
also_open = ["work@example.com", "family@example.com"]
browser_extensions = true
browser_ports = [9222, 9223]
`;
  const cfg = parseConfigToml(sample);
  assert.deepEqual(cfg, {
    primary: "me@example.com",
    alsoOpen: ["work@example.com", "family@example.com"],
    browserExtensions: true,
    browserPorts: [9222, 9223],
    appPath: undefined,
  });
});

test("supports multi-line arrays, empty arrays, and inline comments", () => {
  const sample = `
primary = "a@b.com" # primary
also_open = [
  "c@d.com", # first
  "e@f.com",
]
browser_extensions = false
browser_ports = []
`;
  const cfg = parseConfigToml(sample);
  assert.deepEqual(cfg, {
    primary: "a@b.com",
    alsoOpen: ["c@d.com", "e@f.com"],
    browserExtensions: false,
    browserPorts: [],
    appPath: undefined,
  });
});

test("rejects unknown keys, wrong types, and invalid ports", () => {
  assert.throws(
    () => parseConfigToml('bogus = "x"'),
    (err: unknown) => err instanceof ConfigParseError && err.code === "unknown_key",
  );
  assert.throws(
    () => parseConfigToml("browser_extensions = 123"),
    (err: unknown) => err instanceof ConfigParseError && err.code === "invalid_value",
  );
  assert.throws(
    () => parseConfigToml('browser_ports = ["9222"]'),
    (err: unknown) => err instanceof ConfigParseError && err.code === "invalid_list_value",
  );
  assert.throws(
    () => parseConfigToml("browser_ports = [70000]"),
    (err: unknown) => err instanceof ConfigParseError && err.code === "invalid_port",
  );
});

test("round-trips serializeConfigToml -> parseConfigToml", () => {
  const original = {
    primary: 'me+"test"@example.com',
    alsoOpen: ["work@example.com", "family@example.com"],
    browserExtensions: true,
    browserPorts: [9222, 9223],
    appPath: "/opt/Bitwarden/bitwarden",
  };
  const serialized = serializeConfigToml(original, EN_BUNDLE.tomlComments);
  const reparsed = parseConfigToml(serialized);
  assert.deepEqual(reparsed, original);
});

test("parsePortsInput parses valid comma/space lists and rejects bad tokens", () => {
  assert.deepEqual(parsePortsInput("9222, 9223 9222"), { ok: true, ports: [9222, 9223] });
  assert.deepEqual(parsePortsInput(""), { ok: true, ports: [] });
  assert.deepEqual(parsePortsInput("9222, abc"), { ok: false, badToken: "abc" });
  assert.deepEqual(parsePortsInput("0"), { ok: false, badToken: "0" });
});
