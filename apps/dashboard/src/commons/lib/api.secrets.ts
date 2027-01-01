/**
 * The secret store: three calls, and **not one of them returns a value.**
 *
 * That is the design, not an oversight. The store exists so a config file can name a credential
 * instead of holding one, and a route that read one back would hand every authenticated caller — the
 * dashboard, the CLI, and through the CLI an *agent* — a way to take every token on the box in a
 * single request. There is no such route on the daemon and there is no such call here, so the screen
 * shows dots because dots are all that exists on this side.
 *
 * Its own module rather than more lines in `api.ts`, for the reason that file's budget note gives: a
 * new endpoint group belongs in a module of its own.
 */

import { control, request } from "./api.client";
import type { AgentSignIn, FieldChange, SecretEntry, SecretImportDone, SecretImportRead, SecretLock } from "@nouride/wire";

export const secretsApi = {
  /** `sealedInSnapshots`: whether the config snapshots hold the store, sealed to the backup passphrase (0.8.18). */
  secrets: () => request<{ secrets: SecretEntry[]; sealedInSnapshots?: boolean; lock?: SecretLock }>(`${control}/secrets`),

  /**
   * Add or replace, which are the same call.
   *
   * The store has no separate update: writing a name that exists overwrites it. Deliberate, so a
   * rotated key can be put in without a delete-then-add window where nothing resolves.
   */
  secretSet: (name: string, value: string, fields?: FieldChange) =>
    request<{ ok: true; name: string; shadowedByEnv: boolean }>(
      `${control}/secrets/${encodeURIComponent(name)}`,
      { method: "PUT", body: JSON.stringify({ value, ...(fields ? { fields } : {}) }) },
    ),

  /** What is said about a stored secret, changed; its value untouched (0.8.19). Admin. */
  secretFields: (name: string, change: FieldChange) =>
    request<{ ok: true; fields: Record<string, string> }>(`${control}/secrets/${encodeURIComponent(name)}/fields`, {
      method: "PATCH",
      body: JSON.stringify(change),
    }),

  /**
   * The backup password (0.8.19, from the page; 0.8.18 had the CLI only): sent once to the route the CLI uses, which
   * keeps only the public half derived from it. `null` turns it off. Admin.
   */
  backupPassword: (password: string | null) =>
    request<{ ok: true; sealedInSnapshots: boolean; snapshot?: string; skipped?: string; failed?: true }>(`${control}/secrets/seal`, {
      method: "POST",
      body: JSON.stringify(password === null ? { off: true } : { passphrase: password }),
    }),

  /** A file of credentials read for its names: the file in base64, a prefix for every name. Names come back, never a value. */
  secretImportRead: (input: { fileName: string; content: string; prefix?: string }) =>
    request<SecretImportRead>(`${control}/secrets/import/read`, { method: "POST", body: JSON.stringify(input) }),

  /** The same file again, with the keys it was read with and what is kept of them: each name, and Replace where it is one the store has. */
  secretImport: (input: { fileName: string; content: string; keys: string[]; keep: { key: string; name: string; replace?: boolean }[] }) =>
    request<SecretImportDone>(`${control}/secrets/import`, { method: "POST", body: JSON.stringify(input) }),

  /** A stored secret given to an agent's commands: those named, or every one with none. Admin. */
  secretGive: (name: string, agent: string, commands: string[]) =>
    request<{ ok: true; name: string; agent: string; commands: string[]; variable: string; reaches: "command" | "turn"; changed: boolean; others: string[] }>(`${control}/secrets/${encodeURIComponent(name)}/give`, {
      method: "POST",
      body: JSON.stringify({ agent, commands }),
    }),

  /** That agent's commands are handed it no more; the secret stays saved. Admin. */
  secretTake: (name: string, agent: string) =>
    request<{ ok: true; taken: boolean }>(`${control}/secrets/${encodeURIComponent(name)}/give?agent=${encodeURIComponent(agent)}`, { method: "DELETE" }),

  secretDelete: (name: string) =>
    request<{ deleted: boolean }>(`${control}/secrets/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),

  /** Which agent is signed in to which site, as which account; never what a sign-in holds. */
  signIns: () => request<{ signIns: AgentSignIn[] }>(`${control}/sign-ins`),

  /** That agent's copy of a sign-in deleted, with every other it keeps in the same browser; the other agents keep theirs. Admin. */
  signInRemove: ({ agentId, site, account }: Pick<AgentSignIn, "agentId" | "site" | "account">) =>
    request<{ ok: true }>(`${control}/sign-ins?${new URLSearchParams({ agent: agentId, site, account }).toString()}`, { method: "DELETE" }),
};
