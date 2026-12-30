/**
 * What a command line has done to the lists of what git ignores by the time each of its `git add`s runs (`git-guard.ts`):
 * the lines it has put into a `.gitignore` for certain, and each of those files that it has written anew or taken away.
 *
 * The check runs before anything does: `echo .env >> .gitignore && git add -A` is the fix and not the leak, while
 * `false && echo .env >> .gitignore; git add -A` stages the file. So a line counts only where the shell cannot get to
 * the add without having written it, and only as long as nothing after it is run that could take it back: of that there
 * is no list, so there is one of what cannot (`KEEPS`). What is read no further, a substitution or a text handed to
 * another program, ends the reading, and an add after it has nothing on its side.
 *
 * And the other way round, `echo dist > .gitignore; git add -A` stages what that file kept out until then, which git still
 * calls ignored when it is asked before. So one that may have been written anew or taken away says nothing by then but
 * what the line itself put there. Not seen is one that is changed where it is, as `sed -i` does, mostly with its rules
 * still in it, that a program writes of its own accord, `tar x` or `git checkout main`, or that is added to with what the
 * line does not say: `cat list >> .gitignore`.
 */

import { basename, dirname } from "@nouride/runtime";
import { completesTo, innermost, shellScript } from "@nouride/policy";
import { holdsInOrder } from "@/commons/in-order.ts";

/** A line that a command adds to a `.gitignore`, and the folder of that file: it covers what is below it. */
export interface Ignoring {
  folder: string;
  rule: string;
}

/** A `.gitignore` that the line writes anew or takes away, by its folder. */
export interface Rewritten {
  folder: string;
  /** Any further down instead: which of them, only the line knows as it runs. */
  below: boolean;
  /** What stands in it from then on, where the line says that. */
  rules: readonly Ignoring[];
  /** Whether a rule of the line's takes a credential file back there, `!.env`: from the lists above it too. */
  back: boolean;
}

/** An add as the line has it, how many of the lines stand by then, and how many of the files are written anew. */
interface AddSeen {
  said: string;
  ignored: number;
  rewritten: number;
}

/** What was read, the adds in their order, and whether that was the whole of the script. */
export interface Ignored {
  lines: readonly Ignoring[];
  rewritten: readonly Rewritten[];
  adds: readonly AddSeen[];
  whole: boolean;
  /** Whether any of it takes such a file from where it is, or would where it leads to one. */
  takes: boolean;
}

