/**
 * The tools that followed the daemon become names on each agent's own list, once.
 *
 * Eight tools were handed to a turn whatever `[tools] enabled` said: an agent with any tool held all of them, and one
 * with none still held two. No list a person saw named them, so none could be turned off for one agent. Each is now
 * held where the list names it (`tools/registry.ts`). So the first start on this build writes into every pack whose
 * list is spelled out the names it held all along: a list with a tool gains the eight it lacks, and an empty list the
 * two. A list that is every tool (`"*"`), and a pack that spells no list out and so takes the defaults, hold them
 * already and are left as they are.
 *
 * Written once and marked in the daemon's own state, so an agent a person later turns one off for keeps it off at the
 * next start. A pack that cannot be written is logged and tried again at the next start, alone; it never stops this
 * one. Run before the packs are loaded, so the agents start from what was written.
 *
 * The release that deletes old forms deletes this file and its call: an install reaches it through one that ran this.
 */

import { BUILTIN_TOOLS } from "@nouride/persona";
import { dirExists, join, listDir, parseToml, statFile } from "@nouride/runtime";
import { createLogger } from "@nouride/shared";
import type { StateRows } from "@/commons/daemon-state.store.ts";
import { editPackFile } from "@/modules/config/config-file.ts";
import { upsertTomlTable } from "@/modules/config/edit.ts";
import { rememberShown } from "@/modules/setup/tools-shown.ts";

const log = createLogger("daemon");

/** What every agent with a tool was handed, whatever its list said. */
export const ONCE_HANDED: readonly string[] = ["ask_agent", "attachment_read", "notes", "mission", "work", "schedule", "persona", "skill_root"];
/** What an agent whose list was empty was handed all the same. */
const HANDED_TO_NONE: readonly string[] = ["ask_agent", "attachment_read"];

/** A pack's `[tools] enabled` as it is written: null where it spells none out, or the file does not parse. */
function listedTools(source: string): string[] | null {
  try {
    const enabled = parseToml<{ tools?: { enabled?: unknown } }>(source).tools?.enabled;
    return Array.isArray(enabled) ? enabled.filter((name): name is string => typeof name === "string") : null;
  } catch {
    return null;
  }
}

/** The pack's text with the names it held all along on its list; the same text where there is nothing to add. */
export function withHandedTools(source: string): string {
  const listed = listedTools(source);
  if (!listed || listed.includes("*")) return source;
  const add = (listed.length > 0 ? ONCE_HANDED : HANDED_TO_NONE).filter((name) => !listed.includes(name));
  return add.length > 0 ? upsertTomlTable(source, "tools", { enabled: [...listed, ...add] }) : source;
}

/** Bring every pack's list forward, once. Answers the agents whose file was written at this start. */
export async function nameHandedTools(input: { agentsDir: string; state: StateRows; now?: () => number }): Promise<string[]> {
  const before = input.state.get("tools-by-name");
  const left = before === null ? null : ((JSON.parse(before) as { failed?: string[] }).failed ?? []);
  if (left !== null && left.length === 0) return [];
  const packs = dirExists(input.agentsDir) ? listDir(input.agentsDir).filter((entry) => entry.isDirectory && (left === null || left.includes(entry.name))) : [];
  const written: string[] = [];
  const failed: string[] = [];
  for (const { name } of packs) {
    const path = join(input.agentsDir, name, "config.toml");
    if (statFile(path)?.isDirectory !== false) continue;
    // A file that cannot be read and a folder that cannot be written in both throw from here: caught, so one agent's pack never stops the start.
    const saved = await editPackFile({ path, edit: withHandedTools, reload: async () => {} }).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
    if (saved.ok && saved.changed) written.push(name);
    if (!saved.ok) {
      failed.push(name);
      log.warn("could not write the tools an agent held all along onto its list: it goes without them until its config.toml can be written", { agent: name, error: saved.error });
    }
  }
  input.state.set("tools-by-name", JSON.stringify({ at: (input.now ?? Date.now)(), failed }));
  // Every list is taken as shown with the tools of this build: one a later build adds is then marked new on the tab.
  if (before === null) rememberShown(input.state, packs.map((pack) => pack.name), BUILTIN_TOOLS);
  if (written.length > 0) log.info("wrote the tools each agent held all along onto its own list: each can now be turned off on its Tools tab", { agents: written });
  return written;
}
