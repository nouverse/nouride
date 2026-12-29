/**
 * What a call names on a drive that does not answer: a network share that is gone, a disk half unplugged. A lookup there on
 * the daemon's own thread holds every conversation until the drive answers. So before a call's gate, what it names on a
 * drive other than the system's and the agent's own is asked for off that thread and for a few seconds (`lookedUpWithin`).
 * A call that needs something that does not answer is refused in words, and a folder of the agent's that does not is none
 * of that call's.
 *
 * For every tool by the arguments that are paths (`reached`), and for a command by the files it has Nouride look at
 * (`FilesOfCalls.ask`).
 */

import { isAbsolute, join, lookedUpWithin, onAnotherDrive } from "@nouride/runtime";
import type { ToolContext } from "@nouride/shared";

/** How long a path a call names may take to look up before the call is refused. */
const LOOKUP_MS = 3_000;
/** The names the tools give the arguments that are paths, or lists of them. */
const PATHS = new Set(["path", "paths", "cwd", "workdir", "file", "files", "attachments"]);
/** No system opens a longer path. A `cd` is followed no further, so a line that only goes down is read in no time. */
export const LONGEST_PATH = 4_096;

/** How a path is looked up off the daemon's thread: unsaid, `realpath`. */
export type LookUp = (path: string) => Promise<unknown>;

/** Whether a path answered its lookup in time. */
export const answers = (path: string, lookUp?: LookUp): Promise<boolean> => lookedUpWithin(path, LOOKUP_MS, lookUp);

/** Why a call that needs `path` is refused. */
export const noAnswer = (path: string): string =>
  `\`${path}\` did not answer a lookup within ${LOOKUP_MS / 1000} seconds, or one beside it has not yet, so nothing was done with it: a drive there may not be answering.`;

/** Those of `paths` that are on another drive than the agent's own folder, `dir`, and did not answer. */
export async function unanswered(paths: Iterable<string>, dir: string, lookUp?: LookUp): Promise<ReadonlySet<string>> {
  const elsewhere = [...new Set(paths)].filter((path) => onAnotherDrive(path, dir));
  const said = await Promise.all(elsewhere.map((path) => answers(path, lookUp)));
  return new Set(elsewhere.filter((_, index) => !said[index]));
}

/** A call's context with those of the agent's folders that answered, or why the call is refused: a path in its arguments did not. */
export async function reached(args: Record<string, unknown>, ctx: ToolContext, lookUp?: LookUp): Promise<{ ctx: ToolContext } | { refused: string }> {
  const named = Object.entries(args).flatMap(([name, value]) => (PATHS.has(name) ? pathsIn(value) : [])).flatMap((path) => formsOf(isAbsolute(path) ? path : join(ctx.workspaceDir, path)));
  const away = await unanswered([...named, ...ctx.workspaceRoots, ...(ctx.readOnlyRoots ?? [])], ctx.workspaceDir, lookUp);
  const first = named.find((path) => away.has(path));
  if (first !== undefined) return { refused: noAnswer(first) };
  if (away.size === 0) return { ctx };
  const there = (folders: readonly string[]) => folders.filter((folder) => !away.has(folder));
  return { ctx: { ...ctx, workspaceRoots: there(ctx.workspaceRoots), ...(ctx.readOnlyRoots ? { readOnlyRoots: there(ctx.readOnlyRoots) } : {}) } };
}

/** A path as it is written and as it is read, since a long way round may end close by: `/tmp/../` a thousand times, and then the drive. */
const formsOf = (path: string): string[] => [...new Set([path, join(path)])].filter((one) => one.length <= LONGEST_PATH);

/** The paths an argument holds: itself, each of a list, and the `path` of one that is described by more. */
function pathsIn(value: unknown): string[] {
  if (typeof value === "string") return value.length > 0 ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(pathsIn);
  return value !== null && typeof value === "object" && "path" in value ? pathsIn(value.path) : [];
}
