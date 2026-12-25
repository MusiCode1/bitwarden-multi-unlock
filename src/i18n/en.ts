import type { TranslationBundle } from "../contract/index.ts";

export const EN_BUNDLE: TranslationBundle = {
  locale: "en",
  rtl: false,
  labels: {
    windowTitle: "Unlock Bitwarden Vaults",
    tabUnlock: "Unlock",
    tabSettings: "Settings",
    unlockHeading: "Unlock Bitwarden Vaults",
    passwordLabel: "Primary vault master password:",
    passwordPlaceholder: "Enter master password and press Enter",
    togglePasswordTooltip: "Show or hide password",
    unlockButton: "Unlock Vaults",
    unlockingButton: "Unlocking...",
    closeButton: "Close",
    cancelButton: "Cancel",
    stayOpenButton: "Keep Open",
    settingsAccountsGroup: "Accounts to Unlock",
    settingsPrimaryLabel: "Primary account (password you type):",
    settingsAlsoOpenLabel: "Additional accounts (passwords retrieved from primary vault):",
    settingsAddAccountPlaceholder: "Add email address...",
    settingsAddAccountButton: "Add",
    settingsBrowsersGroup: "Browser Extensions",
    settingsBrowserExtensionsCheck: "Share unlock and lock state with browser extensions",
    settingsPortsLabel: "Debugging ports:",
    settingsPortsPlaceholder: "Empty = auto-detect (e.g. 9222)",
    settingsSecurityNote:
      "Security note: local browser debugging ports are reachable by any local process. While an extension is unlocked, local processes can read its vault.",
    settingsOpenBrowsersLabel: "Detected browsers:",
    refreshButton: "Refresh",
    saveSettingsButton: "Save Settings",
  },
  tomlComments: {
    header: "# Settings for bitwarden-unlock-both. Changes apply on the next unlock.",
    primary: "# Primary account whose master password you type.",
    alsoOpen1: "# Additional accounts to unlock. Each password is read from the primary vault",
    alsoOpen2:
      "# using matching username and server host. The account must be logged in to Desktop.",
    browserExtensions:
      "# true: also enable shared unlock/lock with browser extensions. false: disable it.",
    browserPorts:
      "# Optional local browser CDP ports. Leave empty [] or omit to auto-detect running browsers.",
    appPath:
      "# Optional explicit path to the Bitwarden Desktop binary or AppImage. Leave unset to auto-detect.",
  },
  messages: {
    subtitleNoConfig:
      "Unlocks the first bitwarden.com account and any other logged-in account with a stored login.",
    subtitlePrimaryOnly: (primary: string): string => `Primary account: ${primary}`,
    subtitleWithAlso: (primary: string, count: number): string =>
      count === 1 ? `${primary} + 1 more vault` : `${primary} + ${count} more vaults`,
    emptyPasswordError: "Please enter a password.",
    passwordTooLongError: "Password exceeds the supported length limit.",
    wrongPrimaryPassword: "Incorrect password. Try again.",
    noPrimaryAccount: "No matching logged-in primary account found in Bitwarden Desktop.",
    configErrorPrefix: "Invalid config file:",
    unknownConfigKey: (key: string): string => `Unknown setting: ${key}`,
    invalidConfigValue: (key: string): string => `Invalid value for: ${key}`,
    invalidListValue: (key: string): string => `Invalid item in list: ${key}`,
    invalidPortValue: (raw: string): string => `Invalid port: ${raw}`,
    syntaxErrorAtLine: (line: number): string => `Syntax error on line ${line}`,
    stepStopping: "Stopping existing Bitwarden instance...",
    stepStarting: "Launching Bitwarden with private control channel...",
    stepAttaching: "Waiting for Bitwarden to become ready...",
    stepSyncExtensions: "Syncing shared unlock with browser extensions...",
    stepUnlocking: "Unlocking vaults...",
    appAlreadyRunningInfo:
      'Bitwarden is already running; clicking "Unlock Vaults" will restart it.',
    statusPending: "Waiting to unlock",
    statusOpenInExtension: (browsers: string[]): string =>
      browsers.length > 0
        ? `Unlocked in extension (${browsers.join(", ")})`
        : "Unlocked in extension",
    statusOpen: "Unlocked",
    statusNoItem: "No matching password found in primary vault",
    statusWrongPassword: "Stored password did not match",
    statusLoggedOut: "Not logged in to Bitwarden Desktop",
    allOpenSuccess: "All vaults unlocked successfully.",
    partialUnlockWarning: "Unlock finished with notices — check the list below.",
    unlockFailedPrefix: "Automatic unlock failed — you can unlock manually:",
    countdownSeconds: (secs: number): string =>
      secs === 1
        ? "Closing automatically in 1 second..."
        : `Closing automatically in ${secs} seconds...`,
    browserWarningMissingNative: (port: number, emails: string[]): string =>
      `Browser on port ${port} has a profile (${emails.join(", ")}) where the extension lacks nativeMessaging permission.`,
    browserWarningError: (port: number, detail: string): string =>
      `Browser on port ${port}: ${detail}`,
    browserRowReady: (browserName: string, port: number, profileCount: number): string =>
      profileCount === 1
        ? `${browserName} (port ${port}): 1 profile with Bitwarden extension`
        : `${browserName} (port ${port}): ${profileCount} profiles with Bitwarden extension`,
    browserRowNotRunning: (port: number): string => `Port ${port}: browser not running`,
    browserRowNoExtensions: (browserName: string, port: number): string =>
      `${browserName} (port ${port}): no active Bitwarden extension profiles found`,
    browserProfileSummary: (
      browserName: string,
      port: number,
      emails: string[],
      nativeAllowed: boolean,
    ): string => {
      const who = emails.length > 0 ? emails.join(", ") : "no logged-in accounts";
      const perm = nativeAllowed ? "desktop integration allowed" : "missing desktop permission";
      return `${browserName} (${port}) — ${who} · ${perm}`;
    },
    noBrowsersDetected: "No running browsers with a local debugging port were detected.",
    settingsSaved: "Settings saved.",
    settingsSaveFailed: (detail: string): string => `Failed to save settings: ${detail}`,
    settingsPrimaryRequired: "Please select or enter a primary account.",
    configPathPrefix: (path: string): string => `Config file: ${path}`,
  },
};
