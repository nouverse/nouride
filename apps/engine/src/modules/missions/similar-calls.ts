/**
 * *Approve similar from this mission*: a person's yes to one command that also covers the commands like it, for
 * that mission only, until it ends. A mission running `bun test` twenty times asked twenty times; the person answered
 * twenty buttons for one decision.
 *
 * A line is covered when each command in it is: `cd site && bun test a.test.ts 2>&1 | tail -20` needs a yes to `bun test`
 * in that folder and no other, since what only reads (`only-reads.ts`) is nothing a person has to weigh. The others are
 * each their kind (`similar.ts`), where they run: in that folder, after what the line told the shell (`line-places.ts`).
 * Beside others in a line, only what keeps to the project is free in what it is used on: what deletes, sends out or
 * installs is covered there as it was asked, and so is all that names where a credential is kept.
 *
 * A line with a variable, a substitution, a loop or a file it writes to is read by nobody here: it is never offered the
 * button and never covered by one, nor is one whose pipe leads into more than a look at what comes out of it. Kept in
 * memory: a restart forgets it, and the next such command is asked again, the safe way to lose it.
 */

import { credentialPath } from "@nouride/policy";
import { basename } from "@nouride/runtime";
import { commandsIn, folderAt, type Place } from "./line-places.ts";
import { canBeOption, onlyReads, programOf } from "./only-reads.ts";
import { DIGEST, kindOf, wordForWord } from "./similar.ts";

/** What one yes to a call gives, and what it takes for the call to be covered: for each command, any of these. */
export interface Similar {
  gives: string[];
  needs: string[][];
  /** For the question: what is covered besides this call. */
  says: string;
}

/** One command of the line as it is asked about. */
interface Asked extends Pick<Similar, "gives" | "needs"> {
  said: string;
  /** Covered whatever it is used on, not only as this line again. */
  free: boolean;
  /** Only a look, asked about for what the shell was told before it. */
  looks?: true;
  place: Place;
}

/** More than this says nothing to who reads it on the prompt. */
const LONGEST = 200;
const LOOKS = "any command that only reads, such as `ls`, `cat`, `grep` or `git log`";
const ANYWHERE: Place = { folder: "", after: [] };
/** What only reads, by the key it has: whatever it is, and wherever it looks. */
const READS = [["reads", ""]] as const;

/**
 * What a yes to this call covers, or null where there is no telling. `home`: the mission's own folder, which goes unsaid,
 * so that `cd <it> && bun test` is `bun test`. `starts`: the folder the call is in where it names none, which is another
 * one for an agent on a model of its own.
 */
export function similarTo(tool: string, params: Record<string, unknown>, home = "", starts = home): Similar | null {
  const cwd = [params.cwd, params.Cwd, params.workdir].find((folder) => typeof folder === "string") as string | undefined;
  const commands = commandsIn(params.command ?? params.CommandLine, folderAt(starts, cwd?.trim() ?? ""));
  if (!commands) return null;
  const asked: Asked[] = [];
  for (const { words, filled, places, alone, fed } of commands) {
    // A file as it was in a commit stands behind a colon: `git show HEAD:.env`.
    const files = words.slice(1).flatMap((word) => [word, word.slice(word.lastIndexOf(":") + 1)]);
    const kept = credentialPath([words[0]!, ...files, ...places.flatMap(({ folder }) => files.map((file) => folderAt(folder, file)))]) !== null;
    if (onlyReads(words, filled) && !kept) {
      // Told of another program for `ls`, the shell runs that one: a look is no look any more after what nobody knows.
      const where = places.map(({ after }) => ({ folder: "", after }));
      if (where.some(({ after }) => after.length > 0)) asked.push({ said: LOOKS, free: true, looks: true, place: where[0]!, ...keysOf(tool, where, READS) });
      continue;
    }
    const kind = kindOf(words, programOf(words[0]!));
    if (!kind || fed) return null;
    const line = kind.how === "same" ? kind.said : wordForWord(words, programOf(words[0]!)).said;
    const where = places.map(({ folder, after }) => ({ folder: folder === home ? "" : folder, after }));
    const free = kind.how !== "same" && !kept && !canBeOption(words, filled);
    const gives = free && (alone || kind.how === "check");
    const any = ["any", kind.said] as const;
    const same = ["same", line] as const;
    asked.push({ said: gives ? kind.said : line, free: gives, place: where[0]!, ...keysOf(tool, where, gives ? [any, same] : free ? [same, any] : [same]) });
  }
  if (asked.length === 0) return { ...keysOf(tool, [ANYWHERE], READS), says: LOOKS };
  if (asked.reduce((sum, { said, looks }) => sum + (looks ? 0 : said.length), 0) > LONGEST) return null;
  return { gives: asked.flatMap(({ gives }) => gives), needs: asked.flatMap(({ needs }) => needs), says: inWords(asked) };
}

/**
 * The keys of one command, said the one way or the other: a yes to it gives the first, where it runs if all goes well
 * and for all the places it can run in together. It is covered where each of those places is, or all together are.
 */
function keysOf(tool: string, places: readonly Place[], said: readonly (readonly [how: string, said: string])[]): Pick<Similar, "gives" | "needs"> {
  const key = ([how, text]: readonly [string, string], at: readonly Place[]) => JSON.stringify([tool, how, text, ...at.map(({ folder, after }) => [folder, ...after])]);
  return {
    gives: [...new Set([key(said[0]!, places.slice(0, 1)), key(said[0]!, places)])],
    needs: places.map((place) => said.flatMap((one) => [key(one, [place]), key(one, places)])),
  };
}

/**
 * What a yes covers, as the question says it: whatever these are used on, those as they stand, the folder they run in and
 * what the shell was told before. That is said as such, and not once more as a command of its own.
 */
function inWords(asked: readonly Asked[]): string {
  const told = new Set(asked.flatMap(({ place }) => place.after));
  const acts = asked.filter(({ said, looks }) => !looks && !told.has(said));
  const named = (said: string) => `\`${said.replace(DIGEST, "…").replaceAll("`", "'")}\``;
  const listed = (all: readonly string[]) => [...new Set(all)].join(", ").replace(/, (?=[^,]*$)/, " and ");
  const afterWhat = ({ after }: Place) => listed(after.map(named));
  const items = acts.length > 0 ? acts : asked.filter(({ looks }) => looks);
  const folders = new Set(items.map(({ place }) => place.folder));
  const afters = new Set(items.map(({ place }) => afterWhat(place)));
  const shown = ({ said, place }: Asked) => `${named(said)}${folders.size > 1 && place.folder ? ` in \`${basename(place.folder)}\`` : ""}${afters.size > 1 && place.after.length > 0 ? ` (after ${afterWhat(place)})` : ""}`;
  const list = (free: boolean) => listed(items.filter((one) => one.free === free).map(shown));
  const [free, same] = [list(true), list(false)];
  const [folder = "", after = ""] = [folders, afters].map((all) => (all.size === 1 ? [...all][0] : ""));
  const covered = acts.length > 0 ? [free && `any other ${free} with the same options`, same && `${same} again, exactly as written`].filter(Boolean).join(", and ") : LOOKS;
  return `${covered}${folder ? ` in \`${basename(folder)}\`` : ""}${after ? `, after ${after}` : ""}`;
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
