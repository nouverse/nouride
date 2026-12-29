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

import { runCommand } from "@nouride/runtime";
import { commandSegments, commandsRun, completesTo, innermost, looseSegments } from "@nouride/policy";
import type { ToolContext } from "@nouride/shared";
import { credentialKind, homeOf, pathFrom, withHome } from "@/modules/tools/credential-files.ts";
import { LONGEST_PATH } from "@/modules/tools/drives.ts";

/**
 * Runs git in a directory and says what it printed, or nothing when it could not — not a repository, no git. `anew`: as
 * if that directory had just been made one.
 */
type GitRunner = (args: readonly string[], cwd: string, anew?: boolean) => Promise<string | null>;

/** Whose command it is. */
type Whose = Pick<ToolContext, "agentId" | "privateDir" | "ownCliTool">;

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
    const result = await runCommand([...(anew ? ["sh", "-c", ANEW] : []), "git", ...args], {
      cwd,
      timeoutMs: 5_000,
      maxOutputBytes: LONGEST_LIST,
      // It only looks: a lock taken to write down what it saw would stand in the way of the agent's own git.
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: homeOf(ctx) ?? "/", GIT_OPTIONAL_LOCKS: "0" },
      ...(ctx.ownCliTool ? {} : { agent: ctx.agentId }),
    });
    return result.exitCode === 0 ? result.stdout : null;
  } catch {
    return null;
  }
};

/** Options git reads before its command, and whether each takes the next word. */
const GLOBAL_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);

/** One git invocation in a command: the directory it works in, the repository it names itself (`--git-dir`), its subcommand and that subcommand's words. */
interface GitCall {
  dir: string;
  repository: readonly string[];
  command: string;
  args: readonly string[];
}

