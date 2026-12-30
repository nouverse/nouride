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
 * words a variable or `xargs` hands on, a file it makes before it adds, a `.gitignore` that it changes where it is
 * (`sed -i`). Nor does it read what other files say — a key pasted into source is the egress guard's and the reviewer's
 * to catch, not a path's.
 */

import { basename, readPlainTextFile } from "@nouride/runtime";
import { behind, commandSegments, innermost, looseSegments, makesSeveral, MOST_PLACES, placedIn, shellScript, type Placed } from "@nouride/policy";
import { homeOf, pathFrom, withHome } from "@/modules/tools/credential-files.ts";
import { saysLittle } from "@/modules/tools/credential-words.ts";
import { LONGEST_PATH } from "@/modules/tools/drives.ts";
import { Answers, foldersAs, gitAs, isCredential, NoAnswer, READS_WORDS, takesBack, type FolderRunner, type GitRunner, type Whose } from "@/modules/tools/git-answers.ts";
import { ignoredIn, MOST_REWRITTEN, type Ignoring, type Rewritten } from "@/modules/tools/git-ignoring.ts";
import { namesWritten } from "@/modules/tools/git-writers.ts";

/** Options git reads before its command, and whether each takes the next word. */
const GLOBAL_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--attr-source", "--config-env"]);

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
  const to = pathFrom(here, word, home).replace(/(?<!\/)\/+$/, "");
  return to.length <= LONGEST_PATH ? to : here;
}

/** The folders that a word leads to from one: each that a shell completes it to, where it is a pattern and not one in quotes, `asWritten`. */
type Go = (from: string, to: string, asWritten?: boolean) => readonly string[];

