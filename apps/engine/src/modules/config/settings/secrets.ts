/**
 * The secret store, as the control plane may touch it.
 *
 * **Nothing here returns a value, and nothing ever should.** The store exists so a config file can
 * name a credential instead of holding one; a function here that handed one back would make every
 * caller of the control API — the dashboard, the CLI, and through the CLI an *agent* — able to read
 * every token on the box. `hasSecret` answers the only question anybody actually has about a value:
 * whether it resolves.
 */

import { secretBindingWarnings } from "@nouride/policy";
import { createLogger } from "@nouride/shared";
import { envNamesFor, type FieldChange, SecretError, type SecretPart, type StoreLock } from "@nouride/secrets";
import { fallbackKeyNames } from "@/modules/tools/builtins/search-backends.ts";
import { givePackSecret, unnamePackSecret } from "./agents.ts";
import type { SaveResult, SecretUse, SettingsDeps } from "./types.ts";

const log = createLogger("settings");

/** Whether a named secret resolves to anything. Never the value — see the MCP list endpoint. */
export function hasSecret(deps: SettingsDeps, name: string): boolean {
  return Boolean(deps.secrets.resolve(name));
}

export function groupContextDefault(deps: SettingsDeps): number {
  return deps.config.agents.groupContextMessages;
}

/** One credential, as a management screen needs to see it. Never a value. */
export interface SecretEntry {
  name: string;
  /** `env`, `store`, or `missing` — referenced by something and set by nobody. */
  origin: "env" | "store" | "missing";
  /**
   * What breaks if this is wrong, in the operator's words.
   *
   * The reason this endpoint is worth having at all. A list of names answers "what is stored"; the
   * question anybody actually arrives with is "which of these is the Discord token for Nox, and is
   * it set" — and a name alone cannot answer it, because the name is whatever somebody typed into
   * `config.toml` a year ago.
   */
  usedBy: string[];
  /**
   * Set in the store *and* shadowed by an environment variable of the same name.
   *
   * The store write succeeded and changes nothing, because `resolve` reads the environment first.
   * Invisible without this, and indistinguishable from the new value simply not working.
   */
  shadowed: boolean;
  /** What is said about it (0.8.19): free fields, a name and a text each. Never secret, so shown to whoever lists. */
  fields: Record<string, string>;
  /**
   * The agents whose commands are not handed it, though their pack names it: kept for some commands, for an agent on
   * a coding CLI with Nouride's `exec` off. "Needed by" alone read as working.
   */
  notHandedTo?: string[];
  /** The agents whose commands are handed it, and which commands: `*` for every one. Given and taken on the Secrets page. */
  givenTo?: { agent: string; commands: string[] }[];
  addedBy?: string;
  addedAt?: string;
  changedAt?: string;
}

/**
 * Every credential this daemon knows the name of, and what each one is for.
 *
 * Three sources, merged. What the store holds; what the environment provides for a name something
 * references; and what is referenced by the configuration and set by nobody — the last being the one
 * an operator most needs, because a missing credential shows up as a gateway that will not connect
 * rather than as anything saying which secret is absent.
 *
 * Still not values. `SecretStore` has no route to read one back and this does not add one.
 */
