<p align="center">
  <img src="desktop/bitwarden-unlock-both.svg" width="96" height="96" alt="bitwarden-unlock-both icon" />
</p>

# bitwarden-unlock-both

Unlock multiple **Bitwarden Desktop (Flatpak)** vaults — and optionally sync unlock/lock state with Chromium-based browser extensions — with a **single master password**, without storing passwords outside your primary vault.

Built in **TypeScript**, compiled to a single ~3.7 MB native Linux binary with [**`scriptc`**](https://scriptc.dev) (no Electron, no V8, no `libnode`), and a native **Qt6 Widgets** UI linked via `scriptc` Native FFI (`ffi_format: 6`).

<p align="center">
  <img src="docs/screenshots/unlock-en.png" width="46%" alt="Unlock tab (English)" />
  <img src="docs/screenshots/settings-en.png" width="46%" alt="Settings tab (English)" />
</p>

## Why?

If you use multiple Bitwarden accounts on Linux (for example, a personal `bitwarden.com` vault plus a self-hosted Vaultwarden org vault and a family vault):

- Bitwarden Desktop requires typing each master password separately.
- Browser extensions trigger a separate `polkit` prompt per account in each browser profile.

**`bitwarden-unlock-both`** asks for your primary vault's master password once, unlocks that vault inside Bitwarden Desktop, reads the matching login entries for your other accounts *inside* Bitwarden's own renderer process (so secondary passwords never leave Bitwarden), unlocks them, and optionally enables Bitwarden's shared unlock state so open browser extensions unlock automatically too.

## Features

- **Single native binary (~3.7 MB):** 100% statically compiled TypeScript + small C/C++ FFI archive (`libbw_native.a`), instant startup, zero runtime Node/Python dependencies.
- **Native Qt6 Widgets UI:** Automatically matches your Linux desktop theme (KDE Plasma Breeze dark/light, Wayland/X11) with automatic **English (LTR)** and **Hebrew (RTL)** localization via `LANG`/`LC_ALL` (or `--lang en|he`).
- **Live Unlock & Status Tab:** Instant focus password field, inline wrong-password retry without restarting Bitwarden, live status per vault, already-unlocked detection for open browser extensions, and 2-second auto-close on full success (with a "Keep Open" button).
- **Visual Settings Tab (`--settings`):** Discovers accounts from Bitwarden Desktop's `data.json` (emails & display names only), lets you toggle accounts and browser extension sharing, inspects open browsers live, and saves `~/.config/bitwarden-unlock-both/config.toml` (`0600`).
- **Zero-config local browser discovery:** Automatically discovers running Chromium/Edge/Chrome/Brave instances started with `--remote-debugging-port` via `/proc/<pid>/cmdline` (or uses explicit `browser_ports` if configured).

## Security Model

- **No password persistence:** Your primary master password is never written to disk, environment variables, logs, or CLI arguments. Normal launches of Bitwarden Desktop are untouched.
- **Secondary passwords stay inside Bitwarden:** Vault decryption and secondary unlocks run entirely inside Bitwarden Desktop's renderer; only `{ email, status }` crosses back.
- **Private `AF_UNIX` `socketpair`:** Bitwarden is launched with `--remote-debugging-pipe` over `socketpair(AF_UNIX, SOCK_STREAM)` on fd 3/4 — never `--remote-debugging-port` and never `pipe()` (which can be reopened via `/proc/<pid>/fd`).
- **Process hardening & memory wipe:** Calls `setrlimit(RLIMIT_CORE, 0)`, `prctl(PR_SET_DUMPABLE, 0)`, and sets `QT_ACCESSIBILITY=0` before Qt6 initializes. Password buffers are wiped with `explicit_bzero`. When the window closes, `execv` replaces the entire process image with a minimal `--hold` loop (`bitwarden-unlock-holder`) that keeps the socketpair open until Bitwarden exits.
- **Browser CDP trade-off:** Enabling `browser_extensions = true` talks to Chromium-based browsers that are already running with `--remote-debugging-port`. Note that any local debugging port is reachable by local processes; if you do not want that, set `browser_extensions = false` to unlock Bitwarden Desktop only.

## Caveats

- Targets **Linux (x86_64)** with **Bitwarden Desktop Flatpak** (`com.bitwarden.desktop`) and **Qt6**.
- Uses Bitwarden Desktop's internal `bitwardenAutomationDriver` (tested on `2026.11.2`) and the experimental `innovation-sprint-shared-unlock-part-2` feature flag for extension sync. Future Bitwarden updates may change these internals; if an update breaks automation, the app reports an error and you can unlock manually as usual.

## Configuration

Config file: `~/.config/bitwarden-unlock-both/config.toml` (also editable via the **Settings** tab or `bitwarden-unlock-both --settings`). See [`desktop/config.example.toml`](desktop/config.example.toml):

```toml
primary = "me@example.com"
also_open = ["work@example.com", "family@example.com"]
browser_extensions = true

# Optional: leave empty [] or omit to auto-detect running browsers via /proc.
browser_ports = []
```

## Build & Install

### Requirements (Linux)

- `clang`, `clang++`, `ar`, `pkg-config`
- Qt6 development headers (`qt6-base-dev` on Debian/Ubuntu)
- `nodejs` (>= 24) and `npm` (build-time only, for `scriptc`)
- Runtime: `flatpak` with `com.bitwarden.desktop`, `libQt6Widgets`, `libQt6Gui`, `libQt6Core`, `libQt6Svg`

### Build

```bash
npm install
node --test test/*.test.ts
./build.sh
```

### Install

```bash
sudo install -m 755 build/bitwarden-unlock-both /usr/local/bin/bitwarden-unlock-both
sudo install -m 644 desktop/bitwarden-unlock-both.desktop /usr/share/applications/bitwarden-unlock-both.desktop
sudo install -m 644 desktop/bitwarden-unlock-both.svg /usr/share/icons/hicolor/scalable/apps/bitwarden-unlock-both.svg
sudo gtk-update-icon-cache -f -t /usr/share/icons/hicolor
```

## CLI Options

- `bitwarden-unlock-both` — Open the Unlock tab
- `bitwarden-unlock-both --settings` — Open directly on the Settings tab
- `bitwarden-unlock-both --config <path>` — Use a custom config file
- `bitwarden-unlock-both --lang en|he` — Override automatic locale detection
- `bitwarden-unlock-both -- <args...>` — Pass extra arguments to `com.bitwarden.desktop`

## License

[MIT](LICENSE)
