/**
 * The commands a shell line runs, each as its words, for finding a reason to ask about one of them.
 *
 * Read as a shell reads it where that is plain: quotes joined, a line continued with a backslash, a comment, a text
 * handed in with `<<`, and what a bracket or a substitution runs as commands of their own. What stands before a program
 * is left out: an assignment (`A=b reboot`), a redirect, a word of the shell's own (`if`, `then`, `!`, `exec`, `source`).
 *
 * Not for letting a command run: `scriptSegments` is that reader, and gives up where it is not sure. This one says what
 * it saw, and does not see a program named by a variable or an alias, or a text piped into a shell.
 */

import { programName } from "./shell-segments.ts";

/** The shell's own words that may stand before a command, on the same line as it: a file it runs itself (`source`) is one. */
const BEFORE_A_COMMAND = new Set(["if", "elif", "while", "until", "then", "else", "do", "!", "{", "}", "fi", "done", "esac", "time", "builtin", "command", "exec", "coproc", ".", "source"]);
/** `A=b` before a program: set for that one command. */
export const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
/** Shells whose `-c` payload is another command, not a filename. */
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "fish"]);
/** What runs the text it is handed. */
const READS_A_SCRIPT = new Set([...SHELLS, "ssh"]);
/** How deep a line may hold another line: `eval`, and a text handed in. */
const MAX_DEPTH = 4;

/** Those of them behind which another part of a line may begin: `{ if …`, `then for …`. */
const BEFORE_A_PART = new Set(["if", "elif", "while", "until", "then", "else", "do", "!", "{", "time"]);

const mark = (sign: string): string[] => Object.freeze([sign]) as string[];
/** What stands between the commands of a line, among them where a reader asks for it (`marked`), and told from a command by being this very list. */
export const MARKS = {
  open: mark("("),
  close: mark(")"),
  pipe: mark("|"),
  and: mark("&&"),
  or: mark("||"),
  aside: mark("&"),
  end: mark(";"),
  begins: mark("if"),
  otherwise: mark("else"),
  ends: mark("fi"),
  group: mark("{"),
  grouped: mark("}"),
} as const;
const ALL_MARKS = new Set<string[]>(Object.values(MARKS));
/** The words that begin, divide and end what may be run, or run more than once, and what is run as one: `{ …; }`. */
const PARTS_OF_ONE = new Map([
  ...["if", "for", "while", "until", "case", "select"].map((word) => [word, MARKS.begins] as const),
  ...["else", "elif"].map((word) => [word, MARKS.otherwise] as const),
  ...["fi", "done", "esac"].map((word) => [word, MARKS.ends] as const),
  ["{", MARKS.group] as const,
  ["}", MARKS.grouped] as const,
]);

/** The signs a shell completes a word by or makes several of it, and how one stands in a word: as it is written, in quotes or behind a backslash, or to be read by the shell. */
const SIGNS = "*?[{";
const WRITTEN = 1;
const READ = 2;
/** The words of a command that have a sign as it is written, by the list they stand in. */
const quotedWords = new WeakMap<readonly string[], Map<string, number>>();
/**
 * Whether a shell takes the signs in a word of such a command as they are written: `cd "ap*"` goes to no folder but the
 * one of that very name. All of them, some, or none, which is most words.
 */
export function quotedIn(command: readonly string[], word: string): "all" | "some" | "none" {
  const how = quotedWords.get(command)?.get(word);
  return how === undefined ? "none" : how === WRITTEN ? "all" : "some";
}

/**
 * What a shell is started with, past what its options take (in `bash -euo pipefail -c "…"` the first word that is no
 * option is `pipefail`), and whether that is a line (`-c`), a file, or words for what it reads from its input (`-s`).
 * Null for any other command, and for a shell alone.
 */
