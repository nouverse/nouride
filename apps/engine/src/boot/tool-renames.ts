/**
 * A tool that was merged into another, or moved behind the `nouride` tool, is written by its new name where an install
 * named it by the old one, once, before the packs load.
 *
 * A list in an agent's `config.toml` that names such a tool is refused when the pack loads, so an agent whose list was
 * written by the release before would not start. Each of `[tools] enabled`, `approval_required` and `blocked` is brought
 * forward by its own rule, because a name means something different in each:
 *
 * - `enabled`: the new name takes the place of the first old one that became it; a tool reached through `nouride` is
 *   taken out, as nothing in a list names it any more.
 * - `approval_required`: the merged tool is named where it asked before, except where the old tool had a gate of its own
 *   that the merged one keeps for just those calls (`send_message`, `skill_improve`): naming the merged tool there would
 *   make its other calls ask too.
 * - `blocked`: never looser, so every old name becomes the merged tool; only a name whose tool is now a part of a
 *   bigger one (`notes`, `work`, `nouride`) is taken out, as blocking that would take away far more than was blocked.
 *
 * The standing "always allow" grants of the tools are brought forward in the same start: `multi_edit` and `edit` take a
 * `path` the same way and a grant binds the agent, the tool and the workspace, so the row becomes an `edit` one. Every
 * other old tool's row is deleted, and the person is asked again once: the merged tool takes other arguments, so the
 * same key would stand for more than was granted.
 *
 * Nothing is left to find afterwards, which is what makes it once. A file that cannot be written is said and tried again
 * at the next start; it never stops this one.
 *
 * The release that deletes old forms deletes this file, its call and `config check`'s use of it: an install reaches it
 * through one that ran this.
 */

import { toolGrantKey } from "@nouride/policy";
import { dirExists, join, listDir, parseToml, readTextFileIfExists, statFile, type SqliteDb } from "@nouride/runtime";
import { createLogger } from "@nouride/shared";
import { editPackFile } from "@/modules/config/config-file.ts";
import { upsertTomlTable } from "@/modules/config/edit.ts";
import { ToolGrantStore } from "@/modules/tools/tool-grants.store.ts";

const log = createLogger("daemon");

/** Where each tool went when it was merged. */
const MERGED: Readonly<Record<string, string>> = {
  multi_edit: "edit",
  memory_search: "memory",
  memory_read: "memory",
  memory_recent: "memory",
  person_record: "person",
  person_notes: "person",
  send_file: "send",
  send_message: "send",
  plan: "notes",
  task_plan: "notes",
  session_status: "work",
  skill_create: "skill_write",
  skill_improve: "skill_write",
};

/** Tools that are reached through the `nouride` tool now, with the command that does what each did. */
const BEHIND_NOURIDE: Readonly<Record<string, string>> = {
  update: "nouride update",
  mcp_search: "nouride mcp search",
  skill_toggle: "nouride skills",
};

/** What a rule does with one list: the names it writes over, and the names it takes out with why. */
interface ListRule {
  rename: Readonly<Record<string, string>>;
  drop: Readonly<Record<string, string>>;
}

const behind = (): Record<string, string> => Object.fromEntries(Object.entries(BEHIND_NOURIDE).map(([name, command]) => [name, `its work is done with \`${command}\` now`]));
const except = (names: readonly string[]): Record<string, string> => Object.fromEntries(Object.entries(MERGED).filter(([name]) => !names.includes(name)));
const partOfBigger: Readonly<Record<string, string>> = {
  plan: "`notes` does it now, and blocking `notes` would block more than the tool blocked",
  task_plan: "`notes` does it now, and blocking `notes` would block more than the tool blocked",
  session_status: "`work` does it now, and blocking `work` would block more than the tool blocked",
};

const RULES: Readonly<Record<"enabled" | "approval_required" | "blocked", ListRule>> = {
  enabled: { rename: MERGED, drop: behind() },
  approval_required: {
    rename: except(["send_message", "skill_improve", "plan", "task_plan", "session_status"]),
    drop: {
      send_message: "`send` keeps the gate that tool had for a message to another chat",
      skill_improve: "`skill_write` keeps the gate that tool had for a change to a skill",
      plan: "`notes` asked for nothing",
      task_plan: "`notes` asked for nothing",
      session_status: "`work` asked for nothing",
      ...behind(),
    },
  },
  blocked: { rename: except(["plan", "task_plan", "session_status"]), drop: { ...partOfBigger, ...behind() } },
};

/** One name of one list that was written over or taken out; `to` is null for a name taken out. */
interface Change {
  list: keyof typeof RULES;
  from: string;
  to: string | null;
  why?: string;
}