/** What the reading asks of the guard: where a folder leads, whether some words are an add, and which git command they are, run where. */
export interface Asks {
  /** `asWritten`: in quotes, where nothing of it is completed. */
  go: (from: string, to: string, asWritten?: boolean) => readonly string[];
  isAdd: (words: readonly string[]) => boolean;
  /** The last line of a file where nothing ends it, so that what is added goes on with it. */
  unended: (path: string) => string;
  gitCommand: (words: readonly string[], from: string) => { command: string; args: readonly string[]; dirs: readonly string[] } | null;
  /** Whether a rule takes a credential file back from the rules before it: `!.env`. */
  takesBack: (rule: string) => boolean;
  /** Whether there is such a folder, before the line runs. */
  isThere: (folder: string) => boolean;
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

const LIST = ".gitignore";
/** Each one there is, where a text that is not read says no more than that one may go. */
const EACH: Rewritten = { folder: "/", below: true, rules: [], back: false };
/** What empties a file, takes it away or puts another in its place, by the way it is named. */
const WRITES = /(?<!>)>(?!>)|\b(?:tee|rm|mv|cp|ln|install|unlink|shred|truncate|dd|curl|wget)\b/;
const NAMES_LIST = /\.gitignore(?![\w./-])/;
/** Whether such a text may rewrite one: a command in it names one behind what writes, or has `find` take away what it finds. */
const mayRewrite = (text: string): boolean =>
  text.split(/[\n;&]|(?<!>)\|/).some((command) => holdsInOrder(command, WRITES, NAMES_LIST) || (holdsInOrder(command, /\bfind\b/, NAMES_LIST) && holdsInOrder(command, /\bfind\b/, /(?:-delete|\brm)\b/)));
/** How deep a line may hold another: `bash -c '…'`. */
const LINES_DEEP = 5;
/** So many files a line may write anew: each is held against each file that one of them keeps out. */
export const MOST_REWRITTEN = 1_000;
/** What makes no folder, of the programs that change something. */
const MAKES_NONE = new Set(["popd", "rm", "unlink", "shred", "truncate", "git rm"]);

const TOKEN = new RegExp(
  [
    String.raw`(?<blank>(?:[ \t\r]|\\\n)+)`,
    String.raw`(?<note>(?<![^\s;|&()])#[^\n]*)`,
    String.raw`(?<stream>(?:(?<![^\s;|&()])\d+|&)?(?:<<<|>>|>\||>&|<>|<&|>|<(?!<)))`,
    String.raw`(?<text>(?:(?<![^\s;|&()])0)?<<-?)`,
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
/** One whose signs are all in quotes: a shell completes nothing of it. */
const inQuotes = ({ text, open }: Word): boolean => !open && HALF_SAID.test(text);

/** A file that a command's output goes to, or another stream of it than what it prints (`2>`). */
interface Sent {
  to: Word;
  anew: boolean;
  prints: boolean;
}

/** A text that a command is handed, null where the shell has something to put in it. `lines`: by `<<EOF`, and not a word of the line's own, `<<< x`. */
interface Fed {
  text: string | null;
  lines: boolean;
}

/** One command of a line, where it starts, what it sends to a file and what it is handed. */
interface Command {
  from: number;
  words: Word[];
  sent: Sent[];
  fed: Fed | null;
}

/** The commands of a script and what stands between them, as far as it can be read, and where that ended: at the command it could not read, or null for all of it. */
function piecesOf(script: string): { pieces: (Command | { sign: string })[]; stopped: number | null } {
  const pieces: (Command | { sign: string })[] = [];
  const beginning = (from: number): Command => ({ from, words: [], sent: [], fed: null });
  let one = beginning(0);
  let stream: string | null = null;
  let sign = "\n";
  /** The texts that this line announced: each starts on the next. */
  let announced: { fed: Fed; end: string; asIs: boolean; dashed: boolean }[] = [];
  /** What stood before this line, and where it starts. */
  let line = { pieces: 0, from: 0 };
  for (let at = 0; at < script.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(script)?.groups;
    const [word, between] = [found?.["word"], found?.["between"]];
    // `<(…)` runs a command of its own, a bracket after a word makes a function, and `!(…)` may be one or a pattern.
    if (!found || (one.words.length === 0 && word?.startsWith("!(")) || RUNS_ANOTHER.test((word ?? "").replace(SINGLE, "")) || (between === "(" && (one.words.length > 0 || stream !== null))) return { pieces, stopped: one.from };
    if (word !== undefined) {
      const bare = word.replace(SINGLE, "");
      const said = { text: unquoted(word), open: bare.includes("$") || HALF_SAID.test(bare.replace(/"(?:\\[\s\S]|[^"\\])*"/g, "")) };
      if (stream === null) one.words.push(said);
      else if (stream.startsWith("<<") && stream !== "<<<") announced.push({ fed: (one.fed = { text: null, lines: true }), end: said.text, asIs: /['"\\]/.test(word), dashed: stream.endsWith("-") });
      else if (stream.includes(">") && !(stream.endsWith("&") && /^[\d-]+$/.test(said.text))) one.sent.push({ to: said, anew: !stream.includes(">>") && stream !== "<>", prints: /^1?\D/.test(stream) });
      else if (stream === "<<<") one.fed = { text: said.open ? null : `${said.text}\n`, lines: false };
      [stream, sign] = [null, ""];
    } else if (found["stream"] !== undefined || found["text"] !== undefined) stream = found["stream"] ?? found["text"]!.replace(/^0/, "");
    else if (between !== undefined) {
      const said = one.words.length + one.sent.length > 0 || one.fed !== null;
      if (said) pieces.push(one);
      // Behind `&&`, `||` or `|` the line goes on.
      const goesOn = between === "\n" && !said && /^(?:&&|\|\|?|\|&)$/.test(sign);
      if (!goesOn) pieces.push({ sign: (sign = between) });
      if (between === "\n") {
        for (const { fed, end, asIs, dashed } of announced) {
          const { text, next } = textUntil(script, TOKEN.lastIndex, end, dashed);
          if (!asIs && RUNS_ANOTHER.test(text)) return { pieces: pieces.slice(0, line.pieces), stopped: line.from };
          fed.text = asIs || !/[$\\]/.test(text) ? text : null;
          TOKEN.lastIndex = next;
        }
        announced = [];
        line = { pieces: pieces.length, from: TOKEN.lastIndex };
      }
      [one, stream] = [beginning(TOKEN.lastIndex), null];
    }
  }
  if (one.words.length + one.sent.length > 0) pieces.push(one);
  return { pieces, stopped: null };
}

/** The lines from `from` up to the one that says `end`, and where the script goes on. `dashed`: without the tabs that each begins with. */
function textUntil(script: string, from: number, end: string, dashed: boolean): { text: string; next: number } {
  const lines: string[] = [];
  for (let at = from; at < script.length; ) {
    const stop = script.indexOf("\n", at) + 1 || script.length + 1;
    const line = script.slice(at, stop - 1);
    const said = dashed ? line.replace(/^\t+/, "") : line;
    at = stop;
    if (said === end) return { text: lines.join(""), next: Math.min(at, script.length) };
    lines.push(`${said}\n`);
  }
  return { text: lines.join(""), next: script.length };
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

/** What a command prints, where its own words or the text it is handed say it, or null. */
function printedBy(words: readonly Word[], fed: Fed | null): string | null {
  if (words.some(({ open }) => open)) return null;
  const [program, ...said] = words.map(({ text }) => text);
  if (program === "cat" && fed) return said.every((word) => word === "-") ? fed.text : null;
  if (program === "printf") return printed(said);
  if (program !== "echo") return null;
  const from = said.findIndex((word) => !/^-[neE]+$/.test(word));
  const flags = said.slice(0, from < 0 ? undefined : from).join("");
  const text = from < 0 ? "" : said.slice(from).join(" ");
  const read = /[eE]/.test(flags) || text.includes("\\") ? (flags.includes("E") ? null : flags.includes("e") ? escaped(text) : null) : text;
  return read === null ? null : `${read}${flags.includes("n") ? "" : "\n"}`;
}

/** The files a command takes away or puts another in the place of, as its words name them. */
function takenAway(run: readonly string[], git: { command: string; args: readonly string[] } | null): readonly string[] {
  const [program, given] = git ? [`git ${git.command}`, git.args] : [basename(run[0] ?? ""), run.slice(1)];
  const words = given.filter((word) => !word.startsWith("-"));
  if (/^(?:rm|unlink|shred|truncate)$/.test(program) || (program === "git rm" && !given.includes("--cached"))) return words;
  if (/^(?:(?:git )?mv|cp|ln|install)$/.test(program)) {
    const [from, to] = [words.slice(0, -1), words.at(-1) ?? ""];
    return [...(program.endsWith("mv") ? from : []), to, ...from.map((one) => `${to}/${basename(one)}`)];
  }
  // In whatever folder it finds one.
  if (program === "find" && words.includes(LIST) && given.some((word) => word === "-delete" || word === "rm")) return [...(given.includes("-mindepth") ? [] : [LIST]), `$/${LIST}`];
  // One that a program is told to write: `dd of=x`, `curl -o x`, `wget -Ox`.
  return /^(?:dd|curl|wget)$/.test(program) ? given.filter((word) => !word.includes("://")).map((word) => word.replace(/^(?:of=|-\w*[oO]|--output(?:-document)?=)(?=.)/, "")) : [];
}

/** The file that a test is about, and whether it says that it is there: `[ -f x ]`, `test ! -e x`. */
function tested(words: readonly Word[]): { path: string; there: boolean } | null {
  const [, not, path] = /^(?:\[\[?|test)\0(!\0)?-[efrs]\0([^\0]+)(?:\0\]\]?)?$/.exec(words.map(({ text }) => text).join("\0")) ?? [];
  return path === undefined ? null : { path, there: not === undefined };
}

/** Where the shell is, where it was before that, for `cd -`, and the folders that `pushd` left. */
interface Place {
  here: string;
  last: string;
  pushed: readonly string[];
}

/** A bracket, a condition or a loop that is open. */
interface Frame {
  /** Where a bracket goes back to. */
  from: Place | null;
  /** The adds seen before it. */
  adds: number;
  /** What everything in it printed so far, null where that is not known. */
  said: string | null;
  /** What an `if` asks, until its `then`. */
  test: { path: string; there: boolean } | null;
  /** The file that what is in it runs for only where there is none. */
  missing: string | null;
}

/** The lines of a script and its adds, read from its start for as long as it is plain what runs. */
class Reading {
  readonly lines: Ignoring[] = [];
  readonly adds: AddSeen[] = [];
  readonly rewritten: Rewritten[] = [];
  takes = false;
  /** Nothing written so far, or from here on, can be counted on. */
  private lost = false;
  /** Whether what comes next in this list runs whatever the ones before it came to, and whether a line was written where that is not so. */
  private sure = true;
  private onlyBehind = false;
  /** The brackets, conditions and loops around what is read. */
  private readonly within: Frame[] = [];
  /** The adds seen before this list. */
  private listed = 0;
  private place: Place;
  /** The folders it may be in instead, since a `cd` may not have run: as far as this list goes on it did. */
  private readonly elsewhere = new Set<string>();
  private left: string[] = [];
  /** Where it still is behind this list, since there is no folder of the name that its `cd` has. */
  private stays: Place | null = null;
  /** Moved by a text that is not read: it may be anywhere. */
  private astray = false;
  /** The folders that the line may have made by now, or that it may have made any. */
  private readonly made: string[] = [];
  private mayMake = false;
  private before: readonly Word[] = [];
  /** What the command before this one printed, and what the bracket did that just closed. */
  private printed: string | null = null;
  private closed: string | null = "";
  /** The file that the next command runs for only where there is none: `[ -f x ] || …`. */
  private missing: string | null = null;
  /** The next command stands behind an `||`: what comes behind its own `&&` runs where it did not. */
  private instead = false;
  /** In a pipe the parts run beside each other, each from the folder that the first began in: what one writes is there for certain only behind the last. */
  private piped: { lines: number; place: Place } | null = null;
  private pipedFrom: { lines: number; place: Place };

  /** Whether a word of the line, wherever it stands, takes a credential file back: for a text that is not known. */
  private readonly saysBack: boolean;

  constructor(script: string, here: string, private readonly asks: Asks) {
    this.saysBack = this.takesBackIn(script);
    this.place = { here, last: here, pushed: [] };
    this.pipedFrom = { lines: 0, place: this.place };
  }

  /** Reads a script on from here. The rest of it from the command that could not be read, or null where all of it was. */
  read(script: string, deep = 0): string | null {
    const { pieces, stopped } = piecesOf(script);
    for (const piece of pieces) {
      if ("sign" in piece) this.sign(piece.sign);
      else if (!this.command(piece, deep)) return script.slice(piece.from);
    }
    return stopped === null ? null : script.slice(stopped);
  }

  private sign(sign: string): void {
    if (sign === "|" || sign === "|&") {
      this.piped ??= this.pipedFrom;
      this.place = this.piped.place;
      return;
    }
    if (this.piped) this.place = this.piped.place;
    this.piped = null;
    this.instead = sign === "||";
    [this.printed, this.closed] = [null, ""];
    if (sign === "(") this.opens(this.place, "");
    else this.ends(sign);
    this.pipedFrom = { lines: this.lines.length, place: this.place };
  }

  private ends(sign: string): void {
    const asked = tested(this.before);
    this.missing = asked && ((sign === "||" && asked.there) || (sign === "&&" && !asked.there)) ? this.at(asked.path) : null;
    if (sign === ")") {
      const bracket = this.within.pop();
      this.place = bracket?.from ?? this.place;
      this.stays = null;
      this.printed = this.closed = bracket?.said ?? null;
      const around = this.within.at(-1);
      if (around) around.said = null;
      this.sure = false;
    } else if (sign === "&&") {
      if (!NEVER_FAILS.has(this.before[0]?.text ?? "")) this.sure = false;
    } else {
      for (const folder of this.left.splice(0)) this.elsewhere.add(folder);
      this.place = this.stays ?? this.place;
      this.stays = null;
      if (sign === "&" || this.onlyBehind) this.lost = true;
      // What runs beside the rest of the line has nothing for certain.
      if (sign === "&") this.nothingFor(this.listed);
      if (sign !== "||") this.listed = this.adds.length;
      [this.sure, this.onlyBehind] = [sign !== "||", false];
    }
    this.before = [];
  }

  /** What a text may do that is read no further. */
  leaves(text: string): void {
    const back = text.includes(LIST) && this.takesBackIn(text);
    if (back || mayRewrite(text)) this.rewritten.push({ ...EACH, back });
  }

  private takesBackIn(text: string): boolean {
    return text.split(/[\s'"]+/).some(this.asks.takesBack);
  }

  private opens(from: Place | null, said: string | null): void {
    this.within.push({ from, adds: this.adds.length, said, test: null, missing: this.missing });
  }

  private nothingFor(from: number): void {
    for (const add of this.adds.slice(from)) add.ignored = 0;
  }

  /** Whether the reading goes on behind it. */
  private command({ words: all, sent, fed }: Command, deep: number): boolean {
    const own = this.fromItsProgram(all);
    // `env`, `sudo` and the like run the command behind them.
    const run = innermost(own.map(({ text }) => text)).run;
    const behind = own.slice(own.length - run.length);
    const words = behind.every(({ text }, at) => text === run[at]) ? behind : run.map((text) => ({ text, open: true }));
    const program = run[0] ?? "";
    // What any other program is handed may be a script, or do anything.
    if (fed?.lines && program !== "cat" && program !== "tee") return false;
    if (fed?.text && !KEEPS.has(program)) this.leaves(fed.text);
    if (CHANGES_ALL.has(program)) {
      this.lost = true;
      this.leaves(run.join(" "));
      if (/\b(?:cd|pushd|popd)\b/.test(run.join(" "))) this.astray = true;
    }
    if (program === "cd" || program === "pushd" || program === "popd") this.moves(run, words);
    const git = this.asks.gitCommand(run, this.place.here);
    const keeps = run.length === 0 || (git === null ? KEEPS.has(program) : gitKeeps(git));
    if (!keeps && this.lines.length > 0) this.lost = true;
    if (/^(?:mkdir|cp|mv|ln)$/.test(program) && !run.some((word) => HALF_SAID.test(word))) this.made.push(...run.slice(1).flatMap((word) => this.asks.go(this.place.here, word)));
    else if (git?.command === "init" || program === "mkdir" || (!keeps && !MAKES_NONE.has(git ? `git ${git.command}` : program))) this.mayMake = true;
    const tee = program === "tee" ? words.slice(1).filter(({ text }) => !text.startsWith("-")).map((to) => ({ to, anew: !run.some((word) => /^-\w*a|^--append$/.test(word)), prints: true })) : [];
    const text = own.length === 0 ? this.closed : program === "tee" ? (fed ? fed.text : this.printed) : printedBy(words, fed);
    for (const one of [...sent, ...tee]) this.writes(one, one.prints ? text : null);
    for (const file of takenAway(run, git)) this.rewrites(file, [], false, git ? (from) => this.asks.gitCommand(run, from)?.dirs ?? [] : undefined);
    const line = deep < LINES_DEEP ? shellScript(run) : null;
    if (line !== null) {
      this.sign("(");
      if (this.read(line, deep + 1) !== null) return false;
      this.sign(")");
    } else if (this.asks.isAdd(run)) this.adds.push({ said: run.join(" "), ignored: this.lost ? 0 : (this.piped?.lines ?? this.lines.length), rewritten: this.rewritten.length });
    this.before = all[0]?.text === "!" ? [] : words;
    this.printed = sent.some(({ prints }) => prints) ? "" : line === null ? text : null;
    const around = this.within.at(-1);
    if (around) around.said = around.said === null || !this.sure || this.piped || this.printed === null ? null : around.said + this.printed;
    return true;
  }

  /** A command without what stands before its program: a value for it, and the shell's own words, which open and close what may not run. */
  private fromItsProgram(all: readonly Word[]): readonly Word[] {
    let at = 0;
    let negated = false;
    for (; at < all.length; at++) {
      const { text } = all[at]!;
      const inside = this.within.at(-1);
      if (/^(?:if|while|until|for|\{)$/.test(text)) this.opens(null, text === "{" ? "" : null);
      else if (/^(?:fi|done|\})$/.test(text)) {
        const { adds = 0, said = null } = this.within.pop() ?? {};
        // An add comes again after what its loop did behind it.
        if (text === "done") for (const add of this.adds.slice(adds)) [add.ignored, add.rewritten] = [this.lost ? 0 : add.ignored, this.rewritten.length];
        this.closed = said;
        this.sure = false;
      } else if (/^(?:then|else|elif)$/.test(text)) {
        if (inside) inside.missing = text === "then" && inside.test?.there === false ? this.at(inside.test.path) : null;
      } else if (text === "!") negated = !negated;
      else if (!/^(?:do|time|[A-Za-z_]\w*=.*)$/s.test(text)) break;
      if (text === "for") return [];
    }
    const own = all.slice(at);
    // What an `if` asks, where that is one thing alone.
    const inside = this.within.at(-1);
    const asked = all[0]?.text === "if" ? tested(own) : null;
    if (inside && own.length > 0) inside.test = asked && { ...asked, there: asked.there !== negated };
    return own;
  }

  private moves(run: readonly string[], words: readonly Word[]): void {
    const { here, last, pushed } = this.place;
    const nth = run.findIndex((one, at) => at > 0 && (one === "-" || !one.startsWith("-")));
    const word = run[nth];
    const to = word === "-" ? [last] : run[0] === "popd" ? pushed.slice(-1) : this.asks.go(here, word ?? "~", words[nth] && inQuotes(words[nth]));
    const folder = to[0] ?? (word ? `${here}/${word}` : here);
    // One that may not have run leaves it open which folder the next line is for.
    if (this.within.at(-1)?.from === null) this.lost = true;
    else if (!this.sure) this.onlyBehind = true;
    if (this.instead) this.elsewhere.add(here);
    // Handed more than one, it goes to the first of them or to none.
    if (to.length > 1) this.lost = true;
    if (!this.isThere(folder)) this.stays ??= this.place;
    else if (to.length > 1 || !this.sure || this.within.length > 0) this.left.push(here);
    this.place = { here: folder, last: here, pushed: run[0] === "popd" ? pushed.slice(0, -1) : run[0] === "pushd" ? [...pushed, here] : pushed };
  }

  /** Whether a folder is there by now. One that is not yet, behind what may have made it, is taken to be, and so is one that only a variable names. */
  private isThere(folder: string): boolean {
    const mayBe = this.mayMake || /[$`]/.test(folder) || this.made.some((one) => `${one}/`.startsWith(`${folder}/`) || folder.startsWith(`${one}/`));
    return mayBe || this.asks.isThere(folder);
  }

  /** Where a word leads from here. One that a shell completes to no folder is taken as it is written: nothing is in it. */
  private folder(word: string, asWritten = false): string {
    return this.asks.go(this.place.here, word, asWritten)[0] ?? `${this.place.here}/${word}`;
  }

  private at(path: string): string {
    return `${this.folder(dirname(path))}/${basename(path)}`;
  }

  /** What each file ends in, behind its last line's end. */
  private readonly endings = new Map<string, string>();

  private writes({ to, anew }: Sent, text: string | null): void {
    const own = text?.split("\n").filter(Boolean) ?? [];
    const back = text === null ? this.saysBack : own.some(this.asks.takesBack);
    if (anew || back) this.rewrites(to.text, own, back);
    if (!to.open && basename(to.text) !== LIST) return;
    const counts = !to.open && text !== null && this.within.length === 0;
    // Written over, or added to with what is not known or may not come: what stood there may be gone, or taken back.
    if (this.lines.length > 0 && (anew || !counts)) this.lost = true;
    if (!counts) return;
    if (!this.sure) this.onlyBehind = true;
    const folder = this.folder(dirname(to.text), inQuotes(to));
    const rules = `${anew ? "" : (this.endings.get(folder) ?? this.asks.unended(`${folder}/${LIST}`))}${text}`.split("\n");
    // One that this text goes on with is another rule from here on.
    if (this.endings.get(folder) && !text.startsWith("\n")) this.lost = true;
    this.endings.set(folder, rules.at(-1)!);
    this.lines.push(...rules.filter(Boolean).map((rule) => ({ folder, rule })));
  }

  /** A file that may have been written anew or taken away from here on, where it is a list of what is ignored: `rules` stand in it then, and `back`: one of them takes a file back. `by`: where its name goes on from, for a command run in a folder. */
  private rewrites(path: string, rules: readonly string[], back: boolean, by = (from: string): readonly string[] => [from]): void {
    const name = basename(path);
    if (name !== LIST && (/[$`]/.test(name) || !completesTo(name, LIST))) return;
    this.takes = true;
    if (this.rewritten.length > MOST_REWRITTEN) return;
    if (this.astray) return void this.rewritten.push(EACH);
    const missing = [this.missing, ...this.within.map((frame) => frame.missing)];
    for (const from of [this.place.here, ...this.elsewhere].flatMap(by)) {
      for (const folder of this.asks.go(from, dirname(path))) {
        // Behind a test that there is none it leaves the one there is as it is.
        if (missing.includes(`${folder}/${name}`)) continue;
        const known = !/[$`]/.test(folder);
        this.rewritten.push({ folder: known ? folder : from, below: !known, rules: rules.map((rule) => ({ folder, rule })), back });
      }
    }
  }
}

/** What a script does to the lists of what is ignored, from `cwd` on. */
export function ignoredIn(script: string, cwd: string, asks: Asks): Ignored {
  const reading = new Reading(script, cwd, asks);
  const rest = reading.read(script);
  if (rest !== null) reading.leaves(rest);
  return { lines: reading.lines, rewritten: reading.rewritten, adds: reading.adds, whole: rest === null, takes: reading.takes };
}
