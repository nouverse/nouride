/**
 * Where a shell is when it runs each command of a line, for a rule that asks something of that folder (`git-guard.ts`).
 *
 * As a shell goes: a `cd` in brackets, in a pipe or in the background is over with them, `cd -` and `popd` go back, and
 * one that may not have been run, behind `&&` or in an `if`, leaves the line in either folder. What has parts of its own,
 * `{ …; }` or `for … done`, stands in the line as one command does. A folder that only the line knows as it runs, `cd "$X"`
 * or `cd ap*`, is what `go` makes of it.
 */

import { innermost, LINES_DEEP } from "./commands-run.ts";
import { MARKS, quotedIn, shellCommands, shellScript } from "./shell-commands.ts";

/** So many folders one command may be in are looked at: a line that goes on to more is not one somebody wrote. */
export const MOST_PLACES = 16;

/** A command from its program on, and the folders it may be run in. `or`: where it is instead if a `cd` before it came to nothing. */
export interface Placed {
  run: readonly string[];
  dirs: readonly string[];
  or: readonly string[];
}

/** Where a word leads from a folder, or each folder that it may lead to: a pattern to those that a shell completes it to, but for one in quotes, which is taken as it is written. */
type Go = (from: string, to: string, asWritten: boolean) => string | readonly string[];

interface Place {
  here: readonly string[];
  or: readonly string[];
  /** The folder before this one, for `cd -`. */
  last: readonly string[];
  /** What `pushd` left, the newest first. */
  pushed: readonly (readonly string[])[];
}

/** What a bracket interrupts. */
interface Reading {
  at: Place;
  /** Where it was as this list of commands began, and as this pipe did. */
  list: Place;
  pipe: Place;
  /** Every folder the list went to. */
  went: readonly (readonly string[])[];
  /** What the command being read stands behind. */
  behind: "&&" | "||" | null;
  piped: boolean;
  /** A `cd` stood behind an `&&`: whatever came before it may have failed. */
  maybe: boolean;
  /** One led to more folders than one, or to none that is known: it may have come to nothing even where one of them is there. */
  unsure: boolean;
  /** Where such a one left what stands behind the `||`. */
  failed: readonly string[];
  /** The `if`, loop, `case` or group that is open. */
  open: Open | null;
}

interface Open {
  /** Where the line was as it began, and where its parts ended. */
  from: Place;
  ended: readonly (readonly string[])[];
  /** What it interrupts. */
  around: Reading;
  /** Whether what is in it is run: in braces it is. */
  always: boolean;
}

/** Whether a shell makes several words of one, whatever there is of them: `{a,b}`, `{a..c}`. */
export const makesSeveral = (word: string): boolean => [...word.matchAll(/\{[^{}]*\}/g)].some(([braces]) => /,|\.\./.test(braces));

const oneOfEach = (...folders: (readonly string[])[]): readonly string[] => [...new Set(folders.flat())].slice(0, MOST_PLACES + 1);

const beginning = (at: Place, open: Open | null = null): Reading => ({ at, list: at, pipe: at, went: [], behind: null, piped: false, maybe: false, unsure: false, failed: [], open });

/** Where the next command starts: behind an `||`, where a `cd` that may have come to nothing left it, too. */
const startOf = ({ at, failed }: Reading): Place => (failed.length > 0 ? { ...at, here: oneOfEach(at.here, failed) } : at);

/** The line once it has moved. */
const wentTo = (now: Reading, to: Place): Reading => ({ ...now, at: to, went: [...now.went.slice(-MOST_PLACES), to.here], maybe: now.maybe || now.behind === "&&", unsure: now.unsure || to.here.length > 1 });

/** Each command of a line that a shell starts in `from`, and of every line in it. */
export function placedIn(line: string, from: string, go: Go): readonly Placed[] {
  const placed: Placed[] = [];
  read(line, { here: [from], or: [], last: [from], pushed: [] }, go, placed, 0);
  return placed;
}

