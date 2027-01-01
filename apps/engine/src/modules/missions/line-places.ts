/**
 * The commands of a line a mission runs, each with the places it can run in: which folder, and after what the shell was
 * told. `cd site && bun test` runs the tests in `site`, and `cd site; bun test` where the line began too, if there is no
 * `site`. After `export NODE_ENV=production` the same command does something else, and after `alias` it can be another
 * one. A yes to a command is one for where it ran (`similar-calls.ts`), so nothing here is a guess: a line that cannot be
 * followed has no answer.
 */

import { launchedScript, scriptParts, type ScriptPart } from "@nouride/policy";
import { isAbsolute, join } from "@nouride/runtime";
import { literalWords } from "@/modules/external-agents/inside-delete.ts";
import { onlyReads, programOf } from "./only-reads.ts";
import { mayTellShell, wordForWord } from "./similar.ts";

/** Where a command finds the shell: its folder, and what it was told before that can change what the command does. */
export interface Place {
  folder: string;
  after: readonly string[];
}

export interface Command {
  words: readonly string[];
  /** Its words the shell fills in with the names of files, by their place. */
  filled: readonly number[];
  /** Where it runs if all before it worked, then wherever else it can. */
  places: readonly Place[];
  /** Whether it is all there is. */
  alone: boolean;
  /** What comes out of the command before it goes into this one. */
  fed: boolean;
}

/** More places than this are followed by nobody who reads the line. */
const MOST_PLACES = 8;
/** What these tell is told once they ran. Any other can have done nothing, for want of what it names. */
const ALWAYS_TELLS = new Set(["export", "unset", "alias", "umask", "setopt", "set", "trap"]);

/** `to` as seen from `from`. `~` is not looked up: it stays as it was written. */
export const folderAt = (from: string, to: string): string => (to === "" ? from : isAbsolute(to) || to.startsWith("~") || from === "" ? join(to) : join(from, to)).replace(/(?<=[^/])\/+$/, "");

/** The commands of a line, or null for one that is not read with certainty. */
export function commandsIn(command: unknown, start: string): Command[] | null {
  const given = typeof command === "string" ? literalWords(command.trim()) : Array.isArray(command) && command.every((part) => typeof part === "string") ? (command as string[]) : null;
  if (!given && typeof command !== "string") return null;
  // `bash -lc "<line>"`, as some coding CLIs send every command, is that line.
  const script = given ? launchedScript(given) : (command as string);
  const words = script === null ? given : literalWords(script.trim());
  if (words) return words.length === 0 ? null : inPlaces([{ words, joined: "" }], start, true);
  const parts = scriptParts(script!, { byPath: true });
  return parts && inPlaces(parts, start, false);
}

const once = (places: readonly Place[]): Place[] => [...new Map(places.map((place) => [JSON.stringify(place), place])).values()];

/** Each command with its places, or null where a move or a telling cannot be followed. */
function inPlaces(parts: readonly ScriptPart[], start: string, alone: boolean): Command[] | null {
  const commands: Command[] = [];
  let here: Place[] = [{ folder: start, after: [] }];
  /** Where the line goes on instead, should one of those joined by `&&` so far not have worked. */
  let left: Place[] = [];
  for (const [at, { words, joined, filled = [] }] of parts.entries()) {
    const next = parts[at + 1];
    const piped = joined === "|" || next?.joined === "|";
    if (joined === ";" || joined === "||") {
      // `cd site || exit 1`: what stands after it is reached only where all before it worked.
      if (joined === "||" && words[0] === "exit" && onlyReads(words) && !piped) {
        left = [];
        continue;
      }
      here = once([...here, ...left]);
      left = [];
    }
    if (here.length > MOST_PLACES) return null;
    if (words[0] === "cd") {
      const to = movedTo(words, filled);
      // In a pipe the shell it moves may be another one, and `cd site || make` runs `make` where it did not move.
      if (to === null || piped || joined === "||" || (next?.joined === "||" && next.words[0] !== "exit")) return null;
      left = once([...left, ...here]);
      here = once(here.map((place) => ({ ...place, folder: folderAt(place.folder, to) })));
      continue;
    }
    // They move too, by a list nobody here keeps.
    if (words[0] === "pushd" || words[0] === "popd" || words[0] === "chdir") return null;
    commands.push({ ...ofGit({ words, filled, places: here }), alone, fed: joined === "|" });
    // In a pipe it has a shell of its own.
    if (piped || onlyReads(words, filled) || !mayTellShell(words)) continue;
    const said = wordForWord(words, programOf(words[0]!)).said;
    const told = here.map((place) => ({ ...place, after: [...place.after, said] }));
    if (joined === "&&" || !ALWAYS_TELLS.has(words[0]!)) left = once([...left, ...here]);
    here = joined === "||" ? [...told, ...here] : told;
  }
  return commands;
}

/** The folder a `cd` names, or null where that is not in its words: `cd`, `cd -`, or a pattern. */
function movedTo(words: readonly string[], filled: readonly number[]): string | null {
  const [to, more] = words[1] === "--" ? words.slice(2) : words.slice(1);
  return to === undefined || more !== undefined || to.startsWith("-") || filled.length > 0 ? null : to;
}

/** `git -C site status` is `git status` in that folder, and whether it pages is nothing it does. */
function ofGit(command: Pick<Command, "words" | "filled" | "places">): Pick<Command, "words" | "filled" | "places"> {
  const { words, filled, places } = command;
  if (programOf(words[0]!) !== "git") return command;
  const without = (many: number, where: readonly Place[]) => ofGit({ words: ["git", ...words.slice(1 + many)], filled: filled.map((at) => at - many).filter((at) => at > 0), places: where });
  if (words[1] === "--no-pager" || words[1] === "-P") return without(1, places);
  return words[1] === "-C" && words[2] && !filled.includes(2) ? without(2, places.map((place) => ({ ...place, folder: folderAt(place.folder, words[2]!) }))) : command;
}
