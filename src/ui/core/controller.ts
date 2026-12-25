import type {
  BrowserPortScan,
  BrowserProblem,
  DiscoveredAccount,
  ProgressStep,
  TranslationBundle,
  UiEvent,
  UiStatePatch,
  UnlockConfig,
  UnlockRunResult,
} from "../../contract/index.ts";
import {
  buildIdleBanner,
  buildIdleRows,
  buildResultRows,
  buildSettingsBrowserLines,
  buildSettingsPayload,
  buildSubtitle,
  stepLabel,
} from "./state.ts";

export const AUTO_CLOSE_DELAY_MS = 2000;

export interface AppState {
  config: UnlockConfig;
  configError: string;
  discovered: DiscoveredAccount[];
  latestScans: BrowserPortScan[];
  busyUnlock: boolean;
  completedSuccessfully: boolean;
  autoCloseAtMs: number | null;
  lastCountdownSecs: number;
}

export type PasswordAttempt = { ok: true; value: string } | { ok: false; tooLong: boolean };

export type ParsedPortsResult = { ok: true; ports: number[] } | { ok: false; badToken: string };

export function createInitialAppState(
  config: UnlockConfig,
  configError: string,
  discovered: DiscoveredAccount[],
): AppState {
  return {
    config,
    configError,
    discovered,
    latestScans: [],
    busyUnlock: false,
    completedSuccessfully: false,
    autoCloseAtMs: null,
    lastCountdownSecs: -1,
  };
}

export function buildInitialIdlePatch(
  state: AppState,
  appRunning: boolean,
  displayConfigPath: string,
  t: TranslationBundle,
): UiStatePatch {
  const banner = buildIdleBanner(state.configError, appRunning, t);
  return {
    subtitle: buildSubtitle(state.config, t),
    busy: false,
    doneMode: false,
    bannerText: banner.text,
    bannerKind: banner.kind,
    countdownText: "",
    rows: buildIdleRows(state.config, state.latestScans, t),
    settings: buildSettingsPayload(state.config, state.discovered),
    browsers: buildSettingsBrowserLines(state.latestScans, t),
    configPath: t.messages.configPathPrefix(displayConfigPath),
  };
}

export function decideBrowserRefresh(
  state: AppState,
  scans: BrowserPortScan[],
  t: TranslationBundle,
): { nextState: AppState; patch: UiStatePatch } {
  const nextState: AppState = {
    config: state.config,
    configError: state.configError,
    discovered: state.discovered,
    latestScans: scans,
    busyUnlock: state.busyUnlock,
    completedSuccessfully: state.completedSuccessfully,
    autoCloseAtMs: state.autoCloseAtMs,
    lastCountdownSecs: state.lastCountdownSecs,
  };
  const browsers = buildSettingsBrowserLines(scans, t);
  if (!state.busyUnlock && !state.completedSuccessfully) {
    return {
      nextState,
      patch: {
        browsers,
        rows: buildIdleRows(state.config, scans, t),
      },
    };
  }
  return { nextState, patch: { browsers } };
}

export function decideStartUnlock(
  state: AppState,
  attempt: PasswordAttempt,
  t: TranslationBundle,
):
  | { kind: "ignore" }
  | { kind: "reject"; nextState: AppState; patch: UiStatePatch }
  | { kind: "proceed"; password: string; nextState: AppState; patch: UiStatePatch } {
  if (state.busyUnlock || state.completedSuccessfully) {
    return { kind: "ignore" };
  }
  const clearedCountdown: AppState = {
    config: state.config,
    configError: state.configError,
    discovered: state.discovered,
    latestScans: state.latestScans,
    busyUnlock: state.busyUnlock,
    completedSuccessfully: state.completedSuccessfully,
    autoCloseAtMs: null,
    lastCountdownSecs: -1,
  };

  if (!attempt.ok) {
    return {
      kind: "reject",
      nextState: clearedCountdown,
      patch: {
        bannerText: attempt.tooLong
          ? t.messages.passwordTooLongError
          : t.messages.emptyPasswordError,
        bannerKind: "error",
        focusPassword: true,
      },
    };
  }
  if (attempt.value.length === 0) {
    return {
      kind: "reject",
      nextState: clearedCountdown,
      patch: {
        bannerText: t.messages.emptyPasswordError,
        bannerKind: "error",
        focusPassword: true,
      },
    };
  }

  const nextState: AppState = {
    config: state.config,
    configError: state.configError,
    discovered: state.discovered,
    latestScans: state.latestScans,
    busyUnlock: true,
    completedSuccessfully: false,
    autoCloseAtMs: null,
    lastCountdownSecs: -1,
  };

  return {
    kind: "proceed",
    password: attempt.value,
    nextState,
    patch: {
      busy: true,
      bannerText: "",
      countdownText: "",
      rows: [{ icon: "⏳", kind: "idle", title: t.messages.stepStarting, detail: "" }],
    },
  };
}