function startedWith(argv: readonly string[]): { words: readonly string[]; as: "line" | "file" | "input" } | null {
  if (!SHELLS.has(programName(argv[0] ?? ""))) return null;
  let as: "line" | "file" | "input" = "file";
  let i = 1;
  for (; i < argv.length && /^[-+]/.test(argv[i]!); i++) {
    const arg = argv[i]!;
    if (arg === "--" || arg === "-") {
      i += 1;
      break;
    }
    if (arg.startsWith("--")) i += arg === "--rcfile" || arg === "--init-file" ? 1 : 0;
    else {
      // `+c` too: bash, dash and zsh all take it for `-c`.
      if (arg.includes("c")) as = "line";
      else if (arg.startsWith("-") && arg.includes("s") && as === "file") as = "input";
      i += arg.replace(/[^oO]/g, "").length;
    }
  }
  return i < argv.length ? { words: argv.slice(i), as } : null;
}

/** The line a shell is started with (`-c`), or null for any other command. */
export function shellScript(argv: readonly string[]): string | null {
  const started = startedWith(argv);
  return started?.as === "line" ? started.words[0]! : null;
}

/** The file a shell is started with and the words that file is handed, as the command they are: `sh /app/nouride stop` runs what `/app/nouride stop` does. */
export function shellFile(argv: readonly string[]): string[] | null {
  const started = startedWith(argv);
  return started?.as === "file" ? [...started.words] : null;
}

/** A bracket or a substitution being read, and what it interrupted. */
interface Interrupted {
  by: "(" | "$(" | "`" | "@(";
  /** Where it starts: a pattern is the word it stands in, too. */
  from: number;
  quoted: boolean;
  words: string[];
  word: string | null;
  signs: number;
  toDrop: boolean;
  inPattern: boolean;
  toAShell: boolean;
}

