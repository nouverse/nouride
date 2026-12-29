/**
 * The files a command runs, for a yes that is bound to what they hold (`exec-binding.ts`): the script an interpreter is
 * given, what its flags load beside it, and what a program that runs another is told to (`uv run x.py`, `strace bash
 * x.sh`). It names more rather than less, and the disk says which of it is a file.
 */

import { programName } from "./shell-segments.ts";
import { innermost, LINES_DEEP, linesIn } from "./commands-run.ts";
import { shellCommands, shellFile, shellScript } from "./shell-commands.ts";

/** What stands behind an interpreter's flags: code in the command itself, a value that is no file, and a file that is run beside the script. */
interface Flags {
  code: RegExp;
  value?: RegExp;
  loads?: RegExp;
}

const each = (names: readonly string[], flags: Flags) => names.map((name) => [name, flags] as const);
/** Programs whose file argument is executed rather than merely read. `-e` is a shell's own flag (`bash -e x.sh`), and `-p` a loop of perl's. */
const INTERPRETERS = new Map<string, Flags>([
  ...each(["bash", "sh", "zsh", "dash", "ksh", "ash", "fish", "mksh", "yash", "csh", "tcsh"], { code: /^(?:-[a-zA-Z]*c[a-zA-Z]*|--command)$/, value: /^[-+][a-zA-Z]*[oO]$/, loads: /^--(?:rcfile|init-file)=?(.+)?$/ }),
  ...each(["python", "pypy"], { code: /^-[a-zA-Z]*c$/, value: /^(?:-[WX]|--check-hash-based-pycs)$/ }),
  ...each(["node", "nodejs", "bun", "tsx", "ts-node"], { code: /^(?:-e|-p|-pe|--eval|--print)$/, loads: /^(?:-r|--(?:require|import|loader|experimental-loader|preload)=?)(.+)?$/ }),
  ...each(["ruby"], { code: /^-[a-zA-Z0-9]*e$/, loads: /^-r(.+)?$/ }),
  ...each(["perl"], { code: /^-[a-zA-Z0-9]*[eE]$/ }),
  ...each(["php"], { code: /^-r$/ }),
  ...each(["pwsh", "expect"], { code: /^-(?:c|command|ec|encodedcommand)$/i }),
  ...each(["deno", "Rscript", "osascript", "lua", "luajit", "tclsh", "wish", "java", "go", "julia", "bats"], { code: /^(?:-e|-E|--eval)$/ }),
]);
/** Those that are told so first: `bun run x.ts`. */
const TOLD_TO_RUN = new Set(["bun", "deno", "go"]);
/** Those that are told of a file by a flag alone: what else they are given is code, or what they read. */
const TOLD_BY_FLAG = new Set(["awk", "gawk", "mawk", "nawk", "sed", "gsed", "make", "gmake"]);
const FILE_FLAG = /^(?:-f|--(?:file|makefile)=?)(.+)?$/;

/** An interpreter by its plain name, also where it stands with its version as a system names it beside the others: `python3.12`. */
function interpreter(program: string): string | null {
  if (INTERPRETERS.has(program)) return program;
  const plain = /\d$/.test(program) ? program.replace(/(?<=[a-z])-?\d+(?:\.\d+)*$/, "") : program;
  return plain !== program && INTERPRETERS.has(plain) ? plain : null;
}

/** Python's flag for a module in place of a file, by itself or with the module on it: `-m a.b`, `-um a`, `-mvenv`. */
const MODULE = /^-[bBdEiIOPqsSuvx]*m(.+)?$/;
/** So many packages one in another are looked at of a module. */
const PACKAGES_DEEP = 16;

/** The module Python is told to run, as the path it has below its folder. Behind the script it is a flag of that one's. */
function moduleTold(program: string, argv: readonly string[]): string | null {
  if (!/^py/.test(program)) return null;
  const { code, value } = INTERPRETERS.get(program)!;
  for (let i = 1; i < argv.length; i++) {
    const word = argv[i]!;
    if (value?.test(argv[i - 1]!) && i > 1) continue;
    const found = MODULE.exec(word);
    if (found) return (found[1] ?? argv[i + 1] ?? "").replaceAll(".", "/") || null;
    if (!word.startsWith("-") || code.test(word)) return null;
  }
  return null;
}

/** All that Python may run of a module before it is done: `a/__init__.py` first, then the folder's own or the file of that name, whichever it takes. */
const ofModule = (path: string): string[] => [...path.split("/").slice(0, PACKAGES_DEEP).map((_, i, names) => `${names.slice(0, i + 1).join("/")}/__init__.py`), `${path}/__main__.py`, `${path}.py`];

