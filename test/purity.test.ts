import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function collectFiles(dir: string, predicate: (path: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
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

const FORBIDDEN_IN_PURE =
  /\b(fetch|WebSocket|XMLHttpRequest|setTimeout|setInterval|setImmediate|Date|performance|process|Buffer|console|crypto|globalThis|window|document|require|async|await|Promise)\b|Math\.random/;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
}

function getPureDirectories(): string[] {
  const srcRoot = join(REPO_ROOT, "src");
  const dirs: string[] = [];
  if (existsSync(join(srcRoot, "contract"))) {
    dirs.push(join(srcRoot, "contract"));
  }
  for (const entry of readdirSync(srcRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const coreDir = join(srcRoot, entry.name, "core");
    if (existsSync(coreDir)) {
      dirs.push(coreDir);
    }
  }
  return dirs;
}

test("all src/*/core/ and src/contract/ files are pure, synchronous, and stay within boundaries (zero exemptions)", () => {
  const pureDirs = getPureDirectories();
  const contractDir = resolve(REPO_ROOT, "src", "contract");
  assert.ok(pureDirs.length >= 5, "expected contract + feature core directories");

  let checkedCount = 0;
  for (const dir of pureDirs) {
    const resolvedDir = resolve(dir);
    const files = collectFiles(dir, (p) => p.endsWith(".ts"));
    for (const file of files) {
      checkedCount += 1;
      const rel = relative(REPO_ROOT, file);
      const code = stripComments(readFileSync(file, "utf8"));
      const match = FORBIDDEN_IN_PURE.exec(code);
      assert.equal(
        match,
        null,
        `${rel} violates core purity rule: forbidden identifier "${match?.[0] ?? ""}"`,
      );

      for (const [, spec] of code.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        if (!spec) continue;
        assert.ok(
          spec.startsWith("."),
          `${rel} must not import external/runtime specifier "${spec}"`,
        );
        const target = resolve(dirname(file), spec);
        const inOwnDir = target === resolvedDir || target.startsWith(`${resolvedDir}/`);
        const inContract = target === contractDir || target.startsWith(`${contractDir}/`);
        assert.ok(
          inOwnDir || inContract,
          `${rel} imports "${spec}" outside its own core/ and src/contract/`,
        );
      }
    }
  }
  assert.ok(checkedCount >= 10, "expected to check all pure core and contract files");
});

test("no hardcoded Hebrew strings outside src/i18n/", () => {
  const codeFiles = [
    ...collectFiles(join(REPO_ROOT, "src"), (p) => p.endsWith(".ts") && !p.includes("/i18n/")),
    ...collectFiles(
      join(REPO_ROOT, "native"),
      (p) => p.endsWith(".c") || p.endsWith(".cpp") || p.endsWith(".mm") || p.endsWith(".h"),
    ),
  ];
  const hebrew = /[\u0590-\u05FF]/;
  for (const file of codeFiles) {
    const text = readFileSync(file, "utf8");
    assert.equal(
      hebrew.test(text),
      false,
      `${relative(REPO_ROOT, file)} must not contain hardcoded Hebrew strings`,
    );
  }
});
