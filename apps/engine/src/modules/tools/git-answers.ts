/**
 * What git, and a shell, say to a line's questions before any of it runs (`git-guard.ts`): the credential files among what
 * a command of it would take, and the folders that a pattern in it stands for.
 *
 * Asked as the agent, whose repositories they are, and about the disk as it is now. What the line itself will have changed
 * by then is put to git with the question: a repository that it makes first, and a `.gitignore` that it writes anew or
 * takes away (`git-ignoring.ts`), without which git is asked again about what it ignores.
 */

import { basename, dirname, runCommand } from "@nouride/runtime";
import { completesTo } from "@nouride/policy";
import type { ToolContext } from "@nouride/shared";
import { credentialKind, holdsCredentials, homeOf } from "@/modules/tools/credential-files.ts";
import { saysLittle } from "@/modules/tools/credential-words.ts";
import type { Ignoring, Rewritten } from "@/modules/tools/git-ignoring.ts";

/**
 * How git is asked. `anew`: as if that directory had just been made a repository. `lists`: in a work tree that holds
 * nothing but the `.gitignore` of these folders, each from `top`, and handed `input`.
 */
interface How {
  anew?: boolean;
  lists?: { top: string; folders: readonly string[]; input: string };
}

/** Runs git in a directory and says what it printed, or nothing when it could not: not a repository, no git. */
export type GitRunner = (args: readonly string[], cwd: string, how?: How) => Promise<string | null>;

/** Whose command it is, what it is held to, and how long git may take to answer. */
export type Whose = Pick<ToolContext, "agentId" | "privateDir" | "ownCliTool"> & { limits?: { memoryMb: number; cpuSeconds: number }; answersInMs?: number };

/** Git was asked what a command would stage or send, and did not say in time. */
export class NoAnswer extends Error {
  override name = "NoAnswer";
}
/** Longer than git takes over any repository but the largest, whose files can be named. */
const LONGEST_LOOK_MS = 30_000;

/** An empty repository for one question about a directory that has none, gone once git has answered. */
const ANEW = 'made=$(mktemp -d) || exit 1; git init -q --bare --template= "$made" && git --git-dir="$made" --work-tree=. "$@"; said=$?; rm -rf "$made"; exit $said';

/** Git in a work tree of its own, with the lists that it is to go by. */
const LISTS_ALONE = [
  "made=$(mktemp -d) || exit 1",
  '[ -z "$1" ] || { git init -q --bare --template= "$made/.git" && export GIT_DIR="$made/.git"; }',
  "top=$2 left=$3",
  "shift 3",
  'while [ "$left" -gt 0 ]; do mkdir -p "$made/$1" && cp -P "$top/$1/.gitignore" "$made/$1/"; left=$((left - 1)); shift; done 2>/dev/null',
  'GIT_WORK_TREE=$made git "$@"',
  'rm -rf "$made"',
].join("\n");

/** The folder of that very name, and those that a shell completes each pattern to. Nothing in a word is run: it is completed where it is not quoted, and never split. */
const COMPLETED = 'IFS=; [ -d "$1" ] && printf "%s\\0" "$1"; shift; for pattern do for one in $pattern/; do [ -d "$one" ] && printf "%s\\0" "${one%/}"; done; done; :';

/** What git lists of some hundred thousand files. */
const LONGEST_LIST = 32 * 1024 * 1024;

/**
 * A program as the agent's own commands have it: its user, where it has one of its own, its home, and nothing of the
 * daemon's. Asked as the daemon git said nothing there, since it reads no repository of another user's, and nothing such
 * an agent committed was ever refused.
 *
 * A directory that does not exist yet is nothing known, not an error: the check runs before the command, and
 * `git worktree add … && cd <it> && git commit` or `cd "$(mktemp -d)"` makes its directory first. Spawning git there
 * threw, and the whole command failed with "Something went wrong".
 */