/** So many words before its file an interpreter's flags take. */
const FLAG_VALUES = 4;
/** So many words of a program that runs another are looked at, and so many of those one in another. */
const MOST_WORDS = 24;
const RUNNERS_DEEP = 2;
/** So many files and folders of one line are looked at: several times what the longest line somebody wrote names. */
export const MOST_FILES = 500;
const MOST_FOLDERS = 16;

/** Programs that run what stands behind words of their own, and the one of those that says so: what these give it is not told apart from it (`prefixWrapperInner` knows the others). */
const RUNNERS = new Map<string, RegExp | null>([
  ...["uv", "poetry", "pipenv", "pdm", "rye", "hatch", "conda", "mamba", "micromamba"].map((name) => [name, /^run$/] as const),
  ...["npm", "pnpm", "yarn", "bun", "bundle", "mise", "direnv"].map((name) => [name, /^(?:exec|x|dlx)$/] as const),
  ...["npx", "bunx", "pnpx", "uvx", "env", "strace", "ltrace", "valgrind", "watch", "parallel", "script", "unbuffer", "xvfb-run", "entr"].map((name) => [name, null] as const),
  ["perf", /^(?:stat|record|trace)$/],
  ["find", /^-(?:exec|ok)(?:dir)?$/],
  ["fd", /^(?:-[xX]|--exec(?:-batch)?)$/],
]);

/**
 * What an interpreter may be told to run, in the order it is told: the first of these that is a file is the one. The
 * value of a flag may stand before it (`node --conditions x y.js`), and only the disk tells the two apart: with the value
 * taken for the script a yes was bound to nothing, and lasted whatever the script held next.
 *
 * Empty for any other program, and for code in the command itself (`python3 -c "…"`), whose change is another command.
 */
export function scriptOperands(argv: readonly string[]): readonly string[] {
  const program = interpreter(programName(argv[0] ?? ""));
  if (program === null || (program === "go" && argv[1] !== "run")) return [];
  // A module is a file too, where it is one of the folder's own.
  const module = moduleTold(program, argv);
  if (module !== null) return [`${module}.py`, `${module}/__main__.py`];
  const { code, value, loads } = INTERPRETERS.get(program)!;
  const takesNext = (flag: string) => value?.test(flag) === true || (loads?.test(flag) === true && loads.exec(flag)![1] === undefined);
  const told: string[] = [];
  for (let i = 1; i < argv.length && told.length < FLAG_VALUES; i++) {
    const word = argv[i]!;
    const flag = argv[i - 1]!;
    if (word.startsWith("-") || (word === "run" && TOLD_TO_RUN.has(program) && told.length === 0)) continue;
    if (code.test(flag)) break;
    if (i > 1 && takesNext(flag)) continue;
    told.push(word);
    // Behind a task (`bun run build x`) is what that is given.
    if (TOLD_TO_RUN.has(program) && !/[./]/.test(word)) break;
  }
  return told;
}

/** A file a command is told to run: the words of which the first that is a file is meant. */
export interface Told {
  words: readonly string[];
  /** The program's own way of naming what it runs. Any other may be no file at all, and nothing is missing then. */
  sure: boolean;
  /** It is what another program starts, so by a path elsewhere it is an installed one. */
  program: boolean;
}

/** Each file a command is told to run, but its own program (`innermost` first). */
export function filesTold(run: readonly string[], deep = 0): readonly Told[] {
  const program = programName(run[0] ?? "");
  const named = interpreter(program);
  if (named === null && !RUNNERS.has(program) && !TOLD_BY_FLAG.has(program)) return [];
  const told = scriptOperands(run);
  const loads = named === null ? undefined : INTERPRETERS.get(named)!.loads;
  const module = named === null ? null : moduleTold(named, run);
  const one = (words: readonly string[], sure: boolean, program = false) => ({ words, sure, program });
  return [
    ...(told.length > 0 ? [one(told, true)] : []),
    ...(module === null ? [] : ofModule(module).map((word) => one([word], false))),
    ...(TOLD_BY_FLAG.has(program) ? valuesOf(run, FILE_FLAG).map((word) => one([word], true)) : []),
    ...(loads ? valuesOf(run, loads).map((word) => one([word], false)) : []),
    ...(deep < RUNNERS_DEEP ? behind(run).commands.flatMap((command) => [one(command.slice(0, 1), false, true), ...filesTold(command, deep + 1).map((file) => ({ ...file, sure: false }))]) : []),
  ];
}

/** What a flag was given, in its own word or in the next. */
const valuesOf = (run: readonly string[], flag: RegExp): string[] =>
  run.slice(1, MOST_WORDS).flatMap((word, i) => {
    const found = flag.exec(word);
    const value = found && (found[1] ?? run[i + 2]);
    return value ? [value] : [];
  });