/** The git invocation some words are, where a shell would run them: `cd app && git add -A` is app's repository. Null for any other command. */
function callOf({ run, dirs, or }: Placed, home: string | undefined, go: Go, named: readonly string[] = []): GitCall | null {
  if (!isGit(run)) return null;
  const repository = [...named];
  let [there, elsewhere] = [dirs, or];
  let at = 1;
  while (at < run.length && run[at]!.startsWith("-")) {
    const word = run[at]!;
    const next = run[at + 1] ?? "";
    if (word === "-C" && next) [there, elsewhere] = [there, elsewhere].map((folders) => folders.flatMap((folder) => go(folder, next))) as [string[], string[]];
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

/** Every git invocation of a command, by the words a shell would hand it, with the folders that it makes and the files it writes. Lines that a shell is fed (`cat <<EOF | sh`) stand in its parts alone. */
function gitCalls(argv: readonly string[], cwd: string, home: string | undefined, go: Go): Pick<Line, "calls" | "grown" | "written"> {
  const { run } = innermost(argv);
  const line = shellScript(run);
  const placed = line === null ? [{ run, dirs: [cwd], or: [] }] : placedIn(line, cwd, go);
  const grown = placed.some(({ run: words }) => makesRepository(words)) ? [] : placed.flatMap((one) => foldersMade(one, home));
  const calls = placed.flatMap((one) => callsBehind(one, go));
  const named = [...(line ?? "").matchAll(NAMED_REPOSITORY)].map(([, what, ...values]) => `--${what === "DIR" ? "git-dir" : "work-tree"}=${withHome(values.find((value) => value !== undefined) ?? "", home)}`);
  const found = calls.flatMap((one) => [callOf(one, home, go), ...(named.length > 0 ? [callOf(one, home, go, named)] : [])]).filter((call) => call !== null);
  const runs = placed.map((one) => one.run);
  if (!argv.some((word) => word.includes("<<"))) return { calls: found, grown, written: namesWritten(argv.join(" "), runs) };
  const said = ({ dirs, command, args }: GitCall) => [dirs[0], command, ...args].join("\u0000");
  const known = new Set(found.map(said));
  let here: readonly string[] = [cwd];
  const parts = partsOf(argv);
  const fed = parts.flatMap((words) => {
    if ((words[0] === "cd" || words[0] === "pushd") && words[1] && words[1] !== "-") {
      const to = go(here[0] ?? cwd, words[1]);
      // Its quotes are gone by here, and in quotes a pattern leads to no folder but the one of that very name.
      here = isPattern(words[1]) ? [...new Set([...to, ...here])] : to;
    }
    return callOf({ run: words, dirs: here, or: [] }, home, go) ?? [];
  });
  return { calls: [...found, ...fed.filter((call) => !known.has(said(call)))], grown, written: namesWritten(argv.join(" "), [...runs, ...parts]) };
}

/** Whether a command makes a repository, or brings one: a folder that is new by then may be the top of it. */
const makesRepository = (run: readonly string[]): boolean => (isGit(run) ? /^(?:init|clone|worktree|submodule)$/.test(commandOf(run)?.command ?? "") : run.includes("clone"));

/** The folders a command makes, as far as the line says which: each word of a `mkdir`, and the last of what copies or moves one there. */
function foldersMade({ run, dirs }: Placed, home: string | undefined): readonly string[] {
  const [program = "", ...given] = isGit(run) && run[1] === "mv" ? run.slice(1) : run;
  const words = given.filter((word) => !word.startsWith("-"));
  const made = /^(?:.*\/)?mkdir$/.test(program) ? words : /^(?:.*\/)?(?:cp|mv|ln|install|rsync)$/.test(program) ? words.slice(-1) : [];
  const known = made.flatMap((word) => ofBraces(withHome(word, home))).filter((word) => !/[$`*?[]/.test(word));
  return known.flatMap((word) => dirs.map((dir) => folderFrom(dir, word, home)));
}

/** A command, or each git that a program which runs another is told to: `flock x -c 'git add .'`, `find . -name .env -exec git add {} +`. */
function callsBehind(one: Placed, go: Go): readonly Placed[] {
  if (isGit(one.run)) return [one];
  const { commands, lines } = behind(one.run);
  // What a search hands on is what it was told to look for.
  const looked = (word: string) => (word === "{}" ? one.run.filter(isCredential) : [word]);
  return [
    ...commands.filter(isGit).map((run) => ({ ...one, run: (run.includes(";") ? run.slice(0, run.indexOf(";")) : run).flatMap(looked) })),
    ...lines.flatMap((line) => one.dirs.flatMap((dir) => placedIn(line, dir, go))).filter(({ run }) => isGit(run)),
  ];
}

/** Which git command some words are, wherever they run. */
const commandOf = (run: readonly string[]): GitCall | null => callOf({ run, dirs: [], or: [] }, undefined, () => []);

/** The parts of a command between its operators, each from the program that it runs in the end. */
const partsOf = (argv: readonly string[]) => (commandSegments(argv) ?? looseSegments(argv)).map((part) => innermost(part).run);

/** Whether a part of a command is a `git add`, or may hold one behind a word of the shell's or in a line of its own. */
function namesAnAdd(words: readonly string[]): boolean {
  if (isGit(words)) return isAdd(commandOf(words) ?? { command: "", args: [] });
  if (words[0] === "echo" || words[0] === "printf") return false;
  const said = words.join(" ");
  const git = said.indexOf("git");
  return git >= 0 && (said.includes("add", git) || said.includes("stage", git));
}

/** Longer than a list of what is ignored ever is. */
const LONGEST_GITIGNORE = 1024 * 1024;

/** The last line of a file that nothing ends, or nothing for one that is not there or cannot be read. */
function unended(path: string): string {
  try {
    return (readPlainTextFile(path, LONGEST_GITIGNORE) ?? "").split("\n").at(-1)!;
  } catch {
    return "";
  }
}

/** What stands by the time an add runs: so many of the lines for certain, and these of the files written anew. */
interface Standing {
  ignored: number;
  rewritten: readonly Rewritten[];
}

/**
 * What a command has done to the lists of what is ignored by the time each of its adds runs (`git-ignoring.ts`). Only
 * that reading says which file a stream goes to, and only as a shell reads it does the line say what git is given: the
 * adds of the one are the adds of the other, in their order. Where that cannot be told, of the lines only what stands
 * before every one of them counts, and each file that the line writes anew does.
 */
function ignoredBy(argv: readonly string[], adds: readonly GitCall[], cwd: string, go: Go, isThere: (folder: string) => boolean): { lines: readonly Ignoring[]; rewritten: readonly Rewritten[]; takes: boolean; before: (call: GitCall) => Standing } {
  const script = shellScript(innermost(argv).run);
  if (script === null || adds.length === 0) return { lines: [], rewritten: [], takes: false, before: () => ({ ignored: 0, rewritten: [] }) };
  const { lines, rewritten, adds: shown, whole, takes } = ignoredIn(script, cwd, { go, isAdd: namesAnAdd, unended, gitCommand: (run, from) => callOf({ run, dirs: [from], or: [] }, undefined, go), takesBack, isThere });
  const inStep = (whole ? shown.length === adds.length : shown.length <= adds.length) && shown.every(({ said }, at) => adds[at]!.args.every((arg) => said.includes(arg)));
  const least = whole && shown.length > 0 ? shown.reduce((few, { ignored }) => Math.min(few, ignored), Infinity) : 0;
  const order = new Map(adds.map((call, at) => [call, at]));
  const otherwise: Standing = { ignored: inStep ? 0 : least, rewritten };
  const before = (call: GitCall) => {
    const seen = inStep ? shown[order.get(call) ?? -1] : undefined;
    return seen ? { ignored: seen.ignored, rewritten: rewritten.slice(0, seen.rewritten) } : otherwise;
  };
  return { lines, rewritten, takes, before };
}

/** What a line does: the git commands in it, what it does to the lists of what is ignored, and the folders it makes a repository of. */
interface Line {
  calls: readonly GitCall[];
  ignored: ReturnType<typeof ignoredBy>;
  made: ReadonlySet<string>;
  /** The folders it makes in a repository that is there. */
  grown: readonly string[];
  /** The names of the files it may write. */
  written: ReadonlySet<string>;
}

/** Whether a shell completes a word by what is there, or makes several of it: `ap*`, `[a]pp`, `@(a|b)`, `{a,b}`. */
const isPattern = (word: string): boolean => /[*?[]|[@+!]\(/.test(word) || makesSeveral(word);

/**
 * Reads a line with each folder that a shell completes in it, `cd ap*`, in place of the pattern: git was asked in a
 * folder of that name, which there is none of, and what it would have said was not known. A shell is asked for them, and
 * the line read again with what it said, for as long as one of them leads on to another: `cd ap* && cd c*`. Null for a
 * line that goes on like that longer than anybody writes.
 */
async function read(argv: readonly string[], cwd: string, home: string | undefined, completed: FolderRunner): Promise<Line | null> {
  const known = new Map<string, readonly string[]>();
  for (let round = 0; round <= MOST_PLACES; round += 1) {
    const open = new Map<string, readonly [from: string, to: string]>();
    const doubted = new Map<string, readonly [from: string, to: string]>();
    const go: Go = (from, to, asWritten = false) => {
      // In quotes nothing of it is a shell's to read, the sign for a home folder neither.
      if (asWritten || !isPattern(to)) return [folderFrom(from, asWritten && to.startsWith("~") ? `./${to}` : to, home)];
      const asked = `${from}\0${to}`;
      if (!known.has(asked)) open.set(asked, [from, to]);
      return known.get(asked) ?? [];
    };
    const isThere = (folder: string) => {
      const asked = `${folder}\0.`;
      if (`${cwd}/`.startsWith(`${folder}/`)) return true;
      if (!known.has(asked)) doubted.set(asked, [folder, "."]);
      return known.get(asked)?.length !== 0;
    };
    const { calls, grown, written } = gitCalls(argv, cwd, home, go);
    const line = { calls, grown, written, ignored: ignoredBy(argv, calls.filter(isAdd), cwd, go, isThere), made: new Set(calls.filter(({ command }) => command === "init").flatMap((call) => madeIn(call, go))) };
    // Where a `cd` that comes to nothing leaves the line is asked only for one that takes such a file from where it is.
    if (line.ignored.takes) for (const [asked, folder] of doubted) open.set(asked, folder);
    if (open.size === 0 || !argv.some((word) => word.includes("git"))) return line;
    if (known.size + open.size > MOST_ASKED) return null;
    for (const [asked, [from, to]] of open) {
      const word = withHome(to, home);
      known.set(asked, [...new Set((await completed(word, ofBraces(word), from)).map((folder) => folderFrom(from, folder, home)))]);
    }
  }
  return null;
}

/** So many different things a line asks git: more than anybody writes, and each is a program started. */
const MOST_ASKED = 100;

/** Why this command may not run — the credential file it would commit or send — or null. */
export async function gitGuard(argv: readonly string[], cwd: string, ctx: Whose, run: GitRunner = gitAs(ctx)): Promise<string | null> {
  try {
    return await refusedOf(argv, cwd, homeOf(ctx), run, foldersAs(ctx));
  } catch (err) {
    if (!(err instanceof NoAnswer)) throw err;
    return "git takes too long to say what this would stage or send, and a credential file would stay in the history for good: name the files, or a folder of them, by themselves";
  }
}

const TOO_MANY = `what its git commands would stage or send is looked at first, and this line has more than ${MOST_ASKED} different ones, or may run one in more than ${MOST_PLACES} folders: split it`;

async function refusedOf(argv: readonly string[], cwd: string, home: string | undefined, run: GitRunner, completed: FolderRunner): Promise<string | null> {
  const line = await read(argv, cwd, home, completed);
  if (line === null) return TOO_MANY;
  const { calls, ignored, made, grown } = line;
  const answers = new Answers(run, made, ignored.lines, grown, line.written);
  const back: Back = { restages: calls.some(restages), written: line.written };
  const taken: string[] = [];
  for (const call of calls) {
    if (answers.asked > MOST_ASKED || call.dirs.length > MOST_PLACES || ignored.rewritten.length > MOST_REWRITTEN) return TOO_MANY;
    const why = isAdd(call)
      ? await addRefused(call, home, ignored.before(call), back, answers)
      : call.command === "commit"
        ? await commitRefused(call, home, back, answers)
        : call.command === "push"
          ? await pushRefused(call, taken, answers)
          : call.command === "mv" && isCredential(call.args.at(-1) ?? "") && !saysLittle(call.args.at(-1)!)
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

/** What brings a file back that was taken out of a repository: whether a line puts it into the index again, and the names of the files that it writes. */
interface Back {
  restages: boolean;
  written: ReadonlySet<string>;
}

/** Whether a git command puts back into the index what was taken out of it, and leaves the file in its folder as it is: `git reset`, and not one that takes the file from the commit too. */
const restages = ({ command, args }: GitCall): boolean =>
  (command === "reset" && !["hard", "soft", "merge"].some((name) => has(args, "", name))) ||
  (command === "restore" && has(args, "S", "staged") && !has(args, "W", "worktree")) ||
  (command === "stash" && /^(?:pop|apply|branch)$/.test(args[0] ?? "")) ||
  command === "read-tree";

/** A path that `git add` is told to leave out: `':!.env'`. */
const LEFT_OUT = /^:(?:[!^]|\([^)]*exclude)/;

async function addRefused(call: GitCall, home: string | undefined, { ignored, rewritten }: Standing, back: Back, answers: Answers): Promise<string | null> {
  // `update-index` takes what is ignored too, and a file as `100644,<its hash>,<its path>`.
  const plain = call.command === "update-index";
  const words = wordsOf(call.args, home).map((word) => (plain ? word.replace(/^.*,/s, "") : word));
  const [updateOnly, forced] = [has(call.args, "u", "update"), plain || has(call.args, "f", "force")];
  const all = updateOnly || has(call.args, "A", "all") || ["no-ignore-removal", "pathspec-from-file"].some((name) => has(call.args, "", name));
  // Told of nothing, or only to say what it would do.
  if ((words.length === 0 && !all) || (has(call.args, "n", "dry-run") && !call.args.some((arg) => arg.startsWith("--no-d")))) return null;
  // Its words are paths: one that names a credential file is refused before git is asked anything.
  for (const word of words.filter((one) => !LEFT_OUT.test(one) && isCredential(one))) {
    // `update-index` may be told what to put there by a hash of git's, whatever is in the folder.
    if (plain || !(await answers.canLookInto(call, word, asPaths(word)))) return refusal(word, "`git add` would stage it", back.written);
  }
  const paths = words.flatMap(asPaths);
  const files = await (forced || updateOnly ? answers.news(call, paths, forced) : answers.newsWithout(call, paths, rewritten));
  const found = files.find((file) => file.tracked || (!updateOnly && (forced || file.ignored >= ignored)));
  if (!found) {
    const again = await answers.returned(call, paths, back.restages, back.written);
    return again ? refusal(again.path, "it was taken out of the repository, and `git add` would stage it again") : null;
  }
  if (forced && !found.tracked) return refusal(found.path, "`git add -f` would stage it, ignored or not");
  return refusal(found.path, found.kept ? "`git add` would stage it, once this line has written the `.gitignore` that keeps it out anew or taken it away" : "`git add` would stage it", back.written);
}

async function commitRefused(call: GitCall, home: string | undefined, back: Back, answers: Answers): Promise<string | null> {
  const fromFile = has(call.args, "", "pathspec-from-file");
  const everything = has(call.args, "a", "all") || fromFile;
  // The paths it is given, less what its flags take: a message that says "ignore .env" is none.
  const words = wordsOf(call.args.filter((_, at) => !COMMIT_WITH_VALUE.test(call.args[at - 1] ?? "")), home);
  const [staged] = await answers.staged(call);
  const paths = everything ? [] : words.flatMap(asPaths);
  const takes = everything || words.length > 0;
  const found = staged ?? (takes ? (await answers.news(call, paths)).find((file) => file.tracked) : undefined);
  if (found) return refusal(found.path, "`git commit` would commit it");
  // One that is named is taken from its folder, whatever is staged of it.
  const again = takes ? await answers.returned(call, paths, back.restages || fromFile || words.length > 0, back.written) : undefined;
  return again ? refusal(again.path, "it was taken out of the repository, and this would put it back, where a plain `git commit` keeps it out") : null;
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

/** The innermost pattern with a bracket, `@(a|b)`: one of these, `?` for none as well, and with any other sign it may be anything. */
const ONE_OF = /([@?+*!])\(([^()]*)\)/;

/** What git is asked about for a word that a shell makes others of, and a pattern for the folder it is completed to. */
const asPaths = (word: string): string[] => ofBraces(word).flatMap((path) => (/[*?[]/.test(path) ? [path, `${path}/*`] : [path]));

/** The words that a shell makes of one, `app/{a,b}` or `app/@(a|b)`, each with a star where it may be more than is written. */
function ofBraces(word: string): string[] {
  let paths = [word.replace(BETWEEN, "*")];
  while (paths.some((path) => BRACES.test(path) || ONE_OF.test(path))) {
    paths = paths.flatMap((path) => {
      const [pattern, sign, either] = ONE_OF.exec(path) ?? [];
      if (pattern !== undefined && either !== undefined) {
        if (paths.length > MOST_OF_ONE || !/[@?]/.test(sign!)) return [path.replace(pattern, "*")];
        return [...(sign === "?" ? [""] : []), ...either.split("|")].map((one) => path.replace(pattern, () => one)).filter(Boolean);
      }
      const [group, inside] = BRACES.exec(path) ?? [];
      if (group === undefined || inside === undefined) return [path];
      if (paths.length > MOST_OF_ONE) return [`${path.slice(0, path.indexOf("{"))}*`];
      return inside.split(",").map((one) => path.replace(group, () => one));
    });
  }
  return paths;
}

/** Where a `git init` makes a repository. */
function madeIn({ dirs, args }: GitCall, go: Go): readonly string[] {
  const to = args.filter((arg, at) => !arg.startsWith("-") && !/^(?:-b|--initial-branch|--template|--separate-git-dir|--object-format|--ref-format)$/.test(args[at - 1] ?? "")).at(-1);
  return to ? dirs.flatMap((dir) => go(dir, to)) : dirs;
}

/** `written`: the names of the files that the line writes. What is in one whose name says little cannot be looked at before it is there. */
function refusal(path: string, how: string, written?: ReadonlySet<string>): string {
  if (saysLittle(path) && written?.has(basename(path))) return `${how}: \`${path}\` is named as credentials are, and this line writes it first, so what is in it is not known yet. Run the git command by itself, after this one`;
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
