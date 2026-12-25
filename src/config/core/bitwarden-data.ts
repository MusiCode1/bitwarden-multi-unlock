export interface DiscoveredAccount {
  email: string;
  name: string;
}

/**
 * Extracts only non-secret account metadata (email and display name) from
 * Bitwarden Desktop's `data.json`. Never inspects keys, tokens, or ciphers.
 */
export function parseBitwardenAccountsJson(rawJson: string): DiscoveredAccount[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) {
    return [];
  }
  const root = parsed as Record<string, unknown>;
  const accountsField = root["global_account_accounts"];
  if (typeof accountsField !== "object" || accountsField === null) {
    return [];
  }
  const accountsMap = accountsField as Record<string, unknown>;
  const activeId =
    typeof root["global_account_activeAccountId"] === "string"
      ? root["global_account_activeAccountId"]
      : "";

  const entries: Array<{ id: string; email: string; name: string }> = [];
  const keys = Object.keys(accountsMap);
  for (let i = 0; i < keys.length; i++) {
    const id = keys[i] ?? "";
    const rec = accountsMap[id];
    if (typeof rec !== "object" || rec === null) continue;
    const obj = rec as Record<string, unknown>;
    const email = typeof obj["email"] === "string" ? obj["email"].trim() : "";
    if (email.length === 0) continue;
    const name = typeof obj["name"] === "string" ? obj["name"].trim() : "";
    entries.push({ id, email, name });
  }

  entries.sort((a, b) => {
    if (a.id === activeId && b.id !== activeId) return -1;
    if (b.id === activeId && a.id !== activeId) return 1;
    return a.email.toLowerCase() < b.email.toLowerCase()
      ? -1
      : a.email.toLowerCase() > b.email.toLowerCase()
        ? 1
        : 0;
  });

  const result: DiscoveredAccount[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e) continue;
    const norm = e.email.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    result.push({ email: e.email, name: e.name });
  }
  return result;
}
