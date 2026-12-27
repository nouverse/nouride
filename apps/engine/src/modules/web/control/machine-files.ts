/**
 * A file or a folder of the machine Nouride runs on, as an admin names one on a page to go along with a note to a
 * mission: what the browser behind Attach lists (`routes/folders.ts`) and what a note then takes (`mission-sent.ts`), by
 * one rule, so that nothing is offered which is refused a press later.
 *
 * Never where a credential is kept: what the files listing leaves out (`system-files.ts` `leftOut`), and what stands at
 * the top of somebody's home under a name with a dot, where tools keep their sign-ins. Nor Nouride's database, which is
 * everybody's chats. Asked of a path as it is written and of where it leads: a link to a key is the key.
 */

import { isAbsolute, realPathStrict, resolve, statFile } from "@nouride/runtime";
import { filesRoot, isDatabase, leftOut } from "./system-files.ts";
import type { ControlDeps } from "./types.ts";

/** Whether a path of this machine, whole and with no link left in it, is one no page lists or hands on. */
export function heldBack(deps: Pick<ControlDeps, "ctx">, at: string): boolean {
  const root = filesRoot(deps.ctx.configSource, deps.ctx.config.daemon.dataDir);
  const own = realPathStrict(root) ?? root;
  if (at === own) return false;
  if (at.startsWith(`${own}/`)) return leftOut(at.slice(own.length + 1)) || isDatabase(at);
  const parts = at.split("/").filter(Boolean);
  const home = parts[0] === "home" || parts[0] === "Users" ? 2 : parts[0] === "root" ? 1 : 0;
  if (home > 0 && parts[home]?.startsWith(".")) return true;
  return leftOut(parts.slice(home).join("/"));
}

/** Where a path somebody named leads, and what is there; or why nothing is taken from it. */
export type MachinePlace = { at: string; folder: boolean } | { why: "path" | "missing" | "held" };

export function machinePlace(deps: Pick<ControlDeps, "ctx">, named: string): MachinePlace {
  if (!isAbsolute(named) || named.includes("\0")) return { why: "path" };
  const at = realPathStrict(named);
  // Before whether it is there: that a key is there is nobody's to learn here.
  if (heldBack(deps, resolve(named)) || (at !== null && heldBack(deps, at))) return { why: "held" };
  const there = at === null ? null : statFile(at);
  return at !== null && there ? { at, folder: there.isDirectory } : { why: "missing" };
}
