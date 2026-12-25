import type { TomlCommentSet } from "../config/core/toml.ts";

export type Locale = "en" | "he";

export interface UiLabels {
  windowTitle: string;
  tabUnlock: string;
  tabSettings: string;
  unlockHeading: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  togglePasswordTooltip: string;
  unlockButton: string;
  unlockingButton: string;
  closeButton: string;
  cancelButton: string;
  stayOpenButton: string;
  settingsAccountsGroup: string;
  settingsPrimaryLabel: string;
  settingsAlsoOpenLabel: string;
  settingsAddAccountPlaceholder: string;
  settingsAddAccountButton: string;
  settingsBrowsersGroup: string;
  settingsBrowserExtensionsCheck: string;
  settingsPortsLabel: string;
  settingsPortsPlaceholder: string;
  settingsSecurityNote: string;
  settingsOpenBrowsersLabel: string;
  refreshButton: string;
  saveSettingsButton: string;
}

export interface Messages {
  subtitleNoConfig: string;
  subtitlePrimaryOnly: (primary: string) => string;
  subtitleWithAlso: (primary: string, count: number) => string;
  emptyPasswordError: string;
  passwordTooLongError: string;
  wrongPrimaryPassword: string;
  noPrimaryAccount: string;
  configErrorPrefix: string;
  unknownConfigKey: (key: string) => string;
  invalidConfigValue: (key: string) => string;
  invalidListValue: (key: string) => string;
  invalidPortValue: (raw: string) => string;
  syntaxErrorAtLine: (line: number) => string;
  stepStopping: string;
  stepStarting: string;
  stepAttaching: string;
  stepSyncExtensions: string;
  stepUnlocking: string;
  appAlreadyRunningInfo: string;
  statusPending: string;
  statusOpenInExtension: (browsers: string[]) => string;
  statusOpen: string;
  statusNoItem: string;
  statusWrongPassword: string;
  statusLoggedOut: string;
  allOpenSuccess: string;
  partialUnlockWarning: string;
  unlockFailedPrefix: string;
  countdownSeconds: (secs: number) => string;
  browserWarningMissingNative: (port: number, emails: string[]) => string;
  browserWarningError: (port: number, detail: string) => string;
  browserRowReady: (browserName: string, port: number, profileCount: number) => string;
  browserRowNotRunning: (port: number) => string;
  browserRowNoExtensions: (browserName: string, port: number) => string;
  browserProfileSummary: (
    browserName: string,
    port: number,
    emails: string[],
    nativeAllowed: boolean,
  ) => string;
  noBrowsersDetected: string;
  settingsSaved: string;
  settingsSaveFailed: (detail: string) => string;
  settingsPrimaryRequired: string;
  configPathPrefix: (path: string) => string;
}

export interface TranslationBundle {
  locale: Locale;
  rtl: boolean;
  labels: UiLabels;
  tomlComments: TomlCommentSet;
  messages: Messages;
}
