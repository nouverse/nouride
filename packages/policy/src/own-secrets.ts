/**
 * The daemon's own secrets, reached by a command: the store and each copy of it, the store's key, the control token.
 *
 * One that names them is refused at every level, since no task needs them read. So is one that has them read without
 * their names: by a pattern the shell completes to one, or by a program that is given the folder they are in. What only
 * says names and sizes (`ls`, `du`, `find` by name) may look there, for as long as nothing on its line opens what it lists.
 *
 * Read on the command's words alone (`command-places.ts`), and refused only on what they say: an agent writes code,
 * notes and settings all day in which a star, a `$name` or the folder's own path stands. A script that puts a path
 * together is not seen, so this is for what is done in the open, and no wall: where each agent is its own user, the
 * files' permissions are.
 */

import { commandsIn, HALF_SAID, ROOT, walker, type Command, type From, type Links, type Place } from "./command-places.ts";
import { prefixWrapperInner, privilegePayload } from "./hardline.ts";
import { shellScript } from "./shell-commands.ts";
import { programName } from "./shell-segments.ts";

export interface OwnSecrets {
  /** The daemon's data folder, as it is set and as the disk knows it. Another install's is known by the default layout. */
  folders: readonly string[];
  /** What is in one of them now, by name: a copy of the store stands beside it. */
  names: (folder: string) => readonly string[];
  /** What the command is handed that names a folder: `HOME` is its `~` too. */
  env: Readonly<Record<string, string>>;
  /** A folder counts however far above them it is: for a command an app runs, which no agent looked at. */
  fromAbove: boolean;
  /** The links where the command runs: one may lead to a folder of these. */
  links?: Links;
}

/** `is`: the path is one of them. `takes in`: the shell completes it to one. `holds`: they are in it. `unread`: there is too much to read. */
export type SecretReached = { path: string; how: "is" | "takes in" | "holds" | "unread" };

const TOKEN = ".control-token";
/** The store, plain or encrypted, and its copies: `secrets.json.bak-1788704461`. */
const STORE = /^secrets\.(?:json|enc)(?:\.|$)/i;
/** The store's key, in the folder around the data folder, or where `install.sh` keeps it. */
const KEY = "encryption.key";
const SERVICE_KEY = "/etc/nouride/nouride.env";
/** A data folder in the default layout, in any path that goes through it or ends there. */
const DEFAULT_LAYOUT = /^.*?\/\.nouride(?=\/|$)/i;
/** As much as is read of one command, in letters of the paths it names. */
const MOST_READ = 32_000_000;
/** As much as its variables may add to it. */
const MOST_ADDED = 1_000_000;