async function asAgent(ctx: Whose, words: string[], cwd: string, input?: string): Promise<string | null> {
  try {
    const result = await runCommand(words, {
      cwd,
      timeoutMs: ctx.answersInMs ?? LONGEST_LOOK_MS,
      maxOutputBytes: LONGEST_LIST,
      // It only looks: a lock taken to write down what it saw would stand in the way of the agent's own git.
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: homeOf(ctx) ?? "/", GIT_OPTIONAL_LOCKS: "0" },
      ...(input === undefined ? {} : { stdin: input }),
      ...(ctx.ownCliTool ? {} : { agent: ctx.agentId }),
      ...(ctx.limits ? { limits: ctx.limits } : {}),
    });
    if (result.timedOut) throw new NoAnswer();
    return result.exitCode === 0 ? result.stdout : null;
  } catch (err) {
    if (err instanceof NoAnswer) throw err;
    return null;
  }
}

export const gitAs = (ctx: Whose): GitRunner => (args, cwd, { anew = false, lists } = {}) => {
  // Nor does it start what the repository names to watch its files, and every path is from the repository's top.
  const words = ["-c", "core.fsmonitor=false", "-c", "diff.relative=false", ...args];
  if (lists) return asAgent(ctx, ["sh", "-c", LISTS_ALONE, "git", anew ? "anew" : "", lists.top, String(lists.folders.length), ...lists.folders, ...words], cwd, lists.input);
  return asAgent(ctx, [...(anew ? ["sh", "-c", ANEW] : []), "git", ...words], cwd);
};

/** Says which folders a word stands for in another, by the patterns that are in it, each as it goes on from there. */
export type FolderRunner = (word: string, patterns: readonly string[], from: string) => Promise<readonly string[]>;

export const foldersAs = (ctx: Whose): FolderRunner => async (word, patterns, from) =>
  ((await asAgent(ctx, ["sh", "-c", COMPLETED, "sh", word, ...patterns], from)) ?? "").split("\0").filter(Boolean);

export const isCredential = (path: string): boolean => {
  const kind = credentialKind(path);
  return kind === "env" || kind === "credential";
};

/** A git command as it is asked about: the directories it may work in, where it is instead if a `cd` before it came to nothing, and the repository it names itself. */
interface Asked {
  dirs: readonly string[];
  or: readonly string[];
  repository: readonly string[];
}

/** Options of git's own that change which files a word stands for. */
export const READS_WORDS = /^--(?:literal|(?:no)?glob|icase)-pathspecs$/;

/** A path git names, from the top of its repository, and whether it is in there already or ignored as things are. `out`: what a file was taken out of, the index or only its folder. */
interface Listed {
  path: string;
  tracked: boolean;
  kept: boolean;
  out?: "index" | "folder";
}

/** One with the folder that git was asked in, that repository's top, and from which line of the command's own `.gitignore` on it is ignored. */
interface Named extends Listed {
  dir: string;
  top: string;
  ignored: number;
}

/** The paths of a list of names, as `git diff` and `git log` print one. */
const listed = (output: string): Listed[] => output.split(/[\0\n]/).filter(Boolean).map((path) => ({ path, tracked: true, kept: false }));

/**
 * How git prints what is in a file, by where it is asked about: in the folder, ignored or not, in the index, or added by
 * commits. As text whatever it is: of one that it calls binary, or is told to, it only says that there is something.
 */
const PRINTS = {
  status: ["grep", "--text", "--untracked", "--no-exclude-standard"],
  diff: ["grep", "--text", "--cached"],
  // A list of commits ends where its paths begin. No line that stays as it was, and none that is taken out.
  log: ["log", "--text", "-c", "-p", "-U0", "--format=", "--no-color", "--no-ext-diff", "--no-textconv"],
} as const;
const EVERY_LINE = ["-h", "--no-color", "--no-line-number", "--no-column", "-e", "", "--"];
/** The names of those that have no line at all. */
const WITH_NONE = ["-L", "-e", "", "--"];
/**
 * What commits add, as `log -p` prints it: in one column, or in two for a merge. Above the first place of a file stands
 * its name behind `+++ `, which in a place is a line that begins with `++ `.
 */
function added(said: string): string {
  let within = false;
  const lines = said.split("\n").filter((line) => {
    if (/^(?:diff |@@)/.test(line)) within = line.startsWith("@");
    return within && /^ ?\+/.test(line);
  });
  return lines.map((line) => line.replace(/^ ?\+{1,2}/, "")).join("\n");
}
/** So many files whose names say little are looked into one by one, to say which of them it is. */
const MOST_LOOKED_AT = 50;

