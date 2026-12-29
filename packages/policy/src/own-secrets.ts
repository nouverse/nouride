/**
 * The daemon's own secrets, reached by a command: the store and each copy of it, the store's key, the control token.
 *
 * One that names them is refused at every level, since no task needs them read. So is one that has them read without
 * their names: by a pattern the shell completes to one, or by a program that is given the folder they are in. What only
 * says names and sizes (`ls`, `du`, `find` by name) may look there, for as long as nothing on its line opens what it lists.
 * An app's command, which no agent looked at, has to say all of a line that goes there: with a `$name` or a `$(…)` in it
 * nobody can tell what it opens. A path of its whose beginning nobody can tell counts by its end: `$D/data/s*`.
 *
 * Read on the command's words alone (`command-places.ts`), and refused only on what they say: an agent writes code,
 * notes and settings all day in which a star, a `$name` or the folder's own path stands. A script that puts a path
 * together is not seen, so this is for what is done in the open, and no wall: where each agent is its own user, the
 * files' permissions are.
 */

import { commandsIn, HALF_SAID, ROOT, walker, type Command, type From, type Links, type Place, type Walk } from "./command-places.ts";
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
  /** It is a command an app runs, which no agent looked at: a folder counts however far above them it is, and all of a line has to be said. */
  forApp: boolean;
  /** The links where the command runs, one of which may lead to a folder of these. `among`: each name in a folder that is one. */
  links?: Links & { among: (folder: string) => readonly string[] };
}

/**
 * `is`: the path is one of them. `takes in`: the shell completes it to one. `holds`: they are in it. `beside`: an app's
 * line goes there, or may, and does not say all it does. `unread`: there is too much to read.
 */
export type SecretReached = { path: string; how: "is" | "takes in" | "holds" | "beside" | "unread" };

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
/** However short a path is, it takes as long as one of so many letters. */
const PATH_READS = 160;
/** As much as its variables may add to it. */
const MOST_ADDED = 1_000_000;