/** What says the names in a folder, as `find` does of all under it: the one the command is in where it is told of none. */
const LISTS = new Set(["ls", "dir", "vdir", "tree", "du"]);
/** What reads no file it is given either: it says that one's size, goes there, keeps it for later, or changes who may. */
const NAMES = new Set(["df", "stat", "cd", "pushd", "popd", "test", "[", "[[", "namei", "mkdir", "chmod", "chown", "chgrp", "export", "local", "declare", "readonly"]);
/** What says the name it is given again, or a part of it: a path may be put together of that. */
const SAYS = new Set(["echo", "printf", "realpath", "readlink", "dirname", "basename"]);
/** What hands a list of names on to something that opens them. */
const HANDS_ON = /`|\$\(|<\(|\b(?:xargs|parallel|mapfile|readarray)\b/;
/** A loop may do it too: `ls | while read f`. */
const LOOPS = /\b(?:while|until)\b/;
const handsOn = (line: string): boolean => HANDS_ON.test(line) || line.split(/[;\n]/).some((one) => LOOPS.test(one) && /\bread\b/.test(one.slice(one.search(LOOPS))));
/** `find` does it by itself. */
const RUNS_ON_EACH = /^-(?:exec|ok)(?:dir)?$/;
/** What reads, copies or opens all that is in a folder: always, or with these flags. */
const TAKES_ALL = new Map<string, RegExp | null>([
  ...["tar", "gtar", "bsdtar", "zip", "7z", "7za", "7zz", "rsync", "rclone", "rg", "ag", "ack", "ln"].map((program) => [program, null] as const),
  ...["grep", "egrep", "fgrep", "zgrep"].map((program) => [program, /^-(?!-)\w*[rR]|^--(?:dereference-)?recursive$|recurse$/] as const),
  ...["cp", "gcp", "scp"].map((program) => [program, /^-(?!-)\w*[rRa]|^--(?:recursive|archive)$/] as const),
  ["find", RUNS_ON_EACH],
]);
/** Those of them that look in the folder they are in where they are told of no other: what they look for comes first. */
const SEARCHES = /^(?:[efz]?grep|rg|ag|ack)$/;

/** What a program does with what it is given: opens all that is in a folder, reads a file, says the names under a folder or in it, that name again, or nothing. */
type Does = "takes all" | "reads" | "finds" | "lists" | "says" | "names";
/** What a path leads to: `one` of them, a pattern that `completes` to one, their `folder`, the one `around` it, or one further `above`. */
type LeadsTo = "one" | "completes" | "folder" | "around" | "above";
/** Where a path leads, by itself or in a text no shell completes. */
type Leads = (path: string, asText: boolean) => LeadsTo | null;

/** What a command has read of these, or null: the first of them it names. */
export function ownSecretReached(argv: readonly string[], cwd: string, own: OwnSecrets): SecretReached | null {
  const line = inFull(shellScript(argv) ?? argv.map((word) => (/^[\w@%+=:,./~-]*$/.test(word) ? word : JSON.stringify(word))).join(" "), own.env);
  if (line === null) return { path: cwd, how: "unread" };
  const walk = walker(own.links);
  const from: From = { all: own.folders[0] ?? "/.nouride/data", walk, home: own.env.HOME === undefined ? [] : [walk(ROOT, own.env.HOME)], here: [walk(ROOT, cwd)] };
  const handedOn = handsOn(line);
  const leads = leading(own);
  let read = 0;
  for (const command of commandsIn(line, from)) {
    const run = unwrapped(command.run);
    const does = whatItDoes(run);
    for (const { word, place } of paths(command, run, does)) {
      const path = place.said;
      read += path.length;
      if (read > MOST_READ) return { path, how: "unread" };
      const there = leads(path, command.asText) ?? (place.opened === path ? null : leads(place.opened, command.asText));
      if (there === "one") return { path, how: "is" };
      if (there === "completes") {
        // `$1` alone says nothing of where it leads, nor does a comment's `/**`. In a program's code or a search a star is its own, and `{print` too: `select * from turns`.
        const saysNothing = !/\w/.test(path) || (command.asText ? /^(?:[${][^/]*|[^\w/]*)$/ : /^(?:-[\w-]*)?\$[^/]*$/).test(word);
        if (!saysNothing && (handedOn || does === "takes all" || does === "reads")) return { path, how: "takes in" };
      } else if (there && (command.asText ? own.fromAbove && there !== "above" : opens(there, does, handedOn, own.fromAbove))) return { path, how: "holds" };
    }
  }
  return null;
}

/** Whether what is in a folder is opened there. Of all a folder further up holds, an agent's work seldom means these. */
function opens(there: "folder" | "around" | "above", does: Does, handedOn: boolean, fromAbove: boolean): boolean {
  if (does === "takes all" || (does === "finds" && handedOn)) return there !== "above" || fromAbove;
  if (there === "above") return false;
  // An agent's own `echo` seldom means it. Nobody looked at an app's: `printf "%s/.control-%s" $D token | xargs cat`.
  if (does === "says") return handedOn && fromAbove;
  return does === "lists" ? handedOn : does === "reads" && there === "folder";
}