export function secretInventory(
  deps: SettingsDeps,
  /** A profile whose key is given by itself later, and that nothing asks for until then. */ waits?: (profile: { baseUrl: string }) => boolean,
  /**
   * What uses a secret that no setting names: a coding CLI's account and an MCP server's login each keep a sign-in as
   * one. Unsaid, Claude Code's was listed with "Nothing in your settings uses this name", and deleting it signed the
   * account out.
   */
  also: readonly SecretUse[] = [],
): SecretEntry[] {
  const usage = new Map<string, string[]>();
  const note = (name: string | undefined, what: string): void => {
    const key = name?.trim();
    if (!key) return;
    usage.set(key, [...(usage.get(key) ?? []), what]);
  };

  // `providers` is keyed by profile name, so the key is the name and the value carries the rest.
  for (const [name, profile] of Object.entries(deps.config.providers)) {
    // The gateway a build carries, while it is off: its two profiles are written at a new install's first start and
    // name a key the gateway itself makes when it is turned on. Listed as "needed but not set", an install set up
    // another way was told to add a key nobody has, and nothing was waiting on it.
    if (waits?.(profile) && !deps.secrets.origin(profile.apiKeySecret)) continue;
    note(profile.apiKeySecret, `provider ${name}`);
  }
  for (const gateway of deps.config.gateways) {
    note(gateway.tokenSecret, `gateway ${gateway.id}`);
    note(gateway.encryptionKeySecret, `gateway ${gateway.id} (session encryption)`);
  }
  note(deps.config.dashboard.oauth?.secretName, "dashboard sign-in");
  const notHanded = new Map<string, string[]>();
  const given = new Map<string, { agent: string; commands: string[] }[]>();
  for (const pack of deps.packs?.() ?? []) {
    for (const name of pack.secrets) note(name, `agent ${pack.agentId}'s commands`);
    for (const name of pack.secrets) {
      const commands = pack.commands?.[name];
      if (commands) given.set(name, [...(given.get(name) ?? []), { agent: pack.agentId, commands: [...commands] }]);
    }
    for (const name of pack.outOfReach ?? []) notHanded.set(name, [...(notHanded.get(name) ?? []), pack.agentId]);
  }
  // Only when something would use it: the stock config names `brave_search_api_key` whether or not
  // anybody has one, and a "missing" row for a key nobody needs is a false alarm.
  const web = deps.config.security.web;
  if (web.searchApiKey && (deps.secrets.origin(web.searchApiKey) || web.searchEndpoint || web.searchKind !== "brave")) {
    note(web.searchApiKey, "web search");
  }
  // The services a failed search goes on to, each with a key under a name of its own: used where it is set, needed by none.
  for (const { name } of web.fallbackEnabled ? fallbackKeyNames(web) : []) if (deps.secrets.origin(name)) note(name, "web search");

  // A key an MCP server is reached with is named in its own file: left out, the page called it unused, and a removed
  // provider's key went from under the server that shared it.
  for (const one of [...(deps.mcpSecrets?.() ?? []), ...also]) note(one.name, one.usedBy);

  const stored = new Set(deps.secrets.inventory().map((entry) => entry.name));
  const names = [...new Set([...stored, ...usage.keys()])].sort();

  return names.map((name) => {
    const origin = deps.secrets.origin(name);
    const said = stored.has(name) ? deps.secrets.describe(name) : null;
    return {
      name,
      origin: origin ?? "missing",
      usedBy: usage.get(name) ?? [],
      shadowed: origin === "env" && stored.has(name),
      fields: said?.fields ?? {},
      ...(notHanded.has(name) ? { notHandedTo: notHanded.get(name)! } : {}),
      ...(given.has(name) ? { givenTo: given.get(name)! } : {}),
      ...(said?.addedBy ? { addedBy: said.addedBy } : {}),
      ...(said?.addedAt ? { addedAt: said.addedAt } : {}),
      ...(said?.changedAt ? { changedAt: said.changedAt } : {}),
    };
  });
}

/** Whether the store is encrypted yet, and where its key is (0.8.19): said on the Secrets page and by `doctor`. */
export function secretLock(deps: Pick<SettingsDeps, "secrets">): StoreLock {
  return deps.secrets.lock();
}

/**
 * What is said about a stored secret, changed: its fields, a name and a text each. Its value is untouched, so it asks
 * nothing of anyone and is audited by the names it changed.
 */
export async function changeSecretFields(deps: Pick<SettingsDeps, "secrets" | "audit">, params: {
  name: string;
  change: FieldChange;
  actor?: string;
}): Promise<SaveResult<SecretPart> & { fields?: Record<string, string> }> {
  try {
    const fields = await deps.secrets.changeFields(params.name.trim(), params.change);
    const changed = [...Object.keys(params.change.set ?? {}), ...(params.change.remove ?? [])];
    deps.audit?.record({ action: "secret_fields_changed", actor: params.actor, details: { name: params.name, fields: changed } });
    return { ok: true, restartRequired: false, fields };
  } catch (err) {
    if (err instanceof SecretError) return { ok: false, error: err.message, field: err.part };
    throw err;
  }
}

/**
 * Whether an environment variable of the same name takes priority over the store.
 *
 * `resolve` checks the environment first, so writing a secret that is shadowed succeeds and changes
 * nothing — a silent no-op indistinguishable from success. Callers say this back rather than letting
 * somebody debug it later.
 */
export function secretShadowedByEnv(_deps: SettingsDeps, name: string): boolean {
  return envNamesFor(name).some((envName) => Boolean(process.env[envName]));
}

/**
 * Store a credential under a name.
 *
 * Overwriting is allowed, deliberately: an agent handed a rotated key should be able to store it,
 * and refusing would mean every rotation needs a human at a terminal. It is a change worth an audit
 * row, and it gets one — with the length, never the value.
 */
