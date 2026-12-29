/**
 * What an exec grant is bound to: the command's argv in its directory, the secrets it is handed, and the digest
 * of every file it names to be run: a script an interpreter is given, and a program run by a path inside the agent's
 * roots, each behind another program (`timeout 60 bash x.sh`) and in a line in a line too (`commands-run.ts`). Change any
 * of those files and the key changes, so the next run asks again: "allow always" for `./deploy.sh` is for that
 * deploy.sh, not for whatever the agent, or text in its context, writes there afterwards. What such a file runs in its
 * turn, and what a program reads from a file of its own (`npm run build`, `make`), is not in it.
 *
 * One function for every command, with secrets or without. Two used to exist, and the one for a command handed no
 * secret hashed only an interpreter's script — `bash deploy.sh` was bound to deploy.sh, `./deploy.sh` to nothing.
 *
 * Hashing happens here, once, at decision time, because the digest has to be identical in the key looked up and the
 * key stored when the operator answers `allow-always`; two computations would drift into a grant that never matches.
 */

import { join, randomHex, resolveWithin, sha256File, sha256InPieces, sha256Text, statFile } from "@nouride/runtime";
import { commandSegments, execGrantKey, innermost, looseSegments, namedInLine, scriptOperands, shellScript } from "@nouride/policy";
import type { ToolContext } from "@nouride/shared";

/** So much of the files one command runs is read at its gate, since everything else waits for that. */
const MOST_READ = 64 * 1024 * 1024;
/** And so much of the longer ones ahead of it, in pieces (`readAhead`): more than any program somebody makes. */
const MOST_READ_AHEAD = 1024 * 1024 * 1024;
/** No system opens a longer path. A `cd` is followed no further, so a line that only goes down is read in no time. */
const LONGEST_PATH = 4_096;

/** The files a command runs, in its order: null for one that is not named, or not inside a root. */
interface FilesRun {
  files: readonly (string | null)[];
  /** Whether the strict reader took it, so that no other can be in it. */
  all: boolean;
  /** It names more of them than are looked at. */
  tooMany: boolean;
}

/** What the long ones among a command's files hold, by their path. */
export type ReadAhead = ReadonlyMap<string, string>;

/**
 * The files that are too long for the gate, read before it. By their contents and nothing less: the size and the times the
 * system keeps stay as they are while a program that holds the file mapped writes into it, and a yes to always run it
 * stood for whatever was written there next.
 */
export async function readAhead(argv: readonly string[], cwd: string, roots: readonly string[], signal?: AbortSignal): Promise<ReadAhead> {
  const read = new Map<string, string>();
  const short = shortOnes();
  let left = MOST_READ_AHEAD;
  for (const path of new Set(filesRun(argv, cwd, roots).files)) {
    if (path === null || short(path)) continue;
    const size = statFile(path)?.size ?? 0;
    if (size > left) continue;
    left -= size;
    const sha = await sha256InPieces(path, MOST_READ_AHEAD, signal);
    if (sha) read.set(path, sha);
  }
  return read;
}

/** What the long programs of each call hold, from its `beforeGate` to its gate: by the call's own arguments, which both are given. */
export class LongPrograms {
  private readonly read = new WeakMap<Record<string, unknown>, ReadAhead>();

  /** Reads them, where the call is a command and may run where it asks to: the gate says why it is not. */
  async look(args: Record<string, unknown>, command: { argv: string[] } | { error: string }, cwd: { path: string } | { error: string }, ctx: Pick<ToolContext, "workspaceRoots" | "signal">): Promise<void> {
    if ("argv" in command && "path" in cwd) this.read.set(args, await readAhead(command.argv, cwd.path, ctx.workspaceRoots, ctx.signal));
  }

  of(args: Record<string, unknown>): ReadAhead | undefined {
    return this.read.get(args);
  }
}

/** Says of each file, in the order they are run, whether it is short enough to be read at the gate with those before it. */
function shortOnes(): (path: string) => boolean {
  let left = MOST_READ;
  return (path) => {
    const size = statFile(path)?.size ?? 0;
    if (size > left) return false;
    left -= size;
    return true;
  };
}

/**
 * The grant key, the digest that went into it, whether every file the command runs is in it, and whether one is `tooLong`.
 *
 * A file that cannot be read, or lies outside the roots, leaves nothing to bind: `pinned` is then false, and a command
 * handed a secret asks every time (`secretGate`). So does a script the strict reader gives up on: it is read loosely
 * here (`looseSegments`) and as a shell would (`namedInLine`), for the files it can name, and what those miss still
 * runs. A command handed no secret
 * keeps the digest of what could be read: an interpreter's guessed operand that is no file, `python3 -m pytest`,
 * must not take the grant away. A program run by a path elsewhere is an installed one, named by that path in the argv
 * the key holds. A `cd` moves where the segments after it look; one to somewhere unknown, `cd ~`, leaves their
 * relative paths unbound.
 *
 * The digest of one file is that file's sha256, as a grant has recorded since script grants began, so a
 * `bash deploy.sh` grant made before still matches; of several, the sha256 of their list. A long one's is in `ahead`. One
 * that nobody read is another each time it is asked about, so no yes lasts for it, one given before it was so long neither.
 */