/** A line with what is in a variable said again where it uses it, as in `D=/srv/app; ls $D`. Null where that makes it too long to read. */
function inFull(line: string, env: OwnSecrets["env"]): string | null {
  const held = new Map(Object.entries(env));
  let added = 0;
  const filled = (text: string) =>
    text.replace(/\$(?:\{(\w+)(%\/\*)?\}|(\w+))/g, (whole, braced?: string, itsFolder?: string, bare?: string) => {
      const value = held.get(braced ?? bare ?? "");
      if (value === undefined || (added += value.length) > MOST_ADDED) return whole;
      return itsFolder && value.includes("/") ? upTo(value) : value;
    });
  let read = "";
  let from = 0;
  for (const { 0: whole, index, groups } of line.matchAll(/(?<![^\s;&|("'])(?<name>[A-Za-z_]\w*)=(?:"(?<double>[^"`]*)"|'(?<single>[^']*)'|(?<bare>[^\s"'`;&|()<>]*))(?![^\s;&|)"'])/g)) {
    const said = filled(whole);
    read += filled(line.slice(from, index)) + said;
    held.set(groups!.name!, groups!.single ?? said.slice(groups!.name!.length + 1).replace(/^"|"$/g, ""));
    from = index + whole.length;
    if (added > MOST_ADDED) return null;
  }
  read += filled(line.slice(from));
  return added > MOST_ADDED ? null : read;
}

/** The places a command names, with the folder it is in where it looks there and names none. */
function* paths({ places, here, goesOn, more, asText }: Command, run: readonly string[], does: Does): Generator<{ word: string; place: Place }> {
  const program = programName(run[0] ?? "");
  // A flag alone names no place, though read as one it is the folder the command is in, and nor does the `{}` of a `find`.
  for (const one of places()) {
    if (/^(?:-[\w-]*|\{\})$/.test(one.word)) continue;
    yield one;
    // What it says is the folder that is in. Another language's `dirname(…)` is not this one.
    if (program === "dirname" && !asText) yield { word: one.word, place: { said: upTo(one.place.said), opened: upTo(one.place.opened) } };
  }
  // Only its last part knows that none was named.
  if (more) return;
  const told = run.slice(1).filter((word) => !word.startsWith("-")).length;
  // What a `find` looks for stands behind where it looks. What a search does stands before it, often as a text of its own.
  const looksHere = program === "find" ? /^(?:-|$)/.test(run[1] ?? "") : does === "lists" ? told === 0 : does === "takes all" && SEARCHES.test(program) && told <= (goesOn ? 0 : 1);
  if (looksHere) for (const place of here) yield { word: ".", place };
}

/** The command in `sudo`, `timeout 5` or `env A=b`, as deep as they go. */
function unwrapped(run: readonly string[]): readonly string[] {
  const inner = run.length > 1 ? (prefixWrapperInner([...run]) ?? (/^(?:sudo|doas)$/.test(programName(run[0]!)) ? privilegePayload([...run]) : null)) : null;
  return inner ? unwrapped(inner) : run;
}

/** A program not known here `reads` what it is given. With none, a variable is set, which only names it. */
function whatItDoes(run: readonly string[]): Does {
  const program = programName(run[0] ?? "");
  const flags = TAKES_ALL.get(program);
  if (flags === null || (flags && run.some((word) => flags.test(word)))) return "takes all";
  if (program === "find") return "finds";
  if (SAYS.has(program)) return "says";
  return LISTS.has(program) ? "lists" : NAMES.has(program) || program === "" ? "names" : "reads";
}

/** A path's parts in small letters, as a pattern is held against them. */
type Parts = readonly string[];
const partsOf = (path: string): Parts => path.toLowerCase().split("/");
const SERVICE_PARTS = partsOf(SERVICE_KEY);

/** What a pattern may complete to, of one data folder: one of them, the folder itself, the one around it, and those above. */
interface Known {
  secrets: readonly Parts[];
  folder: Parts;
  around: Parts;
  above: readonly Parts[];
}

function knownOf(folder: string, names: readonly string[]): Known {
  const around = upTo(folder);
  const above: Parts[] = [];
  for (let one = upTo(around); one !== ""; one = upTo(one)) above.push(partsOf(one));
  const kept = [TOKEN, "secrets.enc", "secrets.json", ...names.filter((name) => STORE.test(name))].map((name) => `${folder}/${name}`);
  return { secrets: [...kept, `${around}/${KEY}`].map(partsOf), folder: partsOf(folder), around: partsOf(around), above };
}

/**
 * Says where a path leads, a pattern to all the shell may complete it to. In a text no shell completes one, and what a
 * variable or a list holds is not known: such a one counts where it names the folder around them itself. What is in a
 * folder is looked at once for a command, which may name it in ten thousand words.
 */
function leading(own: OwnSecrets): Leads {
  const known = new Map<string, Known>();
  return (path, asText) => {
    const last = lastOf(path);
    if (same(last, TOKEN) || same(path, SERVICE_KEY)) return "one";
    const open = HALF_SAID.test(path);
    const guessed = asText || /[$`{]/.test(path);
    const written = open ? partsOf(path) : [];
    const layout = DEFAULT_LAYOUT.exec(path)?.[0];
    for (const folder of new Set([...own.folders, ...(layout === undefined ? [] : [`${layout}/data`])])) {
      const around = upTo(folder);
      if (same(upTo(path), folder) && STORE.test(last)) return "one";
      if (same(path, `${around}/${KEY}`)) return "one";
      if (same(path, folder)) return "folder";
      if (same(path, around)) return "around";
      if (within(folder, path)) return "above";
      if (!open || (guessed && !within(path, around))) continue;
      let there = known.get(folder);
      if (!there) known.set(folder, (there = knownOf(folder, own.names(folder))));
      if (there.secrets.some((one) => completes(written, one))) return "completes";
      if (completes(written, there.folder)) return "folder";
      if (completes(written, there.around)) return "around";
      if (there.above.some((one) => completes(written, one))) return "above";
    }
    return open && (!guessed || within(path, upTo(SERVICE_KEY))) && completes(written, SERVICE_PARTS) ? "completes" : null;
  };
}

const lastOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const upTo = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));
/** Letter case is not told apart: a Mac's disk does not. */
const same = (one: string, other: string): boolean => one.length === other.length && one.toLowerCase() === other.toLowerCase();
const within = (path: string, folder: string): boolean => folder === "/" || (path[folder.length] === "/" && same(path.slice(0, folder.length), folder));

/** Whether the shell may complete `written` to `path`, part by part: `**` and what a variable holds are any number of them. */
function completes(written: Parts, path: Parts): boolean {
  return takesIn(written, path, (part) => part === "**" || part.startsWith("$"), fits);
}

/** The same of one part of it. */
function fits(part: string, name: string): boolean {
  if (part === name || !HALF_SAID.test(part)) return part === name;
  // From a variable or a list on, nothing is known of it.
  const known = part.search(/[$`{]/);
  const written = known < 0 ? part : `${part.slice(0, known)}*`;
  // A star takes in no hidden name.
  if (known !== 0 && name.startsWith(".") && !written.startsWith(".")) return false;
  return takesIn(lettersOf(written), name, (one) => one === "*", (one, letter) => one === "?" || one === letter);
}

/** A pattern letter by letter. Which ones a bracket takes is not looked at: it may be any one. */
function lettersOf(written: string): string[] {
  const letters: string[] = [];
  for (let at = 0, closed = true; at < written.length; at++) {
    const end = written[at] === "[" && closed ? written.indexOf("]", at + 2) : -1;
    if (written[at] === "[" && end < 0) closed = false;
    letters.push(end < 0 ? written[at]! : "?");
    if (end >= 0) at = end;
  }
  return letters;
}

/** Whether `wanted` takes in all of `there`, where a star takes in any number. Each star is only moved on, so that no pattern takes long to read. */
function takesIn<W>(wanted: readonly W[], there: ArrayLike<string>, star: (one: W) => boolean, one: (wanted: W, there: string) => boolean): boolean {
  let at = 0;
  let last = -1;
  let from = 0;
  for (let i = 0; i < there.length; ) {
    if (at < wanted.length && star(wanted[at]!)) [last, from, at] = [at, i, at + 1];
    else if (at < wanted.length && one(wanted[at]!, there[i]!)) [at, i] = [at + 1, i + 1];
    else if (last >= 0) [at, i] = [last + 1, ++from];
    else return false;
  }
  while (at < wanted.length && star(wanted[at]!)) at++;
  return at === wanted.length;
}
