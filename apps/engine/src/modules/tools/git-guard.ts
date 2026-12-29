/**
 * A credential file is not committed or pushed by an agent's command (0.7.17).
 *
 * Before a command that runs `git add`, `git commit` or `git push` starts, what it would put into a commit or send is
 * read from git itself — what `add` would stage of the words it is given, what a `commit -a` takes, what is staged, and
 * the commits a push would send that no remote has — and a credential file among them (`credentialKind`: the files
 * `read` hides values in, and not a template such as `.env.example`) refuses the command, naming the file and the way
 * that works.
 *
 * A check in the daemon rather than a hook in the repository: nothing is written into anybody's git setup, and it holds
 * at every approval level. What it does not see is what is known only as the command runs: git in a script it starts,
 * words a variable or `xargs` hands on, a file it makes before it adds. Nor does it read what other files say — a key
 * pasted into source is the egress guard's and the reviewer's to catch, not a path's.
 */

import { dirname, runCommand } from "@nouride/runtime";
import { behind, commandSegments, completesTo, innermost, looseSegments, MOST_PLACES, placedIn, shellScript, type Placed } from "@nouride/policy";
import type { ToolContext } from "@nouride/shared";
import { credentialKind, homeOf, pathFrom, withHome } from "@/modules/tools/credential-files.ts";
import { LONGEST_PATH } from "@/modules/tools/drives.ts";

/**
 * Runs git in a directory and says what it printed, or nothing when it could not — not a repository, no git. `anew`: as
 * if that directory had just been made one.
 */
type GitRunner = (args: readonly string[], cwd: string, anew?: boolean) => Promise<string | null>;

/** Whose command it is, what it is held to, and how long git may take to answer. */
type Whose = Pick<ToolContext, "agentId" | "privateDir" | "ownCliTool"> & { limits?: { memoryMb: number; cpuSeconds: number }; answersInMs?: number };

/** Git was asked what a command would stage or send, and did not say in time. */
class NoAnswer extends Error {
  override name = "NoAnswer";
}
/** Longer than git takes over any repository but the largest, whose files can be named. */
const LONGEST_LOOK_MS = 30_000;

/** An empty repository for one question about a directory that has none, gone once git has answered. */
const ANEW = 'made=$(mktemp -d) || exit 1; git init -q --bare --template= "$made" && git --git-dir="$made" --work-tree=. "$@"; said=$?; rm -rf "$made"; exit $said';

/** What git lists of some hundred thousand files. */
const LONGEST_LIST = 32 * 1024 * 1024;

/**
 * Git as the agent's own commands have it: its user, where it has one of its own, its home, and nothing of the daemon's.
 * Asked as the daemon it said nothing there, since it reads no repository of another user's, and nothing such an agent
 * committed was ever refused.
 *
 * A directory that does not exist yet is nothing known, not an error: the check runs before the command, and
 * `git worktree add … && cd <it> && git commit` or `cd "$(mktemp -d)"` makes its directory first. Spawning git there
 * threw, and the whole command failed with "Something went wrong" (2026-10-23).
 */
const gitAs = (ctx: Whose): GitRunner => async (args, cwd, anew = false) => {
  try {
    // Nor does it start what the repository names to watch its files, and every path is from the repository's top.
    const result = await runCommand([...(anew ? ["sh", "-c", ANEW] : []), "git", "-c", "core.fsmonitor=false", "-c", "diff.relative=false", ...args], {
      cwd,
      timeoutMs: ctx.answersInMs ?? LONGEST_LOOK_MS,
      maxOutputBytes: LONGEST_LIST,
      // It only looks: a lock taken to write down what it saw would stand in the way of the agent's own git.
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: homeOf(ctx) ?? "/", GIT_OPTIONAL_LOCKS: "0" },
      ...(ctx.ownCliTool ? {} : { agent: ctx.agentId }),
      ...(ctx.limits ? { limits: ctx.limits } : {}),
    });
    if (result.timedOut) throw new NoAnswer();
    return result.exitCode === 0 ? result.stdout : null;
  } catch (err) {
    if (err instanceof NoAnswer) throw err;
    return null;
  }
};

