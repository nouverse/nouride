/**
 * The folders an agent works in beside its own: listed with whether each reaches, added, fixed and taken away from its
 * Folders card, `nouride agent folder add|rm|list`, a new agent's project folder, and the agent's own ask (`folder`).
 * Before, they were `[workspace] roots`, a line a person edited in the pack's config.toml, and on an install where each
 * agent is its own user a folder named there was still closed to it: a person who tried Nouride could not get an agent
 * to write the folder they named, and uninstalled it.
 *
 * How an agent is let in depends on the install (`FolderHost`): where each agent is its own user the root helper gives
 * its user the rights (`nouride-run grant`, `packages/isolation`), and a folder Nouride's own service sees read-only is
 * opened by one restart; on a Mac, in a container, or wherever the agents share Nouride's own user, the folder is named
 * and what stands in the way is said (macOS privacy, a mount the container lacks). Written as the Files tab's save
 * writes the pack (`files.ts`): the version before kept, the agent reloaded, audited.
 */

import { expandHome, folderReach, isAbsolute, join, nearestThere, parseToml, privacyKept, privacyLetsIn, privacyLetsInLater, resolve, statFile, type FolderReach } from "@nouride/runtime";
import type { AgentRegistry } from "@nouride/persona";
import { removeTomlKey, removeTomlTable, upsertTomlTable } from "@/modules/config/edit.ts";
import type { FileService } from "./files.ts";
import { privatePathOf } from "./copy-places.ts";
import { folderRefused, privateRefused, within } from "./folder-rules.ts";
import {
  canSentence,
  closedSentence,
  containerSentence,
  missingSentence,
  movedSentence,
  offlineSentence,
  notFoundSentence,
  OLD_HELPER,
  OPENING,
  opensSentence,
  strayedSentence,
  stuckSentence,
  unknownSentence,
  privacySentence,
  sharedClosedSentence,
  type FolderAccess,
} from "./folder-words.ts";

export type { FolderAccess };

/**
 * Where a folder to take away is now, where it is not where it was given and the helper did not find it: where the
 * person says it is (`at`), or `gone`, deleted.
 */
export type FolderNow = { at: string } | { gone: true } | { driveGone: true };

/** The root helper's word, as `boot/agent-folders.ts` reads it. */
export interface FolderHelper {
  grant(agentId: string, path: string, readOnly: boolean): Promise<{ how: "given" | "opens"; folder: string; replaced: string[] } | { how: "old" } | { how: "unknown" } | { how: "refused"; why: string }>;
  /**
   * The agent's grants as the helper keeps them; null where it cannot say (an earlier release's helper). `stuck`: what
   * the agent made there that its last take-back could not hand over, for which the helper keeps the grant. `moved`:
   * its folder is no longer where it was given.
   */
  list(agentId: string): Promise<{ path: string; access: FolderAccess; stuck: number; moved: boolean; offline: boolean }[] | null>;
  /** Taken back wherever its folder is now: found by what it is (`at`), or `moved` where it was not found. */
  revoke(
    agentId: string,
    path: string,
    now?: FolderNow,
  ): Promise<{ how: "revoked"; stuck: number; at?: string } | { how: "absent" } | { how: "moved" } | { how: "offline" } | { how: "old" } | { how: "refused"; why: string }>;
  /** Before a tool's gate, which asks a person with what it found (`tools/folder-ask.ts`): briefly, never holding anything up. */
  look(agentId: string, path: string): Promise<{ how: "folder"; folder: string; has: "r" | "rw" | null } | { how: "old" } | { how: "refused"; why: string }>;
  /** Whether the agent's commands, as its own user, read the folder, and write it where `access` says so. */
  reaches(agentId: string, path: string, access: FolderAccess): Promise<boolean>;
}

/**
 * How this install lets an agent into a folder: through the root helper, where each agent is its own user; or not at
 * all, where the agents share Nouride's own `user` (a Mac, a container, an install without the helper).
 */
export type FolderHost = { kind: "users"; helper: FolderHelper } | { kind: "mac" | "container" | "shared"; user: string };

