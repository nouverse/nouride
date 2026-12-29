/**
 * Every place a command's words name, each from the folder its command runs in.
 *
 * A line is followed as a shell follows it, as far as words go: `cd`, `cd -`, `pushd` and `popd` move what comes after
 * them, but in brackets, in a pipe or left in the background. Where the line itself goes one way or another (`||`, a
 * test before an `&&`, `if`, `case`, a loop, a `break` out of one) what follows is read from each. A `cd` is taken to
 * have worked, and so is a command before one, but for a test and where an `||` or an `if`'s `then` stands right after
 * it. A quoted text, a comment and what stands under a `<<EOF` are each a text of its own, and a `cd` in one ends with
 * it. Where only the shell knows the folder (`cd "$DIR"`), a relative path names no place.
 *
 * For a rule that adds a reason to ask (`private-folders.ts`), never for one that allows: it does not see everything.
 */

/** Stands for the folder that is known by its whole path (`From.all`). */
const THERE = "\u0000";
/** Stands for the folder a command is in, however it is said. */
const HERE = "\u0001";
/** And for the one it was in before that. */
const BACK = "\u0005";
/** Stand around a text of its own in a command: a line for another shell, or words that are no command. */
const QUOTE = "\u0002";
const UNQUOTE = "\u0003";
/** Stands for a space inside a word. */
const SPACE = "\u0004";
/** What stands for something here is nothing a command said. */
const OURS = /[\u0000-\u0005]/g;
/** Nobody works deeper, and a Mac opens no longer path: one is followed no further, so a line that only goes down ends soon. */
const LONGEST = 1_024;
/** As many links, one from another, as the system follows: a ring of them ends here. */
const LINKS = 40;
/** The names in one folder that are looked at one by one: past them it is listed, once, as a line may hold thousands of words. */
const ONE_BY_ONE = 64;
/** The folders one command may be in that are read, at most: a line of nothing but `cd a || cd b` doubles them each time. */
const FOLDERS = 8;
/** How many texts deep, each in another, one is still read as a line of its own. */
const TEXTS = 4;

/** A place as a command says it, and as the system opens it: a link on the way leads elsewhere, and a `..` after one goes up from there. */
export interface Place {
  said: string;
  opened: string;
}

export const ROOT: Place = { said: "/", opened: "/" };

/** Each folder a command may run in: none where only the shell knows it. */
type Folders = readonly Place[];

/** Says where a path leads from a place. */
export type Walk = (from: Place, path: string) => Place;

/** Where links are looked for, and how. */
export interface Links {
  /** What is in this folder is looked at, and nothing else is. */
  in: string;
  /** Where a link says it leads, null where a path is none, undefined where nothing is there. */
  at: (path: string) => string | null | undefined;
  /** Each name in a folder, null where it may not be read. */
  names: (folder: string) => readonly string[] | null;
}