function read(line: string, from: Place, go: Go, placed: Placed[], deep: number): void {
  const around: Reading[] = [];
  let now = beginning(from);
  const endPipe = () => {
    if (now.piped) now.at = now.pipe;
    now.piped = false;
  };
  const endList = () => {
    endPipe();
    const { at, list, went } = now;
    if (went.length > 0) now.at = { ...at, here: now.maybe ? oneOfEach(at.here, list.here, ...went) : at.here, or: oneOfEach(at.or, list.here) };
    now = beginning(now.at, now.open);
  };
  const endPart = () => {
    endList();
    const inside = now.open;
    if (inside) now = beginning(inside.from, { ...inside, ended: [...inside.ended.slice(-MOST_PLACES), now.at.here] });
  };
  /** What has parts of its own is over, and the line goes on around it: from where it left it, if it went anywhere. */
  const endWhole = () => {
    endList();
    const { at, open } = now;
    if (!open) return;
    const { from, ended, around, always } = open;
    const here = always ? at.here : oneOfEach(at.here, from.here, ...ended);
    const stayed = here.every((folder) => from.here.includes(folder));
    // Behind an `||` it may not have been run at all.
    now = stayed ? around : wentTo(around, { ...at, here: around.behind === "||" ? oneOfEach(around.at.here, here) : here });
  };
  for (const command of shellCommands(line, 0, false, true)) {
    if (command === MARKS.open) {
      around.push(now);
      now = beginning(startOf(now));
    } else if (command === MARKS.close) now = around.pop() ?? now;
    else if (command === MARKS.pipe) now = { ...now, at: now.pipe, piped: true };
    else if (command === MARKS.and || command === MARKS.or) {
      endPipe();
      const { at, list, went, unsure } = now;
      // What stands behind `||` is run where a `cd` that failed left it.
      const failed = command === MARKS.or && went.length > 0 ? oneOfEach(list.here, ...went) : [];
      const left = failed.length > 0 ? { ...at, or: oneOfEach(at.or, failed) } : at;
      now = { ...now, at: left, pipe: left, behind: command === MARKS.and ? "&&" : "||", failed: unsure ? oneOfEach(now.failed, failed) : now.failed };
    } else if (command === MARKS.aside) now = beginning(now.list, now.open);
    else if (command === MARKS.end) endList();
    else if (command === MARKS.begins || command === MARKS.group) {
      const from = startOf(now);
      now = beginning(from, { from, ended: [], around: now, always: command === MARKS.group });
    } else if (command === MARKS.otherwise) endPart();
    else if (command === MARKS.ends || command === MARKS.grouped) endWhole();
    else {
      const { run } = innermost(command);
      const inner = shellScript(run);
      const to = inner === null ? movedTo(run, command, now, go) : null;
      const start = startOf(now);
      if (inner !== null) {
        if (deep < LINES_DEEP) read(inner, start, go, placed, deep + 1);
      } else if (to) now = wentTo(now, to);
      else placed.push({ run, dirs: start.here, or: start.or });
    }
  }
}

/** Where a `cd`, a `pushd` or a `popd` leads, or null for any other command. `command`: as the line has it, with what stands before the program. */
function movedTo(run: readonly string[], command: readonly string[], { at, list, went, behind }: Reading, go: Go): Place | null {
  const [program = "", ...words] = run;
  if (program !== "cd" && program !== "pushd" && program !== "popd") return null;
  const to = words.find((word) => word === "-" || !/^(?:--|-[a-zA-Z@]+)$/.test(word));
  const moved = { ...at, last: at.here };
  if (program === "popd" || (program === "pushd" && (to === undefined || /^[-+]/.test(to)))) {
    const [back = at.here, ...pushed] = at.pushed;
    return { ...moved, here: back, pushed: program === "popd" ? pushed : [at.here, ...pushed] };
  }
  if (to === "-") return { ...moved, here: at.last };
  const quoted = quotedIn(command, to ?? "");
  // Handed more than one, bash moves to none of them, and another shell to the first. The first may be the name as it is
  // written. With some of its signs in quotes, a word may lead to none of the folders that all of them would.
  const several = quoted === "some" || (quoted === "none" && makesSeveral(to ?? ""));
  const lead = (folders: readonly string[]) =>
    oneOfEach(
      folders.flatMap((folder) => {
        const there = [go(folder, to ?? "~", quoted === "all")].flat();
        return there.length > 1 || several ? [...there.slice(0, 2), folder] : there;
      }),
    );
  // Behind `||` it is where the line was before, or any folder it was in since.
  const here = behind === "||" ? oneOfEach(at.here, lead(oneOfEach(at.here, list.here, ...went))) : lead(at.here);
  return { ...moved, here, or: lead(at.or), pushed: program === "pushd" ? [at.here, ...at.pushed.slice(0, MOST_PLACES)] : at.pushed };
}
