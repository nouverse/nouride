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

import { fileStamp, join, privacyAsks, randomHex, resolveWithin, sha256File, sha256InPieces, sha256Text, statFile } from "@nouride/runtime";
import { commandSegments, execGrantKey, innermost, looseSegments, MOST_FILES, namedInLine, scriptOperands, shellScript } from "@nouride/policy";
import type { ToolContext } from "@nouride/shared";
import { credentialFilesNamed } from "./credential-files.ts";
import { LONGEST_PATH, noAnswer, unanswered, type LookUp } from "./drives.ts";

/** So much of the files one command runs is read at its gate, since everything else waits for that. */
const MOST_READ = 64 * 1024 * 1024;
/** And so much of the longer ones ahead of it, in pieces (`readAhead`): more than any program somebody makes. */
const MOST_READ_AHEAD = 1024 * 1024 * 1024;

/** The files a command runs, in its order: null for one that is not named, or not inside a root. */
interface FilesRun {
  files: readonly (string | null)[];
  /** Whether the strict reader took it, so that no other can be in it. */
  all: boolean;
  /** It names more of them than are looked at. */
  tooMany: boolean;
}

/** What a file was when it was looked at: what the system said of it first (`fileStamp`), and the sha256 of what it held, or null where it could not be read. */
interface Seen {
  stamp: string | null;
  sha: string | null;
  /** Nobody read it, and its sha is made up: another each time. */
  unread?: true;
}

/** A command's files as they were, by their path. */
export type FilesSeen = ReadonlyMap<string, Seen>;

/**
 * The files that are too long for the gate, read before it. By their contents and nothing less: the size and the times the
 * system keeps stay as they are while a program that holds the file mapped writes into it, and a yes to always run it
 * stood for whatever was written there next.
 */
export async function readAhead(argv: readonly string[], cwd: string, roots: readonly string[], signal?: AbortSignal): Promise<FilesSeen> {
  const read = new Map<string, Seen>();
  const short = shortOnes();
  let left = MOST_READ_AHEAD;
  for (const path of new Set(filesRun(argv, cwd, roots).files)) {
    if (path === null || short(path)) continue;
    const size = statFile(path)?.size ?? 0;
    if (size > left) continue;
    left -= size;
    // Before it is read: written to meanwhile, it is not what was read (`grantBinding`).
    const stamp = fileStamp(path);
    const sha = await sha256InPieces(path, MOST_READ_AHEAD, signal);
    if (sha) read.set(path, { stamp, sha });
  }
  return read;
}

/**
 * What the files of each call held, from its `beforeGate` to its run: by the call's own arguments, which all three are
 * given. A yes is for what they held at the gate, and a person may take an hour over it.
 */
export class FilesOfCalls {
  private readonly away = new WeakMap<Record<string, unknown>, string>();
  private readonly ahead = new WeakMap<Record<string, unknown>, FilesSeen>();
  private readonly atGate = new WeakMap<Record<string, unknown>, GrantBinding>();

  constructor(private readonly lookUp?: LookUp) {}

  /**
   * Asks for what is looked at of a command, where it may be on a drive that is away (`drives.ts`): where it runs, the
   * files it runs and the credential files it names. Before its gate, and again before its run, which may be an hour
   * later. Why the command is refused, or null.
   */
  async ask(args: Record<string, unknown>, argv: readonly string[], ctx: Pick<ToolContext, "workspaceDir" | "privateDir" | "ownCliTool">): Promise<string | null> {
    const cwd = typeof args.cwd === "string" ? at(ctx.workspaceDir, args.cwd) : ctx.workspaceDir;
    const needed = [cwd, ...pathsAsked(argv, cwd), ...credentialFilesNamed(argv, cwd, ctx)];
    const [first] = await unanswered(needed, ctx.workspaceDir, this.lookUp);
    if (first === undefined) return null;
    this.away.set(args, noAnswer(first));
    return noAnswer(first);
  }

  /** What `ask` said of the call. */
  refused(args: Record<string, unknown>): string | null {
    return this.away.get(args) ?? null;
  }

