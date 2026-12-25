export {
  type AccountUnlockEntry,
  type AccountUnlockStatus,
  type BrowserPortScan,
  type BrowserProblem,
  type BrowserProfileState,
  type UnlockRunResult,
  collectUnlockedExtensionBrowsers,
  configuredTargetEmails,
  evaluateBrowserProblems,
  normalizeEmail,
  parseUnlockRawResult,
  shouldAutoClose,
} from "./core/evaluation.ts";
export {
  type CmdlineDebugInfo,
  extractDebugPortsFromCmdline,
  parseDevToolsActivePort,
  resolveTargetPorts,
} from "./core/port-discovery.ts";
export {
  BITWARDEN_EXTENSION_IDS,
  BITWARDEN_FLATPAK_APP,
  JS_INSPECT_EXTENSION,
  JS_SET_APP_FLAG,
  JS_SET_EXTENSION_FLAG,
  JS_UNLOCK,
  SHARED_UNLOCK_FLAG,
  isBitwardenExtensionServiceWorker,
} from "./core/scripts.ts";
export { applyBrowserExtensions, inspectBrowsers } from "./io/browsers.ts";
export { isBitwardenFlatpakRunning, stopBitwardenFlatpak } from "./io/flatpak.ts";
export { discoverLocalBrowserPorts } from "./io/port-discovery.ts";
export { BitwardenSession, type ProgressStep } from "./io/runner.ts";