/** What says the names in a folder, as `find` does of all under it: the one the command is in where it is told of none. */
const LISTS = new Set(["ls", "dir", "vdir", "tree", "du"]);
/** What reads no file it is given either: it says that one's name again or its size, goes there, keeps it for later, or changes who may. */
const NAMES = new Set([
  ...["echo", "printf", "realpath", "readlink", "dirname", "basename", "df", "stat", "namei", "test", "[", "[["],
  ...["cd", "pushd", "popd", "mkdir", "chmod", "chown", "chgrp", "export", "local", "declare", "readonly"],
]);
/** What hands a list of names on to something that opens them. */
const HANDS_ON = /`|\$\(|<\(|\b(?:xargs|parallel|mapfile|readarray|cpio|pax)\b|\s(?:-@|--files-from)(?![\w-])/;
/** And `tar -T names`. */
const NAMES_FROM = /\s-\w{0,9}T(?![\w-])/;
/** A loop may do it too: `ls | while read f`. */
const LOOPS = /\b(?:while|until)\b/;
const handsOn = (line: string): boolean => HANDS_ON.test(line) || (/\b(?:g|bsd)?tar\b/.test(line) && NAMES_FROM.test(line)) || line.split(/[;\n]/).some((one) => LOOPS.test(one) && /\bread\b/.test(one.slice(one.search(LOOPS))));
/** What only the shell knows as it runs: what a name holds, a folder it went to before, one it looks for by itself. */
const UNSAID = /\$[\w{(@*]|^~[+-]?\d|^CDPATH$/;
/** What does a thing more than once, or later: a `cd` in it goes further than the line says. */
const AGAIN = /\b(?:for|while|until|select|function|alias|eval|trap)\b|\(\s*\)\s*\{/;
/** And what does so in a program's code, or has a link lead elsewhere. */
const BY_ITSELF = /(?<![\w-])chdir\b|symlink/i;
/** Where nobody can follow a path: into what a name holds, another's home, or what a running program has open. */
const SOMEWHERE = /[$`…]|^~[^/]|^\/(?:proc|dev(?!\/shm\/))\//;
/** Or up from what a pattern stands for: `/pro?/self/cwd/..`. */
const isSomewhere = (folder: string): boolean => SOMEWHERE.test(folder) || (/[*?[]/.test(folder) && folder.includes("/../"));
/** What the shell completes from the disk, where a variable's name says nothing of it. */
const PATTERN = /[*?[]/;
/** No folder is called that: a path from there leads to none that is known. */
const NOWHERE = "/\u0000";
/** With one of these set a star takes in hidden names too. */
const HIDDEN_TOO = /\b(?:dotglob|globdots|GLOBIGNORE)\b/;
/** `find` does it by itself. */
const RUNS_ON_EACH = /^-(?:exec|ok)(?:dir)?$/;
/** What reads, copies or opens all that is in a folder: always, or with these flags. */
const TAKES_ALL = new Map<string, RegExp | null>([
  ...["tar", "gtar", "bsdtar", "zip", "7z", "7za", "7zz", "rsync", "rclone", "rg", "ag", "ack", "ln"].map((program) => [program, null] as const),
  ...["grep", "egrep", "fgrep", "zgrep", "diff", "gzip", "pigz", "zstd"].map((program) => [program, /^-(?!-)\w*[rR]|^--(?:dereference-)?recursive$|recurse$/] as const),
  ...["cp", "gcp", "scp"].map((program) => [program, /^-(?!-)\w*[rRa]|^--(?:recursive|archive)$/] as const),
  ["find", RUNS_ON_EACH],
  ["git", /^--no-index$/],
  ["python", /^(?:tarfile|zipfile|zipapp|http\.server)$/],
]);
/** So deep one program is looked for in another (`sudo env A=b timeout 5 …`): nobody goes deeper, and each is a copy of the rest. */
const DEEPEST = 32;
/** So many links there are kept of one folder: hardly any has one. */
const LINKS_KEPT = 16;
/** And each that is looked at takes about as long as so many letters do. */
const LINK_READS = 1_600;
/** So many words of an `ln` are read from each other's folders, at its start and at its end. */
const LN_READS = 4;
/** Those of them that look in the folder they are in where they are told of no other: what they look for comes first. */
const SEARCHES = /^(?:[efz]?grep|rg|ag|ack)$/;

/** What a program does with what it is given: opens all that is in a folder, reads a file, says the names under a folder or in it, or nothing. */
type Does = "takes all" | "reads" | "finds" | "lists" | "names";
/** What a path leads to: `one` of them, a pattern that `completes` to one, their `folder`, the one `around` it, one further `above`, or what else is `inside`. */
type LeadsTo = "one" | "completes" | "folder" | "around" | "above" | "inside";
/** Where a path leads, by itself or in a text no shell completes. */
type Leads = (path: string, asText: boolean) => LeadsTo | null;

/** What a command has read of these, or null: the first of them it names. */
export function ownSecretReached(argv: readonly string[], cwd: string, own: OwnSecrets): SecretReached | null {
  const line = inFull(shellScript(argv) ?? argv.map((word) => (/^[\w@%+=:,./~-]*$/.test(word) ? word : JSON.stringify(word))).join(" "), own.env);
  if (line === null) return { path: cwd, how: "unread" };
  const walk = walker(own.links);
  const from: From = { all: own.folders[0] ?? "/.nouride/data", walk, home: own.env.HOME === undefined ? [] : [walk(ROOT, own.env.HOME)], here: [walk(ROOT, cwd)] };
  const handedOn = handsOn(line);
  const hidden = HIDDEN_TOO.test(line);
  const leads = leading(own, hidden);
  /** Where the line goes there first, and whether a part of it is only known once it runs. */
  let near: string | undefined;
  let unsaid = handedOn;
  let read = 0;
  const linked = linksThere(own.links, walk, leads, hidden, (letters) => (read += letters));
  const moves = BY_ITSELF.test(line);
  const unseen = own.forApp && (moves || (AGAIN.test(line) && /\b(?:cd|pushd)\b/.test(line)));
  // A command goes on with the same list behind each text in it.
  const known = new WeakMap<readonly string[], { run: readonly string[]; does: Does }>();
  for (const command of commandsIn(line, from)) {
    const { asText, here } = command;
    let looked = known.get(command.run);
    if (!looked) {
      const run = unwrapped(command.run);
      if (!run) return { path: cwd, how: "unread" };
      known.set(command.run, (looked = { run, does: whatItDoes(run) }));
    }
    const { run, does } = looked;
    const lost = unseen || here.length === 0 || (own.forApp && command.adrift);
    unsaid ||= lost;
    // By its end a path is looked at last: where it leads says more.
    const named = lost || own.forApp ? [paths(command, run, does, walk), byTheirEnd(command, lost, moves, own)] : [paths(command, run, does, walk)];
    for (const { word, place, byEnd } of inTurn(named)) {
      unsaid ||= !asText && UNSAID.test(word);
      for (const { said: leadsTo, opened } of asText || byEnd ? [place] : [place, ...linked(place, own.forApp && (does === "takes all" || does === "finds"))]) {
        read += Math.max(leadsTo.length, PATH_READS);
        const path = byEnd ? word : leadsTo;
        if (read > MOST_READ) return { path, how: "unread" };
        const there = leads(leadsTo, asText) ?? (opened === leadsTo ? null : leads(opened, asText));
        if (byEnd === "later") {
          unsaid ||= there !== null && there !== "inside";
          continue;
        }
        const maybe = byEnd === "maybe" ? { path: near ?? path, how: "beside" as const } : null;
        if (there === "one") return maybe ?? { path, how: "is" };
        if (there === "completes") {
          // `$1` alone says nothing of where it leads, nor does a comment's `/**`. In a program's code or a search a star is its own, and `{print` too: `select * from turns`.
          const saysNothing = !maybe && (!/\w/.test(path) || (asText ? /^(?:[${][^/]*|[^\w/]*)$/ : /^(?:-[\w-]*)?\$[^/]*$/).test(word));
          if (saysNothing) continue;
          if (handedOn || does === "takes all" || does === "reads") return maybe ?? { path, how: "takes in" };
        } else if (there && opens(there, does, handedOn, asText, own.forApp)) return maybe ?? { path, how: "holds" };
        if (there && there !== "above" && !asText && (!maybe || (there === "folder" && /^(?:cd|pushd)$/.test(programName(run[0] ?? ""))))) near ??= path;
      }
    }
  }
  return own.forApp && unsaid && near !== undefined ? { path: near, how: "beside" } : null;
}

/** Whether what is in a folder is opened there. Of all a folder further up holds, an agent's work seldom means these. */
function opens(there: Exclude<LeadsTo, "one" | "completes">, does: Does, handedOn: boolean, asText: boolean, forApp: boolean): boolean {
  if (there === "inside") return false;
  // What a program's code does with a folder it names is not seen, and nobody looked at an app's.
  if (asText) return forApp && there !== "above";
  if (does === "takes all" || (does === "finds" && handedOn)) return there !== "above" || forApp;
  if (there === "above") return false;
  return does === "lists" ? handedOn : does === "reads" && there === "folder";
}

/**
 * The links that lead there among those a word takes in: by a pattern in it (`cat ?/a`), or right in the folder it names,
 * for a program that takes `all` of one and may follow them. Each folder is looked through once, and `takes` as long as so
 * many letters do.
 */
function linksThere(links: OwnSecrets["links"], walk: Walk, leads: Leads, hidden: boolean, takes: (letters: number) => void): (place: Place, all: boolean) => readonly Place[] {
  const known = new Map<string, readonly string[]>();
  return ({ opened }, all) => {
    const open = opened.search(HALF_SAID);
    if (!links || (open < 0 && !all)) return [];
    const folder = open < 0 ? opened : opened.slice(0, opened.lastIndexOf("/", open));
    if (folder !== links.in && !within(folder, links.in)) return [];
    const [part = "", ...rest] = open < 0 ? ["*"] : opened.slice(folder.length + 1).split("/");
    // What a variable holds is not known.
    if (/[$`{]/.test(part)) return [];
    const at = (name: string, ...more: string[]) => walk(ROOT, [folder, name, ...more].join("/"));
    let names = known.get(folder);
    if (!names) {
      const all = links.among(folder).slice(0, MOST_READ / LINK_READS);
      takes(all.length * LINK_READS);
      known.set(folder, (names = all.filter((name) => leads(at(name).opened, false) !== null).slice(0, LINKS_KEPT)));
    }
    return names.filter((name) => open < 0 || fits(part.toLowerCase(), name.toLowerCase(), hidden)).map((name) => at(name, ...rest));
  };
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
  // One name may stand for another: `declare -n here=PWD`.
  if (/\b(?:declare|typeset|local)\s+-\w*n/.test(line)) return filled(line);
  for (const { 0: whole, index, groups } of line.matchAll(/(?<![^\s;&|("'])(?<name>[A-Za-z_]\w*)(?<adds>\+?)=(?:"(?<double>[^"`]*)"|'(?<single>[^']*)'|(?<bare>(?:[^\s"'`;&|()<>\\]|\\[^ntr])*))(?![^\s;&|)"'])/g)) {
    const said = filled(whole);
    read += filled(line.slice(from, index)) + said;
    const value = groups!.single ?? said.slice(said.indexOf("=") + 1).replace(/^"|"$/g, "");
    held.set(groups!.name!, groups!.adds ? `${held.get(groups!.name!) ?? ""}${value}` : value);
    from = index + whole.length;
    if (added > MOST_ADDED) return null;
  }
  read += filled(line.slice(from));
  return added > MOST_ADDED ? null : read;
}

