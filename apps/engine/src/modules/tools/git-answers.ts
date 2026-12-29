/**
 * What git, and a shell, say to a line's questions before any of it runs (`git-guard.ts`): the credential files among what
 * a command of it would take, and the folders that a pattern in it stands for.
 *
 * Asked as the agent, whose repositories they are, and about the disk as it is now. A repository that the line itself will
 * have made by then is put to git with the question.
 */

import { runCommand } from "@nouride/runtime";
import { completesTo } from "@nouride/policy";
import type { ToolContext } from "@nouride/shared";
import { credentialKind, homeOf } from "@/modules/tools/credential-files.ts";
import type { Ignoring } from "@/modules/tools/git-ignoring.ts";

/**
 * Runs git in a directory and says what it printed, or nothing when it could not: not a repository, no git. `anew`: as if
 * that directory had just been made one.
 */
export type GitRunner = (args: readonly string[], cwd: string, anew?: boolean) => Promise<string | null>;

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
async function asAgent(ctx: Whose, words: string[], cwd: string): Promise<string | null> {
  try {
    const result = await runCommand(words, {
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
}

export const gitAs = (ctx: Whose): GitRunner => (args, cwd, anew = false) =>
  // Nor does it start what the repository names to watch its files, and every path is from the repository's top.
  asAgent(ctx, [...(anew ? ["sh", "-c", ANEW] : []), "git", "-c", "core.fsmonitor=false", "-c", "diff.relative=false", ...args], cwd);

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

/** A path git names, from the top of its repository, and whether it is in there already. */
interface Listed {
  path: string;
  tracked: boolean;
}

/** One with from which line of the command's own `.gitignore` on it is ignored. */
interface Named extends Listed {
  ignored: number;
}

/** The paths of a list of names, as `git diff` and `git log` print one. */
const listed = (output: string): Listed[] => output.split(/[\0\n]/).filter(Boolean).map((path) => ({ path, tracked: true }));

/** `git status -z`'s paths, with the two of a rename: what is new or changed, tracked or not, and what is ignored where that was asked for. */
function statusPaths(output: string): Listed[] {
  const entries = output.split("\0").filter(Boolean);
  const paths: Listed[] = [];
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
export class Answers {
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

  /** What is new or changed, of what these words name as git reads them, or all of it for none; `ignored`: and what is ignored. */
  async news(call: Asked, words: readonly string[], ignored = false): Promise<readonly Named[]> {
    return (await this.to(call, ["status", "--porcelain=v1", "-z", "--untracked-files=all", ...(ignored ? ["--ignored"] : []), "--", ...words], statusPaths)) ?? [];
  }

  async staged(call: Asked): Promise<readonly Named[]> {
    return (await this.to(call, ["diff", "--cached", "--name-only", "-z"], listed)) ?? [];
  }

  /** What is in commits that no remote has yet, made a moment ago by this command or an earlier one. Null for a branch there is none of. */
  unsent(call: Asked, from: readonly string[]): Promise<readonly Named[] | null> {
    // With `-c`, what a merge itself brings: in neither of the two it merges.
    return this.to(call, ["log", "-c", "--name-only", "--format=", "-z", ...from, "--not", "--remotes", "--"], listed);
  }

  /** In each folder the call may run in, or where git knows none of them, in the one it is left in then. */
  private async to({ dirs, or, repository }: Asked, args: readonly string[], read: typeof listed): Promise<readonly Named[] | null> {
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
    const said = this.made.has(dir) ? null : await this.run(args, dir);
    if (said !== null || this.made.size === 0) return said;
    return this.run(args, dir, await this.isToBe(dir));
  }

  /** Whether a folder is in no repository until the line makes one. */
  private async isToBe(dir: string): Promise<boolean> {
    // Empty at a repository's top, and the way there from below it.
    const below = await this.run(["rev-parse", "--show-prefix"], dir);
    return below === null || (this.made.has(dir) && below.trim() !== "");
  }
}
