import assert from "node:assert/strict";
import test from "node:test";
import { parseBitwardenAccountsJson } from "../src/config/core/bitwarden-data.ts";

test("extracts accounts sorted with active account first and ignores secrets", () => {
  const sample = JSON.stringify({
    global_account_activeAccountId: "id-2",
    global_account_accounts: {
      "id-1": { email: "b@example.com", name: "Beta" },
      "id-2": { email: "z@example.com", name: "Active User" },
      "id-3": { email: "a@example.com", name: "Alpha" },
    },
    user_id_1_crypto_key: "secret-never-touched",
  });
  assert.deepEqual(parseBitwardenAccountsJson(sample), [
    { email: "z@example.com", name: "Active User" },
    { email: "a@example.com", name: "Alpha" },
    { email: "b@example.com", name: "Beta" },
  ]);
});

test("returns empty array for invalid or empty JSON", () => {
  assert.deepEqual(parseBitwardenAccountsJson("{"), []);
  assert.deepEqual(parseBitwardenAccountsJson("{}"), []);
});
