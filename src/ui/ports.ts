import type { TranslationBundle, UiEvent, UiStatePatch } from "../contract/index.ts";
import type { PasswordAttempt } from "./core/controller.ts";

export interface NativeUiPort {
  init(startSettings: boolean, translations: TranslationBundle): void;
  isOpen(): boolean;
  setState(patch: UiStatePatch): void;
  pump(): UiEvent | null;
  takePassword(): PasswordAttempt;
  close(): void;
}
