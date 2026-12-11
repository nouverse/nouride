/**
 * A file of credentials read for the secret store: a `.env` as one secret a key, a quoted value over several lines (a
 * PEM key) one secret with its line breaks, a key file (`id_rsa`, `*.pem`, `.npmrc`, ...) as one secret whole. What a person is shown of it is names, lines and refusals, never a value, its
 * length or a part of it: `values` is the store's alone, handed to it and dropped.
 *
 * The kind is told by the file's name with the files listing's own rules (`leftOut`, `credentialKind`): a template
 * (`.env.example`) holds no secrets and is refused; a file no rule hides is no credential file.
 */

import { assertSecretName, SecretError } from "@nouride/secrets";
import { credentialKind } from "@/modules/tools/credential-files.ts";
import { leftOut } from "./system-files.ts";

/** The most a file may be, and the most keys it may hold: choices, well over any `.env` or key file. */
export const IMPORT_MAX_BYTES = 1024 * 1024;
const IMPORT_MAX_KEYS = 200;

/** A secret the file makes: the key (or the file) it is from, its line, and the name it is kept under. */
export interface ImportItem {
  key: string;
  line: number | null;
  name: string;
  /** Why the store would not take this name; it is then not imported until it is renamed. */
  badName?: string;
}

export interface ImportRead {
  kind: "env" | "file";
  items: ImportItem[];
  /** Lines refused, each by its number and why, never what it held. */
  refused: { line: number; why: string }[];
  /** What a person should know of how it was read. */
  notes: string[];
  /** Each name's value: the store's alone, never answered. */
  values: Map<string, string>;
}

const ENV_FILE = /^(\.env(\..+)?|.*\.env|\.envrc)$/;
const TEMPLATE = /\.(example|sample|template|dist|defaults?)$/;

/** A key or a file's name as a secret's: lowercase, anything but a letter, digit or `_` made `_`, the prefix before. */
export function secretNameOf(raw: string, prefix = ""): string {
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return `${plain(prefix)}${plain(raw.replace(/^\.+/, ""))}`;
}

function nameRefusal(name: string): string | undefined {
  try {
    assertSecretName(name, `"${name}"`);
    return undefined;
  } catch (err) {
    if (err instanceof SecretError) return err.message;
    throw err;
  }
}

/**
 * One `.env` value as written after `=`, over as many lines as `raw` holds: its text, why it is refused, or `open` where
 * its quote is not closed in `raw` and the value may go on over the next line.
 */
function valueOf(raw: string): { value: string } | { why: string } | { open: true } {
  const text = raw.trim();
  const quote = text[0];
  if (quote === "'" || quote === '"') {
    let value = "";
    for (let at = 1; at < text.length; at += 1) {
      const char = text[at]!;
      if (char === quote) {
        const after = text.slice(at + 1).trim();
        if (after && !after.startsWith("#")) return { why: "something after the closing quote" };
        return { value };
      }
      if (quote === '"' && char === "\\" && at + 1 < text.length) {
        const next = text[at + 1]!;
        value += next === "n" ? "\n" : next === '"' || next === "\\" ? next : `\\${next}`;
        at += 1;
        continue;
      }
      value += char;
    }
    return { open: true };
  }
  const cut = text.search(/\s#/);
  return { value: (cut < 0 ? text : text.slice(0, cut)).trim() };
}

function readEnv(text: string, prefix: string): Omit<ImportRead, "kind"> {
  const items = new Map<string, ImportItem>();
  const values = new Map<string, string>();
  const refused: ImportRead["refused"] = [];
  const notes = new Set<string>();
  const lines = text.split("\n").map((raw) => raw.replace(/\r$/, ""));
  for (let index = 0; index < lines.length; index += 1) {
    const line = index + 1;
    const trimmed = lines[index]!.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const bare = trimmed.replace(/^export\s+/, "");
    const eq = bare.indexOf("=");
    if (eq < 0) {
      refused.push({ line, why: "not KEY=VALUE" });
      continue;
    }
    const key = bare.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      refused.push({ line, why: "a key that is not a variable's name" });
      continue;
    }
    // A quoted value goes on over the lines after it until its quote closes, as a `.env` holds a PEM key whole, its line
    // breaks kept. The lines it takes are its own: none of them is read as a key, refused or not.
    let raw = bare.slice(eq + 1);
    let read = valueOf(raw);
    while ("open" in read && index + 1 < lines.length) {
      index += 1;
      raw += `\n${lines[index]}`;
      read = valueOf(raw);
    }
    // Never closed, the rest of the file is its value or a mistake, and either way no line of it is a key: a line of a
    // key read as `KEY=` would make a piece of the key a secret's name, which a person is shown.
    if ("open" in read) {
      refused.push({ line, why: "a quoted value whose quote is never closed: nothing after it is read" });
      break;
    }
    if ("why" in read) {
      refused.push({ line, why: read.why });
      continue;
    }
    if (!read.value) {
      refused.push({ line, why: "an empty value (the store keeps none)" });
      continue;
    }
    if (read.value.includes("${")) notes.add("A value with ${...} in it is kept as written, not expanded.");
    const name = secretNameOf(key, prefix);
    if (items.has(name)) notes.add(`${key} is given more than once: the last one is kept.`);
    const badName = nameRefusal(name);
    items.set(name, { key, line, name, ...(badName ? { badName } : {}) });
    values.set(name, read.value);
  }
  return { items: [...items.values()], refused, notes: [...notes], values };
}

/** Why a whole file is refused, by what is wrong with it; the route says each in a person's words. */
export type ImportRefusal = "too-large" | "key-store" | "template" | "not-credentials" | "not-text" | "empty" | "too-many";

/**
 * `bytes`, a file named `fileName`, read as secrets; or why the whole file is refused. `prefix` goes before every
 * name. The caller zeroes `bytes` after.
 */
export function readImport(fileName: string, bytes: Uint8Array, prefix = ""): ImportRead | { notRead: ImportRefusal } {
  const name = fileName.split(/[\\/]/).pop() ?? "";
  if (bytes.byteLength > IMPORT_MAX_BYTES) return { notRead: "too-large" };
  // A key store is binary: a secret's value is text, and storing one would change it.
  if (/\.(p12|pfx)$/i.test(name)) return { notRead: "key-store" };
  const env = ENV_FILE.test(name);
  if (env && TEMPLATE.test(name)) return { notRead: "template" };
  if (!env && !leftOut(name) && !credentialKind(name)) return { notRead: "not-credentials" };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { notRead: "not-text" };
  }
  if (!env) {
    const secret = secretNameOf(name, prefix);
    const badName = nameRefusal(secret);
    if (!text.trim()) return { notRead: "empty" };
    return { kind: "file", items: [{ key: name, line: null, name: secret, ...(badName ? { badName } : {}) }], refused: [], notes: [], values: new Map([[secret, text]]) };
  }
  const read = readEnv(text, prefix);
  if (read.items.length > IMPORT_MAX_KEYS) return { notRead: "too-many" };
  return { kind: "env", ...read };
}