/** Options git reads before its command, and whether each takes the next word. */
const GLOBAL_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--attr-source", "--config-env"]);
/** Those of them that change which files a word stands for. */
const READS_WORDS = /^--(?:literal|(?:no)?glob|icase)-pathspecs$/;

/** One git invocation in a command: the directories it may work in, the repository it names itself (`--git-dir`), its subcommand and that subcommand's words. */
interface GitCall extends Pick<Placed, "dirs" | "or"> {
  repository: readonly string[];
  command: string;
  args: readonly string[];
}

const isGit = (words: readonly string[]) => words[0]?.replace(/^.*\//, "") === "git";
const isAdd = ({ command, args }: Pick<GitCall, "command" | "args">) => command === "add" || command === "stage" || (command === "update-index" && args.includes("--add"));

/** Where a word leads from a folder, or that folder where no path could. */
function folderFrom(here: string, word: string, home: string | undefined): string {
  if (here.length + word.length > LONGEST_PATH && !/^[/~$]|\.\./.test(word)) return here;
  const to = pathFrom(here, word, home);
  return to.length <= LONGEST_PATH ? to : here;
}

/** The git invocation some words are, where a shell would run them: `cd app && git add -A` is app's repository. Null for any other command. */
function callOf({ run, dirs, or }: Placed, home: string | undefined, named: readonly string[] = []): GitCall | null {
  if (!isGit(run)) return null;
  const repository = [...named];
  let [there, elsewhere] = [dirs, or];
  let at = 1;
  while (at < run.length && run[at]!.startsWith("-")) {
    const word = run[at]!;
    const next = run[at + 1] ?? "";
    if (word === "-C" && next) [there, elsewhere] = [there, elsewhere].map((folders) => folders.map((folder) => folderFrom(folder, next, home))) as [string[], string[]];
    const [flag, value = next] = word.split(/=(.*)/s);
    if (flag === "--git-dir" || flag === "--work-tree") repository.push(`${flag}=${withHome(value, home)}`);
    if (READS_WORDS.test(word)) repository.push(word);
    if (word === "-c" && /^core\.excludesfile=/i.test(next)) repository.push("-c", next);
    at += GLOBAL_WITH_VALUE.has(word) ? 2 : 1;
  }
  return run[at] ? { dirs: there, or: elsewhere, repository, command: run[at]!, args: run.slice(at + 1) } : null;
}

/** A repository a line names to git by a variable: `GIT_DIR=x/.git git add .`. */
const NAMED_REPOSITORY = /(?<![\w$])GIT_(DIR|WORK_TREE)=(?:"([^"]*)"|'([^']*)'|([^\s;&|()<>"']*))/g;

/** Every git invocation of a command, by the words a shell would hand it. Lines that a shell is fed (`cat <<EOF | sh`) stand in its parts alone. */
function gitCalls(argv: readonly string[], cwd: string, home: string | undefined): GitCall[] {
  const go = (from: string, to: string) => folderFrom(from, to, home);
  const { run } = innermost(argv);
  const line = shellScript(run);
  const calls = (line === null ? [{ run, dirs: [cwd], or: [] }] : placedIn(line, cwd, go)).flatMap((one) => callsBehind(one, go));
  const named = [...(line ?? "").matchAll(NAMED_REPOSITORY)].map(([, what, ...values]) => `--${what === "DIR" ? "git-dir" : "work-tree"}=${withHome(values.find((value) => value !== undefined) ?? "", home)}`);
  const found = calls.flatMap((one) => [callOf(one, home), ...(named.length > 0 ? [callOf(one, home, named)] : [])]).filter((call) => call !== null);
  if (!argv.some((word) => word.includes("<<"))) return found;
  const said = ({ dirs, command, args }: GitCall) => [dirs[0], command, ...args].join("\u0000");
  const known = new Set(found.map(said));
  let here = cwd;
  const fed = partsOf(argv).flatMap((words) => {
    if ((words[0] === "cd" || words[0] === "pushd") && words[1] && words[1] !== "-") here = go(here, words[1]);
    return callOf({ run: words, dirs: [here], or: [] }, home) ?? [];
  });
  return [...found, ...fed.filter((call) => !known.has(said(call)))];
}