/** A folder's state as its row says it. `fix`: the one way on a person has from the card, where there is one. */
export interface FolderRow {
  path: string;
  access: FolderAccess;
  /**
   * `stray`: given by the helper and in no line of the agent's settings (a save that failed, a line deleted by hand).
   * `stuck`: taken back but for what the agent made there that could not be handed over, kept by the helper.
   * `moved`: the helper's grant, its folder no longer where it was given (moved, renamed or deleted).
   */
  state: "ready" | "opening" | "closed" | "privacy" | "missing" | "stray" | "stuck" | "moved" | "offline";
  /** The state in a sentence, or null where it is ready. */
  said: string | null;
  fix: "grant" | "check" | null;
}

/** Why a change was not made, for the route to answer with a status. Each comes with its sentence. */
export type FolderRefusal = "agent" | "path" | "refused" | "missing" | "old" | "unknown" | "conflict" | "unsaved" | "stuck" | "moved" | "offline";

export type FolderChange =
  | { ok: true; path: string; access: FolderAccess; said: string; opens: boolean; replaced: string[] }
  | { ok: false; refused: FolderRefusal; error: string };

/** Who to tell in a chat once a restart that opens a folder is over: the chat an agent asked from. */
export interface FolderFollowUp {
  gatewayId: string;
  chatId: string;
}

export interface FoldersDeps {
  registry: Pick<AgentRegistry, "get">;
  files: Pick<FileService, "read" | "write">;
  host: FolderHost;
  /** `.nouride`, the workspace, and the home of the account Nouride runs as. */
  places: { nouride: string; workspaceDir: string; ownHome?: string };
  /** Asks for the one restart that opens a folder, once nothing is running. Absent: nothing could start it again. */
  restart?: (input: { by: string; agentId: string; folder: string; followUp?: FolderFollowUp }) => { ok: boolean; note: string };
  /** About how long a restart takes here, measured; null before it is known. */
  restartSeconds?: () => number | null;
}

/** A folder as given: `~` expanded and normalized, or null where it is not a full path. */
function fullPath(given: string): string | null {
  const expanded = expandHome(given.trim());
  return expanded && isAbsolute(expanded) ? resolve(expanded) : null;
}

/** `[workspace] roots` and `read_only_roots` as written in a pack's file. */
interface Lists {
  write: string[];
  read: string[];
}

const KEYS: Record<FolderAccess, string> = { write: "roots", read: "read_only_roots" };

function writtenLists(text: string): Lists {
  const workspace = (text.trim() ? parseToml<{ workspace?: Record<string, unknown> }>(text) : {}).workspace ?? {};
  const list = (key: string) => (Array.isArray(workspace[key]) ? (workspace[key] as unknown[]).filter((one): one is string => typeof one === "string") : []);
  return { write: list(KEYS.write), read: list(KEYS.read) };
}

/** The file with these lists, a key taken away when its list is empty, and `[workspace]` with the last of it. */
function withLists(text: string, lists: Lists): string {
  let next = text;
  for (const access of ["write", "read"] as const) {
    next = lists[access].length > 0 ? upsertTomlTable(next, "workspace", { [KEYS[access]]: lists[access] }) : removeTomlKey(next, "workspace", KEYS[access]);
  }
  const left = parseToml<{ workspace?: Record<string, unknown> }>(next).workspace;
  return left && Object.keys(left).length === 0 ? removeTomlTable(next, "workspace").replace(/(?<!\n)\n+$/, "\n") : next;
}

export class Folders {
  /** Folders opened for the service and waiting for its restart. Held in memory, so the restart itself forgets them. */
  private readonly opening = new Set<string>();
  /** The privacy-kept folders macOS was found to let Nouride into, and when: a yes is not asked again for a minute. */
  private readonly letIn = new Map<string, number>();

  constructor(private readonly deps: FoldersDeps) {}

  /** How this install lets an agent in: said by the card, which offers Fix only where the helper can. */
  get kind(): FolderHost["kind"] {
    return this.deps.host.kind;
  }

  nameOf(agentId: string): string {
    return this.deps.registry.get(agentId)?.config.displayName ?? agentId;
  }

