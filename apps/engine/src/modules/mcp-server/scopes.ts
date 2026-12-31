/**
 * What a connection to Nouride's MCP server may do (`docs/SPEC.md` §7.7). It names its person and its agents; scopes
 * say what of those it reaches, so an app that only needs a persona does not also read everything that was said.
 *
 * - `agents`: give the agents work and read what they answer, in conversations of its own (`agent-tools.ts`).
 * - `missions`: see the missions of those agents that are its person's, and draft one (`mission-tools.ts`).
 * - `missions:start`: start a draft in that person's place.
 * - `schedules`: see the automations of those agents that are its person's (`schedule-tools.ts`).
 * - `approvals`: see what waits for that person's yes, and answer it in their place (`approval-tools.ts`).
 * - `memory`: search, read and count conversations and facts, as the connection's person would see them.
 * - `memory:write`: save a conversation, condensed, as a transcript filed tonight like one of theirs.
 * - `sessions`: have its sessions saved automatically, by a hook on the computer it is on (`session-saves.ts`).
 * - `personas`: who each agent is: its persona files, as prompts and resources.
 *
 * And three for an app trusted with the whole install, each off until somebody turns it on (`direct-tools.ts`):
 *
 * - `exec`: run commands on this machine as those agents.
 * - `admin`: change what Nouride is: its agents, connections, people, access, skills and settings.
 * - `secrets`: use the saved secrets those agents are handed, by name, and save one.
 *
 * What of these is an admin's to do here is nothing to an app of anybody else's (`adminScopes`).
 *
 * Kept as a space-separated list, as OAuth writes scopes, so a future one is a word, not a column.
 */

import { agentCommandsHaveOwnUsers } from "@nouride/runtime";

export const SCOPES = ["agents", "missions", "missions:start", "schedules", "approvals", "memory", "memory:write", "sessions", "personas", "exec", "admin", "secrets"] as const;
export type Scope = (typeof SCOPES)[number];

/**
 * What only an app of an admin's may be given, and may do for as long as its person is one. Running commands is among it
 * where the agents' commands run as Nouride's own user: a command there can reach all that Nouride keeps, which is as
 * much as an admin can.
 */
export const adminScopes = (): readonly Scope[] => (agentCommandsHaveOwnUsers() ? ["admin", "secrets"] : ["exec", "admin", "secrets"]);

/** What a connection made without saying gets: asking its agents, and nothing else. */
export const DEFAULT_SCOPES: readonly Scope[] = ["agents"];

const isScope = (value: string): value is Scope => (SCOPES as readonly string[]).includes(value);

/** Scopes as a person or a client wrote them, or why not. Order and repeats do not matter. */
export function parseScopes(input: readonly string[]): Scope[] | { error: string } {
  const unknown = input.filter((scope) => !isScope(scope));
  if (unknown.length) return { error: `unknown scope ${unknown.map((scope) => `"${scope}"`).join(", ")} (the scopes are ${SCOPES.join(", ")})` };
  const scopes = SCOPES.filter((scope) => input.includes(scope));
  if (scopes.length === 0) return { error: `a token needs at least one scope: ${SCOPES.join(", ")}` };
  return scopes;
}

/** Stored form: every known scope, in order. Unknown words from an older or newer build are dropped. */
export const scopesFromColumn = (column: string): Scope[] => SCOPES.filter((scope) => column.split(" ").includes(scope));
export const scopesToColumn = (scopes: readonly Scope[]): string => SCOPES.filter((scope) => scopes.includes(scope)).join(" ");