/** `git status -z`'s paths, with the two of a rename: what is new or changed, tracked or not, what was taken out, and what is ignored where that was asked for. */
function statusPaths(output: string): Listed[] {
  const entries = output.split("\0").filter(Boolean);
  const paths: Listed[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    paths.push({ path: entry.slice(3), tracked: !/^(?:\?\?|!!)/.test(entry), kept: entry.startsWith("!!"), ...(entry.startsWith("D ") ? { out: "index" } : entry.startsWith(" D") ? { out: "folder" } : {}) });
    // A rename's old name follows as an entry of its own.
    if (entry[0] === "R" || entry[0] === "C") i += 1;
  }
  return paths;
}

/** So many folders up from one that a line makes, the repository it is in is looked for: each is a program started. */
const MOST_ABOVE = 8;

/** So many patterns of a line's own are held against each file. One past them covers none, and the add is refused. */
const MOST_PATTERNS = 50;

/** What one `.gitignore` is given: names and patterns for one anywhere below it, and paths from it on. Each with the first line that has it, and with its `/` where that ends in one: a rule for folders alone. */
interface Rules {
  names: Map<string, number>;
  paths: Map<string, number>;
  patterns: { rule: string; at: number; anywhere: boolean; folders: boolean }[];
}

/** From which of the lines that the command adds to a `.gitignore` on a file is covered. */
type Covers = (file: Pick<Named, "top" | "path">) => number;

