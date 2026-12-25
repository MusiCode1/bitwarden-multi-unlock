/// <reference path="../../ffi.d.ts" />
import type { TranslationBundle, UiEvent, UiStatePatch } from "../../contract/index.ts";
import type { PasswordAttempt } from "../core/controller.ts";
import { parseUiEvent } from "../core/events.ts";
import type { NativeUiPort } from "../ports.ts";

const DECODER = new TextDecoder();

export function createNativeUi(): NativeUiPort {
  const eventBuf = new Uint8Array(65536);
  const pwBuf = new Uint8Array(4096);
  let open = false;

  return {
    init(startSettings: boolean, translations: TranslationBundle): void {
      const payload = JSON.stringify({ rtl: translations.rtl, labels: translations.labels });
      const rc = uiInit(startSettings, payload);
      if (rc !== 0) {
        throw new Error("failed to initialize native UI window");
      }
      open = true;
    },

    isOpen(): boolean {
      return open;
    },

    setState(patch: UiStatePatch): void {
      if (!open) return;
      uiSetState(JSON.stringify(patch));
    },

    pump(): UiEvent | null {
      if (!open) {
        return { type: "closed" };
      }
      const n = uiPump(eventBuf);
      if (n === 0) {
        return null;
      }
      if (n < 0) {
        open = false;
        return { type: "closed" };
      }
      const text = DECODER.decode(eventBuf.subarray(0, n));
      const ev = parseUiEvent(text);
      if (ev !== null && ev.type === "closed") {
        open = false;
      }
      return ev;
    },

    takePassword(): PasswordAttempt {
      const n = uiTakePassword(pwBuf);
      if (n === -2) {
        bwZeroBytes(pwBuf);
        return { ok: false, tooLong: true };
      }
      if (n < 0) {
        bwZeroBytes(pwBuf);
        return { ok: false, tooLong: false };
      }
      const value = DECODER.decode(pwBuf.subarray(0, n));
      bwZeroBytes(pwBuf);
      return { ok: true, value };
    },

    close(): void {
      if (!open) return;
      open = false;
      uiClose();
    },
  };
}
