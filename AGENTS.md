# AGENTS.md — bitwarden-unlock-both

Cross-platform native desktop utility (Linux & macOS) that unlocks multiple Bitwarden Desktop vaults and Chromium-based browser extensions with a single master password. Written in TypeScript, compiled statically with `scriptc` 0.6.0, with a native Qt6 Widgets UI on Linux (`ffi.linux.json`, `ffi_format: 6`) and a native AppKit UI on macOS (`ffi.darwin.json`, `ffi_format: 7`).

## Architecture Rules (Enforced Automatically)

- **Functional Core / Imperative Shell (`code-structure`):**
  - `src/contract/`: pure shared domain types and typed errors (`ConfigParseError`, `CdpError`, `UnlockError`). Imports only `src/contract/`.
  - `src/<feature>/core/`: synchronous, side-effect-free pure logic (`config`, `cdp`, `unlock`, `ui`). Imports only its own `core/` and `src/contract/`. Zero exemptions in `test/purity.test.ts`.
  - `src/<feature>/ports.ts`: narrow port interfaces (`import type` from own `core/` and `src/contract/` only).
  - `src/<feature>/io/`: platform adapters and effect orchestration injecting `ports.ts` (tested with fake ports in `test/orchestration.test.ts`).
  - `src/<feature>/index.ts`: narrow public API; cross-feature imports never reach into internal files.
  - `src/main.ts`: thin wiring shell only; UI/state decisions live in `src/ui/core/controller.ts`.
- **Centralized i18n:** All UI strings live in `src/i18n/` (`en.ts`, `he.ts`) and are passed to native UIs as JSON; keep `native/` free of hardcoded user-facing strings.
- **No `libnode`:** Keep TypeScript 100% statically analyzable by `scriptc` (`--fail-on=blockers`, zero `SC6014` key-order warnings).

## Security Invariants (Do Not Break)

- Never replace the private `AF_UNIX` `socketpair` on fd 3/4 with `--remote-debugging-port` or regular `pipe()`.
- Keep `RLIMIT_CORE = 0`, `prctl(PR_SET_DUMPABLE, 0)` (Linux) / `ptrace(PT_DENY_ATTACH, 0, 0, 0)` (macOS), and `QT_ACCESSIBILITY = 0` (Linux Qt6) enabled before initializing GUI toolkits.
- Never write passwords to disk, logs, stdout/stderr, or command-line arguments. Wipe buffers with `explicit_bzero` (Linux) / `memset_s` (macOS) and replace the process image via `execl(..., "--hold", ...)` when handing over the socketpair.
- Always write `config.toml` with `0600` permissions via atomic temp file + rename.

## Quality Gates & Commands

Git hooks live in `.githooks/pre-commit` (activated automatically by `npm install` via `prepare`).

- Full check (Biome lint + format, TypeScript strict typecheck, `dependency-cruiser` boundary check, all unit/orchestration/purity/i18n tests): `npm run check`
- Individual checks: `npm run lint`, `npm run typecheck`, `npm run arch`, `npm test`
- Native build (Linux x64 with Qt6 or macOS arm64/x64 with Xcode CLT AppKit): `./build.sh`
- Linux system install:
  - `sudo install -m 755 build/bitwarden-unlock-both /usr/local/bin/bitwarden-unlock-both`
  - `sudo install -m 644 desktop/bitwarden-unlock-both.desktop /usr/share/applications/bitwarden-unlock-both.desktop`
  - `sudo install -m 644 desktop/bitwarden-unlock-both.svg /usr/share/icons/hicolor/scalable/apps/bitwarden-unlock-both.svg`
