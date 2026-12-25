import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLaunchArgv,
  findBitwardenPidsFromProcessList,
  isAppImageFilename,
  isBitwardenDesktopCommand,
  parsePsPidUidCommandLines,
  selectBitwardenInstall,
} from "../src/unlock/core/app-source.ts";

test("selectBitwardenInstall prefers explicit --app / config.app_path overrides", () => {
  const custom = selectBitwardenInstall(
    "/opt/custom/Bitwarden.AppImage",
    [],
    "linux",
    "/home/alice",
    undefined,
  );
  assert.deepEqual(custom, {
    kind: "custom",
    command: ["/opt/custom/Bitwarden.AppImage"],
    dataJsonPath: "/home/alice/.config/Bitwarden/data.json",
    label: "/opt/custom/Bitwarden.AppImage",
  });

  const macAppBundle = selectBitwardenInstall(
    "/Applications/Bitwarden.app",
    [],
    "darwin",
    "/Users/alice",
    undefined,
  );
  assert.deepEqual(macAppBundle, {
    kind: "custom",
    command: ["/Applications/Bitwarden.app/Contents/MacOS/Bitwarden"],
    dataJsonPath: "/Users/alice/Library/Application Support/Bitwarden/data.json",
    label: "/Applications/Bitwarden.app/Contents/MacOS/Bitwarden",
  });

  const explicitFlatpak = selectBitwardenInstall("flatpak", [], "linux", "/home/alice", undefined);
  assert.equal(explicitFlatpak?.kind, "flatpak");
  assert.deepEqual(explicitFlatpak?.command, ["flatpak", "run", "com.bitwarden.desktop"]);
});

test("selectBitwardenInstall prefers the candidate with the most recent active data.json", () => {
  const chosen = selectBitwardenInstall(
    undefined,
    [
      {
        kind: "native",
        command: ["/opt/Bitwarden/bitwarden"],
        dataJsonPath: "/home/alice/.config/Bitwarden/data.json",
        label: "/opt/Bitwarden/bitwarden",
        dataJsonExists: false,
        dataJsonMtimeMs: 0,
      },
      {
        kind: "flatpak",
        command: ["flatpak", "run", "com.bitwarden.desktop"],
        dataJsonPath: "/home/alice/.var/app/com.bitwarden.desktop/config/Bitwarden/data.json",
        label: "Flatpak",
        dataJsonExists: true,
        dataJsonMtimeMs: 1700000000000,
      },
      {
        kind: "snap",
        command: ["/snap/bin/bitwarden"],
        dataJsonPath: "/home/alice/snap/bitwarden/current/.config/Bitwarden/data.json",
        label: "Snap",
        dataJsonExists: true,
        dataJsonMtimeMs: 1600000000000,
      },
    ],
    "linux",
    "/home/alice",
    undefined,
  );
  assert.equal(chosen?.kind, "flatpak");
});

test("selectBitwardenInstall falls back to native > flatpak > snap > appimage when no data.json exists", () => {
  const chosen = selectBitwardenInstall(
    undefined,
    [
      {
        kind: "appimage",
        command: ["/home/alice/Applications/Bitwarden.AppImage"],
        dataJsonPath: "/home/alice/.config/Bitwarden/data.json",
        label: "AppImage",
        dataJsonExists: false,
        dataJsonMtimeMs: 0,
      },
      {
        kind: "snap",
        command: ["/snap/bin/bitwarden"],
        dataJsonPath: "/home/alice/snap/bitwarden/current/.config/Bitwarden/data.json",
        label: "Snap",
        dataJsonExists: false,
        dataJsonMtimeMs: 0,
      },
      {
        kind: "native",
        command: ["/opt/Bitwarden/bitwarden"],
        dataJsonPath: "/home/alice/.config/Bitwarden/data.json",
        label: "/opt/Bitwarden/bitwarden",
        dataJsonExists: false,
        dataJsonMtimeMs: 0,
      },
    ],
    "linux",
    "/home/alice",
    undefined,
  );
  assert.equal(chosen?.kind, "native");
});

test("buildLaunchArgv appends --remote-debugging-pipe and extra args across all install types", () => {
  assert.deepEqual(
    buildLaunchArgv(
      {
        kind: "flatpak",
        command: ["flatpak", "run", "com.bitwarden.desktop"],
        dataJsonPath: "",
        label: "Flatpak",
      },
      ["--ozone-platform=wayland"],
    ),
    [
      "flatpak",
      "run",
      "com.bitwarden.desktop",
      "--remote-debugging-pipe",
      "--ozone-platform=wayland",
    ],
  );
  assert.deepEqual(
    buildLaunchArgv(
      {
        kind: "macos-app",
        command: ["/Applications/Bitwarden.app/Contents/MacOS/Bitwarden"],
        dataJsonPath: "",
        label: "Bitwarden.app",
      },
      [],
    ),
    ["/Applications/Bitwarden.app/Contents/MacOS/Bitwarden", "--remote-debugging-pipe"],
  );
});

test("isBitwardenDesktopCommand matches all desktop installs and rejects browsers, CLI, and our own binary", () => {
  assert.equal(isBitwardenDesktopCommand("/opt/Bitwarden/bitwarden\0--no-sandbox\0"), true);
  assert.equal(isBitwardenDesktopCommand("/usr/bin/bitwarden-desktop"), true);
  assert.equal(isBitwardenDesktopCommand("/snap/bitwarden/123/bitwarden"), true);
  assert.equal(
    isBitwardenDesktopCommand("/home/alice/Applications/Bitwarden-2026.11.2-x86_64.AppImage"),
    true,
  );
  assert.equal(isBitwardenDesktopCommand("/tmp/.mount_BitwarAbCdEf/bitwarden"), true);
  assert.equal(
    isBitwardenDesktopCommand("/Applications/Bitwarden.app/Contents/MacOS/Bitwarden --flag"),
    true,
  );

  // Must NEVER match our own process, browser tabs, or unrelated tools
  assert.equal(
    isBitwardenDesktopCommand("/usr/local/bin/bitwarden-unlock-both\0--settings\0"),
    false,
  );
  assert.equal(isBitwardenDesktopCommand("bitwarden-unlock-holder\0--hold\x06\x07\0"), false);
  assert.equal(
    isBitwardenDesktopCommand("/opt/google/chrome/chrome https://vault.bitwarden.com"),
    false,
  );
  assert.equal(isBitwardenDesktopCommand("/usr/local/bin/bw status"), false);
});

test("findBitwardenPidsFromProcessList filters by UID and excludes current PID", () => {
  const psOutput = [
    "100 1000 /usr/local/bin/bitwarden-unlock-both",
    "200 1000 /opt/Bitwarden/bitwarden --remote-debugging-pipe",
    "201 1001 /opt/Bitwarden/bitwarden",
    "202 1000 /Applications/Bitwarden.app/Contents/MacOS/Bitwarden",
    "203 1000 /usr/bin/google-chrome https://bitwarden.com",
  ].join("\n");
  const parsed = parsePsPidUidCommandLines(psOutput);
  assert.deepEqual(findBitwardenPidsFromProcessList(parsed, 100, 1000), [200, 202]);
});

test("isAppImageFilename recognizes Bitwarden AppImages case-insensitively", () => {
  assert.equal(isAppImageFilename("Bitwarden-2026.11.2-x86_64.AppImage"), true);
  assert.equal(isAppImageFilename("bitwarden.appimage"), true);
  assert.equal(isAppImageFilename("OtherApp.AppImage"), false);
});
