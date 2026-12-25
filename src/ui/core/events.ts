import type { UiEvent } from "../../contract/index.ts";

export function parseUiEvent(rawText: string): UiEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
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