  /**
   * How Nouride's own user reaches a folder. On a Mac, one in Documents, Desktop, Downloads or iCloud Drive is read
   * only once macOS has let Nouride in, asked of a child that may wait on macOS's question in the daemon's place.
   */
  reach(path: string): FolderReach {
    return this.privacyClosed(path) ? "privacy" : folderReach(path);
  }

  private privacyClosed(path: string): boolean {
    const top = this.privacyTop(path);
    if (!top) return false;
    if (!privacyLetsIn(top)) return true;
    this.letIn.set(top, Date.now());
    return false;
  }

  /** `privacyClosed`, its child waited for without holding anything up: for `look`, which a person's question waits on. */
  private async privacyClosedLater(path: string): Promise<boolean> {
    const top = this.privacyTop(path);
    if (!top) return false;
    if (!(await privacyLetsInLater(top))) return true;
    this.letIn.set(top, Date.now());
    return false;
  }

  /** The privacy-kept folder macOS has not been found to let Nouride into in the last minute, that `path` is in. */
  private privacyTop(path: string): string | null {
    const top = this.deps.host.kind === "mac" ? privacyKept(path, this.deps.places.ownHome) : null;
    return top && Date.now() - (this.letIn.get(top) ?? 0) >= 60_000 ? top : null;
  }

  /** The folders the agent's settings name now: a turn's own were read when it began, before one given in it. */
  held(agentId: string): { write: readonly string[]; read: readonly string[] } {
    const config = this.deps.registry.get(agentId)?.config;
    return { write: config?.workspaceRoots ?? [], read: config?.workspaceReadOnlyRoots ?? [] };
  }

  /** Each folder the agent has beside its own, with its state; null where there is no such agent. */
  async list(agentId: string): Promise<FolderRow[] | null> {
    const agent = this.deps.registry.get(agentId);
    if (!agent) return null;
    const rows = [
      ...agent.config.workspaceRoots.map((path) => ({ path, access: "write" as const })),
      ...agent.config.workspaceReadOnlyRoots.map((path) => ({ path, access: "read" as const })),
    ];
    const host = this.deps.host;
    const kept = host.kind === "users" ? ((await host.helper.list(agentId)) ?? []) : [];
    const name = this.nameOf(agentId);
    // What the helper keeps for what could not be handed over, or for a folder moved, is said as that, whether or not a
    // line still names it.
    const keptFor = (path: string) => kept.find((held) => held.path === path && (held.stuck > 0 || held.moved || held.offline));
    const heldRow = (held: { path: string; access: FolderAccess; stuck: number; offline: boolean }): FolderRow =>
      held.stuck > 0
        ? { path: held.path, access: held.access, state: "stuck", said: stuckSentence(name, held.path, held.stuck), fix: null }
        : held.offline
          ? { path: held.path, access: held.access, state: "offline", said: offlineSentence(name, held.path), fix: null }
          : { path: held.path, access: held.access, state: "moved", said: movedSentence(name, held.path), fix: null };
    const listed = await Promise.all(
      rows.map(async ({ path, access }) => {
        const held = keptFor(path);
        return held ? heldRow({ ...held, access }) : { path, access, ...(await this.stateOf(agentId, path, access)) };
      }),
    );
    // What the helper gave and no line names any more is not out of sight: its rights are still on the folder.
    const strays = kept
      .filter((held) => !rows.some((row) => row.path === held.path))
      .map((held) => (held.stuck > 0 || held.moved || held.offline ? heldRow(held) : { path: held.path, access: held.access, state: "stray" as const, said: strayedSentence(name, held.path), fix: null }));
    return [...listed, ...strays];
  }

