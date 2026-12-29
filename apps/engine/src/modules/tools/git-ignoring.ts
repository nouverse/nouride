/**
 * What a command line has put into a `.gitignore` for certain by the time each of its `git add`s runs (`git-guard.ts`).
 *
 * The check runs before anything does: `echo .env >> .gitignore && git add -A` is the fix and not the leak, while
 * `false && echo .env >> .gitignore; git add -A` stages the file. So a line counts only where the shell cannot get to
 * the add without having written it, and only as long as nothing after it is run that could take it back: of that there
 * is no list, so there is one of what cannot (`KEEPS`). What is read no further, a substitution or a text handed in,
 * ends the reading, and an add after it has nothing on its side.
 */

import { dirname } from "@nouride/runtime";
import { innermost } from "@nouride/policy";

/** A line that a command adds to a `.gitignore`, and the folder of that file: it covers what is below it. */
export interface Ignoring {
  folder: string;
  rule: string;
}

/** An add as the line has it, and how many of the lines stand by then. */
interface AddSeen {
  said: string;
  ignored: number;
}

/** The lines, the adds in their order, and whether the whole of the script was read. */
export interface Ignored {
  lines: Ignoring[];
  adds: AddSeen[];
  whole: boolean;
}

/** What the reading asks of the guard: which folders a word leads to, whether some words are an add, and which git command they are. */
export interface Asks {
  go: (from: string, to: string) => readonly string[];
  isAdd: (words: readonly string[]) => boolean;
  /** The last line of a file where nothing ends it, so that what is added goes on with it. */
  unended: (path: string) => string;
  gitCommand: (words: readonly string[]) => { command: string; args: readonly string[] } | null;
}

/** Programs that leave every `.gitignore` as it is, but for a stream they are sent to, which is read by itself. */
const KEEPS = new Set("echo printf cat tee cd pushd ls pwd mkdir touch grep egrep fgrep head tail wc sort uniq cut test [ [[ true false : sleep date set export unset shopt".split(" "));
/** The same of git's commands. */
const GIT_KEEPS = new Set("add stage status diff log show commit init config rev-parse ls-files check-ignore branch remote fetch push tag".split(" "));
/** Whether a git command leaves the files alone: these take from the index, unless they are told otherwise. */
const gitKeeps = ({ command, args }: { command: string; args: readonly string[] }): boolean =>
  GIT_KEEPS.has(command) || (command === "rm" && args.includes("--cached")) || (command === "reset" && !args.some((arg) => /^--(?:h|m|k)/.test(arg) && arg !== "--mixed"));
/** Those that never fail, so what stands behind their `&&` runs as they do. */
const NEVER_FAILS = new Set(["echo", "printf", "true", ":"]);
/** After one of these a word need not mean what it says. */
const CHANGES_ALL = new Set(["alias", "eval", "source", ".", "trap", "function", "case", "select", "coproc"]);

