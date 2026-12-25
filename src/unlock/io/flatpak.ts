import { spawnSync } from "node:child_process";
import { BITWARDEN_FLATPAK_APP } from "../core/scripts.ts";

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isBitwardenFlatpakRunning(): boolean {
  const res = spawnSync("flatpak", ["ps", "--columns=application"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const out = typeof res.stdout === "string" ? res.stdout : "";
  const tokens = out.split(/\s+/);
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === BITWARDEN_FLATPAK_APP) {
      return true;
    }
  }
  return false;
}

export async function stopBitwardenFlatpak(onTick?: () => void): Promise<void> {
  if (!isBitwardenFlatpakRunning()) {
    return;
  }
  spawnSync("flatpak", ["kill", BITWARDEN_FLATPAK_APP], {
    stdio: ["ignore", "ignore", "ignore"],
  });
  const deadline = Date.now() + 10000;
  while (isBitwardenFlatpakRunning()) {
    if (onTick !== undefined) {
      onTick();
    }
    if (Date.now() > deadline) {
      throw new Error("Bitwarden did not stop");
    }
    await sleepMs(150);
  }
}