/**
 * What a program that runs another may be told to run: each word that may be the other's name, with what follows it, and
 * each line it is given in one word (`flock x -c 'bash x.sh'`). Up to the first that stands behind no flag: that is it.
 */
export function behind(run: readonly string[]): { commands: readonly string[][]; lines: readonly string[] } {
  const first = run[0] ?? "";
  const says = RUNNERS.get(programName(first));
  const found: { commands: string[][]; lines: string[] } = { commands: [], lines: /\s/.test(first) ? [first] : [] };
  if (says === undefined) return found;
  const from = says === null ? 1 : run.findIndex((word, i) => i > 0 && says.test(word)) + 1;
  if (from === 0) return found;
  const words = run.slice(from, from + MOST_WORDS);
  for (const [i, word] of words.entries()) {
    const flag = words[i - 1];
    // Where it writes to is another file each time.
    if (word.startsWith("-") || /^(?:-o|--output)$/.test(flag ?? "")) continue;
    if (/\s/.test(word)) found.lines.push(word);
    else found.commands.push(words.slice(i));
    if (!flag?.startsWith("-")) break;
  }
  return found;
}

/** Whether a command, of which `run` is the innermost, holds a line in one of its words: only a reader of lines takes that apart (`namedInLine`). */
export function holdsLine(segment: readonly string[], run: readonly string[]): boolean {
  return shellScript(run) !== null || behind(run).lines.some((line) => line !== segment[0]);
}

/** Where a program is told to read what it runs from its input, by name. */
const INPUT = /^\/(?:dev\/stdin|dev\/fd\/\d+|proc\/self\/fd\/\d+)$/;
/** An ssh flag that takes the next word. */
const SSH_VALUE = /^-[a-zA-Z0-9]*[bcDEeFIiJLlmOopQRSWw]$/;

/** Whether a command runs what it is handed: an interpreter told of no file and no code (`cat x.sh | bash`), or to do so (`bash -s a < x.sh`), here or on another host. */
function runsItsInput(run: readonly string[]): boolean {
  const there = runThere(run);
  return there ? there.length === 0 || there.some(itself) : itself(run) || behind(run).commands.some(itself);
}

/** What runs a command in a container, and the flag that hands it the input. */
const CONTAINERS = /^(?:docker|docker-compose|podman|nerdctl|kubectl)$/;
const HANDS_ON = /^(?:-[a-z]*i[a-z]*|--interactive(?:=true)?|--stdin(?:=true)?)$/;

/**
 * The commands that are run elsewhere and are handed the input: on another host by ssh, where a login shell reads it if
 * there are none, and from the interpreter on in a container. Null for any other command.
 */
function runThere(run: readonly string[]): readonly (readonly string[])[] | null {
  const program = programName(run[0] ?? "");
  if (CONTAINERS.test(program)) {
    const words = run.slice(run.findIndex((word) => word === "exec" || word === "run") + 1);
    const from = words.findIndex((word) => interpreter(programName(word)) !== null);
    return words.length < run.length && from >= 0 && (/compose$/.test(program) || run[1] === "compose" || words.some((word) => HANDS_ON.test(word))) ? [words.slice(from)] : null;
  }
  if (program !== "ssh") return null;
  const host = run.findIndex((word, i) => i > 0 && !word.startsWith("-") && !(i > 1 && SSH_VALUE.test(run[i - 1]!)));
  return host > 0 ? shellCommands(run.slice(host + 1).join(" ")).map((command) => innermost(command).run) : null;
}

function itself(run: readonly string[]): boolean {
  if (interpreter(programName(run[0] ?? "")) === null) return false;
  return run.includes("-s") || onlyFlags(run);
}

/** Whether a command is given flags alone, or where its input is (`python3 -`): no file and no code. */
const onlyFlags = (run: readonly string[]): boolean => run.slice(1).every((word) => INPUT.test(word) || (word.startsWith("-") && !/^-{1,2}(?:c|e|eval|command|p|print|v|V|version|h|help)$/.test(word)));

/** The interpreters that run what they are read from their input when they are told of no file. */
const READS_INPUT = /^(?:sh|bash|zsh|dash|ksh|ash|fish|csh|tcsh|mksh|yash|python|pypy|node|nodejs|ruby|perl|php|lua|luajit|tclsh)$/;
const SHELLS_READ = /^(?:sh|bash|zsh|dash|ksh|ash|fish)$/;

/**
 * Whether a command is told to run a script that it reads from its input (`bash -s`, `bash -`, `python3 -`, an interpreter
 * given nothing), which holds what it holds as it runs: it is in no file, and no yes can be bound to it.
 */
