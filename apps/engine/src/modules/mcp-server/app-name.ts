/**
 * What a connected app is called. The name reaches an agent's prompt and the question put to a person ("asked for …"),
 * and an app gives its own: so it is one short line of letters, digits and little else, whoever wrote it.
 */

import type { McpToken } from "./tokens.store.ts";

const LONGEST = 40;

/** `given` as it may be shown and said; empty where nothing is left of it. Marks are letters too: Hindi has its vowels so. */
export function cleanAppName(given: string): string {
  const clean = given
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...clean].slice(0, LONGEST).join("").trim();
}

/** A name as its notes are filed under it: a path segment, so a slug (`mcp:<label>`). */
export function labelOf(name: string): string {
  const slug = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|(?<!_)_+$/g, "").slice(0, 32);
  return slug || "app";
}

/** What a connection is called before its app has said a word. */
const NEW_APP = "New app";
export const appNameOf = (token: Pick<McpToken, "name">): string => token.name ?? NEW_APP;

/** What a client calls itself at `initialize` (`clientInfo`): its title where it has one. Empty where it says neither. */
export function nameGiven(clientInfo: unknown): string {
  const { title, name } = (clientInfo && typeof clientInfo === "object" ? clientInfo : {}) as Record<string, unknown>;
  return [title, name].map((one) => (typeof one === "string" ? cleanAppName(one) : "")).find(Boolean) ?? "";
}