const isGit = (words: readonly string[]) => words[0]?.replace(/^.*\//, "") === "git";
const isAdd = ({ command }: Pick<GitCall, "command">) => command === "add" || command === "stage";

/** Where a word leads from a folder, or that folder where no path could. */
function folderFrom(here: string, word: string, home: string | undefined): string {
  const to = pathFrom(here, word, home);
  return to.length <= LONGEST_PATH ? to : here;
}

/** The git invocations of some commands, each where a shell would run it: `cd app && git add -A` is app's repository. */
function callsIn(commands: readonly (readonly string[])[], cwd: string, home: string | undefined): GitCall[] {
  const calls: GitCall[] = [];
  let here = cwd;
  for (const words of commands) {
    if ((words[0] === "cd" || words[0] === "pushd") && words[1] && words[1] !== "-") here = folderFrom(here, words[1], home);
    if (!isGit(words)) continue;
    let dir = here;
    const repository: string[] = [];
    let at = 1;
    while (at < words.length && words[at]!.startsWith("-")) {
      const word = words[at]!;
      const next = words[at + 1] ?? "";
      if (word === "-C" && next) dir = folderFrom(dir, next, home);
      const [flag, value = next] = word.split(/=(.*)/s);
      if (flag === "--git-dir" || flag === "--work-tree") repository.push(`${flag}=${withHome(value, home)}`);
      at += GLOBAL_WITH_VALUE.has(word) ? 2 : 1;
    }
    if (words[at]) calls.push({ dir, repository, command: words[at]!, args: words.slice(at + 1) });
  }
  return calls;
}

/** Every git invocation of a command, by the words a shell would hand it. Lines that a shell is fed (`cat <<EOF | sh`) stand in its parts alone. */
function gitCalls(argv: readonly string[], cwd: string, home: string | undefined): GitCall[] {
  const calls = callsIn(commandsRun(argv), cwd, home);
  if (!argv.some((word) => word.includes("<<"))) return calls;
  const said = ({ dir, command, args }: GitCall) => [dir, command, ...args].join("\u0000");
  const known = new Set(calls.map(said));
  return [...calls, ...callsIn(partsOf(argv), cwd, home).filter((call) => !known.has(said(call)))];
}

/** The parts of a command between its operators, each from the program that it runs in the end. */
const partsOf = (argv: readonly string[]) => (commandSegments(argv) ?? looseSegments(argv)).map((part) => innermost(part).run);

/** The lines a part of a command adds to a `.gitignore`. */
function ignoring(words: readonly string[]): string[] {
  if (!words.some((word) => /(^|\/)\.gitignore$/.test(word))) return [];
  return words.slice(1).flatMap((word) => word.split(/\\n|\n/)).filter((word) => word && !/^(>>?|-\w+|tee)$/.test(word) && !/\.gitignore$/.test(word));
}

/** Whether a part of a command is a `git add`, or may hold one behind a word of the shell's or in a line of its own. */
function namesAnAdd(words: readonly string[]): boolean {
  if (isGit(words)) return callsIn([words], "/", undefined).some(isAdd);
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
function ignoredBy(argv: readonly string[], adds: readonly GitCall[]): { lines: string[]; before: (call: GitCall) => number } {
  const lines: string[] = [];
  const shown: { said: string; ignored: number }[] = [];
  for (const words of partsOf(argv)) {
    lines.push(...ignoring(words));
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

/** Which of the lines the command adds to a `.gitignore` is the first to cover a path, if one does: a bare name or a pattern for one anywhere (`.env*`), a path as written. */
function coverage(lines: readonly string[]): (path: string) => number {
  const first = new Map(lines.map((line, at) => [line.replace(/^\/+|(?<!\/)\/+$/g, ""), at] as const).reverse());
  const patterns = [...first].filter(([rule]) => /^[^/!]*[*?[][^/]*$/.test(rule)).sort(([, a], [, b]) => a - b).slice(0, MOST_PATTERNS);
  return (path) => {
    const names = path.split("/");
    let end = -1;
    const folders = names.map((name) => path.slice(0, (end += name.length + 1)));
    const written = [...names, ...folders].map((name) => first.get(name) ?? Infinity);
    return Math.min(...written, patterns.find(([rule]) => names.some((name) => completesTo(rule, name)))?.[1] ?? Infinity);
  };
}

/** What git says to a line's questions: the credential files among what it lists. */
class Answers {
  // Nothing of the command has run yet, so git says the same each time: it is asked a thing once, however often the line has it.
  private readonly known = new Map<string, readonly Named[] | null>();
  private readonly ignoredSince: (path: string) => number;

  /** `made`: where the line makes a repository itself. */
  constructor(private readonly run: GitRunner, private readonly made: ReadonlySet<string>, ignored: readonly string[]) {
    this.ignoredSince = coverage(ignored);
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
    return this.to(call, ["log", "--name-only", "--format=", "-z", ...from, "--not", "--remotes", "--"], listed);
  }

  private async to({ dir, repository }: GitCall, args: readonly string[], read: typeof listed): Promise<readonly Named[] | null> {
    const asked = [...repository, ...args];
    const question = [dir, ...asked].join("\0");
    if (!this.known.has(question)) {
      const said = await (read === statusPaths ? this.asOneToBe(asked, dir) : this.run(asked, dir));
      this.known.set(question, said === null ? null : read(said).filter(({ path }) => isCredential(path)).map((file) => ({ ...file, ignored: this.ignoredSince(file.path) })));
    }
    return this.known.get(question)!;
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
  const home = homeOf(ctx);
  const calls = gitCalls(argv, cwd, home);
  const ignored = ignoredBy(argv, calls.filter(isAdd));
  const answers = new Answers(run, new Set(calls.filter(({ command }) => command === "init").map((call) => madeIn(call, home))), ignored.lines);
  for (const call of calls) {
    if (answers.asked > MOST_ASKED) return `what its git commands would stage or send is looked at first, and this line has more than ${MOST_ASKED} different ones: split it`;
    const why = isAdd(call)
      ? await addRefused(call, home, ignored.before(call), answers)
      : call.command === "commit"
        ? await commitRefused(call, home, answers)
        : call.command === "push"
          ? await pushRefused(call, answers)
          : null;
    if (why) return why;
  }
  return null;
}

/** A path that `git add` is told to leave out: `':!.env'`. */
const LEFT_OUT = /^:(?:[!^]|\([^)]*exclude)/;

async function addRefused(call: GitCall, home: string | undefined, ignored: number, answers: Answers): Promise<string | null> {
  const words = wordsOf(call.args, home);
  const has = (letter: string, name: string) => call.args.some((arg) => arg === `--${name}` || (/^-[a-zA-Z]+$/.test(arg) && arg.includes(letter)));
  const [updateOnly, forced] = [has("u", "update"), has("f", "force")];
  const all = updateOnly || has("A", "all") || call.args.some((arg) => arg.startsWith("--pathspec-from-file"));
  // Told of nothing, or only to say what it would do.
  if ((words.length === 0 && !all) || has("n", "dry-run")) return null;
  // Its words are paths: one that names a credential file is refused before git is asked anything.
  const named = words.find((word) => !LEFT_OUT.test(word) && isCredential(word));
  if (named) return refusal(named, "`git add` would stage it");
  const files = await answers.news(call, words.flatMap(asPaths), ...(forced ? ["--ignored"] : []));
  const found = files.find((file) => file.tracked || (!updateOnly && (forced || file.ignored >= ignored)));
  return found ? refusal(found.path, forced && !found.tracked ? "`git add -f` would stage it, ignored or not" : "`git add` would stage it") : null;
}

async function commitRefused(call: GitCall, home: string | undefined, answers: Answers): Promise<string | null> {
  const everything = call.args.some((arg) => arg === "--all" || /^-(?=[a-zA-Z]+$)[^a]*a/.test(arg));
  // The paths it is given, less what its flags take: a message that says "ignore .env" is none.
  const words = wordsOf(call.args.filter((_, at) => !COMMIT_WITH_VALUE.test(call.args[at - 1] ?? "")), home);
  const [staged] = await answers.staged(call);
  const changed = everything || words.length > 0 ? (await answers.news(call, everything ? [] : words)).find((file) => file.tracked) : undefined;
  const found = staged ?? changed;
  return found ? refusal(found.path, "`git commit` would commit it") : null;
}

const COMMIT_WITH_VALUE = /^(?:-[a-zA-Z]*[mFCct]|--(?:message|file|author|date|template|fixup|squash|reuse-message|reedit-message|cleanup|trailer|pathspec-from-file))$/;

async function pushRefused(call: GitCall, answers: Answers): Promise<string | null> {
  if (call.args.some((arg) => arg === "--delete" || arg === "-d")) return null;
  const [, ...named] = call.args.filter((arg, at) => !arg.startsWith("-") && !/^(?:-o|--push-option|--repo|--receive-pack|--exec)$/.test(call.args[at - 1] ?? ""));
  const every = call.args.some((arg) => /^--(?:all|branches|mirror)$/.test(arg));
  // What it names, all there is, or the branch it is on — which is also what a branch is made from that this command makes.
  const from = every ? ["--branches", "--tags"] : named.map((word) => word.replace(/^\+/, "").split(":")[0]!).filter(Boolean);
  const [found] = (from.length > 0 ? await answers.unsent(call, from) : null) ?? (await answers.unsent(call, ["HEAD"])) ?? [];
  return found ? pushRefusal(found.path) : null;
}

/** The words of a call that are no flags, with the folders a shell puts in their place. */
const wordsOf = (args: readonly string[], home: string | undefined): string[] =>
  args.filter((arg) => !arg.startsWith("-")).map((word) => withHome(word, home));

/** The innermost list in braces of a word. */
const BRACES = /\{([^{},]*,[^{}]*)\}/;
/** So many words a shell makes of one are asked about by themselves. */
const MOST_OF_ONE = 64;

/** What git is asked about for a word that a shell makes others of: `app/{a,b}`, and a pattern for the folder it is completed to. */
function asPaths(word: string): string[] {
  let paths = [word];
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
function madeIn({ dir, args }: GitCall, home: string | undefined): string {
  const to = args.filter((arg, at) => !arg.startsWith("-") && !/^(?:-b|--initial-branch|--template|--separate-git-dir|--object-format|--ref-format)$/.test(args[at - 1] ?? "")).at(-1);
  return to ? folderFrom(dir, to, home) : dir;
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