  private async stateOf(agentId: string, path: string, access: FolderAccess): Promise<Omit<FolderRow, "path" | "access">> {
    const host = this.deps.host;
    if (this.opening.has(path)) return { state: "opening", said: OPENING, fix: null };
    if (host.kind === "users") {
      if (await host.helper.reaches(agentId, path, access)) return { state: "ready", said: null, fix: null };
      return { state: "closed", said: closedSentence(this.nameOf(agentId), path), fix: "grant" };
    }
    const reach = this.reach(path);
    if (reach === "missing" || reach === "file") return { state: "missing", said: host.kind === "container" ? containerSentence(path) : missingSentence(path), fix: null };
    if (reach === "privacy") return { state: "privacy", said: privacySentence(path, this.deps.places.ownHome), fix: "check" };
    const reaches = access === "read" ? reach !== "closed" : reach === "writable";
    return reaches ? { state: "ready", said: null, fix: null } : { state: "closed", said: sharedClosedSentence(host.user, path, host.kind === "shared"), fix: null };
  }

  /** Why the folder is never given to this agent, or the full path to ask about: read on the path, before anyone is asked. */
  check(agentId: string, given: string): { path: string } | { refused: FolderRefusal; error: string } {
    if (!this.deps.registry.get(agentId)) return { refused: "agent", error: `No agent called "${agentId}".` };
    const path = fullPath(given);
    if (!path) return { refused: "path", error: `"${given}" is not a full path: name the folder as it is on this machine, from /.` };
    const { nouride, workspaceDir, ownHome } = this.deps.places;
    const theirs = this.privateOf(agentId, path);
    if (theirs) return { refused: "refused", error: theirs };
    const own = [join(workspaceDir, "shared"), join(workspaceDir, "private", agentId)];
    const refused = folderRefused(path, { nouride, own, ...(ownHome ? { ownHome } : {}) });
    return refused ? { refused: "refused", error: refused } : { path };
  }

  /** Why another agent's private folder is not given, for a path in one; null for any other. */
  private privateOf(agentId: string, path: string): string | null {
    const { workspaceDir } = this.deps.places;
    const whose = privatePathOf(workspaceDir, path)?.agentId;
    return whose && whose !== agentId ? privateRefused(path, this.nameOf(whose), workspaceDir) : null;
  }

  /**
   * The folder to ask for, for a path the agent was refused at: the repository it is in, else the folder named, or the
   * one of the agent's own that holds it already (`has`). Where each agent is its own user the helper looks, as root,
   * since a folder behind a person's home is closed to Nouride's own user. Where nothing here can let the agent in, a
   * folder Nouride's own user does not reach as `access` asks is refused before anyone is asked: a yes would give nothing.
   */
  async look(agentId: string, given: string, access: FolderAccess = "read"): Promise<{ folder: string; has: FolderAccess | null } | { refused: FolderRefusal; error: string }> {
    const checked = this.check(agentId, given);
    const path = "path" in checked ? checked.path : fullPath(given);
    if (!path) return checked as { refused: FolderRefusal; error: string };
    const theirs = this.privateOf(agentId, path);
    if (theirs) return { refused: "refused", error: theirs };
    const host = this.deps.host;
    if (host.kind === "users") {
      const found = await host.helper.look(agentId, path);
      if (found.how === "folder") return { folder: found.folder, has: found.has === "rw" ? "write" : found.has === "r" ? "read" : null };
      return found.how === "old" ? { refused: "old", error: OLD_HELPER } : { refused: "refused", error: found.why };
    }
    // Nothing in a folder macOS keeps from Nouride is looked at: the look would wait on macOS's question.
    if (await this.privacyClosedLater(path)) return { refused: "refused", error: privacySentence(path, this.deps.places.ownHome, "ask for it again") };
    // The nearest folder that is there: a file's own, or the one a path not made yet would go in.
    let near = nearestThere(path);
    while (near !== "/" && statFile(near)?.isDirectory !== true) near = resolve(near, "..");
    const folder = repositoryOf(near);
    const agent = this.deps.registry.get(agentId)!;
    const held = [...agent.config.workspaceRoots.map((root) => [root, "write"] as const), ...agent.config.workspaceReadOnlyRoots.map((root) => [root, "read"] as const)].find(([root]) => within(folder, root));
    if (held) return { folder: held[0], has: held[1] };
    const again = this.check(agentId, folder);
    if (!("path" in again)) return again;
    const reach = (await this.privacyClosedLater(folder)) ? "privacy" : folderReach(folder);
    const reaches = reach === "privacy" || reach === "writable" || (access === "read" && reach !== "closed");
    return reaches ? { folder, has: null } : { refused: "refused", error: sharedClosedSentence(host.user, folder, host.kind === "shared") };
  }

