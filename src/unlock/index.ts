export {
  configuredTargetEmails,
  evaluateBrowserProblems,
  shouldAutoClose,
} from "./core/evaluation.ts";
export { resolveTargetPorts } from "./core/port-discovery.ts";
export { createBrowserSync, createDefaultBrowserCdpPort } from "./io/browsers.ts";
export { createLinuxDesktopApp } from "./io/linux-app.ts";
export { createMacosDesktopApp } from "./io/macos-app.ts";
export {
  createLinuxBrowserDiscovery,
  createMacosBrowserDiscovery,
} from "./io/port-discovery.ts";
export { type BitwardenSessionPorts, createBitwardenSession } from "./io/runner.ts";
export type {
  BrowserCdpConnectPort,
  BrowserDiscoveryPort,
  BrowserSyncService,
  DesktopAppPort,
  UnlockCdpChannel,
  UnlockClockPort,
  UnlockSession,
} from "./ports.ts";
