<p align="center">
  <img src="desktop/bitwarden-unlock-both.svg" width="96" height="96" alt="bitwarden-unlock-both icon" />
</p>

# bitwarden-unlock-both

Unlock multiple **Bitwarden Desktop** vaults — and optionally sync unlock/lock state with Chromium-based browser extensions — with a **single master password**, without storing passwords outside your primary vault.

Built in **TypeScript** following a strict **Functional Core / Imperative Shell** architecture, compiled to a single ~3.8 MB native binary with [**`scriptc`**](https://scriptc.dev) (no Electron, no V8, no `libnode`), using native **Qt6 Widgets** on Linux and native **AppKit** on macOS via `scriptc` Native FFI.

<p align="center">
  <img src="docs/screenshots/unlock-en.png" width="46%" alt="Unlock tab (English)" />
  <img src="docs/screenshots/settings-en.png" width="46%" alt="Settings tab (English)" />
</p>

## Why?

If you use multiple Bitwarden accounts (for example, a personal `bitwarden.com` vault plus a self-hosted Vaultwarden org vault and a family vault):

- Bitwarden Desktop requires typing each master password separately.
- Browser extensions prompt separately per account in each browser profile.

**`bitwarden-unlock-both`** asks for your primary vault's master password once, unlocks that vault inside Bitwarden Desktop, reads the matching login entries for your other accounts *inside* Bitwarden's own renderer process (so secondary passwords never leave Bitwarden), unlocks them, and optionally enables Bitwarden's shared unlock state so open browser extensions unlock automatically too.

## Supported Platforms & Bitwarden Sources

| Platform | Native UI | Bitwarden Desktop Sources Auto-Detected |
|---|---|---|
| **Linux** (x64) | Qt6 Widgets (matches KDE/system dark & light theme, Wayland/X11) | Native packages (`.deb` / `.rpm` / Arch / `/opt/Bitwarden/bitwarden` / `PATH`), **Flatpak** (`com.bitwarden.desktop`), **Snap** (`/snap/bin/bitwarden`), **AppImage** (`~/Applications/Bitwarden*.AppImage`, `~/.local/bin/Bitwarden*.AppImage`), or custom `--app` / `app_path` |
| **macOS** (Apple Silicon & Intel) | AppKit (standalone binary — zero Homebrew/Qt runtime needed) | Direct DMG install (`/Applications/Bitwarden.app`, `~/Applications/Bitwarden.app`), or custom `--app` / `app_path` |

On machines with multiple Bitwarden installs, the source with the most recently updated `data.json` is chosen automatically. You can override it anytime via `--app <path>`, `BITWARDEN_APP_PATH`, or `app_path` in `config.toml`.

## Features

- **Single native binary (~3.8 MB):** 100% statically compiled TypeScript + small native C/C++/ObjC++ FFI archive (`libbw_native.a`), instant startup, zero runtime Node/Python dependencies.
- **Native UI with automatic localization:** Automatic **English (LTR)** and **Hebrew (RTL)** via `LANG`/`LC_ALL` (or `--lang en|he`).
- **Live Unlock & Status Tab:** Instant password focus, inline wrong-password retry without restarting Bitwarden, live status per vault, already-unlocked detection for open browser extensions, and 2-second auto-close on full success (with a "Keep Open" button).
- **Visual Settings Tab (`--settings`):** Discovers accounts from Bitwarden Desktop's `data.json` (emails & display names only), lets you toggle accounts and browser extension sharing, inspects open browsers live, and saves `config.toml` (`0600`).
- **Zero-config local browser discovery:** Automatically discovers running Chromium/Edge/Chrome/Brave/Vivaldi/Arc instances started with `--remote-debugging-port` (via `/proc` on Linux or `ps` on macOS, plus `DevToolsActivePort` for dynamic port `0`), or uses explicit `browser_ports` if configured.

## Security Model

- **No password persistence:** Your primary master password is never written to disk, environment variables, logs, or CLI arguments. Normal launches of Bitwarden Desktop are untouched.
- **Secondary passwords stay inside Bitwarden:** Vault decryption and secondary unlocks run entirely inside Bitwarden Desktop's renderer; only `{ email, status }` crosses back.
- **Private `AF_UNIX` `socketpair`:** Bitwarden is launched with `--remote-debugging-pipe` over `socketpair(AF_UNIX, SOCK_STREAM)` on fd 3/4 — never `--remote-debugging-port` and never `pipe()` (which can be reopened via `/proc/<pid>/fd` on Linux).
- **Process hardening & memory wipe:** Calls `setrlimit(RLIMIT_CORE, 0)`, `prctl(PR_SET_DUMPABLE, 0)` (Linux) or `ptrace(PT_DENY_ATTACH, 0, 0, 0)` (macOS), and `QT_ACCESSIBILITY=0` (Linux Qt6). Password buffers are wiped with `explicit_bzero` / `memset_s`. When the window closes, `execl` replaces the entire process image with a minimal `--hold` loop (`bitwarden-unlock-holder`) that keeps the socketpair open until Bitwarden exits.
- **Browser CDP trade-off:** Enabling `browser_extensions = true` talks to Chromium-based browsers already running with `--remote-debugging-port`. Any local debugging port is reachable by local processes; if you do not want that, set `browser_extensions = false` to unlock Bitwarden Desktop only.

## Caveats

- **Sandboxed installs:** On macOS, use the direct DMG download from bitwarden.com (Mac App Store builds run in App Sandbox, which can restrict `--remote-debugging-pipe`). On Linux, strict Snap confinement may similarly restrict inherited pipe file descriptors compared to Flatpak, `.deb`/`.rpm`, or AppImage.
- **Unsigned macOS CI binaries:** Artifacts built in GitHub Actions are not Apple-notarized; remove the quarantine attribute with `xattr -d com.apple.quarantine ./bitwarden-unlock-both` before first launch.
- **Bitwarden internals:** Uses Bitwarden Desktop's internal `bitwardenAutomationDriver` (tested on `2026.11.2`) and the experimental `innovation-sprint-shared-unlock-part-2` feature flag for extension sync. If a future Bitwarden update changes these internals, the app reports an error and you can unlock manually as usual.

## Configuration

- **Linux:** `~/.config/bitwarden-unlock-both/config.toml` (or `$XDG_CONFIG_HOME/bitwarden-unlock-both/config.toml`)
- **macOS:** `~/Library/Application Support/bitwarden-unlock-both/config.toml` (or `$XDG_CONFIG_HOME/bitwarden-unlock-both/config.toml`)

See [`desktop/config.example.toml`](desktop/config.example.toml):

```toml
primary = "me@example.com"
also_open = ["work@example.com", "family@example.com"]
browser_extensions = true

# Optional: leave empty [] or omit to auto-detect running browsers.
browser_ports = []

# Optional: override auto-detected Bitwarden Desktop installation.
# app_path = "/opt/Bitwarden/bitwarden"
```

## Build & Install

### Requirements

- **Common (build-time):** `clang`, `clang++`, `ar`, `nodejs` (>= 24), `npm`
- **Linux:** `pkg-config`, Qt6 development headers (`qt6-base-dev` on Debian/Ubuntu); runtime Qt6 libraries (`libQt6Widgets`, `libQt6Gui`, `libQt6Core`, `libQt6Svg`)
- **macOS:** Xcode Command Line Tools (`xcode-select --install`); **zero** external runtime dependencies (links directly against system `AppKit` & `Foundation`)

### Build & Checks

```bash
npm install          # installs dev tools + activates .githooks/pre-commit
npm run check        # Biome lint/format + tsc + dependency-cruiser + all tests
./build.sh           # builds Linux (Qt6) or macOS (AppKit) native binary
```

### Linux Install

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
- `bitwarden-unlock-both --app <path>` — Override auto-detected Bitwarden Desktop binary, AppImage, `.app`, or `flatpak`
- `bitwarden-unlock-both --lang en|he` — Override automatic locale detection
- `bitwarden-unlock-both -- <args...>` — Pass extra arguments to Bitwarden Desktop

## License

[MIT](LICENSE)