/** What only the shell completes. A `]` alone is a letter, as at the end of a list in JSON. */
export const HALF_SAID = /[$*?[{~`]/;

/** What the places a command names are read from. */
export interface From {
  /** A folder whose own path may hold a space: known by it wherever it stands. */
  all: string;
  walk: Walk;
  home: Folders;
  here: Folders;
}

/** What stands between two commands, or around some. The `&` of `2>&1` and `&>` is a stream's, and ends none. */
const BETWEEN = /(&&|\|\||\|&|(?<![<>])&(?!>)|[;|\n()\u0002\u0003])/;

/** Where a shell is, and where it goes back to: `cd -`, and each `popd`. */
interface Spot {
  here: Folders;
  before: Folders;
  pushed: Pushed | null;
  /** The shell, a loop or a function has ended there (`exit`, `break`, `return`): what stands next does not go on from it. */
  over?: true;
}

/** What a word is read from: with where its command is. */
type Where = From & Spot;

interface Pushed {
  to: Folders;
  then: Pushed | null;
}

/** A line as far as it is read, or a text, a bracket or a group in it: each goes its own way from where it began. */
interface Along {
  now: Spot;
  /** Where the line up to an `&` began, and the commands piped into one another: what runs apart moves nobody else. */
  line: Spot;
  pipe: Spot;
  piped: boolean;
  /** Of the command that is read: whether there is one yet, it goes somewhere itself, is a test, and asks for the opposite (`!`). */
  said: boolean;
  goes: boolean;
  tests: boolean;
  not: boolean;
  /** Where the line is if what stands before an `||` was enough, if a command joined by `&&` failed, and if a test there said no. */
  went: Spot | null;
  failed: Spot | null;
  refused: Spot | null;
  /** Where the last line that ended left off if it worked, and if it did not: for an `if` whose test it was. */
  yes: Spot;
  no: Spot;
  /** It is in a text given to no shell, and whether a text that comes next is given to one (`bash -c "…"`). */
  asText: boolean;
  toAShell: boolean;
  /** Folders the command that is read is told to do its work in, and whether one of them is known to the shell alone. */
  told: Folders;
  adrift: boolean;
  /** How the command that is read began, for what stands behind a text in it. */
  run: readonly string[];
  /** What began it, what it stands in, and the bracket or text it is or stands in, past the groups. */
  by: string;
  up: Along | null;
  inside: Along | null;
  /** The loop a `break` or a `continue` in it ends, and the function a `return` does. */
  loop: Along | null;
  body: Along | null;
  /** Of a group: where its next branch begins, whether it is sure to take one, and where any before this one left off. */
  branch: Spot;
  sure: boolean;
  left: Spot | null;
}

/** A group is one command of its line, and runs in the line's own shell: what ends each, by what begins it. */
const GROUPS = new Map([["{", "}"], ["if", "fi"], ["for", "done"], ["while", "done"], ["until", "done"], ["case", "esac"]]);

function begun(by: string, now: Spot, up: Along | null): Along {
  // A loop may not run at all, and a `case` may match nothing.
  const sure = by === "{";
  const command = { piped: false, said: false, goes: false, tests: false, not: false };
  const at: Along = { now, line: now, pipe: now, ...command, went: null, failed: null, refused: null, yes: now, no: now, asText: up?.asText ?? false, toAShell: false, told: [], adrift: up?.adrift ?? false, run: [], by, up, inside: up?.inside ?? null, loop: up?.loop ?? null, body: up?.body ?? null, branch: now, sure, left: null };
  // A shell of its own ends no loop around it, and no function.
  if (by === "(" || by === QUOTE) [at.inside, at.loop, at.body] = [at, null, null];
  if (GROUPS.get(by) === "done") at.loop = at;
  return at;
}

/** One command of a line, or a part of one: a text or a bracket in it is read apart, and what stands behind that is its next part. */
export interface Command {
  /** Its words from its program on, joined as the shell joins them, without the files its streams go to: how it began, and this part's own. */
  run: readonly string[];
  /** What part of it this is: more stands before it, and more behind it. */
  goesOn: boolean;
  more: boolean;
  /** The folder it runs in, or each it may. */
  here: Folders;
  /** It is told to do its work in a folder that only the shell knows. */
  adrift: boolean;
  /** It stands in a text that is given to no shell: a program's code, a search, a comment. */
  asText: boolean;
  /** Its words, and where each leads if it is a path: from the root, from its home, or from the folder it runs in. `cut`: how one ends is not known. */
  places: () => Generator<{ word: string; place: Place; cut?: true }>;
  /** Its words alone, for how a path ends. One that goes on from what a bracket or a text gave begins with `…`. */
  said: () => Generator<string>;
}

/** Every place a text's words name. */
export function* placesIn(text: string, from: From): Generator<Place> {
  for (const { places } of commandsIn(text, from)) for (const { place, cut } of places()) if (!cut) yield place;
}

/** How many words say what a command is. */
const BEGINS = 64;

/** Each command of a line in the order they stand, those in its texts too. */
export function* commandsIn(text: string, from: From): Generator<Command> {
  let at = begun("", { here: from.here, before: from.here, pushed: null }, null);
  const parts = plain(text, from.all).split(BETWEEN);
  for (const [index, part] of parts.entries()) {
    if (index % 2 === 0) {
      const words = wordsOf(part);
      // Behind what a `case` asks for (`a) {`) nothing is said yet, and behind a function's brackets its name is.
      at = inGroups(words, at, parts[index - 1] === ")" && at.said);
      // `:` is a command too, though no word of it names a place.
      at.said ||= /\S/.test(part);
      const said = given(part);
      const program = said.findIndex((word) => !BEFORE_A_COMMAND.test(word));
      const goesOn = at.run.length > 0;
      // Between two texts nothing may be said: that is the same list then, which is looked at once.
      const run = goesOn ? (said.length > 0 ? [...at.run, ...said] : at.run) : program < 0 ? [] : said.slice(program);
      at.run = run.length > BEGINS ? run.slice(0, BEGINS) : run;
      workIn(said, at, from);
      const where = { ...from, ...at.now, here: both(at.now.here, at.told) };
      const torn = /[)\u0003]/.test(parts[index - 1] ?? "") && /^[^\s]/.test(part);
      // And one that a bracket or a text goes on with ends as nobody can tell: `../si"$(echo te)"`.
      const cut = /[(\u0002]/.test(parts[index + 1] ?? "") && /[^\s=:,<>$]$/.test(part);
      yield {
        run,
        goesOn,
        more: parts[index + 1] === QUOTE || parts[index + 1] === "(",
        here: where.here,
        adrift: at.adrift,
        asText: at.asText,
        *places() {
          for (const word of words) for (const one of waysToRead(word)) for (const place of placesOf(one, where)) yield { word: one, place };
          if (cut) for (const place of placesOf(`${words.at(-1)}$`, where)) yield { word: `${words.at(-1)}$`, place, cut };
        },
        *said() {
          // The name of a variable that is set (`DATA=a`) is no path.
          const without = wordsOf(part.replace(/(?<!\S)[A-Za-z_]\w*\+?=/g, " "));
          for (const [nth, word] of without.entries()) {
            const goesOn = (torn && nth === 0) || /^[^{]*\}/.test(word);
            for (const one of waysToRead(word)) yield `${goesOn ? "…" : ""}${one.replaceAll(THERE, from.all).replace(OURS, ".")}`;
          }
        },
      };
      at.toAShell = said.some((word) => TAKES_A_LINE.test(word));
      follow(said, at, from);
    } else if (part === "(" || part === QUOTE) {
      // A comment is no command: a line goes on after one, as after `cd app || # or`.
      at.said ||= !parts[index + 1]!.startsWith("#");
      // `((n > 0))` is a test, and `$((n + 1))` a number.
      at.tests ||= part === "(" && parts[index + 1] === "" && parts[index + 2] === "(" && !parts[index - 1]!.endsWith("$");
      // What `$(` begins is the shell's to run, wherever it stands.
      const asText = part === QUOTE ? !at.toAShell : at.asText && !parts[index - 1]!.endsWith("$");
      at = begun(part, part === "(" ? at.now : { ...at.now, here: both(at.now.here, at.told), pushed: null }, at);
      at.asText = asText;
    } else if (part === UNQUOTE) {
      // With the brackets left open in it.
      while (at.inside && at.inside.by !== QUOTE) at = at.inside.up!;
      at = at.inside?.up ?? at;
    } else if (part !== ")") {
      endOf(part, at);
      [at.run, at.told, at.adrift] = [[], [], at.up?.adrift ?? false];
    }
    else if (at.by === "case") at = turned(at, false);
    // A bracket in a text ends none around that text.
    else if (at.inside?.by === "(") at = at.inside.up!;
  }
}