export async function setSecret(deps: Pick<SettingsDeps, "secrets" | "audit">, params: {
  name: string;
  value: string;
  actor?: string;
  /** What is said about it, given with the value (0.8.19). */
  fields?: FieldChange;
}): Promise<SaveResult<SecretPart>> {
  const name = params.name.trim();
  if (!name) return { ok: false, field: "name", error: "secret name is required" };
  if (!params.value) return { ok: false, field: "value", error: "a secret with no value is not a secret" };

  const replaced = deps.secrets.has(name);
  try {
    await deps.secrets.set(name, params.value, { ...(params.fields ? { fields: params.fields } : {}), ...(params.actor ? { actor: params.actor } : {}) });
  } catch (err) {
    // A field refused (a key's shape in it, a name too long), said back; the value is not stored without what was said.
    if (err instanceof SecretError) return { ok: false, error: err.message, field: err.part };
    throw err;
  }

  // Length and not a prefix: even four characters of a token is four characters of a token, and this
  // row is kept for thirty days.
  log.info("secret stored", { name, replaced, chars: params.value.length, actor: params.actor });
  deps.audit?.record({
    action: "secret_stored",
    actor: params.actor,
    details: { name, replaced, chars: params.value.length },
  });
  return { ok: true, restartRequired: false };
}

/**
 * Secrets read from a file, stored in one write (`SecretStore.importMany`): each with where it came from, `source` (the
 * file's name) and `imported` (the day and who), and the audit naming them, never a value or its length. A field the
 * store refuses as looking like a credential is left out, and said; a value or a name refused stores none of them.
 */
export async function importSecrets(deps: Pick<SettingsDeps, "secrets" | "audit">, params: {
  entries: readonly { name: string; value: string }[];
  /** The file's name, without its folder. */
  source: string;
  actor: string;
  day: string;
}): Promise<{ ok: true; replaced: string[]; fieldsLeft: boolean } | { ok: false; error: string }> {
  const replaced = params.entries.filter((entry) => deps.secrets.has(entry.name)).map((entry) => entry.name);
  const fields = { source: `imported from ${params.source}`, imported: `${params.day} by ${params.actor}` };
  const write = (set: Record<string, string>) => deps.secrets.importMany(params.entries.map((entry) => ({ ...entry, fields: { set } })), params.actor);
  let fieldsLeft = false;
  try {
    try {
      await write(fields);
    } catch (err) {
      if (!(err instanceof SecretError) || err.part !== "fields") throw err;
      // The file's name read as a credential's shape: stored without saying where it came from, and said.
      fieldsLeft = true;
      await write({ imported: fields.imported });
    }
  } catch (err) {
    if (err instanceof SecretError) return { ok: false, error: err.message };
    throw err;
  }
  const names = params.entries.map((entry) => entry.name);
  log.info("secrets imported", { count: names.length, replaced: replaced.length, actor: params.actor });
  deps.audit?.record({ action: "secret_imported", actor: params.actor, details: { names, source: params.source, replaced } });
  return { ok: true, replaced, fieldsLeft };
}

/**
 * Remove one.
 *
 * No restart is reported even though a live gateway may be authenticating with it: the gateway holds
 * the value it resolved at boot, so nothing breaks until something reloads. Saying "restart
 * required" would invite exactly the restart that turns a recoverable mistake into an outage.
 *
 * Deleted means deleted (0.7.17): gone for good — not still set in the environment — it goes from every agent's
 * `exec_secrets` too, so no command goes on asking for a value that is not there. The dialog says so first. What the
 * daemon's own config names it with — a provider's key, a connection's token — stays, and finds no value.
 */
export async function deleteSecret(deps: SettingsDeps, params: {
  name: string;
  actor?: string;
}): Promise<boolean> {
  const name = params.name.trim();
  if (!name) return false;
  const deleted = await deps.secrets.delete(name);
  const packs = deps.secrets.resolve(name) === undefined ? (deps.packs?.() ?? []).filter((pack) => pack.secrets.includes(name)) : [];
  const unnamed: string[] = [];
  for (const pack of packs) {
    if (await unnamePackSecret({ agentConfigPath: pack.configPath, reload: pack.reload, name })) unnamed.push(pack.agentId);
  }
  if (deleted || unnamed.length > 0) {
    log.warn("secret removed", { name, actor: params.actor, ...(unnamed.length > 0 ? { agents: unnamed } : {}) });
    deps.audit?.record({ action: "secret_removed", actor: params.actor, details: { name, ...(unnamed.length > 0 ? { agents: unnamed } : {}) } });
  }
  return deleted || unnamed.length > 0;
}

