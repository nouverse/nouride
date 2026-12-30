/**
 * *Approve similar from this mission*: a person's yes to one command that also covers the commands like it, for
 * that mission only, until it ends. A mission running `bun test` twenty times asked twenty times; the person answered
 * twenty buttons for one decision.
 *
 * A line is covered when each command in it is: `cd site && bun test a.test.ts 2>&1 | tail -20` needs a yes to `bun test`
 * in that folder and no other, since what only reads (`only-reads.ts`) is nothing a person has to weigh. The others are
 * each their kind (`similar.ts`). Beside others in a line, only what keeps to the project is free in what it is used on:
 * what deletes, sends out or installs is covered there as it was asked, and so is all that names where a credential is kept.
 *
 * A line with a variable, a substitution, a loop or a file it writes to is read by nobody here: it is never offered the
 * button and never covered by one, nor is one whose pipe leads into more than a look at what comes out of it. Kept in
 * memory: a restart forgets it, and the next such command is asked again, the safe way to lose it.
 */

import { credentialPath, launchedScript, scriptParts, type ScriptPart } from "@nouride/policy";
import { basename, isAbsolute, join } from "@nouride/runtime";
import { literalWords } from "@/modules/external-agents/inside-delete.ts";
import { canBeOption, onlyReads, programOf } from "./only-reads.ts";
import { DIGEST, kindOf, wordForWord } from "./similar.ts";

/** A command of the line, where it runs, and whether it is all there is. */
interface Run {
  words: readonly string[];
  folder: string;
  alone: boolean;
  /** What comes out of the command before it goes into this one. */
  fed: boolean;
  /** Its words the shell fills in with the names of files, by their place. */
  filled: readonly number[];
}

/** What one yes to a call gives, and what it takes for the call to be covered: for each command, any of these. */
export interface Similar {
  gives: string[];
  needs: string[][];
  /** For the question: what is covered besides this call. */
  says: string;
}

/** More than this says nothing to who reads it on the prompt. */
const LONGEST = 200;
const LOOKS = "any command that only reads, such as `ls`, `cat`, `grep` or `git log`";

/**
 * What a yes to this call covers, or null where there is no telling. `home`: the mission's own folder, which goes unsaid,
 * so that `cd <it> && bun test` is `bun test`.
 */
export function similarTo(tool: string, params: Record<string, unknown>, home = ""): Similar | null {
  const cwd = [params.cwd, params.Cwd, params.workdir].find((folder) => typeof folder === "string") as string | undefined;
  const runs = runsOf(params.command ?? params.CommandLine, folderAt(home, cwd?.trim() ?? ""));
  if (!runs) return null;
  const kinds: { any: string | null; same: string; said: string; free: boolean; folder: string }[] = [];
  for (const { words, folder, alone, fed, filled } of runs) {
    const kept = credentialPath([...words, ...words.slice(1).map((word) => folderAt(folder, word))]) !== null;
    if (onlyReads(words, filled) && !kept) continue;
    const named = programOf(words[0]!);
    const kind = kindOf(words, named);
    if (!kind || fed) return null;
    const line = wordForWord(words, named).said;
    const where = folder === home ? "" : folder;
    const free = kind.how !== "same" && !kept && !canBeOption(words, filled);
    const gives = free && (alone || kind.how === "check");
    kinds.push({ any: free ? key(tool, "any", kind.said, where) : null, same: key(tool, "same", kind.how === "same" ? kind.said : line, where), said: gives ? kind.said : kind.how === "same" ? kind.said : line, free: gives, folder: where });
  }
  if (kinds.length === 0) return { gives: [`${tool} reads`], needs: [[`${tool} reads`]], says: LOOKS };
  if (kinds.reduce((sum, { said }) => sum + said.length, 0) > LONGEST) return null;
  return { gives: kinds.map(({ free, any, same }) => (free ? any! : same)), needs: kinds.map(({ any, same }) => (any ? [any, same] : [same])), says: inWords(kinds) };
}

const key = (tool: string, how: string, said: string, folder: string): string => [tool, how, said, folder].join("\n");

/** `to` as seen from `from`. `~` is not looked up: it stays as it was written. */
const folderAt = (from: string, to: string): string => (to === "" ? from : isAbsolute(to) || to.startsWith("~") || from === "" ? join(to) : join(from, to)).replace(/(?<=[^/])\/+$/, "");