/** A command, or each git that a program which runs another is told to: `flock x -c 'git add .'`, `find . -name .env -exec git add {} +`. */
function callsBehind(one: Placed, go: (from: string, to: string) => string): readonly Placed[] {
  if (isGit(one.run)) return [one];
  const { commands, lines } = behind(one.run);
  // What a search hands on is what it was told to look for.
  const looked = (word: string) => (word === "{}" ? one.run.filter(isCredential) : [word]);
  return [
    ...commands.filter(isGit).map((run) => ({ ...one, run: (run.includes(";") ? run.slice(0, run.indexOf(";")) : run).flatMap(looked) })),
    ...lines.flatMap((line) => one.dirs.flatMap((dir) => placedIn(line, dir, go))).filter(({ run }) => isGit(run)),
  ];
}

/** The parts of a command between its operators, each from the program that it runs in the end. */
const partsOf = (argv: readonly string[]) => (commandSegments(argv) ?? looseSegments(argv)).map((part) => innermost(part).run);

/** A line that a command adds to a `.gitignore`, and the folder of that file: it covers what is below it. */
interface Ignoring {
  folder: string;
  rule: string;
}

/** What a part of a command adds to a `.gitignore`: only what writes a line there does, and not what reads it (`cat .gitignore .env`). */
function ignoring(words: readonly string[], here: string, home: string | undefined): Ignoring[] {
  const written = words.findIndex((word, at) => /(^|\/|>)\.gitignore$/.test(word) && (words[0] === "tee" ? at > 0 : /^>>?/.test(word) || /^>>?$/.test(words[at - 1] ?? "")));
  if (written < 0 || !/^(?:echo|printf|cat|tee)$/.test(words[0] ?? "")) return [];
  const folder = folderFrom(here, dirname(words[written]!.replace(/^>+/, "")), home);
  // What `cat` names is a file, but for a text it is handed: `cat <<< .env >> .gitignore`.
  const from = words[0] === "cat" ? words.lastIndexOf("<<<") + 1 || words.length : 1;
  const said = words.slice(from).filter((word) => !/^>/.test(word) && !/(^|\/)\.gitignore$/.test(word));
  return said.flatMap((word) => word.split(/\\n|\n/)).filter((rule) => rule && !/^-\w+$/.test(rule)).map((rule) => ({ folder, rule }));
}

/** Whether a part of a command is a `git add`, or may hold one behind a word of the shell's or in a line of its own. */
function namesAnAdd(words: readonly string[]): boolean {
  if (isGit(words)) return isAdd(callOf({ run: words, dirs: [], or: [] }, undefined) ?? { command: "", args: [] });
  if (words[0] === "echo" || words[0] === "printf") return false;
  const said = words.join(" ");
  const git = said.indexOf("git");
  return git >= 0 && (said.includes("add", git) || said.includes("stage", git));
}

/**
 * What a command has ignored by the time each of its adds runs, since the check runs before anything does: `echo .env >>
 * .gitignore && git add -A` is the fix, not the leak. Only its parts still say which file a stream goes to, and only as
 * a shell reads it does it say what git is given: the adds of the one are the adds of the other, in their order. Where
 * that cannot be told, only what stands before the first of them counts.
 */
function ignoredBy(argv: readonly string[], adds: readonly GitCall[], cwd: string, home: string | undefined): { lines: Ignoring[]; before: (call: GitCall) => number } {
  const lines: Ignoring[] = [];
  const shown: { said: string; ignored: number }[] = [];
  let [here, last] = [cwd, cwd];
  let before: readonly string[] = [];
  for (const words of partsOf(argv)) {
    const [program = "", to] = words[0]?.startsWith("(") ? [words[0].slice(1), words[1]] : words;
    if (program === "cd" || program === "pushd") [here, last] = [to === "-" ? last : folderFrom(here, to ?? "~", home), here];
    // `echo .env | tee -a .gitignore`: the lines stand in the part before.
    const handedOn = program === "tee" && /^(?:echo|printf)$/.test(before[0] ?? "") ? before.slice(1) : [];
    lines.push(...ignoring([...words, ...handedOn], here, home));
    before = words;
    if (namesAnAdd(words)) shown.push({ said: words.join(" "), ignored: lines.length });
  }
  const inStep = shown.length === adds.length && adds.every(({ args }, at) => args.every((arg) => shown[at]!.said.includes(arg)));
  const order = new Map(adds.map((call, at) => [call, at]));
  return { lines, before: (call) => shown[inStep ? order.get(call)! : 0]?.ignored ?? 0 };
}

