# AGENTS.md — bitwarden-unlock-both

Native Linux desktop utility that unlocks multiple Bitwarden Desktop (Flatpak) vaults and browser extensions with a single master password. Written in TypeScript, compiled statically with `scriptc` 0.6.0, with a native Qt6 Widgets GUI linked via Native FFI (`ffi_format: 6`).

## Architecture Rules

- **Pure core vs I/O:** Modules under `src/*/core/` must remain synchronous and side-effect-free (enforced by `test/purity.test.ts`).
- **Centralized i18n:** All UI strings live in `src/i18n/` (`en.ts`, `he.ts`) and are passed to Qt6 as JSON; keep `native/bw_qt.cpp` free of hardcoded user-facing strings.
- **No `libnode`:** Keep TypeScript code statically analyzable by `scriptc` (`scriptc coverage src/main.ts --ffi ffi.json --fail-on=blockers`).

## Security Invariants (Do Not Break)

- Never replace the private `AF_UNIX` `socketpair` on fd 3/4 with `--remote-debugging-port` or regular `pipe()`.
- Keep `RLIMIT_CORE = 0`, `prctl(PR_SET_DUMPABLE, 0)`, and `QT_ACCESSIBILITY = 0` enabled before initializing Qt6.
- Never write passwords to disk, logs, stdout/stderr, or command-line arguments. Wipe buffers with `explicit_bzero` and replace the process image via `execv(..., "--hold", ...)` when handing over the socketpair.
- Always write `config.toml` with `0600` permissions.

## Commands

- Unit & purity tests (Node 24+): `node --test test/*.test.ts`
- Native build (Linux x64 with `clang`, `clang++`, `pkg-config`, `qt6-base-dev`, `nodejs` >=24): `./build.sh`
- System install:
  - `sudo install -m 755 build/bitwarden-unlock-both /usr/local/bin/bitwarden-unlock-both`
  - `sudo install -m 644 desktop/bitwarden-unlock-both.desktop /usr/share/applications/bitwarden-unlock-both.desktop`
  - `sudo install -m 644 desktop/bitwarden-unlock-both.svg /usr/share/icons/hicolor/scalable/apps/bitwarden-unlock-both.svg`
