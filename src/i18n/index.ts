import { EN_BUNDLE } from "./en.ts";
import { HE_BUNDLE } from "./he.ts";
import type { Locale, TranslationBundle } from "./types.ts";

export type { Locale, Messages, TranslationBundle, UiLabels } from "./types.ts";
export { EN_BUNDLE } from "./en.ts";
export { HE_BUNDLE } from "./he.ts";

export function detectLocale(cliLang: string | undefined, envLang: string | undefined): Locale {
  const explicit = (cliLang ?? "").trim().toLowerCase();
  if (explicit === "he" || explicit.startsWith("he_") || explicit.startsWith("he-")) {
    return "he";
  }
  if (explicit === "en" || explicit.startsWith("en_") || explicit.startsWith("en-")) {
    return "en";
  }
  const env = (envLang ?? "").trim().toLowerCase();
  if (env === "he" || env.startsWith("he_") || env.startsWith("he-") || env.startsWith("iw")) {
    return "he";
  }
  return "en";
}

export function getTranslations(locale: Locale): TranslationBundle {
  return locale === "he" ? HE_BUNDLE : EN_BUNDLE;
}
