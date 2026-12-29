/**
 * What a command runs, past what its words begin with: each command behind another program (`timeout 60 curl …`), behind
 * a word of the shell's (`if curl …; then`) and in a line in a line (`bash -c 'curl …'`).
 *
 * For a rule that adds a reason to ask, and for the files it runs (`files-run.ts`); never for deciding what may run. So it
 * says more rather than less.
 */

import { commandSegments, looseSegments } from "./exec-secrets.ts";
import { programName } from "./shell-segments.ts";
import { prefixWrapperInner, privilegePayload } from "./hardline.ts";
import { shellCommands, shellScript } from "./shell-commands.ts";

/** So many programs one stands in, and so many lines, one in another. */
const PROGRAMS_DEEP = 32;
export const LINES_DEEP = 5;

/** What a program that runs another runs: `bash x.sh` of `sudo timeout 60 bash x.sh`. `all`: nothing is added to it as it runs, as `xargs` does. */
export function innermost(argv: readonly string[]): { run: readonly string[]; all: boolean } {
  let run = argv;
  let all = true;
  for (let deep = 0; deep < PROGRAMS_DEEP; deep++) {
    const inner = prefixWrapperInner([...run]) ?? privilegePayload([...run]);
    if (!inner) return { run, all };
    all &&= programName(run[0]!) !== "xargs";
    run = inner;
  }
  return { run, all: false };
}

/** A line and each line in it that a shell is given, with the commands of each from their own program on. */
export function* linesIn(text: string, deep = 0): Generator<{ text: string; commands: readonly (readonly string[])[] }> {
  const commands = shellCommands(text).map((command) => innermost(command).run);
  yield { text, commands: commands.filter((run) => shellScript(run) === null) };
  if (deep < LINES_DEEP) for (const inner of commands.map(shellScript)) if (inner !== null) yield* linesIn(inner, deep + 1);
}

/** Each command an argv runs, as a shell reads it. */
export function commandsRun(argv: readonly string[]): readonly (readonly string[])[] {
  const { run } = innermost(argv);
  const line = shellScript(run);
  return line === null ? [run] : [...linesIn(line)].flatMap(({ commands }) => commands);
}

/** Those, and its parts split on the operators alone (`looseSegments`), which sees a command inside a quoted text too. */
export function commandsSeen(argv: readonly string[]): readonly (readonly string[])[] {
  const all = [...(commandSegments(argv) ?? looseSegments(argv)), ...commandsRun(argv)];
  return [...new Map(all.map((words) => [words.join("\u0000"), words])).values()];
}