export function grantBinding(
  argv: readonly string[],
  cwd: string,
  roots: readonly string[],
  agentId: string,
  secrets: readonly string[] = [],
  ahead: ReadAhead = new Map(),
): { key: string; digest: { fileSha256?: string }; pinned: boolean; tooLong: boolean } {
  const { files, all, tooMany } = filesRun(argv, cwd, roots);
  /** What each file holds, looked at once however often the command runs it. */
  const known = new Map<string, string | null>();
  const short = shortOnes();
  let tooLong = tooMany;
  const unread = () => sha256Text(randomHex(16));
  const digestOf = (path: string): string | null => {
    if (short(path)) return sha256File(path, MOST_READ);
    const read = ahead.get(path);
    tooLong ||= read === undefined;
    return read ?? unread();
  };
  for (const path of files) if (path !== null && !known.has(path)) known.set(path, digestOf(path));
  const shas = files.map((path) => (path === null ? null : known.get(path)!));
  const held = [...shas.filter((sha) => sha !== null), ...(tooMany ? [unread()] : [])];
  const digest = held.length === 0 ? {} : { fileSha256: held.length === 1 ? held[0]! : sha256Text(held.join("\n")) };
  return { key: execGrantKey({ agentId, cwd, argv, ...digest, secrets }), digest, pinned: all && !tooLong && held.length === shas.length, tooLong };
}

function filesRun(argv: readonly string[], cwd: string, roots: readonly string[]): FilesRun {
  /** Where the segment being read runs: `cwd`, until a `cd` moves it — null once one goes somewhere unknown. */
  let dir: string | null = cwd;
  /** The path inside one of the roots, or null — read only there: a gate must not open a device or a stranger's file. */
  const inside = (path: string): string | null => {
    const absolute = path.startsWith("/") ? path : dir === null ? null : join(dir, path);
    if (absolute === null) return null;
    for (const root of [cwd, ...roots]) {
      try {
        return resolveWithin(root, absolute);
      } catch {
        // Not under this one.
      }
    }
    return null;
  };
  const files: (string | null)[] = [];
  const strict = commandSegments(argv);
  let all = strict !== null;
  for (const segment of strict ?? looseSegments(argv)) {
    if (segment[0] === "cd") {
      dir = movedTo(dir, segment);
      continue;
    }
    const { run, all: said } = innermost(segment);
    all &&= said && shellScript(run) === null;
    const operands = scriptOperands(run);
    if (operands.length > 0) files.push(operands.map(inside).find(isFile) ?? null);
    const program = run[0] ?? "";
    // A relative path after a `cd` to somewhere unknown is a file nobody can say, not an installed program.
    if (program.includes("/") && (inside(program) || (dir === null && !program.startsWith("/")))) files.push(inside(program));
  }
  const line = all ? null : shellScript(innermost(argv).run);
  const more = line === null ? [] : filesOfLine(line, cwd);
  for (const path of more ?? []) {
    const found = inside(path);
    if (found !== null && !files.includes(found)) files.push(found);
  }
  return { files, all, tooMany: more === null };
}

const isFile = (path: string | null): path is string => path !== null && statFile(path)?.isDirectory === false;

/** The files of a line that its segments do not show (`namedInLine`), in each folder it goes to: from where it starts, and from the one before. Null for more than is looked at. */
function filesOfLine(line: string, cwd: string): string[] | null {
  const named = namedInLine(line);
  if (!named) return null;
  const folders = [cwd];
  for (const to of named.folders) for (const from of new Set([cwd, folders.at(-1)!])) folders.push(at(from, to));
  const found = named.files.map((words) => words.map((word) => [...new Set(folders.map((folder) => at(folder, word)))].filter(isFile)).find((there) => there.length > 0) ?? []);
  return [...new Set(found.flat())];
}

const at = (folder: string, path: string): string => (path.startsWith("/") ? path : join(folder, path));

/** Where a `cd` leaves the segments after it: the directory it names, or null for one this cannot know — `cd`, `cd -`, `cd ~`, `cd $X` — or nobody can go to. */
function movedTo(dir: string | null, segment: readonly string[]): string | null {
  const to = segment[1];
  if (segment.length !== 2 || !to || /^[-~$]/.test(to)) return null;
  const at = to.startsWith("/") ? to : dir === null ? null : join(dir, to);
  return at !== null && at.length <= LONGEST_PATH ? at : null;
}