/** A list with the rule applied: the new names in order, deduped; null where it names no old tool. */
function brought(list: readonly string[], name: keyof typeof RULES): { names: string[]; changes: Change[] } | null {
  const rule = RULES[name];
  const names: string[] = [];
  const changes: Change[] = [];
  for (const entry of list) {
    const to = rule.rename[entry];
    if (to !== undefined) changes.push({ list: name, from: entry, to });
    else if (entry in rule.drop) changes.push({ list: name, from: entry, to: null, why: rule.drop[entry] as string });
    const next = to ?? (entry in rule.drop ? null : entry);
    if (next !== null && !names.includes(next)) names.push(next);
  }
  return changes.length > 0 ? { names, changes } : null;
}

/** The pack's text with its lists brought forward, and what changed; the same text where it names no old tool. */
export function withNewToolNames(source: string): { text: string; changes: Change[] } {
  let tools: Record<string, unknown> | undefined;
  try {
    tools = parseToml<{ tools?: Record<string, unknown> }>(source).tools;
  } catch {
    return { text: source, changes: [] };
  }
  const values: Record<string, string[]> = {};
  const changes: Change[] = [];
  for (const name of Object.keys(RULES) as (keyof typeof RULES)[]) {
    const list = tools?.[name];
    if (!Array.isArray(list) || !list.every((entry): entry is string => typeof entry === "string")) continue;
    const done = brought(list, name);
    if (!done) continue;
    values[name] = done.names;
    changes.push(...done.changes);
  }
  return changes.length > 0 ? { text: upsertTomlTable(source, "tools", values), changes } : { text: source, changes: [] };
}

function sayChanges(agent: string, changes: readonly Change[]): void {
  for (const { list, from, to, why } of changes) {
    if (to !== null) log.info("a tool list named a tool by its old name: written with the new one", { agent, list, from, to });
    else log.warn("a tool list named a tool that is not a name in a list any more: taken out", { agent, list, from, why });
  }
}

/** The agents whose `config.toml` the next start writes the new tool names onto, read without writing (`config check`). */
export async function packsWithOldToolNames(agentsDir: string): Promise<string[]> {
  const found: string[] = [];
  for (const { name } of dirExists(agentsDir) ? listDir(agentsDir).filter((entry) => entry.isDirectory) : []) {
    // One that cannot be read is said where the pack is loaded.
    const source = await readTextFileIfExists(join(agentsDir, name, "config.toml")).catch(() => null);
    if (source !== null && withNewToolNames(source).changes.length > 0) found.push(name);
  }
  return found;
}

/** Bring every pack's lists forward. Answers the agents whose file was written. */
async function renamePackTools(agentsDir: string): Promise<string[]> {
  const written: string[] = [];
  for (const { name } of dirExists(agentsDir) ? listDir(agentsDir).filter((entry) => entry.isDirectory) : []) {
    const path = join(agentsDir, name, "config.toml");
    if (statFile(path)?.isDirectory !== false) continue;
    const found: Change[] = [];
    const edit = (source: string) => {
      const done = withNewToolNames(source);
      found.splice(0, found.length, ...done.changes);
      return done.text;
    };
    // A file that cannot be read and a folder that cannot be written in both throw from here: caught, so one agent's pack never stops the start.
    const saved = await editPackFile({ path, edit, reload: async () => {} }).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
    if (saved.ok && saved.changed) {
      written.push(name);
      sayChanges(name, found);
    }
    if (!saved.ok) log.warn("could not write the new tool names onto an agent's list: it does not start until its config.toml can be written", { agent: name, error: saved.error });
  }
  return written;
}

/**
 * Bring the live `tool_grants` rows of the old tools forward. Answers how many were rewritten and how many deleted.
 *
 * A row whose key is not the one its own columns make (written by hand, or by a build with another key) is deleted too:
 * it is not known to say what it seems to.
 */
function renameGrants(db: SqliteDb): { rewritten: number; deleted: number } {
  const old = new Set([...Object.keys(MERGED), ...Object.keys(BEHIND_NOURIDE)]);
  const grants = new ToolGrantStore({ db });
  const state = { rewritten: 0, deleted: 0 };
  db.transaction(() => {
    for (const row of grants.liveRows().filter((live) => old.has(live.tool))) {
      const made = toolGrantKey({ agentId: row.agentId, tool: row.tool, scopeDir: row.scopeDir });
      const key = toolGrantKey({ agentId: row.agentId, tool: "edit", scopeDir: row.scopeDir });
      if (row.tool === "multi_edit" && made === row.grantKey && !grants.find(key)) {
        grants.moveTo(row.id, "edit", key);
        state.rewritten += 1;
        log.info("a standing grant for a tool that was merged was written over to the tool that did its work", { agent: row.agentId, from: row.tool, to: "edit" });
        continue;
      }
      grants.drop(row.id);
      state.deleted += 1;
      log.warn("a standing grant for a tool that was merged was deleted: the person is asked once more", { agent: row.agentId, tool: row.tool });
    }
  });
  return state;
}

/** Bring every pack's tool lists and the standing grants of the old tools forward, once. Answers the agents whose file was written. */
export async function renameRetiredTools(input: { agentsDir: string; db: SqliteDb }): Promise<string[]> {
  const written = await renamePackTools(input.agentsDir);
  renameGrants(input.db);
  return written;
}