function* inTurn<T>(all: readonly Iterable<T>[]): Generator<T> {
  for (const one of all) yield* one;
}

/**
 * What a word names. `byEnd`: nobody can tell how its path begins, and by how it ends it `is` one of theirs, `maybe` is one,
 * or may be one `later`, where what a text says is run from a folder its line goes to.
 */
interface Named {
  word: string;
  place: Place;
  byEnd?: "is" | "maybe" | "later";
}

/** The places a command names, with the folder it is in where it looks there and names none. */
function* paths({ places, here, goesOn, more, asText }: Command, run: readonly string[], does: Does, walk: Walk): Generator<Named> {
  const program = programName(run[0] ?? "");
  const named: { word: string; place: Place }[] = [];
  for (const one of places()) {
    // A flag alone names no place, though read as one it is the folder the command is in, and nor do the `{}` of a `find` and the `{` of `awk`.
    if (/^(?:-[\w-]*|[{}]+)$/.test(one.word)) continue;
    yield one;
    if (program === "ln" && !asText) named.push(one);
  }
  // What a link leads to is said from the folder it will stand in, which is the last word, the one around that, or a flag's.
  const ends = named.length > LN_READS * 2 ? [...named.slice(0, LN_READS), ...named.slice(-LN_READS)] : named;
  for (const link of ends) for (const { word } of ends) if (word !== link.word && /^[\w.]/.test(word)) for (const at of [link.place, folderOf(link.place)]) yield { word, place: walk(at, word) };
  // Only its last part knows that none was named.
  if (more) return;
  const told = run.slice(1).filter((word) => !word.startsWith("-")).length;
  // What a `find` looks for stands behind where it looks. What a search does stands before it, often as a text of its own.
  const looksHere = program === "find" ? /^(?:-|$)/.test(run[1] ?? "") : does === "lists" ? told === 0 : does === "takes all" && SEARCHES.test(program) && told <= (goesOn ? 0 : 1);
  if (looksHere) for (const place of here) yield { word: ".", place };
}