function readsItsScript(run: readonly string[]): boolean {
  const named = interpreter(programName(run[0] ?? ""));
  if (named === null || !READS_INPUT.test(named) || run.slice(1).some((word) => /^-{1,2}(?:version|help|h|V|v)$/.test(word))) return false;
  if (SHELLS_READ.test(named)) return shellFile(run) === null && shellScript(run) === null;
  return scriptOperands(run).length === 0 && !run.slice(1).some((word) => INTERPRETERS.get(named)!.code.test(word));
}

/** One that does, or a program that runs one (`timeout 5 bash -s`), here or on another host (`ssh host bash -s`). */
export function readsInput(run: readonly string[]): boolean {
  const there = runThere(run);
  if (there) return there.length === 0 || there.some(readsItsScript);
  return readsItsScript(run) || behind(run).commands.some(readsItsScript);
}

/** A script that is sourced from a stream: `source <(curl x)`. */
const SOURCED_FROM_A_STREAM = /(?<![^\s;&|(){}`])(?:source|\.)[ \t]+<\(/;

/** What `.` and `source` run, which the reader of a line's commands leaves out as a word before a command. */
const SOURCED = /(?<![^\s;&|(){}`])(?:source|\.)[ \t]+["']?([^\s;&|()<>"'`]+)/g;
/** A file whose text is made a line of: `eval "$(cat x.sh)"`, `bash -c "$(< x.sh)"`. */
const MADE_A_LINE = /(?:\beval|[ \t]-[a-zA-Z]*c)[ \t]+["']?\$\([ \t]*(?:cat[ \t]|<)[ \t]*["']?([^\s;&|()<>"'`]+)/g;
/** What a shell reads before anything else. */
const READ_FIRST = /(?<![^\s;&|(){}`"'])(?:BASH_)?ENV=["']?([^\s;&|()<>"'`]+)/g;

/** A file a line runs, as the words of which the first that is a file is meant: a program by its path, the script a command is told to run, or a word of the line's text that may be one. */
interface NamedFile {
  words: readonly string[];
  as: "program" | "script" | "word";
}

/** Those, and each folder a line goes to. */
export interface NamedInLine {
  files: readonly NamedFile[];
  folders: readonly string[];
  /** The words of each part of the line in which a command reads its script from its input: a file among them is what it is fed, and none means a stream. */
  inputs: readonly (readonly string[])[];
}

/**
 * What the segments of a line do not show (`looseSegments`): a script in a line in that line (`bash -ec './x.sh'`), one
 * that is sourced (`. x.sh`), one that a shell is handed (`bash < x.sh`, `cat x.sh | sh`), and one behind a bracket or an
 * `exec`. A bracket ends a `cd`, so a file is looked for in every folder the line goes to. Null where there is more than
 * is looked at.
 */
export function namedInLine(line: string): NamedInLine | null {
  const files = new Map<string, NamedFile>();
  const folders = new Set<string>();
  const inputs: string[][] = [];
  const add = (words: readonly string[], as: NamedFile["as"]) => {
    const key = words.join("\u0000");
    if (as === "script" || !files.has(key)) files.set(key, { words, as });
  };
  const read = (whole: string, deep: number): void => {
    for (const { text, commands } of linesIn(whole)) {
      for (const pattern of [SOURCED, MADE_A_LINE, READ_FIRST]) for (const [, file = ""] of text.matchAll(pattern)) add([file], "word");
      if (SOURCED_FROM_A_STREAM.test(text)) inputs.push([]);
      for (const run of commands) {
        const [program = "", to] = run;
        if (/^(?:cd|pushd)$/.test(program) && to) folders.add(to);
        if (program.includes("/")) add([program], "program");
        for (const { words, program } of filesTold(run)) add(words, program ? "program" : "script");
        if (deep < LINES_DEEP) for (const inner of behind(run).lines) read(inner, deep + 1);
      }
      if (commands.some(runsItsInput)) for (const word of wordsHandedOn(text, runsItsInput).flat()) add([word], "word");
      // A text written into the line is in what a yes is bound to, whatever reads it.
      if (commands.some(readsInput)) inputs.push(...wordsHandedOn(text, readsInput, true));
    }
  };
  read(line, 0);
  return files.size > MOST_FILES || folders.size > MOST_FOLDERS ? null : { files: [...files.values()], folders: [...folders], inputs };
}

/** The words of each part of a line in which a command is one of these: one of them is the file that is handed to it. */
function wordsHandedOn(text: string, reads: (run: readonly string[]) => boolean, forStream = false): string[][] {
  const parts = text.split(/&&|\|\||[;\n]/).filter((part) => (!forStream || !part.includes("<<")) && shellCommands(part).some((command) => reads(innermost(command).run)));
  // What a substitution makes up is no file, whatever it is called with.
  return parts.map((part) => (forStream && part.includes("<(") ? [] : part.split(/[\s|&()<>"'`]+/).filter((word) => word !== "")));
}