const isCredential = (path: string) => {
  const kind = credentialKind(path);
  return kind === "env" || kind === "credential";
};

/** A path git names, whether it is in the repository already, and from which line of the command's own `.gitignore` on it is ignored. */
interface Named {
  path: string;
  tracked: boolean;
  ignored: number;
}

/** The paths of a list of names, as `git diff` and `git log` print one. */
const listed = (output: string): Pick<Named, "path" | "tracked">[] => output.split(/[\0\n]/).filter(Boolean).map((path) => ({ path, tracked: true }));

/** `git status -z`'s paths, with the two of a rename: what is new or changed, tracked or not, and what is ignored where that was asked for. */
function statusPaths(output: string): Pick<Named, "path" | "tracked">[] {
  const entries = output.split("\0").filter(Boolean);
  const paths: Pick<Named, "path" | "tracked">[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    paths.push({ path: entry.slice(3), tracked: !/^(?:\?\?|!!)/.test(entry) });
    // A rename's old name follows as an entry of its own.
    if (entry[0] === "R" || entry[0] === "C") i += 1;
  }
  return paths;
}

/** So many patterns of a line's own are held against each file. One past them covers none, and the add is refused. */
const MOST_PATTERNS = 50;

/** What one `.gitignore` is given: names and patterns for one anywhere below it, and paths from it on. Each with the first line that has it. */
interface Rules {
  names: Map<string, number>;
  paths: Map<string, number>;
  patterns: { rule: string; at: number; anywhere: boolean }[];
}