  /**
   * Give the agent a folder, or give it again (Fix): checked, let in, then written into its pack. `followUp`: the chat
   * to tell once the restart that opens it is over, where one is needed. `details` goes into the audit entry.
   */
  async add(input: { agentId: string; path: string; access: FolderAccess; actor: string; details?: Record<string, unknown>; followUp?: FolderFollowUp }): Promise<FolderChange> {
    const checked = this.check(input.agentId, input.path);
    if ("refused" in checked) return { ok: false, ...checked };
    const name = this.nameOf(input.agentId);
    const host = this.deps.host;
    let path = checked.path;
    let replaced: string[] = [];
    let opens = false;
    if (host.kind === "users") {
      const granted = await host.helper.grant(input.agentId, path, input.access === "read");
      if (granted.how === "old") return { ok: false, refused: "old", error: OLD_HELPER };
      if (granted.how === "unknown") return { ok: false, refused: "refused", error: unknownSentence(name, path) };
      if (granted.how === "refused") return { ok: false, refused: "refused", error: granted.why };
      ({ folder: path, replaced } = granted);
      opens = granted.how === "opens";
    } else {
      const reach = this.reach(path);
      if (reach === "missing" || reach === "file") return { ok: false, refused: "missing", error: host.kind === "container" ? containerSentence(path) : missingSentence(path) };
      // Nothing here lets the agent in, so a folder its user cannot reach is not named as given: told to go on, an agent
      // on a coding CLI offered the person a `chown` instead. macOS's privacy is the person's one switch, and is named.
      const reaches = reach === "privacy" || reach === "writable" || (input.access === "read" && reach !== "closed");
      if (!reaches) return { ok: false, refused: "refused", error: sharedClosedSentence(host.user, path, host.kind === "shared") };
    }
    const saved = await this.write(input.agentId, input.actor, (lists, same) => moved(lists, same, path, input.access, replaced), { added: path, access: input.access, ...input.details });
    if (saved) {
      // Given and not written: taken back, so no right is left that its card does not show.
      if (host.kind === "users") await host.helper.revoke(input.agentId, path);
      return saved;
    }
    let said = canSentence(name, path, input.access);
    if (opens) said = this.open(input, path);
    else if (host.kind !== "users") said = (await this.stateOf(input.agentId, path, input.access)).said ?? said;
    return { ok: true, path, access: input.access, said, opens, replaced };
  }

  /** The restart that opens a folder for Nouride's own service, asked for, and what to say of it. */
  private open(input: { agentId: string; actor: string; followUp?: FolderFollowUp }, path: string): string {
    this.opening.add(path);
    const asked = this.deps.restart?.({ by: input.actor, agentId: input.agentId, folder: path, ...(input.followUp ? { followUp: input.followUp } : {}) });
    if (!asked?.ok) return `${canSentence(this.nameOf(input.agentId), path, "write")} It opens for writing at Nouride's next start: ${asked?.note ?? "nothing here restarts it"}.`;
    return opensSentence(path, this.deps.restartSeconds?.() ?? null);
  }

