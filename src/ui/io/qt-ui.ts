/// <reference path="../../ffi.d.ts" />
import type { TranslationBundle } from "../../i18n/index.ts";
import type { UiStatePatch } from "../core/state.ts";

const DECODER = new TextDecoder();

export type UiEvent =
  | { type: "unlock" }
  | { type: "cancel" }
  | { type: "close_requested" }
  | { type: "stay_open" }
  | { type: "refresh_browsers" }
  | { type: "closed" }
  | {
      type: "save_config";
      primary: string;
      alsoOpen: string[];
      browserExtensions: boolean;
      browserPortsText: string;
    };

export class QtUi {
  private readonly eventBuf = new Uint8Array(65536);
  private readonly pwBuf = new Uint8Array(4096);
  private open = false;

  init(startSettings: boolean, translations: TranslationBundle): void {
    const payload = JSON.stringify({ rtl: translations.rtl, labels: translations.labels });
    const rc = uiInit(startSettings, payload);
    if (rc !== 0) {
      throw new Error("failed to initialize Qt6 window");
    }
    this.open = true;
  }

  isOpen(): boolean {
    return this.open;
  }

  setState(patch: UiStatePatch): void {
    if (!this.open) return;
    uiSetState(JSON.stringify(patch));
  }

  pump(): UiEvent | null {
    if (!this.open) {
      return { type: "closed" };
    }
    const n = uiPump(this.eventBuf);
    if (n === 0) {
      return null;
    }
    if (n < 0) {
      this.open = false;
      return { type: "closed" };
    }
    const text = DECODER.decode(this.eventBuf.subarray(0, n));
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const type = obj["type"];
    if (
      type === "unlock" ||
      type === "cancel" ||
      type === "close_requested" ||
      type === "stay_open" ||
      type === "refresh_browsers" ||
      type === "closed"
    ) {
      if (type === "closed") {
        this.open = false;
      }
      return { type };
    }
    if (type === "save_config") {
      const primary = typeof obj["primary"] === "string" ? obj["primary"] : "";
      const browserExtensions = obj["browserExtensions"] === true;
      const browserPortsText =
        typeof obj["browserPortsText"] === "string" ? obj["browserPortsText"] : "";
      const alsoOpen: string[] = [];
      if (Array.isArray(obj["alsoOpen"])) {
        for (let i = 0; i < obj["alsoOpen"].length; i++) {
          const item = obj["alsoOpen"][i];
          if (typeof item === "string" && item.trim().length > 0) {
            alsoOpen.push(item.trim());
          }
        }
      }
      return {
        type: "save_config",
        primary,
        alsoOpen,
        browserExtensions,
        browserPortsText,
      };
    }
    return null;
  }

  takePassword(): { ok: true; value: string } | { ok: false; tooLong: boolean } {
    const n = uiTakePassword(this.pwBuf);
    if (n === -2) {
      bwZeroBytes(this.pwBuf);
      return { ok: false, tooLong: true };
    }
    if (n < 0) {
      bwZeroBytes(this.pwBuf);
      return { ok: false, tooLong: false };
    }
    const value = DECODER.decode(this.pwBuf.subarray(0, n));
    bwZeroBytes(this.pwBuf);
    return { ok: true, value };
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    uiClose();
  }
}