/** A command a secret is given to: a program's own name as it is typed, with no path, flag or space. */
const COMMAND_NAME = /^[A-Za-z0-9_][A-Za-z0-9._+-]*$/;

/** Why a secret was not given or taken, for whoever says it: the secret, the agent, a command's name, a shell named, or the pack's file. */
export type GiveRefusal = { ok: false; why: "secret" | "agent" | "command" | "runs-anything" | "pack"; error: string };

/**
 * A stored secret given to an agent's commands, by somebody who may (an admin on the Secrets page, or an agent's
 * `nouride secret give`, which asks an admin at every approval level): the agent's pack names it from then on,
 * for the commands said or for every one, and the agent is reloaded with it.
 *
 * An agent could not do this for itself. Its pack is not its own to write since agents run as their own users, the
 * file tools refuse a pack's `config.toml`, and neither the dashboard nor the command line had a way: an orchestrator
 * that needed a key already in the store asked its person, in a paragraph, to press a menu that did not exist.
 *
 * Refused for a name nothing resolves (a binding to no value is a command that asks for nothing), for an agent that is
 * not there, and for a command that is not a program's plain name. `variable`: what a command reads it as. `reaches`:
 * when: an agent's next command, or a coding CLI's next turn, when the CLI starts again with it. `others`: the other
 * agents whose commands are handed it too, for the answer to say whose it also is.
 */
export async function giveSecret(deps: SettingsDeps, params: {
  name: string;
  agentId: string;
  commands?: readonly string[];
  actor?: string;
}): Promise<{ ok: true; commands: string[]; variable: string; reaches: "command" | "turn"; changed: boolean; others: string[] } | GiveRefusal> {
  const name = params.name.trim();
  if (!name || deps.secrets.resolve(name) === undefined) return { ok: false, why: "secret", error: `"${name}" is not saved: the person sends it in a chat and secret_save keeps it, or adds it on the Secrets page` };
  const packs = deps.packs?.() ?? [];
  const pack = packs.find((one) => one.agentId === params.agentId);
  if (!pack) return { ok: false, why: "agent", error: `no agent "${params.agentId}"` };
  const asked = [...new Set((params.commands ?? []).map((command) => command.trim()).filter(Boolean))];
  const every = asked.length === 0 || asked.includes("*");
  const bad = every ? undefined : asked.find((command) => !COMMAND_NAME.test(command));
  if (bad !== undefined) return { ok: false, why: "command", error: `"${bad}" is not a command's name: give the program as it is typed, such as curl` };
  // A shell or an interpreter runs whatever it is handed: given to `bash` it read as narrowed, and a `bash -c` line,
  // read for the commands inside it, got nothing.
  const anything = every ? undefined : asked.find((command) => secretBindingWarnings([{ name, commands: [command] }]).length > 0);
  if (anything !== undefined) return { ok: false, why: "runs-anything", error: `"${anything}" runs whatever it is handed, so it is every command by another name: give it to every command, or name the program that needs it` };
  const commands = every ? ["*"] : asked;
  const saved = await givePackSecret({ agentConfigPath: pack.configPath, reload: pack.reload, name, commands });
  if (!saved.ok) return { ok: false, why: "pack", error: saved.error };
  if (saved.changed) {
    log.info("a secret given to an agent's commands", { name, agent: pack.agentId, commands, actor: params.actor });
    deps.audit?.record({ action: "secret_given", actor: params.actor, details: { name, agent: pack.agentId, commands } });
  }
  return { ok: true, commands, variable: envNamesFor(name)[0]!, reaches: pack.onCli ? "turn" : "command", changed: saved.changed, others: packs.filter((one) => one.agentId !== pack.agentId && one.secrets.includes(name)).map((one) => one.agentId) };
}

/** A secret taken from an agent's commands: its pack names it no more. `taken` false where it did not. */
export async function takeSecret(deps: SettingsDeps, params: { name: string; agentId: string; actor?: string }): Promise<{ ok: true; taken: boolean } | GiveRefusal> {
  const name = params.name.trim();
  const pack = (deps.packs?.() ?? []).find((one) => one.agentId === params.agentId);
  if (!pack) return { ok: false, why: "agent", error: `no agent "${params.agentId}"` };
  const taken = name !== "" && pack.secrets.includes(name) && (await unnamePackSecret({ agentConfigPath: pack.configPath, reload: pack.reload, name }));
  if (taken) {
    log.info("a secret taken from an agent's commands", { name, agent: pack.agentId, actor: params.actor });
    deps.audit?.record({ action: "secret_taken", actor: params.actor, details: { name, agent: pack.agentId } });
  }
  return { ok: true, taken };
}