const TOKEN = new RegExp(
  [
    String.raw`(?<blank>(?:[ \t\r]|\\\n)+)`,
    String.raw`(?<note>(?<![^\s;|&()])#[^\n]*)`,
    String.raw`(?<stream>(?:(?<![^\s;|&()])\d+|&)?(?:<<<|>>|>\||>&|<>|<&|>|<(?!<)))`,
    String.raw`(?<between>&&|\|\||\|&|;(?!;)|[|&\n()])`,
    String.raw`(?<word>(?:[@?+*!]\([^()]*\)|\\[^\n]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|[^\s;|&()<>'"\\` + "`" + String.raw`])+)`,
  ].join("|"),
  "y",
);
/** A substitution, that the shell runs before the command it stands in. */
const RUNS_ANOTHER = /`|\$\(/;
const SINGLE = /'[^']*'/g;
/** What only the shell completes, in what a stream is sent to or a rule is made of. */
const HALF_SAID = /[$`*?[{(]/;

/** What a word says once the shell took its quotes away. */
const unquoted = (word: string): string =>
  word.replace(/'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|\\([\s\S])/g, (_, single?: string, double?: string, one?: string) => single ?? double?.replace(/\\(["\\$`\n])/g, (__, kept: string) => (kept === "\n" ? "" : kept)) ?? one ?? "");

interface Word {
  text: string;
  /** Whether a variable or a pattern stands in it. */
  open: boolean;
}

/** One command of a line, with what it sends to a file, or what stands between two of them. */
type Piece = { sign: string } | { words: Word[]; sent: { to: Word; anew: boolean }[] };

/** The commands of a script and what stands between them, as far as it can be read: the last is null where it was not to its end. */
function* piecesOf(script: string): Generator<Piece | null> {
  let words: Word[] = [];
  let sent: { to: Word; anew: boolean }[] = [];
  let stream: string | null = null;
  let sign = "\n";
  for (let at = 0; at < script.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(script)?.groups;
    // `<(…)` runs a command of its own, a bracket after a word makes a function, and `!(…)` may be one or a pattern.
    if (!found || (words.length === 0 && found["word"]?.startsWith("!(")) || RUNS_ANOTHER.test((found["word"] ?? "").replace(SINGLE, "")) || (found["between"] === "(" && (words.length > 0 || stream !== null))) return yield null;
    if (found["word"] !== undefined) {
      const bare = found["word"].replace(SINGLE, "");
      const word = { text: unquoted(found["word"]), open: bare.includes("$") || HALF_SAID.test(bare.replace(/"(?:\\[\s\S]|[^"\\])*"/g, "")) };
      if (stream === null) words.push(word);
      else if (stream.includes(">") && !(stream.endsWith("&") && /^[\d-]+$/.test(word.text))) sent.push({ to: word, anew: !stream.includes(">>") });
      else if (stream === "<<<") words.push({ text: "<<<", open: false }, word);
      stream = null;
    } else if (found["stream"] !== undefined) stream = found["stream"];
    else if (found["between"] !== undefined) {
      if (words.length + sent.length > 0) yield { words, sent };
      // Behind `&&`, `||` or `|` the line goes on.
      const goesOn = found["between"] === "\n" && words.length + sent.length === 0 && /^(?:&&|\|\|?|\|&)$/.test(sign);
      [words, sent, stream] = [[], [], null];
      if (!goesOn) yield { sign: (sign = found["between"]) };
    }
    if (found["word"] !== undefined) sign = "";
  }
  if (words.length + sent.length > 0) yield { words, sent };
}

/** A text with its escapes read, or null where it has one that is seldom written, or that not every shell reads the same. */
const escaped = (text: string): string | null => {
  const read = text.replace(/\\([nt\\])/g, (_, one: string) => (one === "n" ? "\n" : one === "t" ? "\t" : "\0"));
  return read.includes("\\") ? null : read.replaceAll("\0", "\\");
};

/** What `printf` prints: its text again for as long as there are words for the `%s` in it. */
function printed([form = "", ...words]: readonly string[]): string | null {
  const text = escaped(form);
  const places = form.split("%s").length - 1;
  if (text === null || form.replaceAll("%s", "").includes("%") || form.startsWith("-")) return null;
  const parts = text.split("%s");
  const times = places === 0 ? 1 : Math.max(1, Math.ceil(words.length / places));
  return Array.from({ length: times }, (_, time) => parts.map((part, at) => (at === 0 ? part : `${words[time * places + at - 1] ?? ""}${part}`)).join("")).join("");
}

/** What a command prints, where its own words say it, or null. */
function printedBy(words: readonly Word[]): string | null {
  if (words.some(({ open }) => open)) return null;
  const [program, ...said] = words.map(({ text }) => text);
  if (program === "cat" && said.length === 2 && said[0] === "<<<") return `${said[1]}\n`;
  if (program === "printf") return printed(said);
  if (program !== "echo") return null;
  const from = said.findIndex((word) => !/^-[neE]+$/.test(word));
  const flags = said.slice(0, from < 0 ? undefined : from).join("");
  const text = from < 0 ? "" : said.slice(from).join(" ");
  const read = /[eE]/.test(flags) || text.includes("\\") ? (flags.includes("E") ? null : flags.includes("e") ? escaped(text) : null) : text;
  return read === null ? null : `${read}${flags.includes("n") ? "" : "\n"}`;
}

/** The lines of a script and its adds, read from its start for as long as it is plain what runs. */
class Reading {
  readonly lines: Ignoring[] = [];
  readonly adds: AddSeen[] = [];
  /** Nothing written so far, or from here on, can be counted on. */
  private lost = false;
  /** Whether what comes next in this list runs whatever the ones before it came to, and whether a line was written where that is not so. */
  private sure = true;
  private onlyBehind = false;
  /** How deep in brackets, conditions and loops: the folder a bracket came from, and the adds seen before each. */
  private readonly within: { from: string | null; adds: number }[] = [];
  /** The adds seen before this list. */
  private listed = 0;
  private last: string;
  private before: readonly Word[] = [];
  /** In a pipe the parts run beside each other: what one writes is there for certain only behind the last. */
  private piped: { lines: number; here: string } | null = null;

  constructor(private here: string, private readonly asks: Asks) {
    this.last = here;
  }

  sign(sign: string): void {
    if (sign === "|" || sign === "|&") {
      this.piped ??= { lines: this.pipedFrom, here: this.here };
      this.here = this.piped.here;
      return;
    }
    if (this.piped) this.here = this.piped.here;
    this.piped = null;
    this.pipedFrom = this.lines.length;
    if (sign === "(") return void this.within.push({ from: this.here, adds: this.adds.length });
    if (sign === ")") {
      this.here = this.within.pop()?.from ?? this.here;
      this.sure = false;
    } else if (sign === "&&") {
      if (!NEVER_FAILS.has(this.before[0]?.text ?? "")) this.sure = false;
    } else {
      if (sign === "&" || this.onlyBehind) this.lost = true;
      // What runs beside the rest of the line has nothing for certain.
      if (sign === "&") this.nothingFor(this.listed);
      if (sign !== "||") this.listed = this.adds.length;
      [this.sure, this.onlyBehind] = [sign !== "||", false];
    }
    this.before = [];
  }
  private pipedFrom = 0;

  private nothingFor(from: number): void {
    for (const add of this.adds.slice(from)) add.ignored = 0;
  }

  command(all: readonly Word[], sent: readonly { to: Word; anew: boolean }[]): void {
    const own = this.fromItsProgram(all);
    // `env`, `sudo` and the like run the command behind them.
    const run = innermost(own.map(({ text }) => text)).run;
    const behind = own.slice(own.length - run.length);
    const words = behind.every(({ text }, at) => text === run[at]) ? behind : run.map((text) => ({ text, open: true }));
    const program = run[0] ?? "";
    if (CHANGES_ALL.has(program)) this.lost = true;
    if (program === "cd" || program === "pushd") this.moves(run);
    const git = this.asks.gitCommand(run);
    if (run.length > 0 && this.lines.length > 0 && !(git === null ? KEEPS.has(program) : gitKeeps(git))) this.lost = true;
    const tee = program === "tee" ? words.slice(1).filter(({ text }) => !text.startsWith("-")).map((to) => ({ to, anew: !run.some((word) => /^-\w*a|^--append$/.test(word)) })) : [];
    for (const one of [...sent, ...tee]) this.writes(one, printedBy(program === "tee" ? this.before : words));
    if (this.asks.isAdd(run)) this.adds.push({ said: run.join(" "), ignored: this.lost ? 0 : (this.piped?.lines ?? this.lines.length) });
    this.before = all[0]?.text === "!" ? [] : words;
  }

  /** A command without what stands before its program: a value for it, and the shell's own words, which open and close what may not run. */
  private fromItsProgram(all: readonly Word[]): readonly Word[] {
    let at = 0;
    for (; at < all.length; at++) {
      const { text } = all[at]!;
      if (/^(?:if|while|until|for|\{)$/.test(text)) this.within.push({ from: null, adds: this.adds.length });
      else if (/^(?:fi|done|\})$/.test(text)) {
        // An add comes again after what its loop did behind it.
        const { adds = 0 } = this.within.pop() ?? {};
        if (text === "done" && this.lost) this.nothingFor(adds);
        this.sure = false;
      } else if (!/^(?:then|else|elif|do|!|time|[A-Za-z_]\w*=.*)$/s.test(text)) break;
      if (text === "for") return [];
    }
    return all.slice(at);
  }

  private moves(run: readonly string[]): void {
    const to = run.slice(1).find((word) => word === "-" || !word.startsWith("-"));
    // One that may not have run leaves it open which folder the next line is for.
    if (this.within.at(-1)?.from === null) this.lost = true;
    else if (!this.sure) this.onlyBehind = true;
    const there = to === "-" ? [this.last] : this.asks.go(this.here, to ?? "~");
    // Handed more than one, it goes to the first of them or to none.
    if (there.length > 1) this.lost = true;
    [this.here, this.last] = [there[0] ?? `${this.here}/${to}`, this.here];
  }

  /** What each file ends in, behind its last line's end. */
  private readonly ends = new Map<string, string>();

  private writes({ to, anew }: { to: Word; anew: boolean }, text: string | null): void {
    if (!to.open && !/(?:^|\/)\.gitignore$/.test(to.text)) return;
    const counts = !to.open && text !== null && this.within.length === 0;
    // Written over, or added to with what is not known or may not come: what stood there may be gone, or taken back.
    if (this.lines.length > 0 && (anew || !counts)) this.lost = true;
    if (!counts) return;
    if (!this.sure) this.onlyBehind = true;
    const folder = this.asks.go(this.here, dirname(to.text))[0] ?? this.here;
    const rules = `${anew ? "" : (this.ends.get(folder) ?? this.asks.unended(`${folder}/.gitignore`))}${text}`.split("\n");
    // One that this text goes on with is another rule from here on.
    if (this.ends.get(folder) && !text.startsWith("\n")) this.lost = true;
    this.ends.set(folder, rules.at(-1)!);
    this.lines.push(...rules.filter(Boolean).map((rule) => ({ folder, rule })));
  }
}

/** What a script has ignored, from `cwd` on. */
export function ignoredIn(script: string, cwd: string, asks: Asks): Ignored {
  const reading = new Reading(cwd, asks);
  for (const piece of piecesOf(script)) {
    if (piece === null) return { lines: reading.lines, adds: reading.adds, whole: false };
    if ("sign" in piece) reading.sign(piece.sign);
    else reading.command(piece.words, piece.sent);
  }
  return { lines: reading.lines, adds: reading.adds, whole: true };
}