/**
 * The paths of a command whose beginning nobody can tell, by what stands at their end. `$D/data/s*` of an app's `maybe`
 * leads to the data folder, and so do `$D/$E/s*` and `$D/*\/*`, though a text has many an `s*` that is no path. `$D/enc*`
 * may be the key, which lies beside that folder. Any other leads to no folder that is known, where a name that is theirs
 * alone still counts.
 */
function* byTheirEnd({ said, asText }: Command, lost: boolean, moves: boolean, { folders, forApp }: OwnSecrets): Generator<Named> {
  const [data = "/.nouride/data"] = folders;
  const calledSo = (part: string) => [...folders.map(lastOf), "data"].some((name) => fits(part.toLowerCase().replace("…", "*"), name.toLowerCase(), false));
  /** Whether a part says a letter of a name. One that is torn says so with more than its last. */
  const says = (part: string) => /^(?:…[^$`{]*[a-z]{2}|[^…$`{]*[a-z])/i.test(part.replace(/\[[^\][]*\]/g, ""));
  const saysSo = (part: string) => says(part) && calledSo(part);
  const around = upTo(data);
  const isKey = (last: string, folder: string) => says(last) && fits(last.toLowerCase().replace("…", "*"), KEY, false) && (folder === ".." || HALF_SAID.test(folder) || same(folder, lastOf(around)));
  for (const word of said()) {
    const path = word.replace(/^(?:\{+|[\w.-]*@)/, "").trim();
    if (/^(?:-[\w-]*|\}*)$/.test(path)) continue;
    // From a folder nobody can tell, one that says no other beginning begins with that.
    const parts = `${lost && !/^[/~]/.test(path) ? "$/" : ""}${path}`.split("/").filter((part) => part !== "" && part !== ".");
    const [last = "", folder = ""] = parts.slice(-2).reverse();
    const somewhere = path.startsWith("…") || (parts.length > 1 && isSomewhere(`${path.startsWith("/") ? "/" : ""}${parts.slice(0, -1).join("/")}/`));
    if (!somewhere && !(asText && forApp)) continue;
    let maybe: string | undefined;
    let isPath = somewhere;
    if (forApp && saysSo(last)) [maybe, isPath] = [data, somewhere && (!asText || (moves && path.includes("/")))];
    else if (forApp && saysSo(folder)) maybe = `${data}/${last}`;
    else if (forApp && isKey(last, folder)) [maybe, isPath] = [`${around}/${last}`, somewhere && !asText];
    else if (forApp && (/^\.?\w/.test(last) ? folder === ".." || calledSo(folder) : PATTERN.test(last) && PATTERN.test(folder) && calledSo(folder))) [maybe, isPath] = [`${data}/${last}`, !asText];
    if (maybe === undefined && !somewhere) continue;
    const leadsTo = maybe ?? `${NOWHERE}/${parts.join("/")}`;
    yield { word, place: { said: leadsTo, opened: leadsTo }, byEnd: maybe === undefined ? "is" : isPath ? "maybe" : "later" };
  }
}

/** The command in `sudo`, `timeout 5` or `env A=b`, null where they go too deep to be read. */
function unwrapped(run: readonly string[], deep = 0): readonly string[] | null {
  const inner = run.length > 1 ? (prefixWrapperInner([...run]) ?? (/^(?:sudo|doas)$/.test(programName(run[0]!)) ? privilegePayload([...run]) : null)) : null;
  if (!inner) return run;
  return deep < DEEPEST ? unwrapped(inner, deep + 1) : null;
}

/** A program not known here `reads` what it is given. With none, a variable is set, which only names it. */
function whatItDoes(run: readonly string[]): Does {
  const program = programName(run[0] ?? "").replace(/^python[\d.]+$/, "python");
  const flags = TAKES_ALL.get(program);
  if (flags === null || (flags && run.some((word) => flags.test(word)))) return "takes all";
  if (program === "find") return "finds";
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
function leading(own: OwnSecrets, hidden: boolean): Leads {
  const known = new Map<string, Known>();
  return (path, asText) => {
    const last = lastOf(path);
    if (same(last, TOKEN) || same(path, SERVICE_KEY)) return "one";
    const open = HALF_SAID.test(path);
    // That name counts wherever it is. In a line nobody looked at so does a pattern that begins as it does: `$D/.con*`.
    if (open && own.forApp && /^\.\w/.test(last) && fits(last.toLowerCase(), TOKEN, hidden)) return "completes";
    let isInside = false;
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
      isInside ||= within(path, folder);
      if (!open || (guessed && !within(path, around))) continue;
      let there = known.get(folder);
      if (!there) known.set(folder, (there = knownOf(folder, own.names(folder))));
      if (there.secrets.some((one) => completes(written, one, hidden))) return "completes";
      if (completes(written, there.folder, hidden)) return "folder";
      if (completes(written, there.around, hidden)) return "around";
      if (there.above.some((one) => completes(written, one, hidden))) return "above";
    }
    if (open && (!guessed || within(path, upTo(SERVICE_KEY))) && completes(written, SERVICE_PARTS, hidden)) return "completes";
    return isInside ? "inside" : null;
  };
}

const lastOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const upTo = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const folderOf = ({ said, opened }: Place): Place => ({ said: upTo(said) || "/", opened: upTo(opened) || "/" });
/** Letter case is not told apart: a Mac's disk does not. */
const same = (one: string, other: string): boolean => one.length === other.length && one.toLowerCase() === other.toLowerCase();
const within = (path: string, folder: string): boolean => folder === "/" || (path[folder.length] === "/" && same(path.slice(0, folder.length), folder));

/** Whether the shell may complete `written` to `path`, part by part: `**` and what a variable holds are any number of them. */
function completes(written: Parts, path: Parts, hidden: boolean): boolean {
  return takesIn(written, path, (part) => part === "**" || part.startsWith("$"), (part, name) => fits(part, name, hidden));
}

/** The same of one name by itself: whether the shell may complete the pattern `part` to `name`. */
export const completesTo = (part: string, name: string): boolean => fits(part, name, false);

/** The same of one part of it. `hidden`: a star takes in hidden names. */
function fits(part: string, name: string, hidden: boolean): boolean {
  if (part === name || !HALF_SAID.test(part)) return part === name;
  // From a variable or a list on, nothing is known of it.
  const known = part.search(/[$`{]/);
  const written = known < 0 ? part : `${part.slice(0, known)}*`;
  if (!hidden && known !== 0 && name.startsWith(".") && !written.startsWith(".")) return false;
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
