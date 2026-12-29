/**
 * A file of credentials imported into the secret store, in two requests with the same file, so nothing is held
 * between them:
 *
 *   POST /secrets/import/read   { fileName, content (base64), prefix? }   the names it would make, and what is refused
 *   POST /secrets/import        { fileName, content, keys, keep: [{ key, name, replace? }] }   those kept, stored
 *
 * Neither answers a value, its length or a part of it; the file is read into memory and never to disk, and its bytes
 * are zeroed once read. A name the store has is replaced only where its `replace` says so, and kept otherwise. A file
 * whose keys changed between the two is refused. An admin's, as every `/secrets` route. An agent is refused before it
 * reaches here: the CLI's `secret import` refuses it.
 */

import type { SecretImportDone, SecretImportRead } from "@nouride/wire";
import { assertSecretName, SecretError } from "@nouride/secrets";
import { atLeast } from "@/modules/users/auth.ts";
import { localTime } from "@/commons/clock.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { IMPORT_MAX_BYTES, readImport, type ImportRead, type ImportRefusal } from "../secret-import.ts";

/** A body is the file in base64 with a few names besides: a third more than the file at most, and some room. */
const BODY_MAX = Math.ceil((IMPORT_MAX_BYTES * 4) / 3) + 64 * 1024;
const ADMINS = { error: "admin only", plain: "Only an admin can import secrets." };

/** Why a whole file is refused, in a person's words. */
const REFUSED: Record<ImportRefusal | "body", string> = {
  "too-large": "That file is larger than 1 MB, more than a file of credentials is.",
  "key-store": "A .p12 or .pfx is a binary key store: a secret is text, and storing it would change it.",
  template: "This is a template of a .env, with placeholders rather than secrets.",
  "not-credentials": "This is not a file of credentials: a .env, or a key file such as an SSH key, a .pem or .npmrc.",
  "not-text": "This file is not text: a secret is text, and storing it would change it.",
  empty: "This file is empty.",
  "too-many": "This file holds more than 200 keys, more than one import takes.",
  body: "The file did not arrive whole. Pick it again.",
};

/** The file a body carries, read; its bytes zeroed once read. */
function readBody(body: Record<string, unknown>, prefix: string): ImportRead | { notRead: ImportRefusal | "body" } {
  if (typeof body.fileName !== "string" || typeof body.content !== "string") return { notRead: "body" };
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(body.content), (char) => char.charCodeAt(0));
  } catch {
    return { notRead: "body" };
  }
  const read = readImport(body.fileName, bytes, prefix);
  bytes.fill(0);
  return read;
}

export function registerSecretImportRoutes(control: ControlApp, deps: ControlDeps): void {
  control.post("/secrets/import/read", async (c) => {
    if (!deps.settings) return c.json({ error: "the secret store is not available" }, 501);
    if (!atLeast(c.get("principal"), "admin")) return c.json(ADMINS, 403);
    if (Number(c.req.header("content-length") ?? 0) > BODY_MAX) return c.json({ error: "too large", plain: "That file is larger than a file of credentials is." }, 413);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const read = readBody(body, typeof body.prefix === "string" ? body.prefix : "");
    if ("notRead" in read) return c.json({ error: read.notRead, reason: read.notRead, plain: REFUSED[read.notRead] }, 400);
    const items = read.items.map((item) => ({ ...item, exists: deps.secrets.has(item.name) }));
    return c.json({ kind: read.kind, items, refused: read.refused, notes: read.notes } satisfies SecretImportRead);
  });

  control.post("/secrets/import", async (c) => {
    const settings = deps.settings;
    if (!settings) return c.json({ error: "the secret store is not available" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json(ADMINS, 403);
    if (Number(c.req.header("content-length") ?? 0) > BODY_MAX) return c.json({ error: "too large", plain: "That file is larger than a file of credentials is." }, 413);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const keep = Array.isArray(body.keep) ? (body.keep as { key?: unknown; name?: unknown; replace?: unknown }[]) : [];
    const keys = Array.isArray(body.keys) ? body.keys.filter((key): key is string => typeof key === "string") : [];
    const read = readBody(body, "");
    if ("notRead" in read) return c.json({ error: read.notRead, reason: read.notRead, plain: REFUSED[read.notRead] }, 400);
    // Read again: the keys it holds now are the ones the person was shown, or it changed in between.
    const now = read.items.map((item) => item.key);
    if (now.length !== keys.length || now.some((key, at) => key !== keys[at])) {
      return c.json({ error: "the file changed since it was read", plain: "The file changed since it was read. Pick it again." }, 409);
    }
    const entries: { name: string; value: string }[] = [];
    const skipped: string[] = [];
    const names = new Set<string>();
    for (const one of keep) {
      const item = read.items.find((candidate) => candidate.key === one.key);
      if (!item || typeof one.name !== "string") return c.json({ error: "every kept key is one the file holds, with a name", plain: "Something kept is not in the file. Pick it again." }, 400);
      const name = one.name.trim();
      try {
        assertSecretName(name, `"${name}"`);
      } catch (err) {
        if (err instanceof SecretError) return c.json({ error: err.message, plain: `${name} cannot be a secret's name. Change it, and import again.` }, 400);
        throw err;
      }
      if (names.has(name)) return c.json({ error: `two keys are kept as "${name}"`, plain: `Two of them are named ${name}, and a name holds one value. Give one another name, and import again.` }, 400);
      names.add(name);
      // A name the store has is replaced only where the person said so: Skip and no answer alike keep it.
      if (deps.secrets.has(name) && one.replace !== true) {
        skipped.push(name);
        continue;
      }
      entries.push({ name, value: read.values.get(item.name)! });
    }
    read.values.clear();
    if (entries.length === 0) return c.json({ ok: true, imported: [], replaced: [], skipped, fieldsLeft: false, note: "nothing stored", plain: "Nothing was imported." } satisfies SecretImportDone);
    const actor = principal.kind === "token" ? "the operator" : principal.user?.displayName?.trim() || principal.user?.username || principal.actor;
    const done = await settings.importSecrets({ entries, source: String(body.fileName).split(/[\\/]/).pop() ?? "", actor, day: localTime(Date.now(), deps.ctx.config.daemon.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone).day });
    if (!done.ok) return c.json({ error: done.error, plain: "Nothing was imported: the store refused one of them. Check the names, and try again." }, 400);
    const imported = entries.map((entry) => entry.name);
    return c.json({ ok: true, imported, replaced: done.replaced, skipped, fieldsLeft: done.fieldsLeft, note: `${imported.length} stored`, plain: `Imported ${imported.length}. None is handed to a command until a pack or a grant names it.` } satisfies SecretImportDone);
  });
}