/** Which of the lines the command adds to a `.gitignore` is the first to cover a file, if one does: a bare name or a pattern for one anywhere below it (`.env*`), a path as written (`/.env`, `app/.env`). One above the file's repository is no list to it. */
function coverage(lines: readonly Ignoring[]): Covers {
  const byFolder = new Map<string, Rules>();
  for (const [at, { folder, rule }] of lines.entries()) {
    // One taken back is covered by nothing before it: `!.env`. A template is not one: `!.env.example`.
    const takenBack = takesBack(rule);
    const rules: Rules = (takenBack ? undefined : byFolder.get(folder)) ?? { names: new Map(), paths: new Map(), patterns: [] };
    byFolder.set(folder, rules);
    const said = rule.replace(/(?<!\/)\/+$/, "");
    const folders = said !== rule;
    const anywhere = !said.includes("/");
    const name = said.replace(/^\/+/, "");
    const kept = anywhere ? rules.names : rules.paths;
    const key = folders ? `${name}/` : name;
    if (!kept.has(key)) kept.set(key, at);
    if (/^[^/!]*[*?[][^/]*$/.test(name) && rules.patterns.length < MOST_PATTERNS) rules.patterns.push({ rule: name, at, anywhere, folders });
  }
  return ({ top, path: from }) => {
    const file = `${top.replace(/\/$/, "")}/${from}`;
    let first = Infinity;
    for (let cut = file.length - from.length - 1; cut >= 0; cut = file.indexOf("/", cut + 1)) {
      const rules = byFolder.get(file.slice(0, cut) || "/");
      if (!rules) continue;
      const path = file.slice(cut + 1);
      const names = path.split("/");
      const above = names.slice(0, -1);
      let end = -1;
      for (const [nth, name] of names.entries()) {
        const upTo = path.slice(0, (end += name.length + 1));
        // The last of them is the file itself, which a rule for folders is not about.
        for (const own of nth < above.length ? ["", "/"] : [""]) first = Math.min(first, rules.names.get(`${name}${own}`) ?? Infinity, rules.paths.get(`${upTo}${own}`) ?? Infinity);
      }
      const pattern = rules.patterns.find(({ rule, anywhere, folders }) => (folders ? above : names).slice(0, anywhere ? undefined : 1).some((name) => completesTo(rule, name)));
      first = Math.min(first, pattern?.at ?? Infinity);
    }
    return first;
  };
}

/** Whether a rule takes a credential file back from the rules before it: `!.env`, `!.env*`. */
export const takesBack = (rule: string): boolean => rule.startsWith("!") && [rule.slice(1), rule.slice(1).replaceAll("*", "")].some(isCredential);

/** Whether a file is somewhere in a folder, and `below` it: in one that is in there. */
const isIn = (file: string, folder: string, below: boolean): boolean => {
  const inside = folder.endsWith("/") ? folder : `${folder}/`;
  return file.startsWith(inside) && (!below || file.includes("/", inside.length));
};

/** What git says to a line's questions: the credential files among what it lists. */
export class Answers {
  // Nothing of the command has run yet, so git says the same each time: it is asked a thing once, however often the line has it.
  private readonly known = new Map<string, readonly Named[] | null>();
  private readonly without = new Map<string, ReadonlySet<string>>();
  private readonly ignoredSince: Covers | null;
  private readonly covers = new Map<Rewritten, Covers>();

  /** `made`: where the line makes a repository itself. `grown`: the folders it makes in one that is there. `written`: the names of the files it may write. */
  constructor(private readonly run: GitRunner, private readonly made: ReadonlySet<string>, ignored: readonly Ignoring[], private readonly grown: readonly string[], private readonly written: ReadonlySet<string>) {
    this.ignoredSince = ignored.length > 0 ? coverage(ignored) : null;
  }

  get asked(): number {
    return this.known.size + this.without.size;
  }

  /** What stands other than in the last commit, of what these words name as git reads them, or all of it for none; `ignored`: and what is ignored. */
  private async status(call: Asked, words: readonly string[], ignored: boolean): Promise<readonly Named[]> {
    return (await this.to(call, ["status", "--porcelain=v1", "-z", "--untracked-files=all", ...(ignored ? ["--ignored"] : []), "--"], statusPaths, words)) ?? [];
  }

  /**
   * The same of what is new or changed. What was taken out is left out here as in what is asked of `diff` and `log`: it
   * sends no value, and listed it refused every commit after `git rm --cached .env`, the fix a refused push is told.
   */
  async news(call: Asked, words: readonly string[], ignored = false): Promise<readonly Named[]> {
    return (await this.status(call, words, ignored)).filter(({ out }) => out === undefined);
  }

  /** One that was taken out and that the line puts back: out of the index and still in its folder, where it is `restaged`, or out of the folder, where a file of its name is `written`. */
  async returned(call: Asked, words: readonly string[], restaged: boolean, written: ReadonlySet<string>): Promise<Named | undefined> {
    for (const file of await this.status(call, words, false)) {
      if (file.out === "folder" && written.has(basename(file.path))) return file;
      if (file.out === "index" && restaged && (await this.isThere(call, file))) return file;
    }
    return undefined;
  }

  /** Whether a file that git does not keep is in its folder, ignored or not. */
  private async isThere({ repository }: Asked, { dir, path }: Named): Promise<boolean> {
    const asked = [...repository.filter((word) => !READS_WORDS.test(word)), "ls-files", "--others", "--full-name", "-z", "--", `:(top,literal)${path}`];
    return ((await this.inAnyOf([dir], asked, listed)) ?? []).length > 0;
  }

  /** The same by the time a line has written these lists anew: what is ignored by one of them alone is new too, but for what the line's own words in it cover. */
  async newsWithout(call: Asked, words: readonly string[], rewritten: readonly Rewritten[]): Promise<readonly Named[]> {
    if (rewritten.length === 0) return await this.news(call, words);
    const files = await this.news(call, words, true);
    const out = new Set(files.filter((file) => file.kept && this.coveredIn(rewritten, file)));
    // One that a rule of the line's takes back is so for the lists above that rule too.
    const back = rewritten.filter((one) => one.back);
    const open = files.filter((file) => file.kept && !out.has(file) && this.coveredIn(back, file));
    for (const dir of new Set(open.map((file) => file.dir))) {
      const inside = open.filter((file) => file.dir === dir);
      const still = await this.stillIgnored(call, inside, rewritten);
      for (const file of inside) if (still.has(file.path)) out.add(file);
    }
    return files.filter((file) => !out.has(file));
  }

  async staged(call: Asked): Promise<readonly Named[]> {
    return (await this.to(call, ["diff", "--cached", "--name-only", "--diff-filter=d", "-z"], listed)) ?? [];
  }

  /** What is in commits that no remote has yet, made a moment ago by this command or an earlier one. Null for a branch there is none of. */
  unsent(call: Asked, from: readonly string[]): Promise<readonly Named[] | null> {
    // With `-c`, what a merge itself brings: in neither of the two it merges.
    return this.to(call, ["log", "-c", "--name-only", "--diff-filter=d", "--format=", "-z", ...from, "--not", "--remotes", "--"], listed);
  }

  /** Whether each of the lists that are above a file covers it as the line writes it: whichever of them it comes to, the file stays out. */
  private coveredIn(rewritten: readonly Rewritten[], file: Named): boolean {
    return rewritten.every((one) => {
      if (!isIn(`${file.top}/${file.path}`, one.folder, one.below)) return true;
      if (!this.covers.has(one)) this.covers.set(one, coverage(one.rules));
      return this.covers.get(one)!(file) < Infinity;
    });
  }

  /** Which of some files of one repository, all ignored now, git ignores without these lists. */
  private async stillIgnored({ repository }: Asked, files: readonly Named[], rewritten: readonly Rewritten[]): Promise<ReadonlySet<string>> {
    const [{ dir, top }] = files as readonly [Named];
    const above = new Set(files.flatMap(({ path }) => [...path.matchAll(/\//g)].map(({ index }) => path.slice(0, index)).concat("")));
    const at = (folder: string) => (folder ? `${top}/${folder}` : top);
    const folders = [...above].filter((folder) => !rewritten.some((one) => (one.below ? isIn(at(folder), one.folder, false) : at(folder) === one.folder)));
    const input = files.map(({ path }) => `${path}\0`).join("");
    const question = [dir, ...repository, ...folders, "", input].join("\0");
    const known = this.without.get(question);
    if (known) return known;
    const args = [...repository.filter((word) => !word.startsWith("--work-tree=")), "check-ignore", "--no-index", "-z", "--stdin"];
    const said = await this.run(args, dir, { anew: await this.isToBe(dir), lists: { top, folders, input } });
    const still = new Set((said ?? "").split("\0"));
    this.without.set(question, still);
    return still;
  }

  /** In each folder the call may run in, or where git knows none of them, in the one it is left in then, or in what its folder is made in. `words`: the paths it is given. */
  private async to({ dirs, or, repository }: Asked, args: readonly string[], read: typeof listed, words: readonly string[] = []): Promise<readonly Named[] | null> {
    const asked = [...repository, ...args];
    return (await this.inAnyOf(dirs, [...asked, ...words], read)) ?? (await this.inAnyOf(or, [...asked, ...words], read)) ?? (await this.around(dirs, asked, read, words));
  }

  /**
   * In the nearest folder above one that the line makes first. `mkdir -p a/b && cd a/b && git add -A` stages all of the
   * repository, and git has nothing to say of a folder that is not there yet.
   */
  private async around(dirs: readonly string[], asked: readonly string[], read: typeof listed, words: readonly string[]): Promise<readonly Named[] | null> {
    for (const dir of dirs.filter((one) => this.grown.some((made) => `${made}/`.startsWith(`${one}/`) || one.startsWith(`${made}/`)))) {
      let [at, below] = [dir, ""];
      for (let up = 0; up < MOST_ABOVE && at !== dirname(at); up += 1) {
        [at, below] = [dirname(at), `${basename(at)}/${below}`];
        const files = await this.inAnyOf([at], [...asked, ...words.map((word) => (/^[:/]/.test(word) ? word : `${below}${word}`))], read);
        if (files) return files;
      }
    }
    return null;
  }

  private async inAnyOf(dirs: readonly string[], asked: readonly string[], read: typeof listed): Promise<readonly Named[] | null> {
    let found: Named[] | null = null;
    for (const dir of new Set(dirs)) {
      const question = [dir, ...asked].join("\0");
      if (!this.known.has(question)) {
        const said = await (read === statusPaths ? this.asOneToBe(asked, dir) : this.run(asked, dir));
        const files = said === null ? null : await this.ofCredentials(read(said).filter(({ path }) => isCredential(path)), asked, dir);
        const top = files?.some(({ kept }) => kept || this.ignoredSince) ? await this.topFrom(dir) : "";
        this.known.set(question, files && files.map((file) => ({ ...file, dir, top, ignored: this.ignoredSince?.({ top, path: file.path }) ?? Infinity })));
      }
      const files = this.known.get(question);
      if (files) found = [...(found ?? []), ...files];
    }
    return found;
  }

  /**
   * Those of the files that hold a credential: by their name, or by what is in one whose name says little, `auth.json`.
   * That is asked of git as well, where the question was about: in the folder, in the index, or in the commits.
   */
  private async ofCredentials(files: readonly Listed[], asked: readonly string[], dir: string): Promise<readonly Listed[]> {
    const open = files.filter(({ path }) => saysLittle(path) && !this.written.has(basename(path)));
    if (open.length === 0) return files;
    const holdsNone = async (some: readonly Listed[]) => this.isEmptyOfThem(asked, some.map(({ path }) => `:(top,literal)${path}`), dir);
    const none = new Set<Listed>();
    if (await holdsNone(open)) for (const file of open) none.add(file);
    else if (open.length > 1) for (const file of open.slice(0, MOST_LOOKED_AT)) if (await holdsNone([file])) none.add(file);
    return files.filter((file) => !none.has(file));
  }

  /** Whether git prints these files as `asked` would find them, and nothing of a credential is in what it prints. */
  private async isEmptyOfThem(asked: readonly string[], paths: readonly string[], dir: string): Promise<boolean> {
    const at = asked.findIndex((word) => Object.hasOwn(PRINTS, word));
    const question = asked[at] as keyof typeof PRINTS | undefined;
    if (question === undefined) return false;
    const range = question === "log" ? asked.slice(asked.indexOf("-z", at) + 1, asked.indexOf("--", at)) : [];
    const print = (how: readonly string[]) => this.asOneToBe([...asked.slice(0, at), ...PRINTS[question], ...range, ...how, ...paths], dir);
    const said = await print(question === "log" ? ["--"] : EVERY_LINE);
    if (said !== null) return !holdsCredentials("tokens.json", question === "log" ? added(said) : said);
    // It finds nothing in an empty file, and says so as it says that it could not look.
    return question !== "log" && Boolean(await print(WITH_NONE));
  }

  /**
   * Whether a file whose name says little can be judged by what is in it, as `news` does: it is there, in a folder that
   * the word may be from, and the line does not write it first.
   */
  async canLookInto({ dirs, or, repository }: Asked, word: string, paths: readonly string[]): Promise<boolean> {
    if (!saysLittle(word) || this.written.has(basename(word))) return false;
    for (const folders of [dirs, or]) {
      const names = [];
      for (const dir of new Set(folders)) names.push(await this.asOneToBe([...repository, "ls-files", "-co", "-z", "--", ...paths], dir));
      // As every question is asked: in the one it is left in only where git knows none of those it goes to.
      if (names.some((some) => some !== null)) return names.some(Boolean);
    }
    return false;
  }

  /** The top of the repository a folder is in, as that folder is written: git names its files from there. */
  private async topFrom(dir: string): Promise<string> {
    const here = dir.replace(/(?<!\/)\/+$/, "");
    const below = this.made.has(dir) ? "" : ((await this.run(["rev-parse", "--show-prefix"], dir)) ?? "").trim().replace(/\/$/, "");
    return below !== "" && here.endsWith(`/${below}`) ? here.slice(0, -below.length - 1) : here;
  }

  /**
   * What git says there, and where the line makes a repository, what it would say once there is one: `git init && git
   * add -A` has it by the time it adds, and a `.env` in it went along unseen.
   */
  private async asOneToBe(args: readonly string[], dir: string): Promise<string | null> {
    const said = this.made.has(dir) ? null : await this.run(args, dir);
    if (said !== null || this.made.size === 0) return said;
    return this.run(args, dir, { anew: await this.isToBe(dir) });
  }

  /** Whether a folder is in no repository until the line makes one. */
  private async isToBe(dir: string): Promise<boolean> {
    if (this.made.size === 0) return false;
    // Empty at a repository's top, and the way there from below it.
    const below = await this.run(["rev-parse", "--show-prefix"], dir);
    return below === null || (this.made.has(dir) && below.trim() !== "");
  }
}
