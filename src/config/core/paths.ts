function trimTrailingSlash(p: string): string {
  let end = p.length;
  while (end > 1 && p.charAt(end - 1) === "/") {
    end -= 1;
  }
  return p.slice(0, end);
}

export function defaultConfigPathFor(
  platform: string,
  home: string,
  xdgConfigHome: string | undefined,
): string {
  const cleanHome = trimTrailingSlash(home);
  const xdg = (xdgConfigHome ?? "").trim();
  if (xdg.length > 0) {
    return `${trimTrailingSlash(xdg)}/bitwarden-unlock-both/config.toml`;
  }
  if (platform === "darwin") {
    return `${cleanHome}/Library/Application Support/bitwarden-unlock-both/config.toml`;
  }
  return `${cleanHome}/.config/bitwarden-unlock-both/config.toml`;
}

export function formatDisplayPathWithHome(path: string, home: string): string {
  const cleanHome = trimTrailingSlash(home);
  if (path === cleanHome) return "~";
  if (path.startsWith(`${cleanHome}/`)) {
    return `~${path.slice(cleanHome.length)}`;
  }
  return path;
}

export function candidateBitwardenDataPaths(
  platform: string,
  home: string,
  xdgConfigHome: string | undefined,
): string[] {
  const cleanHome = trimTrailingSlash(home);
  if (platform === "darwin") {
    return [
      `${cleanHome}/Library/Application Support/Bitwarden/data.json`,
      `${cleanHome}/Library/Containers/com.bitwarden.desktop/Data/Library/Application Support/Bitwarden/data.json`,
    ];
  }
  const xdg = (xdgConfigHome ?? "").trim();
  const nativeConfigRoot = xdg.length > 0 ? trimTrailingSlash(xdg) : `${cleanHome}/.config`;
  return [
    `${cleanHome}/.var/app/com.bitwarden.desktop/config/Bitwarden/data.json`,
    `${nativeConfigRoot}/Bitwarden/data.json`,
    `${cleanHome}/snap/bitwarden/current/.config/Bitwarden/data.json`,
  ];
}
