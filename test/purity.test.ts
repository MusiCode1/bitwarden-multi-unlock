import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function collectFiles(dir: string, predicate: (path: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectFiles(full, predicate));
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

const FORBIDDEN_IN_CORE: Array<{ label: string; pattern: RegExp }> = [
  { label: "node:* import", pattern: /from\s+["']node:/ },
  { label: "io/ import", pattern: /from\s+["'][^"']*\/io\// },
  { label: "async keyword", pattern: /\basync\b/ },
  { label: "await keyword", pattern: /\bawait\b/ },
  { label: "Promise", pattern: /\bPromise\b/ },
  { label: "fetch", pattern: /\bfetch\s*\(/ },
  { label: "WebSocket", pattern: /\bWebSocket\b/ },
  { label: "setTimeout", pattern: /\bsetTimeout\b/ },
  { label: "setInterval", pattern: /\bsetInterval\b/ },
  { label: "Date", pattern: /\bDate\b/ },
  { label: "process", pattern: /\bprocess\b/ },
  { label: "console", pattern: /\bconsole\b/ },
  { label: "Math.random", pattern: /\bMath\.random\b/ },
];

test("src/*/core/ files remain pure and synchronous (excluding embedded browser/app JS strings)", () => {
  const coreFiles = collectFiles(join(REPO_ROOT, "src"), (p) => p.includes("/core/") && p.endsWith(".ts"));
  assert.ok(coreFiles.length > 0);
  for (const file of coreFiles) {
    // scripts.ts holds string literals evaluated remotely inside Bitwarden/extension.
    if (file.endsWith("/unlock/core/scripts.ts")) continue;
    const text = readFileSync(file, "utf8");
    for (const rule of FORBIDDEN_IN_CORE) {
      assert.equal(
        rule.pattern.test(text),
        false,
        `${file} violates core purity rule: ${rule.label}`,
      );
    }
  }
});

test("no hardcoded Hebrew strings outside src/i18n/", () => {
  const codeFiles = [
    ...collectFiles(join(REPO_ROOT, "src"), (p) => p.endsWith(".ts") && !p.includes("/i18n/")),
    ...collectFiles(join(REPO_ROOT, "native"), (p) => p.endsWith(".c") || p.endsWith(".cpp")),
  ];
  const hebrew = /[\u0590-\u05FF]/;
  for (const file of codeFiles) {
    const text = readFileSync(file, "utf8");
    assert.equal(hebrew.test(text), false, `${file} must not contain hardcoded Hebrew strings`);
  }
});