/** `text`: the line is a text handed in, of which only a substitution is run. `marked`: with what stands between them (`MARKS`). */
export function shellCommands(script: string, depth = 0, text = false, marked = false): string[][] {
  if (depth > MAX_DEPTH) return [];
  const found: string[][] = [];
  const between = (sign: string[]) => void (marked && found.push(sign));
  const around: Interrupted[] = [];
  /** The texts `<<` announced on this line: each starts on the next one. */
  let handedIn: { end: string; asIs: boolean; toAShell: boolean }[] = [];
  let quoted = text;
  let words: string[] = [];
  let word: string | null = null;
  // How the signs in that word stand there.
  let signs = 0;
  // The next word is a redirect's file, not the command's.
  let toDrop = false;
  // After `;;`, a `)` ends a `case` pattern, not the bracket around it.
  let inPattern = false;
  // A word of the command runs the text it is handed. Kept as each is read: a line may hold thousands of `<<`.
  let toAShell = false;

  const add = (text: string) => (word = (word ?? "") + text);
  // A home folder's sign is one only where the word begins.
  const isSign = (one: string) => SIGNS.includes(one) || (one === "~" && !word);
  const endWord = () => {
    if (word === null) return;
    if (!toDrop) words.push(word);
    if (!toDrop && signs & WRITTEN) quotedWords.set(words, (quotedWords.get(words) ?? new Map<string, number>()).set(word, signs));
    signs = 0;
    if (!toDrop && READS_A_SCRIPT.has(programName(word))) toAShell = true;
    [word, toDrop] = [null, false];
  };
  const endCommand = () => {
    endWord();
    if (words[0] === "esac") inPattern = false;
    const named = words[0] === "function";
    for (const one of named ? words.slice(2) : words) {
      const part = PARTS_OF_ONE.get(one);
      // What a function does is run once it is called, if it is: `x() { …; }`.
      const body = part === MARKS.group && (named || (found.at(-1) === MARKS.close && found.at(-2) === MARKS.open));
      if (part) between(body ? MARKS.begins : part);
      if (!BEFORE_A_PART.has(one)) break;
    }
    if (words.length > 0) found.push(words);
    [words, toDrop, toAShell] = [[], false, false];
  };
  const open = (by: Interrupted["by"], from: number) => {
    if (by === "(") endCommand();
    between(MARKS.open);
    around.push({ by, from, quoted, words, word, signs, toDrop, inPattern, toAShell });
    [quoted, words, word, signs, toDrop, inPattern, toAShell] = [false, [], null, 0, false, false, false];
  };
  const close = (at: number) => {
    endCommand();
    between(MARKS.close);
    const { by, from, ...outer } = around.pop()!;
    ({ quoted, words, word, signs, toDrop, inPattern, toAShell } = outer);
    // What a substitution printed is not known here; that there was one is.
    if (by === "@(") {
      add(patternSaid(script.slice(from, at + 1), around.at(-1)?.by === "@("));
      signs |= READ;
    } else if (by !== "(") add("$()");
  };

  for (let i = 0; i < script.length; i++) {
    const ch = script[i]!;
    const next = script[i + 1];
    if (ch === "\\") {
      i += 1;
      if (next === undefined || next === "\n") continue;
      if (isSign(next)) signs |= WRITTEN;
      add(quoted && !'$`"\\'.includes(next) ? ch + next : next);
    } else if (ch === "`") {
      if (around.at(-1)?.by === "`") close(i);
      else open("`", i);
    } else if (ch === "$" && next === "(") {
      open("$(", i);
      i += 1;
    } else if (ch === '"' && !(text && around.length === 0)) {
      quoted = !quoted;
      add("");
    } else if (quoted) {
      if (isSign(ch)) signs |= WRITTEN;
      add(ch);
    } else if (ch === "'" || (ch === "$" && next === "'")) {
      const read = singleQuoted(script, i);
      if (/[*?[{]/.test(read.text) || (!word && read.text.startsWith("~"))) signs |= WRITTEN;
      add(read.text);
      i = read.end;
    } else if (ch === "(") {
      // Behind one of these it is a pattern in bash and zsh, `@(a|b)`, and in fish a command: read as both. `!(a)` runs one where a command may start.
      const pattern = word !== null && "@?+*!".includes(script[i - 1]!) && !(word === "!" && words.every((one) => BEFORE_A_COMMAND.has(one)));
      open(pattern ? "@(" : "(", i);
    } else if (ch === ")") {
      endWord();
      const pattern = around.at(-1)?.by !== "@(" && (words[0] === "case" || (inPattern && words[0] !== "esac"));
      if (!pattern && around.length > 0 && around.at(-1)!.by !== "`") close(i);
      else endCommand();
      inPattern = false;
    } else if (ch === ">" || ch === "<" || (ch === "&" && next === ">")) {
      // The descriptor before it is the redirect's: `2>`.
      if (word !== null && /^\d+$/.test(word)) word = null;
      endWord();
      const operator = /^(?:<<<|<<-?|&>>?|[<>]&-|[<>]&|>>|>\||<>|[<>])/.exec(script.slice(i, i + 3))![0];
      i += operator.length - 1;
      if (operator.startsWith("<<") && operator !== "<<<") {
        const { word: closing, end, plain } = delimiter(script, i + 1);
        handedIn.push({ end: closing, asIs: !plain, toAShell });
        i = end;
      } else if (!operator.endsWith("&-")) toDrop = true;
    } else if (ch === "\n") {
      endCommand();
      for (const { end, asIs, toAShell: isScript } of handedIn) {
        const body = textUntil(script, i + 1, end, around.length > 0);
        // Given to a shell it is a script. And whatever it is given to, this shell runs its substitutions first.
        if (isScript) {
          between(MARKS.open);
          found.push(...shellCommands(body.text, depth + 1, false, marked));
          between(MARKS.close);
        }
        if (!asIs) found.push(...shellCommands(body.text, depth + 1, true, marked));
        i = body.end;
      }
      handedIn = [];
      between(MARKS.end);
    } else if (ch === ";" || ch === "|" || ch === "&") {
      endCommand();
      if (ch === ";" && next === ";") inPattern = true;
      const twice = next === ch;
      between(ch === ";" ? (twice ? MARKS.otherwise : MARKS.end) : ch === "|" ? (twice ? MARKS.or : MARKS.pipe) : twice ? MARKS.and : MARKS.aside);
      if (twice || (ch === "|" && next === "&")) i += 1;
    } else if (ch === " " || ch === "\t" || ch === "\r") {
      endWord();
    } else if (ch === "#" && word === null && around.at(-1)?.by !== "@(") {
      const end = script.indexOf("\n", i);
      i = end === -1 ? script.length : end - 1;
    } else {
      if (isSign(ch)) signs |= READ;
      add(ch);
    }
  }
  endCommand();
  while (around.length > 0) {
    between(MARKS.close);
    ({ words, word, signs, toDrop } = around.pop()!);
    endCommand();
  }
  return found.flatMap((one) => (ALL_MARKS.has(one) ? [one] : fromItsProgram(one, depth, marked)));
}

/** Longer than a pattern that anybody writes by hand. */
const LONGEST_PATTERN = 1_000;

/** What stands in the brackets of a pattern, with the quotes gone, as the word it is part of has it. One in another is left to that. */
function patternSaid(text: string, within: boolean): string {
  if (text.length > LONGEST_PATTERN) return "(*)";
  return within ? text : text.replace(/\\([\s\S])|["']/g, "$1");
}

/** A command from its program on: what stands before it left out, and what `eval` is given read as a line of its own. */
function fromItsProgram(words: readonly string[], depth: number, marked: boolean): string[][] {
  let at = 0;
  while (at < words.length) {
    const word = words[at]!;
    if (ASSIGNMENT.test(word)) at += 1;
    else if (word === "function") at += 2;
    else if (!BEFORE_A_COMMAND.has(word)) break;
    else {
      at += 1;
      // `command -v rm` looks a program up and runs nothing.
      if (word === "command" && /^-p*[vV]/.test(words[at] ?? "")) return [];
      while (/^-[a-z]+$/.test(words[at] ?? "")) at += word === "exec" && words[at]!.endsWith("a") ? 2 : 1;
      if (words[at] === "--") at += 1;
    }
  }
  const command = words.slice(at);
  const quoted = quotedWords.get(words);
  if (quoted) quotedWords.set(command, quoted);
  if (command[0] === "eval") return shellCommands(command.slice(1).join(" "), depth + 1, false, marked);
  return command.length > 0 ? [command] : [];
}

const ESCAPES: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "\r" };

/** A text in single quotes from `at`, `'…'`, or `$'…'` with the escapes that kind has; and where it ends. */
function singleQuoted(script: string, at: number): { text: string; end: number } {
  if (script[at] === "'") {
    const end = script.indexOf("'", at + 1);
    return end === -1 ? { text: script.slice(at + 1), end: script.length } : { text: script.slice(at + 1, end), end };
  }
  let end = at + 2;
  while (end < script.length && script[end] !== "'") end += script[end] === "\\" ? 2 : 1;
  const text = script.slice(at + 2, end).replace(/\\(?:x([0-9a-f]{1,2})|u([0-9a-f]{1,4})|([0-7]{1,3})|([\s\S]))/gi, (_, hex?: string, wide?: string, octal?: string, one?: string) =>
    one !== undefined ? (ESCAPES[one] ?? one) : String.fromCharCode(octal ? Number.parseInt(octal, 8) : Number.parseInt(hex ?? wide!, 16)),
  );
  return { text, end };
}

/** The word that ends a text handed in with `<<`, read from `from`, and where it ends. `plain`: with no quote, so the shell still runs what a substitution in the text holds. */
function delimiter(script: string, from: number): { word: string; end: number; plain: boolean } {
  const reader = /[ \t]*((?:'[^'\n]*'|"[^"\n]*"|\\.|[^\s;&|<>()'"\\])+)/y;
  reader.lastIndex = from;
  const said = reader.exec(script)?.[1];
  if (said === undefined) return { word: "", end: from - 1, plain: true };
  const word = said.replace(/['"\\]/g, "");
  return { word, end: reader.lastIndex - 1, plain: word === said };
}

/** The lines from `from` up to the one that says `end`, and where that word ends. It is alone on its line, or with the bracket that closes the substitution it is `inside`. */
function textUntil(script: string, from: number, end: string, inside: boolean): { text: string; end: number } {
  for (let at = from; at < script.length; ) {
    const stop = script.indexOf("\n", at);
    const line = script.slice(at, stop === -1 ? script.length : stop);
    const said = line.replace(/^\t+/, "");
    if (said === end || (inside && said.startsWith(`${end})`))) return { text: script.slice(from, at), end: at + line.length - said.length + end.length - 1 };
    if (stop === -1) break;
    at = stop + 1;
  }
  return { text: script.slice(from), end: script.length };
}