const wordsOf = (part: string): string[] => part.split(/[\s`=<>,:]+/).filter((word) => word !== "").map((word) => word.replaceAll(SPACE, " "));

/** Each word before a command that begins, turns or ends a group: `then if`, `else`, `fi`. A `{` right after a `)` is a function's, which is only said there. */
function inGroups(words: readonly string[], at: Along, isFunction: boolean): Along {
  for (const word of words) {
    if (GROUPS.has(word)) {
      at = begun(word, at.now, at);
      if (isFunction && word === "{") [at.sure, at.body] = [false, at];
    } else if (at.up && word === GROUPS.get(at.by)) {
      const { now, left, branch, sure } = at;
      at = at.up;
      at.now = either(now, sure ? left : either(left, branch));
    } else if (word === "!") at.not = true;
    else if (at.by === "if" && word === "then") [at.now, at.branch] = [at.yes, at.no];
    else if (at.by === "if" && (word === "else" || word === "elif")) at = turned(at, word === "else");
    else if (word !== "do") break;
  }
  return at;
}

/** On to a group's next branch, which begins where none was taken yet. */
const turned = (at: Along, sure: boolean): Along => ({ ...begun(at.by, at.branch, at.up), sure, left: either(at.now, at.left) });

/** A word as the shell joins it: `../ni"x"` is `../nix`, and the last of a list goes on after its bracket (`{app,../nix}/a`). */
const joined = (word: string): string => word.replace(/['"]+/g, "").replace(/(\{[^{}]*\})|\}/g, "$1");

/** That, and what stands between its quotes, for a text that is code: `r"../nix"` joins nothing there. */
const waysToRead = (word: string): Iterable<string> => (/['"}]/.test(word) ? new Set([word, ...word.split(/['"]+/)].map(joined).filter((one) => one !== "")) : [word]);

/** What a text is told apart by, in its order: an escape, a quoted text in three ways, backticks, a comment, the start of a `<<EOF`, a line's end. */
const MARKS = /\\.|"((?:[^"\\]|\\.)*)"|\$'((?:[^'\\]|\\.)*)'|'([^']*)'|`((?:[^`\\]|\\.)*)`|(?<![^\s;|&()])#[^\n]*|(?<!<)<<-?[ \t]*[\\"']?([A-Za-z_][\w.-]*)["']?|\n/gs;

/** A letter in `$'…'` by its number: `\x2e` and `\056` are a dot. */
const NUMBERED = /\\(?:x([\da-fA-F]{1,2})|u([\da-fA-F]{1,4})|U([\da-fA-F]{1,8})|([0-7]{1,3})|(.))/gs;
/** Such a text as the shell reads it. A tab or a bell is a blank here. */
const spelled = (text: string): string =>
  text.replace(NUMBERED, (_, two?: string, four?: string, eight?: string, octal?: string, sign = "") => {
    const number = two ?? four ?? eight ?? octal;
    if (number !== undefined) return String.fromCharCode(parseInt(number, octal === undefined ? 16 : 8)).replace(OURS, " ");
    return sign === "n" ? "\n" : /[a-z]/i.test(sign) ? " " : sign;
  });

/** What turns on patterns such as `@(.a|.b)*`, which are a bracket everywhere else. */
const WITH_BRACKETS = /\b(?:extglob|kshglob|m?ksh)\b/;

/** A command's text with its quotes, its escapes and the folders it can say in more than one way said in one. */
function plain(text: string, all: string): string {
  // Such a pattern stands for anything, a hidden name too, and what is in it is read as what a `$(` says.
  const line = WITH_BRACKETS.test(text) ? text.replace(/[?*+@!]\((?=\S)/g, "$(") : text;
  return apart(
    line
      // A file by its address, in which a letter may stand by its number: `file://localhost/srv/%61`.
      .replace(/\bfile:\/\/(?:localhost|127\.0\.0\.1)?(?=[/$~])([^\s"'`;|&()]*)/gi, (_, path: string) => ` ${path.replace(/%([\da-f]{2})/gi, (_number, two: string) => String.fromCharCode(parseInt(two, 16)))}`)
      .replace(OURS, " ")
      .replace(/\/(?:\.?\/)+/g, "/")
      // A running program's folder, and the disk as it sees it: `/proc/self/cwd`, `/proc/self/root/srv`.
      .replace(/\/proc\/(?:(?:thread-)?self|\$\$)(?:\/task\/[^\s/]+)?\/cwd(?![\w.-])/g, HERE)
      .replace(/\/proc\/[^\s/]+(?:\/task\/[^\s/]+)?\/root(?=\/)/g, "")
      .replace(new RegExp(all.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), "gi"), THERE)
      .replace(/\$\(\s*pwd\s*\)|`\s*pwd\s*`|\$\{PWD\}|\$PWD\b|~\+(?=\/)/g, HERE)
      .replace(/\$\{OLDPWD\}|\$OLDPWD\b|~-(?=\/)/g, BACK)
      // What stands in for a variable that is not set is a word too: `${DIR:-../nix}/a`.
      .replace(/\$\{\w+:?[-+]/g, "$,")
      // A function is said in more than one way, and so is what a `case` asks for: `function go {`, `(a) cd app;;`.
      .replace(/(?:\bfunction\s+([\w.:-]+)\s*(?:\(\s*\)\s*)?|\(\s*\)\s*)\{/g, "$1() {")
      .replace(/(;;&?|;&|\bcase\s[^\n;]{1,200}?\sin)(\s*)\((?=[^()\n;&]*\))/g, "$1$2"),
    0,
  );
}

/** A text with each one in it set apart, as a shell tells them apart: quoted, in a comment, or under a `<<EOF`. */
function apart(text: string, depth: number): string {
  const inside = (one: string, by = QUOTE, end = UNQUOTE) => `${by}${depth < TEXTS ? apart(one, depth + 1) : one}${end}`;
  const marks = new RegExp(MARKS);
  let read = "";
  let from = 0;
  let ends: string | undefined;
  for (let mark = marks.exec(text); mark; mark = marks.exec(text)) {
    const [whole, double, numbered, single, ticked, word] = mark;
    let quoted = double?.replace(/\\(?:\n|(["\\$`]))/g, (_, sign = "") => sign) ?? (numbered === undefined ? single : spelled(numbered));
    read += text.slice(from, mark.index);
    if (quoted !== undefined) {
      // A program reads a line's end in it: `printf "cd app\n"`.
      quoted = quoted.replace(/\\([ntr])/g, (_, sign) => (sign === "t" ? "\t" : "\n"));
      const name = text[marks.lastIndex] === "/" || /(?:\/|\b(?:cd|pushd)\s+(?:(?:-|[\d&]*[<>])\S*\s+)*)$/.test(text.slice(Math.max(0, mark.index - 40), mark.index));
      if (!/[\s;|&()]/.test(quoted)) read += `'${quoted}'`;
      else read += name ? quoted.replace(/`[^`]*`/g, "$").replace(/[\s;|&()]/g, SPACE) : inside(quoted);
    } else if (ticked !== undefined) {
      // In a word it is any part of it: `.control`echo -`token`.
      read += /[\w./*?}\]-]$/.test(text.slice(Math.max(0, mark.index - 1), mark.index)) ? `*${inside(ticked, "(", ")")}` : inside(ticked, depth === 0 ? "$(" : "(", ")");
    } else if (word !== undefined) {
      ends = word;
      read += " ";
    } else if (whole === "\n" && ends !== undefined) {
      // As far as the line that is that word alone, or to the end.
      const last = new RegExp(`^[ \\t]*${ends.replaceAll(".", "\\.")}$`, "gm");
      last.lastIndex = marks.lastIndex;
      const end = last.exec(text);
      read += `${inside(text.slice(marks.lastIndex, end?.index))}\n`;
      marks.lastIndex = end ? last.lastIndex : text.length;
      ends = undefined;
    } else if (whole.startsWith("#")) read += `${QUOTE}${whole.replace(/['"]/g, " ")}${UNQUOTE}`;
    else if (whole.startsWith("\\")) read += whole === "\\ " ? SPACE : whole.slice(1).replace("\n", "");
    else read += whole;
    from = marks.lastIndex;
  }
  return read + text.slice(from);
}

/** The words of a command as it is given them: without the files its streams go to. */
const given = (part: string): string[] => part.replace(/(?:(?<=\s)\d+|&)?[<>]+&?\s*\S*/g, " ").split(/[\s`]+/).filter((word) => word !== "").map((word) => joined(word.replaceAll(SPACE, " ")));

/** A folder to work in, told by a flag: `make -sC ../app`, `--directory=../app`. */
const TOLD = /^(?:-[a-z]*C|--(?:chdir|directory|cwd|wd|workdir|working-directory)(?:=|$))(.*)$/;
/** Whose `-C` is one: `grep -C 3` says how many lines. */
const WORKS_THERE = /(?:^|\/)(?:env|g?make|git|g?tar|bsdtar|ninja|go|cargo|pnpm)$/;

/** Keep the folders a command is told, each said from those before it: `git -C .. -C app`. */
function workIn(words: readonly string[], at: Along, from: From): void {
  for (const [index, word] of words.entries()) {
    const to = TOLD.exec(word)?.[1];
    if (to === undefined || at.told.length === FOLDERS || !(word.startsWith("--") || at.run.some((one) => WORKS_THERE.test(one)))) continue;
    const folders = goneTo(to || (words[index + 1] ?? "$"), { ...from, ...at.now, here: at.told.length > 0 ? at.told : at.now.here });
    at.told = both(at.told, folders);
    at.adrift ||= folders.length === 0 || at.told.length === FOLDERS;
  }
}

/** Go where a command goes, when it is one that does. */
function follow(words: readonly string[], at: Along, from: From): void {
  const index = words.findIndex((word) => !BEFORE_A_COMMAND.test(word));
  // `[[ -d a || -d b ]]` is one test, whose end stands behind an `||`.
  const by = words.includes("]]") ? "[[" : (words[index] ?? "");
  if (TESTS.test(by)) at.tests = true;
  if (!GOES.test(by)) return;
  at.goes = true;
  const { here, before, pushed } = at.now;
  const to = words.slice(index + 1).find((word) => !/^-[A-Za-z-]/.test(word));
  if (by === "cd" || (by === "pushd" && to !== undefined)) {
    at.now = { here: to === "-" ? before : goneTo(to, { ...from, ...at.now }), before: here, pushed: by === "pushd" ? { to: here, then: pushed } : pushed };
  } else if (by === "popd" || by === "pushd") {
    // A `pushd` alone changes places with the last one.
    if (pushed) at.now = { here: pushed.to, before: here, pushed: by === "popd" ? pushed.then : { to: here, then: pushed.then } };
  } else leave(by, Number(to), at);
}

/** Out of a loop, or as many as it says (`break 2`), out of a function or the shell. */
function leave(by: string, many: number, at: Along): void {
  let from = by === "return" ? at.body : at.loop;
  if (by !== "return") for (let more = many; more > 1 && from?.up?.loop; more--) from = from.up.loop;
  // With no loop or function to leave, the shell says so and the line goes on.
  at.goes = by === "exit" || from !== null;
  if (!at.goes) return;
  // What stands after the one it leaves goes on from here. After an `exit` nothing does.
  if (from && by !== "exit") from.left = either(at.now, from.left);
  at.now = { ...at.now, over: true };
}

const GOES = /^(?:cd|pushd|popd|exit|return|break|continue)$/;
/** A command that says no as often as yes: `[ -d app ] && cd app`. */
const TESTS = /^(?:\[\[?|test)$/;

/** What the end of a command says of where the next one runs. */
function endOf(by: string, at: Along): void {
  // Nothing stands between two ends, as after `cd app ||` at the end of its line.
  if (!at.said) return;
  const piped = by.startsWith("|") && by !== "||";
  if (at.piped || piped) [at.now, at.goes, at.tests] = [at.pipe, false, false];
  [at.piped, at.said] = [piped, false];
  if (piped) return;
  // One that fails is where it had gone by then, and a `cd` where it began: before an `&&` that one is taken to have worked.
  const fell = either(at.goes ? null : at.now, by === "&&" && !at.not ? null : at.pipe);
  const [works, fails] = at.not ? [fell!, at.now] : [at.now, fell];
  const worked = either(at.went, works);
  const failed = either(at.failed, fails);
  const refused = either(at.refused, at.tests || at.not ? fails : null);
  if (by === "&&") [at.now, at.went, at.failed, at.refused] = [worked, null, failed, refused];
  else if (by === "||") [at.now, at.went, at.failed, at.refused] = [failed!, worked, null, null];
  else {
    [at.yes, at.no] = [worked, failed!];
    at.now = by === "&" ? at.line : either(worked, refused);
    [at.line, at.went, at.failed, at.refused] = [at.now, null, null, null];
  }
  at.pipe = at.now;
  at.goes = at.tests = at.not = false;
}

/** After `cd app || cd site` in either; after `cd app || exit` in `app`. */
function either(one: Spot, other: Spot | null): Spot;
function either(one: Spot | null, other: Spot): Spot;
function either(one: Spot | null, other: Spot | null): Spot | null;
function either(one: Spot | null, other: Spot | null): Spot | null {
  if (!one || !other || one === other) return one ?? other;
  if (other.over) return one;
  if (one.over) return other;
  return { here: both(one.here, other.here), before: both(one.before, other.before), pushed: one.pushed ?? other.pushed };
}

const both = (one: Folders, other: Folders): Folders =>
  [...one, ...other.filter(({ said, opened }) => !one.some((known) => known.said === said && known.opened === opened))].slice(0, FOLDERS);

/** What runs a text it is given as a line of a shell's. */
const TAKES_A_LINE = /(?:^|\/)(?:(?:ba|z|da|k|a|fi)?sh|ssh|su|eval|watch|parallel)$/;

/** What stands before a command's own name on its line. */
const BEFORE_A_COMMAND = /^(?:if|elif|while|until|then|do|else|\{|!|builtin|command|time|-p|\w+\+?=.*)$/;

const AT_HOME = /^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/;

/** The folder a `cd` goes to: home with nothing said, and none where only the shell knows it. */
function goneTo(word: string | undefined, from: Where): Folders {
  if (word === undefined) return from.home;
  if (HALF_SAID.test(word.replace(AT_HOME, ""))) return [];
  return placesAt(word, from).filter((one) => one.said.length <= LONGEST && one.opened.length <= LONGEST);
}

/** The places a word names. A list's bracket, an `@` or a flag's letter may stand before one, or be its own: `{../a,../b}`, `@trip.md`, `-C../site`. */
function placesOf(word: string, from: Where): Folders {
  const behind = word.replace(/^(?:\{+|[\w.-]*@|-[\w-]*)/, "");
  return behind === word ? placesAt(word, from) : [...placesAt(word, from), ...placesAt(behind, from)];
}

/** Where a path leads. Any word may be one: `private` from the folder it is in, or a link by its bare name. */
function placesAt(word: string, { all, walk, home, here, before }: Where): Folders {
  const at = word.indexOf(THERE);
  // What stands before is no part of a path, or the word is another path that goes on in the same words (`/backup/srv/…`).
  if (at >= 0 && !/[\w.~}]$/.test(word.slice(0, at))) return [walk(ROOT, all + word.slice(at + 1))];
  const path = word.replaceAll(THERE, all).replace(/^\/(?=\u0001)/, "");
  if (AT_HOME.test(path)) return home.map((one) => walk(one, path.replace(AT_HOME, "")));
  if (path.startsWith("/")) return [walk(ROOT, path)];
  if (path.startsWith(BACK)) return before.map((one) => walk(one, path.slice(1)));
  return here.map((one) => walk(one, path.startsWith(HERE) ? path.slice(1) : path));
}

/** A folder as far as it was looked at: where a name in it leads (a link elsewhere, any other to itself), and every name there is. */
interface Looked {
  leads: Map<string, string | undefined>;
  names?: ReadonlySet<string>;
}

/** Each link on the way is followed as the system does, and each name in a folder is looked at once. */
export function walker(links: Links | undefined): Walk {
  const known = new Map<string, Looked>();
  const inside = links && `${links.in}/`;
  /** Where a name in a folder leads, undefined where nothing is there. */
  const leadsTo = (folder: string, name: string, place: string, followed: number): string | undefined => {
    if (!links || !inside || (folder !== links.in && !folder.startsWith(inside))) return place;
    let looked = known.get(folder);
    if (!looked) known.set(folder, (looked = { leads: new Map() }));
    if (looked.leads.has(name)) return looked.leads.get(name);
    // In a folder that may be entered and not listed no more is looked at.
    if (looked.leads.size >= ONE_BY_ONE) looked.names ??= new Set((links.names(folder) ?? []).map((one) => one.toLowerCase()));
    // By its small letters, as a Mac's disk finds it: what is not listed is not there.
    if (looked.names?.has(name.toLowerCase()) === false) return undefined;
    const to = links.at(place);
    let leads: string | undefined = to === undefined ? undefined : place;
    if (to && followed < LINKS) leads = open(to.startsWith("/") ? "/" : folder, to, followed + 1);
    looked.leads.set(name, leads);
    return leads;
  };
  const open = (from: string, path: string, followed: number): string => {
    let at = from;
    // Under a name that is not there is nothing to look at either.
    let there = true;
    for (const part of path.split("/")) {
      if (part === "" || part === ".") continue;
      if (part === "..") [at, there] = [at.slice(0, at.lastIndexOf("/")) || "/", true];
      else {
        const place = `${at === "/" ? "" : at}/${part}`;
        const leads: string | undefined = there ? leadsTo(at, part, place, followed) : undefined;
        [at, there] = [leads ?? place, leads !== undefined];
      }
    }
    return at;
  };
  return (from, path) => ({ said: resolvedFrom(from.said, path), opened: path.length > LONGEST ? from.opened : open(from.opened, path, 0) });
}

/**
 * `path` from `from`, `.` and `..` folded: the place a relative path names, as the command would open it. `from` is
 * folded already, and only its end is read: a line may name thousands of places from one deep folder.
 */
export function resolvedFrom(from: string, path: string): string {
  const parts: string[] = [];
  let end = from === "/" ? 0 : from.length;
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.length > 0) parts.pop();
    else end = Math.max(0, from.lastIndexOf("/", end - 1));
  }
  return parts.length > 0 ? `${from.slice(0, end)}/${parts.join("/")}` : from.slice(0, end) || "/";
}