/** Which of the lines the command adds to a `.gitignore` is the first to cover a file, if one does: a bare name or a pattern for one anywhere below it (`.env*`), a path as written (`/.env`, `app/.env`). */
function coverage(lines: readonly Ignoring[]): (file: string) => number {
  const byFolder = new Map<string, Rules>();
  for (const [at, { folder, rule }] of lines.entries()) {
    // One taken back is covered by nothing before it: `!.env`. A template is not one: `!.env.example`.
    const takenBack = rule.startsWith("!") && isCredential(rule.slice(1));
    const rules: Rules = (takenBack ? undefined : byFolder.get(folder)) ?? { names: new Map(), paths: new Map(), patterns: [] };
    byFolder.set(folder, rules);
    const said = rule.replace(/(?<!\/)\/+$/, "");
    const anywhere = !said.includes("/");
    const name = said.replace(/^\/+/, "");
    const kept = anywhere ? rules.names : rules.paths;
    if (!kept.has(name)) kept.set(name, at);
    if (/^[^/!]*[*?[][^/]*$/.test(name) && rules.patterns.length < MOST_PATTERNS) rules.patterns.push({ rule: name, at, anywhere });
  }
  return (file) => {
    let first = Infinity;
    for (let cut = file.indexOf("/"); cut >= 0; cut = file.indexOf("/", cut + 1)) {
      const rules = byFolder.get(file.slice(0, cut) || "/");
      if (!rules) continue;
      const path = file.slice(cut + 1);
      const names = path.split("/");
      let end = -1;
      for (const name of names) first = Math.min(first, rules.names.get(name) ?? Infinity, rules.paths.get(path.slice(0, (end += name.length + 1))) ?? Infinity);
      const pattern = rules.patterns.find(({ rule, anywhere }) => (anywhere ? names : names.slice(0, 1)).some((name) => completesTo(rule, name)));
      first = Math.min(first, pattern?.at ?? Infinity);
    }
    return first;
  };
}

/** What git says to a line's questions: the credential files among what it lists. */
class Answers {
  // Nothing of the command has run yet, so git says the same each time: it is asked a thing once, however often the line has it.
  private readonly known = new Map<string, readonly Named[] | null>();
  private readonly ignoredSince: ((file: string) => number) | null;

  /** `made`: where the line makes a repository itself. */
  constructor(private readonly run: GitRunner, private readonly made: ReadonlySet<string>, ignored: readonly Ignoring[]) {
    this.ignoredSince = ignored.length > 0 ? coverage(ignored) : null;
  }

  get asked(): number {
    return this.known.size;
  }

  /** What is new or changed, of what these words name as git reads them, or all of it for none. */
  async news(call: GitCall, words: readonly string[], ...flags: string[]): Promise<readonly Named[]> {
    return (await this.to(call, ["status", "--porcelain=v1", "-z", "--untracked-files=all", ...flags, "--", ...words], statusPaths)) ?? [];
  }

  async staged(call: GitCall): Promise<readonly Named[]> {
    return (await this.to(call, ["diff", "--cached", "--name-only", "-z"], listed)) ?? [];
  }

  /** What is in commits that no remote has yet, made a moment ago by this command or an earlier one. Null for a branch there is none of. */
  unsent(call: GitCall, from: readonly string[]): Promise<readonly Named[] | null> {
    // With `-c`, what a merge itself brings: in neither of the two it merges.
    return this.to(call, ["log", "-c", "--name-only", "--format=", "-z", ...from, "--not", "--remotes", "--"], listed);
  }

  /** In each folder the call may run in, or where git knows none of them, in the one it is left in then. */
  private async to({ dirs, or, repository }: GitCall, args: readonly string[], read: typeof listed): Promise<readonly Named[] | null> {
    const asked = [...repository, ...args];
    return (await this.inAnyOf(dirs, asked, read)) ?? (await this.inAnyOf(or, asked, read));
  }

  private async inAnyOf(dirs: readonly string[], asked: readonly string[], read: typeof listed): Promise<readonly Named[] | null> {
    let found: Named[] | null = null;
    for (const dir of new Set(dirs)) {
      const question = [dir, ...asked].join("\0");
      if (!this.known.has(question)) {
        const said = await (read === statusPaths ? this.asOneToBe(asked, dir) : this.run(asked, dir));
        const files = said === null ? null : read(said).filter(({ path }) => isCredential(path));
        const top = files?.length && this.ignoredSince ? await this.topFrom(dir) : "";
        this.known.set(question, files && files.map((file) => ({ ...file, ignored: this.ignoredSince?.(`${top}/${file.path}`) ?? Infinity })));
      }
      const files = this.known.get(question);
      if (files) found = [...(found ?? []), ...files];
    }
    return found;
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
    const own = this.made.has(dir);
    const said = own ? null : await this.run(args, dir);
    if (said !== null || this.made.size === 0) return said;
    // Empty at a repository's top, and the way there from below it.
    const below = await this.run(["rev-parse", "--show-prefix"], dir);
    return this.run(args, dir, below === null || (own && below.trim() !== ""));
  }
}

/** So many different things a line asks git: more than anybody writes, and each is a program started. */
const MOST_ASKED = 100;

/** Why this command may not run — the credential file it would commit or send — or null. */
export async function gitGuard(argv: readonly string[], cwd: string, ctx: Whose, run: GitRunner = gitAs(ctx)): Promise<string | null> {
  try {
    return await refusedOf(argv, cwd, homeOf(ctx), run);
  } catch (err) {
    if (!(err instanceof NoAnswer)) throw err;
    return "git takes too long to say what this would stage or send, and a credential file would stay in the history for good: name the files, or a folder of them, by themselves";
  }
}

async function refusedOf(argv: readonly string[], cwd: string, home: string | undefined, run: GitRunner): Promise<string | null> {
  const calls = gitCalls(argv, cwd, home);
  const ignored = ignoredBy(argv, calls.filter(isAdd), cwd, home);
  const answers = new Answers(run, new Set(calls.filter(({ command }) => command === "init").flatMap((call) => madeIn(call, home))), ignored.lines);
  const taken: string[] = [];
  for (const call of calls) {
    if (answers.asked > MOST_ASKED || call.dirs.length > MOST_PLACES) return `what its git commands would stage or send is looked at first, and this line has more than ${MOST_ASKED} different ones, or may run one in more than ${MOST_PLACES} folders: split it`;
    const why = isAdd(call)
      ? await addRefused(call, home, ignored.before(call), answers)
      : call.command === "commit"
        ? await commitRefused(call, home, answers)
        : call.command === "push"
          ? await pushRefused(call, taken, answers)
          : call.command === "mv" && isCredential(call.args.at(-1) ?? "")
            ? refusal(call.args.at(-1)!, "`git mv` would stage it")
            : null;
    if (why) return why;
    if (/^(?:checkout|switch|merge|rebase|cherry-pick|reset)$/.test(call.command) && !call.args.includes("--")) taken.push(...call.args.filter((arg) => !/^-./.test(arg)).map((arg) => (arg === "-" ? "@{-1}" : arg)));
  }
  return null;
}

/** Whether a flag is among some words, by its letter or by its name, which git takes cut short too: `--forc`. */
const has = (args: readonly string[], letter: string, name: string): boolean =>
  args.some((arg) => (/^--[a-z]/.test(arg) ? name.startsWith(arg.slice(2).replace(/=.*/s, "")) : /^-[a-zA-Z]+$/.test(arg) && letter !== "" && arg.includes(letter)));

/** A path that `git add` is told to leave out: `':!.env'`. */
const LEFT_OUT = /^:(?:[!^]|\([^)]*exclude)/;

async function addRefused(call: GitCall, home: string | undefined, ignored: number, answers: Answers): Promise<string | null> {
  // `update-index` takes what is ignored too, and a file as `100644,<its hash>,<its path>`.
  const plain = call.command === "update-index";
  const words = wordsOf(call.args, home).map((word) => (plain ? word.replace(/^.*,/s, "") : word));
  const [updateOnly, forced] = [has(call.args, "u", "update"), plain || has(call.args, "f", "force")];
  const all = updateOnly || has(call.args, "A", "all") || ["no-ignore-removal", "pathspec-from-file"].some((name) => has(call.args, "", name));
  // Told of nothing, or only to say what it would do.
  if ((words.length === 0 && !all) || (has(call.args, "n", "dry-run") && !call.args.some((arg) => arg.startsWith("--no-d")))) return null;
  // Its words are paths: one that names a credential file is refused before git is asked anything.
  const named = words.find((word) => !LEFT_OUT.test(word) && isCredential(word));
  if (named) return refusal(named, "`git add` would stage it");
  const files = await answers.news(call, words.flatMap(asPaths), ...(forced ? ["--ignored"] : []));
  const found = files.find((file) => file.tracked || (!updateOnly && (forced || file.ignored >= ignored)));
  return found ? refusal(found.path, forced && !found.tracked ? "`git add -f` would stage it, ignored or not" : "`git add` would stage it") : null;
}

async function commitRefused(call: GitCall, home: string | undefined, answers: Answers): Promise<string | null> {
  const everything = has(call.args, "a", "all") || has(call.args, "", "pathspec-from-file");
  // The paths it is given, less what its flags take: a message that says "ignore .env" is none.
  const words = wordsOf(call.args.filter((_, at) => !COMMIT_WITH_VALUE.test(call.args[at - 1] ?? "")), home);
  const [staged] = await answers.staged(call);
  const changed = everything || words.length > 0 ? (await answers.news(call, everything ? [] : words)).find((file) => file.tracked) : undefined;
  const found = staged ?? changed;
  return found ? refusal(found.path, "`git commit` would commit it") : null;
}

const COMMIT_WITH_VALUE = /^(?:-[a-zA-Z]*[mFCct]|--(?:message|file|author|date|template|fixup|squash|reuse-message|reedit-message|cleanup|trailer|pathspec-from-file))$/;

/** `taken`: the words of the line's own `git checkout other` or `git merge other` before it. What git knows of them as a commit may be sent as well. */
async function pushRefused(call: GitCall, taken: readonly string[], answers: Answers): Promise<string | null> {
  if (call.args.some((arg) => arg === "--delete" || arg === "-d")) return null;
  const words = call.args.filter((arg, at) => !arg.startsWith("-") && !/^(?:-o|--push-option|--repo|--receive-pack|--exec)$/.test(call.args[at - 1] ?? ""));
  // The first is where to, unless a flag says that: `--repo=origin other`. And `tag v1` is the tag of that name.
  const named = words.slice(call.args.some((arg) => arg.startsWith("--repo")) ? 0 : 1).filter((word, at, all) => word !== "tag" || at === all.length - 1);
  const every = ["all", "branches", "mirror"].some((name) => has(call.args, "", name)) || named.some((word) => word.includes("*") || /^\+?:$/.test(word));
  // What it names, all there is, or the branch it is on — which is also what a branch is made from that this command makes.
  const said = named.map((word) => word.replace(/^\+/, "").split(":")[0]!).filter(Boolean);
  const from = every ? ["--branches", "--tags"] : has(call.args, "", "tags") ? [...(said.length > 0 ? said : ["HEAD"]), "--tags"] : said;
  let [found] = (from.length > 0 ? await answers.unsent(call, from) : null) ?? (await answers.unsent(call, ["HEAD"])) ?? [];
  for (const one of taken) found ??= (await answers.unsent(call, [one]))?.[0];
  return found ? pushRefusal(found.path) : null;
}

/** The words of a call that are no flags, with the folders a shell puts in their place. */
const wordsOf = (args: readonly string[], home: string | undefined): string[] =>
  args.filter((arg) => !arg.startsWith("-")).map((word) => withHome(word, home));

/** The innermost list in braces of a word, and what stands between two ends: `{a..z}`. */
const BRACES = /\{([^{},]*,[^{}]*)\}/;
const BETWEEN = /\{[^{},]{1,20}\.\.[^{},]{1,20}\}/g;
/** So many words a shell makes of one are asked about by themselves. */
const MOST_OF_ONE = 64;

/** What git is asked about for a word that a shell makes others of: `app/{a,b}`, and a pattern for the folder it is completed to. */
function asPaths(word: string): string[] {
  let paths = [word.replace(BETWEEN, "*")];
  while (paths.some((path) => BRACES.test(path))) {
    paths = paths.flatMap((path) => {
      const [group, inside] = BRACES.exec(path) ?? [];
      if (group === undefined || inside === undefined) return [path];
      if (paths.length > MOST_OF_ONE) return [`${path.slice(0, path.indexOf("{"))}*`];
      return inside.split(",").map((one) => path.replace(group, () => one));
    });
  }
  return paths.flatMap((path) => (/[*?[]/.test(path) ? [path, `${path}/*`] : [path]));
}

/** Where a `git init` makes a repository. */
function madeIn({ dirs, args }: GitCall, home: string | undefined): readonly string[] {
  const to = args.filter((arg, at) => !arg.startsWith("-") && !/^(?:-b|--initial-branch|--template|--separate-git-dir|--object-format|--ref-format)$/.test(args[at - 1] ?? "")).at(-1);
  return to ? dirs.map((dir) => folderFrom(dir, to, home)) : dirs;
}

function refusal(path: string, how: string): string {
  return (
    `${how}: \`${path}\` holds credentials, and a commit keeps them in the repository's history for good. ` +
    `Add it to .gitignore before the add (\`echo '${path}' >> .gitignore && git add -A\`), or stage the files you mean by name. If it truly belongs in the repository, the person commits it themselves`
  );
}

function pushRefusal(path: string): string {
  return (
    `the commits this push would send include \`${path}\`, which holds credentials: once pushed, it is in the remote's history. ` +
    `Take it out of those commits first (\`git rm --cached '${path}'\`, add it to .gitignore, and amend or squash the commit that added it), or ask the person`
  );
}