  /**
   * Take a folder away: its rights taken back first, wherever its folder is now, then its line. Named as the card lists
   * it, or as written. `now`: where the person says a folder that was not found is now, or that it was deleted.
   */
  async remove(input: { agentId: string; path: string; actor: string; now?: FolderNow; details?: Record<string, unknown> }): Promise<FolderChange> {
    const agent = this.deps.registry.get(input.agentId);
    if (!agent) return { ok: false, refused: "agent", error: `No agent called "${input.agentId}".` };
    const path = fullPath(input.path) ?? input.path.trim();
    let access: FolderAccess | null = agent.config.workspaceRoots.includes(path) ? "write" : agent.config.workspaceReadOnlyRoots.includes(path) ? "read" : null;
    let stuck = 0;
    let foundAt: string | undefined;
    const host = this.deps.host;
    if (host.kind === "users") {
      // Taken back whether or not a line names it: one the helper gave and no line names is a stray the card shows.
      const revoked = await host.helper.revoke(input.agentId, path, input.now);
      if (revoked.how === "refused") return { ok: false, refused: "refused", error: revoked.why };
      // Not found where it went: nothing changed, and the line stays until the person says where it is.
      if (revoked.how === "moved") return { ok: false, refused: "moved", error: notFoundSentence(this.nameOf(input.agentId), path) };
      if (revoked.how === "offline") return { ok: false, refused: "offline", error: offlineSentence(this.nameOf(input.agentId), path, true) };
      if (revoked.how === "revoked") {
        access ??= "write";
        stuck = revoked.stuck;
        foundAt = revoked.at;
      }
    }
    if (!access) return { ok: false, refused: "unknown", error: `${path} is not one of ${input.agentId}'s folders.` };
    const gone = (lists: Lists, same: Same) => ({ write: lists.write.filter((one) => !same(one, path)), read: lists.read.filter((one) => !same(one, path)) });
    const saved = await this.write(input.agentId, input.actor, gone, { removed: path, ...(foundAt ? { foundAt } : {}), ...input.details });
    if (saved) return saved;
    // Off its settings, as asked; still on its card for what is left, which the helper keeps until Remove hands it over.
    if (stuck > 0) return { ok: false, refused: "stuck", error: stuckSentence(this.nameOf(input.agentId), path, stuck) };
    this.opening.delete(path);
    const said = `${this.nameOf(input.agentId)} no longer works in ${path}${foundAt ? `, found moved to ${foundAt}` : ""}.`;
    return { ok: true, path, access, said, opens: false, replaced: [] };
  }

  /** The pack's file with its lists changed, saved as the Files tab saves it; null once saved, or why it was not. */
  private async write(agentId: string, actor: string, change: (lists: Lists, same: Same) => Lists, details: Record<string, unknown>): Promise<FolderChange | null> {
    const read = await this.deps.files.read(agentId, "config.toml");
    if ("error" in read) return { ok: false, refused: "agent", error: read.error };
    const before = read.content;
    // A line as written is read as the loader reads it: `~` expanded, a relative one against the pack.
    const dir = this.deps.registry.get(agentId)?.dir ?? "/";
    const same: Same = (written, path) => {
      const expanded = expandHome(written.trim());
      return (isAbsolute(expanded) ? resolve(expanded) : resolve(dir, expanded)) === path;
    };
    let content: string;
    try {
      const lists = writtenLists(before);
      const next = change(lists, same);
      if (sameLists(lists, next)) return null;
      content = withLists(before, next);
    } catch (err) {
      return { ok: false, refused: "unsaved", error: `Saved nothing: ${err instanceof Error ? err.message : String(err)}` };
    }
    const saved = await this.deps.files.write({ agentId, name: "config.toml", content, expected: before, actor, details: { via: "folders", ...details } });
    if (saved.ok) return null;
    return { ok: false, refused: "conflict" in saved ? "conflict" : "unsaved", error: saved.error };
  }
}

/** Whether a line as written names this full path. */
type Same = (written: string, path: string) => boolean;

const sameLists = (a: Lists, b: Lists) => a.write.join("\n") === b.write.join("\n") && a.read.join("\n") === b.read.join("\n");

/** `path` in the list its access says, out of the other, and the folders it now holds out of both. */
function moved(lists: Lists, same: Same, path: string, access: FolderAccess, replaced: readonly string[]): Lists {
  const keep = (one: string) => !same(one, path) && !replaced.some((inner) => same(one, inner));
  const write = lists.write.filter(keep);
  const read = lists.read.filter(keep);
  (access === "write" ? write : read).push(path);
  return { write, read };
}

/** The repository a folder is in, as Nouride's own user sees it: never looked for above a home; else the folder. */
function repositoryOf(folder: string): string {
  for (let at = folder; at !== "/" && !/^\/(home|Users)\/[^/]+$/.test(at); at = resolve(at, "..")) {
    if (statFile(join(at, ".git"))) return at;
  }
  return folder;
}
