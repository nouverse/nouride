/**
 * What a command runs, past what its words begin with: each command behind another program (`timeout 60 curl …`), behind
 * a word of the shell's (`if curl …; then`) and in a line in a line (`bash -c 'curl …'`), and the files it runs.
 *
 * For a rule that adds a reason to ask, and for a yes that is bound to what the files hold (`exec-binding.ts`); never for
 * deciding what may run. So it says more rather than less.
 */

import { commandSegments, looseSegments } from "./exec-secrets.ts";
import { programName } from "./shell-segments.ts";
import { prefixWrapperInner, privilegePayload } from "./hardline.ts";
import { shellCommands, shellScript } from "./shell-commands.ts";

/** Programs whose file argument is executed rather than merely read. */
const INTERPRETERS = new Set(["bash", "sh", "zsh", "dash", "ksh", "ash", "fish", "python", "python3", "node", "bun", "deno", "tsx", "ts-node", "ruby", "perl", "php", "Rscript", "osascript"]);
/** Those that are told so first: `bun run x.ts`. */
const TOLD_TO_RUN = new Set(["bun", "deno"]);
/** So many words before its file an interpreter's flags take, and so many programs one stands in. */
const FLAG_VALUES = 4;
const PROGRAMS_DEEP = 32;
/** So many lines a script stands in, one in another, and so many files and folders of one line are looked at: several times what the longest line somebody wrote names. */
const LINES_DEEP = 5;
export const MOST_FILES = 500;
const MOST_FOLDERS = 16;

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
function* linesIn(text: string, deep = 0): Generator<{ text: string; commands: readonly (readonly string[])[] }> {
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

/**
 * What an interpreter may be told to run, in the order it is told: the first of these that is a file is the one. The
 * value of a flag may stand before it (`python3 -W ignore x.py`, `bash -o pipefail x.sh`), and only the disk tells the two
 * apart: with the value taken for the script a yes was bound to nothing, and lasted whatever the script held next.
 *
 * Empty for any other program, and for code in the command itself (`python3 -c "…"`), whose change is another command.
 */
export function scriptOperands(argv: readonly string[]): readonly string[] {
  const program = programName(argv[0] ?? "");
  if (!INTERPRETERS.has(program)) return [];
  const told: string[] = [];
  for (let i = 1; i < argv.length && told.length < FLAG_VALUES; i++) {
    const word = argv[i]!;
    const flag = argv[i - 1]!;
    if (word.startsWith("-") || (word === "run" && TOLD_TO_RUN.has(program) && told.length === 0)) continue;
    if (/^-{1,2}(?:c|e|eval|command)$/.test(flag)) break;
    told.push(word);
    // Behind a module (`python3 -m pytest x`) and a task (`bun run build x`) is what those are given.
    if (flag === "-m" || (TOLD_TO_RUN.has(program) && !/[./]/.test(word))) break;
  }
  return told;
}

/** Whether an interpreter runs what it is handed: told of no file and no code (`cat x.sh | bash`), or to do so (`bash -s a < x.sh`). */
function runsItsInput(argv: readonly string[]): boolean {
  if (!INTERPRETERS.has(programName(argv[0] ?? ""))) return false;
  return argv.includes("-s") || argv.slice(1).every((word) => word.startsWith("-") && !/^-{1,2}(?:c|e|eval|command|p|print|v|V|version|h|help)$/.test(word));
}

/** What `.` and `source` run, which the reader of a line's commands leaves out as a word before a command. */
const SOURCED = /(?<![^\s;&|(){}`])(?:source|\.)[ \t]+["']?([^\s;&|()<>"'`]+)/g;

/** Files a line runs, each as the words of which the first that is a file is meant; and each folder it goes to. */
export interface NamedInLine {
  files: readonly (readonly string[])[];
  folders: readonly string[];
}

/**
 * What the segments of a line do not show (`looseSegments`): a script in a line in that line (`bash -ec './x.sh'`), one
 * that is sourced (`. x.sh`), one that a shell is handed (`bash < x.sh`, `cat x.sh | sh`), and one behind a bracket or an
 * `exec`. A bracket ends a `cd`, so a file is looked for in every folder the line goes to. Null where there is more than
 * is looked at.
 */
export function namedInLine(line: string): NamedInLine | null {
  const files = new Map<string, readonly string[]>();
  const folders = new Set<string>();
  const add = (...words: readonly string[]) => files.set(words.join("\u0000"), words);
  for (const { text, commands } of linesIn(line)) {
    for (const [, file = ""] of text.matchAll(SOURCED)) add(file);
    for (const run of commands) {
      const [program = "", to] = run;
      if (/^(?:cd|pushd)$/.test(program) && to) folders.add(to);
      if (program.includes("/")) add(program);
      const told = scriptOperands(run);
      if (told.length > 0) add(...told);
    }
    if (commands.some(runsItsInput)) for (const word of wordsHandedOn(text)) add(word);
  }
  return files.size > MOST_FILES || folders.size > MOST_FOLDERS ? null : { files: [...files.values()], folders: [...folders] };
}

/** Every word of the parts of a line in which an interpreter runs what it is handed: one of them is the file that is. */
function wordsHandedOn(text: string): string[] {
  const parts = text.split(/&&|\|\||[;\n]/).filter((part) => shellCommands(part).some((command) => runsItsInput(innermost(command).run)));
  return parts.flatMap((part) => part.split(/[\s|&()<>"'`]+/)).filter((word) => word !== "");
}