  /** Reads the long ones, where the call is a command and may run where it asks to: the gate says why it is not. */
  async look(args: Record<string, unknown>, command: { argv: string[] } | { error: string }, cwd: { path: string } | { error: string }, ctx: Pick<ToolContext, "workspaceRoots" | "signal">): Promise<void> {
    if ("argv" in command && "path" in cwd) this.ahead.set(args, await readAhead(command.argv, cwd.path, ctx.workspaceRoots, ctx.signal));
  }

  /** The gate's: what a yes to this call is bound to. */
  bind(args: Record<string, unknown>, argv: readonly string[], cwd: string, ctx: Pick<ToolContext, "workspaceRoots" | "agentId">, secrets: readonly string[]): GrantBinding {
    const binding = grantBinding(argv, cwd, ctx.workspaceRoots, ctx.agentId, secrets, this.ahead.get(args));
    this.atGate.set(args, binding);
    return binding;
  }

  /** What they were then, for an answer that comes when the call waits no longer (`Tool.runs`). */
  were(args: Record<string, unknown>): string | null {
    return this.atGate.get(args)?.were ?? null;
  }

  /** Why it does not run after all: a file of it holds something else by now. Each is read again, but for a long one of which the system says that nobody wrote to it. */
  async changed(args: Record<string, unknown>, signal?: AbortSignal): Promise<string | null> {
    const short = shortOnes();
    for (const [path, { stamp, sha }] of this.atGate.get(args)?.files ?? []) {
      if ((!short(path) && fileStamp(path) === stamp) || (await sha256InPieces(path, MOST_READ_AHEAD, signal)) === sha) continue;
      return `Not run: ${path} changed after this command was looked at, so the answer was for something else. Make the same call again, and it is looked at as it is now.`;
    }
    return null;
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

/** The grant key, the digest that went into it, whether every file the command runs is in it, and whether one is `tooLong`. */
export interface GrantBinding {
  key: string;
  digest: { fileSha256?: string };
  pinned: boolean;
  tooLong: boolean;
  /** What each file was, and all of them together (`together`). */
  files: FilesSeen;
  were: string | null;
}

/**
 * A command's files as they were, in one text: what each held, or for one that nobody read what the system said of it, so
 * that a yes to a program of several gigabytes is found again too. Null for none, and another each time where there were
 * more than were looked at.
 */
function together(files: FilesSeen, tooMany: boolean): string | null {
  if (files.size === 0 && !tooMany) return null;
  return sha256Text([...[...files.values()].map(({ sha, stamp, unread }) => (unread ? stamp : sha)), ...(tooMany ? [randomHex(16)] : [])].join("\n"));
}

/**
 * The same of a line that a coding CLI runs, which asks about it and is asked about here (`external-agents/permission.ts`).
 * Read in pieces, and a file macOS would ask the person about is not read.
 */
export async function filesOfCliLine(line: string, cwd: string, roots: readonly string[]): Promise<string | null> {
  const { files, tooMany } = filesRun(["bash", "-lc", line], cwd, roots);
  const seen = new Map<string, Seen>();
  for (const path of files) {
    if (path === null || seen.has(path)) continue;
    const stamp = fileStamp(path);
    const sha = privacyAsks(path) ? null : await sha256InPieces(path, MOST_READ);
    seen.set(path, sha === null ? { stamp, sha, unread: true } : { stamp, sha });
  }
  return together(seen, tooMany);
}

/**
 * What a yes to a command is bound to.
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
 * that nobody read, or that was written to since, is another each time it is asked about, so no yes lasts for it, one
 * given before it was so long neither.
 */
export function grantBinding(
  argv: readonly string[],
  cwd: string,
  roots: readonly string[],
  agentId: string,
  secrets: readonly string[] = [],
  ahead: FilesSeen = new Map(),
): GrantBinding {
  const { files, all, tooMany } = filesRun(argv, cwd, roots);
  /** What each file holds, looked at once however often the command runs it. */
  const known = new Map<string, Seen>();
  const short = shortOnes();
  let tooLong = tooMany;
  const unread = () => sha256Text(randomHex(16));
  const seen = (path: string): Seen => {
    const stamp = fileStamp(path);
    if (short(path)) return { stamp, sha: sha256File(path, MOST_READ) };
    const read = ahead.get(path);
    if (read?.stamp === stamp) return read;
    tooLong = true;
    return { stamp, sha: unread(), unread: true };
  };
  for (const path of files) if (path !== null && !known.has(path)) known.set(path, seen(path));
  const shas = files.map((path) => (path === null ? null : known.get(path)!.sha));
  const held = [...shas.filter((sha) => sha !== null), ...(tooMany ? [unread()] : [])];
  const digest = held.length === 0 ? {} : { fileSha256: held.length === 1 ? held[0]! : sha256Text(held.join("\n")) };
  return { key: execGrantKey({ agentId, cwd, argv, ...digest, secrets }), digest, pinned: all && !tooLong && held.length === shas.length, tooLong, files: known, were: together(known, tooMany) };
}

/** How a command's files are asked for. */
interface Disk {
  within(root: string, path: string): string;
  isFile(path: string): boolean;
}

const DISK: Disk = { within: resolveWithin, isFile: (path) => statFile(path)?.isDirectory === false };

/** Every path `filesRun` asks the disk for, with nothing asked. */
function pathsAsked(argv: readonly string[], cwd: string): Set<string> {
  const asked = new Set<string>();
  filesRun(argv, cwd, [], { within: (_, path) => (asked.add(path), path), isFile: (path) => (asked.add(path), false) });
  return asked;
}

function filesRun(argv: readonly string[], cwd: string, roots: readonly string[], disk: Disk = DISK): FilesRun {
  /** Where the segment being read runs: `cwd`, until a `cd` moves it — null once one goes somewhere unknown. */
  let dir: string | null = cwd;
  /** Where each path was found, asked of the disk once however often the line has it. */
  const known = new Map<string, string | null>();
  let tooMany = false;
  /** The path inside one of the roots, or null — read only there: a gate must not open a device or a stranger's file. */
  const inside = (path: string): string | null => {
    const absolute = path.startsWith("/") ? path : dir === null ? null : join(dir, path);
    if (absolute === null) return null;
    if (!known.has(absolute)) {
      if (known.size === MOST_FILES) {
        tooMany = true;
        return null;
      }
      known.set(absolute, within([cwd, ...roots], absolute, disk));
    }
    return known.get(absolute)!;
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
    if (operands.length > 0) files.push(operands.map(inside).find((path) => path !== null && disk.isFile(path)) ?? null);
    const program = run[0] ?? "";
    // A relative path after a `cd` to somewhere unknown is a file nobody can say, not an installed program.
    if (program.includes("/") && (inside(program) || (dir === null && !program.startsWith("/")))) files.push(inside(program));
  }
  const line = all ? null : shellScript(innermost(argv).run);
  const more = line === null ? [] : filesOfLine(line, cwd, disk);
  for (const path of more ?? []) {
    const found = inside(path);
    if (found !== null && !files.includes(found)) files.push(found);
  }
  return { files, all, tooMany: tooMany || more === null };
}

/** The path where it lies inside the first of these that holds it, or null. */
function within(roots: readonly string[], path: string, disk: Disk): string | null {
  for (const root of roots) {
    try {
      return disk.within(root, path);
    } catch {
      // Not under this one.
    }
  }
  return null;
}

/** The files of a line that its segments do not show (`namedInLine`), in each folder it goes to: from where it starts, and from the one before. Null for more than is looked at. */
function filesOfLine(line: string, cwd: string, disk: Disk): string[] | null {
  const named = namedInLine(line);
  if (!named) return null;
  const folders = [cwd];
  for (const to of named.folders) for (const from of new Set([cwd, folders.at(-1)!])) folders.push(at(from, to));
  const found = named.files.map((words) => words.map((word) => [...new Set(folders.map((folder) => at(folder, word)))].filter((path) => disk.isFile(path))).find((there) => there.length > 0) ?? []);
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