export function buildProgressPatch(step: ProgressStep, t: TranslationBundle): UiStatePatch {
  return {
    rows: [{ icon: "⏳", kind: "idle", title: stepLabel(step, t), detail: "" }],
  };
}

export function decideUnlockResult(
  state: AppState,
  result: UnlockRunResult,
  scans: BrowserPortScan[],
  problems: BrowserProblem[],
  allOk: boolean,
  nowMs: number,
  t: TranslationBundle,
): { nextState: AppState; patch: UiStatePatch } {
  if (result.kind === "primary-failed") {
    return {
      nextState: {
        config: state.config,
        configError: state.configError,
        discovered: state.discovered,
        latestScans: state.latestScans,
        busyUnlock: false,
        completedSuccessfully: false,
        autoCloseAtMs: null,
        lastCountdownSecs: -1,
      },
      patch: {
        busy: false,
        doneMode: false,
        bannerText: t.messages.wrongPrimaryPassword,
        bannerKind: "error",
        clearPassword: true,
        focusPassword: true,
        rows: buildIdleRows(state.config, state.latestScans, t),
      },
    };
  }

  if (result.kind === "no-primary") {
    return {
      nextState: {
        config: state.config,
        configError: state.configError,
        discovered: state.discovered,
        latestScans: state.latestScans,
        busyUnlock: false,
        completedSuccessfully: false,
        autoCloseAtMs: null,
        lastCountdownSecs: -1,
      },
      patch: {
        busy: false,
        doneMode: true,
        bannerText: t.messages.noPrimaryAccount,
        bannerKind: "error",
        rows: [],
      },
    };
  }

  const countdownSecs = Math.ceil(AUTO_CLOSE_DELAY_MS / 1000);
  return {
    nextState: {
      config: state.config,
      configError: state.configError,
      discovered: state.discovered,
      latestScans: scans,
      busyUnlock: false,
      completedSuccessfully: allOk,
      autoCloseAtMs: allOk ? nowMs + AUTO_CLOSE_DELAY_MS : null,
      lastCountdownSecs: allOk ? countdownSecs : -1,
    },
    patch: {
      busy: false,
      doneMode: true,
      bannerText: allOk ? t.messages.allOpenSuccess : t.messages.partialUnlockWarning,
      bannerKind: allOk ? "ok" : "warn",
      rows: buildResultRows(result.accounts, problems, t),
      browsers: buildSettingsBrowserLines(scans, t),
      countdownText: allOk ? t.messages.countdownSeconds(countdownSecs) : "",
    },
  };
}

export function decideUnlockException(
  state: AppState,
  detail: string,
  t: TranslationBundle,
): { nextState: AppState; patch: UiStatePatch } {
  return {
    nextState: {
      config: state.config,
      configError: state.configError,
      discovered: state.discovered,
      latestScans: state.latestScans,
      busyUnlock: false,
      completedSuccessfully: false,
      autoCloseAtMs: null,
      lastCountdownSecs: -1,
    },
    patch: {
      busy: false,
      doneMode: false,
      bannerText: `${t.messages.unlockFailedPrefix} ${detail}`,
      bannerKind: "error",
      focusPassword: true,
      rows: buildIdleRows(state.config, state.latestScans, t),
    },
  };
}