/** The commands of a line, or null for one that is not read with certainty. */
function runsOf(command: unknown, start: string): Run[] | null {
  const given = typeof command === "string" ? literalWords(command.trim()) : Array.isArray(command) && command.every((part) => typeof part === "string") ? (command as string[]) : null;
  if (!given && typeof command !== "string") return null;
  // `bash -lc "<line>"`, as some coding CLIs send every command, is that line.
  const script = given ? launchedScript(given) : (command as string);
  const words = script === null ? given : literalWords(script.trim());
  if (words) return words.length === 0 ? null : inFolders([{ words, joined: "" }], start, true);
  const parts = scriptParts(script!, { byPath: true });
  return parts && inFolders(parts, start, false);
}

/** Each command with the folder it runs in, null where that hangs on whether another one worked. */
function inFolders(parts: readonly ScriptPart[], start: string, alone: boolean): Run[] | null {
  const runs: Run[] = [];
  let folder = start;
  /** The last `cd` ran only if what stands before it worked: so does all that is joined to it by `&&`, and nothing else. */
  let perhaps = false;
  for (const [at, { words, joined, filled = [] }] of parts.entries()) {
    const next = parts[at + 1];
    if (perhaps && (joined === ";" || joined === "||")) return null;
    // They move too, by a list nobody here keeps.
    if (words[0] === "pushd" || words[0] === "popd") return null;
    if (words[0] !== "cd") {
      runs.push({ ...ofGit({ words, folder, filled }), alone, fed: joined === "|" });
      continue;
    }
    const [to, more] = words[1] === "--" ? words.slice(2) : words.slice(1);
    // In a pipe it moves nothing but itself, and where it failed the rest runs in the folder it was to leave.
    if (to === undefined || more !== undefined || to.startsWith("-") || joined === "|" || joined === "||" || next?.joined === "|" || (next?.joined === "||" && next.words[0] !== "exit")) return null;
    folder = folderAt(folder, to);
    perhaps = joined === "&&";
  }
  return runs;
}

/** `git -C site status` is `git status` in that folder, and whether it pages is nothing it does. */
function ofGit(run: Pick<Run, "words" | "folder" | "filled">): Pick<Run, "words" | "folder" | "filled"> {
  const { words, folder, filled } = run;
  if (programOf(words[0]!) !== "git") return run;
  const without = (many: number, into: string) => ofGit({ words: ["git", ...words.slice(1 + many)], folder: into, filled: filled.map((at) => at - many).filter((at) => at > 0) });
  if (words[1] === "--no-pager" || words[1] === "-P") return without(1, folder);
  return words[1] === "-C" && words[2] && !filled.includes(2) ? without(2, folderAt(folder, words[2])) : run;
}

/** What a yes covers, as the question says it: whatever these are used on, those as they stand, and the folder they run in. */
function inWords(kinds: readonly { said: string; free: boolean; folder: string }[]): string {
  const folders = new Set(kinds.map(({ folder }) => folder));
  const shown = ({ said, folder }: { said: string; folder: string }) => `\`${said.replace(DIGEST, "…").replaceAll("`", "'")}\`${folders.size > 1 && folder ? ` in \`${basename(folder)}\`` : ""}`;
  const list = (free: boolean) => [...new Set(kinds.filter((kind) => kind.free === free).map(shown))].join(", ").replace(/, (?=[^,]*$)/, " and ");
  const [free, same] = [list(true), list(false)];
  const [folder] = folders;
  return `${[free && `any other ${free} with the same options`, same && `${same} again, exactly as written`].filter(Boolean).join(", and ")}${folders.size === 1 && folder ? ` in \`${basename(folder)}\`` : ""}`;
}

/** What was allowed, per mission. */
export class SimilarAllowed {
  private readonly given = new Map<string, Set<string>>();

  allow(missionId: string, similar: Similar): void {
    const given = this.given.get(missionId) ?? new Set<string>();
    for (const one of similar.gives) given.add(one);
    this.given.set(missionId, given);
  }

  allows(missionId: string, similar: Similar | null): boolean {
    const given = this.given.get(missionId);
    return given !== undefined && similar !== null && similar.needs.every((any) => any.some((one) => given.has(one)));
  }

  /** The mission ended: what was allowed for it goes with it. */
  forget(missionId: string): void {
    this.given.delete(missionId);
  }

  get size(): number {
    return this.given.size;
  }
}