export function decideSaveConfigValidation(
  state: AppState,
  ev: Extract<UiEvent, { type: "save_config" }>,
  parsedPorts: ParsedPortsResult,
  t: TranslationBundle,
):
  | { ok: false; nextState: AppState; patch: UiStatePatch }
  | { ok: true; nextState: AppState; nextConfig: UnlockConfig } {
  const baseState: AppState = {
    config: state.config,
    configError: state.configError,
    discovered: state.discovered,
    latestScans: state.latestScans,
    busyUnlock: state.busyUnlock,
    completedSuccessfully: state.completedSuccessfully,
    autoCloseAtMs: null,
    lastCountdownSecs: -1,
  };
  const primary = ev.primary.trim();
  if (primary.length === 0) {
    return {
      ok: false,
      nextState: baseState,
      patch: {
        saveFeedback: t.messages.settingsPrimaryRequired,
        saveFeedbackKind: "error",
        countdownText: "",
      },
    };
  }
  if (!parsedPorts.ok) {
    return {
      ok: false,
      nextState: baseState,
      patch: {
        saveFeedback: t.messages.invalidPortValue(parsedPorts.badToken),
        saveFeedbackKind: "error",
        countdownText: "",
      },
    };
  }

  const nextConfig: UnlockConfig = {
    primary,
    alsoOpen: ev.alsoOpen.filter((e) => e.toLowerCase() !== primary.toLowerCase()),
    browserExtensions: ev.browserExtensions,
    browserPorts: parsedPorts.ports.length > 0 ? parsedPorts.ports : undefined,
    appPath: state.config.appPath,
  };
  return { ok: true, nextState: baseState, nextConfig };
}

export function decideSaveConfigSuccess(
  state: AppState,
  nextConfig: UnlockConfig,
  t: TranslationBundle,
): { nextState: AppState; patch: UiStatePatch } {
  return {
    nextState: {
      config: nextConfig,
      configError: "",
      discovered: state.discovered,
      latestScans: state.latestScans,
      busyUnlock: state.busyUnlock,
      completedSuccessfully: state.completedSuccessfully,
      autoCloseAtMs: null,
      lastCountdownSecs: -1,
    },
    patch: {
      subtitle: buildSubtitle(nextConfig, t),
      saveFeedback: t.messages.settingsSaved,
      saveFeedbackKind: "ok",
      countdownText: "",
    },
  };
}

export function decideSaveConfigFailure(detail: string, t: TranslationBundle): UiStatePatch {
  return {
    saveFeedback: t.messages.settingsSaveFailed(detail),
    saveFeedbackKind: "error",
  };
}

export function decideStayOpen(state: AppState): { nextState: AppState; patch: UiStatePatch } {
  return {
    nextState: {
      config: state.config,
      configError: state.configError,
      discovered: state.discovered,
      latestScans: state.latestScans,
      busyUnlock: state.busyUnlock,
      completedSuccessfully: state.completedSuccessfully,
      autoCloseAtMs: null,
      lastCountdownSecs: -1,
    },
    patch: { countdownText: "" },
  };
}

export function decideCountdownTick(
  state: AppState,
  nowMs: number,
  t: TranslationBundle,
):
  | { action: "none" }
  | { action: "close" }
  | { action: "update"; nextState: AppState; patch: UiStatePatch } {
  if (state.autoCloseAtMs === null) {
    return { action: "none" };
  }
  const remainingMs = state.autoCloseAtMs - nowMs;
  if (remainingMs <= 0) {
    return { action: "close" };
  }
  const secs = Math.max(1, Math.ceil(remainingMs / 1000));
  if (secs === state.lastCountdownSecs) {
    return { action: "none" };
  }
  return {
    action: "update",
    nextState: {
      config: state.config,
      configError: state.configError,
      discovered: state.discovered,
      latestScans: state.latestScans,
      busyUnlock: state.busyUnlock,
      completedSuccessfully: state.completedSuccessfully,
      autoCloseAtMs: state.autoCloseAtMs,
      lastCountdownSecs: secs,
    },
    patch: { countdownText: t.messages.countdownSeconds(secs) },
  };
}

export function decideExitCode(
  completedSuccessfully: boolean,
  mode: "normal" | "settings" | "hold",
): number {
  return completedSuccessfully || mode === "settings" ? 0 : 1;
}
