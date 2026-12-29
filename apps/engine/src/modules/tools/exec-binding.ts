/**
 * What an exec grant is bound to: the command's argv in its directory, the secrets it is handed, and the digest
 * of every file it names to be run: a script an interpreter is given, and a program run by a path inside the agent's
 * roots, each behind another program (`timeout 60 bash x.sh`) and in a line in a line too (`files-run.ts`). Change any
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

import { basename, dirname, fileStamp, isClosed, join, namesIn, privacyAsks, randomHex, readsAsStream, resolveWithin, sha256File, sha256InPieces, sha256Text, statFile } from "@nouride/runtime";
import { commandSegments, completesTo, execGrantKey, filesTold, holdsLine, innermost, looseSegments, MOST_FILES, namedInLine, readsInput, shellScript } from "@nouride/policy";
import type { ToolContext } from "@nouride/shared";
import { credentialFilesNamed, homeOf, pathFrom, withHome } from "./credential-files.ts";
import { LONGEST_PATH, noAnswer, unanswered, type LookUp } from "./drives.ts";

/** So much of the files one command runs is read at its gate, since everything else waits for that. */
const MOST_READ = 64 * 1024 * 1024;
/** And so much of the longer ones ahead of it, in pieces (`readAhead`): more than any program somebody makes. */
const MOST_READ_AHEAD = 1024 * 1024 * 1024;

/** Where the files of a command are looked for: in these folders alone, with `home` for its `~`. */
export interface LookedIn {
  roots: readonly string[];
  home?: string | undefined;
}

/** The files a command runs, in its order: null for one that is not named, or that is not there. */
interface FilesRun {
  files: readonly (string | null)[];
  /** Whether the strict reader took it, so that no other can be in it, and each lies inside a root. */
  all: boolean;
  /** Nobody can say all of them: it names more than are looked at, or one that is closed to the daemon. */
  tooMany: boolean;
  /** A script is read from a stream or a file that is none, whose contents are another each time: nothing can be bound to it. */
  stream: boolean;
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
export async function readAhead(argv: readonly string[], cwd: string, within: LookedIn, signal?: AbortSignal): Promise<FilesSeen> {
  const read = new Map<string, Seen>();
  const short = shortOnes();
  let left = MOST_READ_AHEAD;
  for (const path of new Set(filesRun(argv, cwd, within).files)) {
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
  private readonly atGate = new WeakMap<Record<string, unknown>, { binding: GrantBinding; named: () => readonly (string | null)[] }>();

  constructor(private readonly lookUp?: LookUp) {}

  /**
   * Asks for what is looked at of a command, where it may be on a drive that is away (`drives.ts`): where it runs, the
   * files it runs and the credential files it names. Before its gate, and again before its run, which may be an hour
   * later. Why the command is refused, or null.
   */
  async ask(args: Record<string, unknown>, argv: readonly string[], ctx: Pick<ToolContext, "workspaceDir" | "privateDir" | "ownCliTool">): Promise<string | null> {
    const cwd = typeof args.cwd === "string" ? at(ctx.workspaceDir, args.cwd) : ctx.workspaceDir;
    const needed = [cwd, ...pathsAsked(argv, cwd, homeOf(ctx)), ...credentialFilesNamed(argv, cwd, ctx)];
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
  async look(args: Record<string, unknown>, command: { argv: string[] } | { error: string }, cwd: { path: string } | { error: string }, ctx: Pick<ToolContext, "workspaceRoots" | "signal" | "privateDir" | "ownCliTool">): Promise<void> {
    if ("argv" in command && "path" in cwd) this.ahead.set(args, await readAhead(command.argv, cwd.path, { roots: ctx.workspaceRoots, home: homeOf(ctx) }, ctx.signal));
  }

  /** The gate's: what a yes to this call is bound to. */
  bind(args: Record<string, unknown>, argv: readonly string[], cwd: string, ctx: Pick<ToolContext, "workspaceRoots" | "agentId" | "privateDir" | "ownCliTool">, secrets: readonly string[]): GrantBinding {
    const within = { roots: ctx.workspaceRoots, home: homeOf(ctx) };
    const binding = grantBinding(argv, cwd, within, ctx.agentId, secrets, this.ahead.get(args));
    this.atGate.set(args, { binding, named: () => filesRun(argv, cwd, within).files });
    return binding;
  }

  /** What they were then, for an answer that comes when the call waits no longer (`Tool.runs`). */
  were(args: Record<string, unknown>): string | null {
    return this.atGate.get(args)?.binding.were ?? null;
  }

  /**
   * Why it does not run after all: it would run another file by now, since a link leads elsewhere or one is there that was
   * not, or a file of it holds something else. Each is read again, but for a long one of which the system says that nobody
   * wrote to it. Past `MOST_FILES` nobody looks.
   */
  async changed(args: Record<string, unknown>, signal?: AbortSignal): Promise<string | null> {
    const gate = this.atGate.get(args);
    if (!gate) return null;
    const { named: then, files } = gate.binding;
    const now = gate.named();
    const other = Array.from({ length: Math.max(now.length, then.length) }, (_, i) => i).find((i) => now[i] !== then[i]);
    if (other !== undefined) return changedSince(now[other] ?? then[other] ?? "what it runs");
    const short = shortOnes();
    for (const [path, { stamp, sha, unread }] of files) {
      if (((unread || !short(path)) && fileStamp(path) === stamp) || (await sha256InPieces(path, MOST_READ_AHEAD, signal)) === sha) continue;
      return changedSince(path);
    }
    return null;
  }
}

const changedSince = (what: string): string => `Not run: ${what} changed after this command was looked at, so the answer was for something else. Make the same call again, and it is looked at as it is now.`;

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
 * The grant key, the digest that went into it, whether every file the command runs is in it, and whether one is `tooLong`,
 * or closed to the daemon, or a script is read from a `stream` (a pipe, a device, `/proc/self/fd/0`, `bash -s`): no yes to it
 * lasts, and the key is another each time.
 */
export interface GrantBinding {
  key: string;
  digest: { fileSha256?: string };
  pinned: boolean;
  tooLong: boolean;
  stream: boolean;
  /** The files it names, what each was, and all of them together (`together`). */
  named: readonly (string | null)[];
  files: FilesSeen;
  were: string | null;
}

/**
 * A command's files as they were, in one text: what each held, or for one that nobody read what the system said of it, so
 * that a yes to a program of several gigabytes is found again too. Null for none, and another each time where nobody can
 * say all of them.
 */
function together(files: FilesSeen, tooMany: boolean): string | null {
  if (files.size === 0 && !tooMany) return null;
  return sha256Text([...[...files.values()].map(({ sha, stamp, unread }) => (unread ? stamp : sha)), ...(tooMany ? [randomHex(16)] : [])].join("\n"));
}

/**
 * The same of a line that a coding CLI runs, which asks about it and is asked about here (`external-agents/permission.ts`).
 * Read in pieces, and a file macOS would ask the person about is not read.
 */
export async function filesOfCliLine(line: string, cwd: string, within: LookedIn): Promise<string | null> {
  const { files, tooMany } = filesRun(["bash", "-lc", line], cwd, within);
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
 * the key holds. A `cd` moves where the segments after it look; one to somewhere that only the line knows as it runs,
 * `cd "$X"`, leaves their relative paths unbound.
 *
 * The digest of one file is that file's sha256, as a grant has recorded since script grants began, so a
 * `bash deploy.sh` grant made before still matches; of several, the sha256 of their list. A long one's is in `ahead`. One
 * that nobody read, or that was written to since, is another each time it is asked about, so no yes lasts for it, one
 * given before it was so long neither. So is one that its agent closed to everybody else (`chmod 700 x.sh`).
 * A script read from a `stream` (`bash -s`, `bash /dev/stdin`, a path under `/proc`, `/dev` or `/sys` by any link, a pipe, a
 * socket, a device, `bash <(…)`) has no file to hold it: the key is another each time, and no yes to it lasts.
 */
export function grantBinding(
  argv: readonly string[],
  cwd: string,
  within: LookedIn,
  agentId: string,
  secrets: readonly string[] = [],
  ahead: FilesSeen = new Map(),
): GrantBinding {
  const { files, all, tooMany, stream } = filesRun(argv, cwd, within);
  /** What each file holds, looked at once however often the command runs it. */
  const known = new Map<string, Seen>();
  const short = shortOnes();
  let tooLong = tooMany;
  const unread = () => sha256Text(randomHex(16));
  const seen = (path: string): Seen => {
    const stamp = fileStamp(path);
    // What the system makes up is not read: it would be what a script is fed, or nothing, and is another each time.
    if (readsAsStream(path)) {
      tooLong = true;
      return { stamp, sha: unread(), unread: true };
    }
    const read = short(path) ? { stamp, sha: sha256File(path, MOST_READ) } : ahead.get(path);
    if (read?.stamp === stamp && (read.sha !== null || !(DISK.isFile(path) || DISK.isClosed(path)))) return read;
    tooLong = true;
    return { stamp, sha: unread(), unread: true };
  };
  for (const path of files) if (path !== null && !known.has(path)) known.set(path, seen(path));
  const shas = files.map((path) => (path === null ? null : known.get(path)!.sha));
  const held = [...shas.filter((sha) => sha !== null), ...(tooMany || stream ? [unread()] : [])];
  const digest = held.length === 0 ? {} : { fileSha256: held.length === 1 ? held[0]! : sha256Text(held.join("\n")) };
  return { key: execGrantKey({ agentId, cwd, argv, ...digest, secrets }), digest, pinned: all && !tooLong && !stream && held.length === shas.length, tooLong, stream, named: files, files: known, were: together(known, tooMany) };
}

/** How a command's files are asked for. */
interface Disk {
  within(root: string, path: string): string;
  isFile(path: string): boolean;
  isClosed(path: string): boolean;
  /** One whose contents are another each time it is read, or that is no plain file. */
  streams(path: string): boolean;
  names(folder: string): readonly string[];
}

const DISK: Disk = { within: resolveWithin, isFile: (path) => statFile(path)?.isDirectory === false, isClosed, streams: readsAsStream, names: (folder) => namesIn(folder) ?? [] };

/** A program elsewhere is an installed one, but for one in the home folder or where anybody may put it, and a script by its name. */
const NOT_INSTALLED = /^\/(?:private\/)?(?:tmp|var\/tmp|dev\/shm)\/|\.(?:[abckz]?sh|py|rb|pl|php|[cm]?[jt]s|lua|tcl|exp|r|ps1|awk)$/i;

/** Every path `filesRun` asks the disk for, with nothing asked. */
function pathsAsked(argv: readonly string[], cwd: string, home: string | undefined): Set<string> {
  const asked = new Set<string>();
  filesRun(argv, cwd, { roots: [], home }, { within: (_, path) => (asked.add(path), path), isFile: (path) => (asked.add(path), false), isClosed: (path) => (asked.add(path), false), streams: () => false, names: (folder) => (asked.add(folder), []) });
  return asked;
}

function filesRun(argv: readonly string[], cwd: string, { roots, home }: LookedIn, disk: Disk = DISK): FilesRun {
  /** Where the segment being read runs: `cwd`, until a `cd` moves it — null once one goes somewhere unknown. */
  let dir: string | null = cwd;
  /** Where each path was found, asked of the disk once however often the line has it. */
  const known = new Map<string, string | null>();
  const asked = new Map<string, boolean>();
  const streams = (path: string): boolean => asked.get(path) ?? (asked.set(path, disk.streams(path)), asked.get(path)!);
  let tooMany = false;
  let stream = false;
  const absoluteOf = (word: string): string | null => {
    const path = withHome(word, home);
    return path.startsWith("/") ? path : dir === null ? null : join(dir, path);
  };
  /** The path inside one of the roots, or null. */
  const inside = (word: string): string | null => {
    const absolute = absoluteOf(word);
    if (absolute === null) return null;
    if (!known.has(absolute)) {
      if (known.size === MOST_FILES) {
        tooMany = true;
        return null;
      }
      known.set(absolute, insideOf([cwd, ...roots], absolute, disk));
    }
    return known.get(absolute)!;
  };
  const atHome = (path: string) => home !== undefined && home !== "/" && path.startsWith(`${home}/`);
  /** A script outside them, which runs all the same: a plain file, and none macOS would ask the person about. */
  const elsewhere = (word: string, program: boolean): string | null => {
    const absolute = absoluteOf(word);
    if (absolute === null || inside(word) !== null || privacyAsks(absolute) || !disk.isFile(absolute)) return null;
    beyond ||= !(program && atHome(absolute));
    return absolute;
  };
  const installed = (path: string) => !NOT_INSTALLED.test(path) && !atHome(path);
  const found = (word: string, program: boolean) => inside(word) ?? (program && installed(absoluteOf(word) ?? "") ? null : elsewhere(word, program));
  /** One that may be there for all anybody can see: a yes to it would last whatever it holds next. */
  const closed = (words: readonly string[]) => {
    tooMany ||= words.some((word) => disk.isClosed(absoluteOf(word) ?? cwd));
  };
  const files: (string | null)[] = [];
  // The words of the command itself: a script read from its input, which no file holds.
  stream ||= readsInput(innermost(argv).run);
  const strict = commandSegments(argv);
  let all = strict !== null;
  let beyond = false;
  for (const segment of strict ?? looseSegments(argv)) {
    if (segment[0] === "cd") {
      dir = movedTo(dir, segment, home);
      continue;
    }
    const { run, all: said } = innermost(segment);
    // What it is fed is looked for in the whole line.
    all &&= said && !holdsLine(segment, run) && !readsInput(run);
    for (const { words, sure, program } of filesTold(run)) {
      const at = words.findIndex((word) => { const path = found(word, program); return path !== null && disk.isFile(path); });
      const hit = at === -1 ? null : found(words[at]!, program);
      // Of what it reads as it runs, nothing is kept to be found again: not even by a path where nothing is yet. What
      // stands behind the file it runs is its own arguments (`bash x.sh /dev/null`).
      const read = [...words.slice(0, at === -1 ? words.length : at + 1).map((word) => absoluteOf(word)), hit].some((path) => path !== null && streams(path));
      stream ||= read;
      const path = hit;
      if (path === null && !read) closed(words);
      if (sure || (path !== null && !files.includes(path))) files.push(path);
    }
    const program = run[0] ?? "";
    if (!program.includes("/")) continue;
    // A relative path after a `cd` to somewhere unknown is a file nobody can say, not an installed program.
    const own = found(program, true);
    stream ||= [absoluteOf(program), own].some((path) => path !== null && streams(path));
    if (own === null) closed([program]);
    if (own !== null || absoluteOf(program) === null) files.push(own);
  }
  const line = all ? null : shellScript(innermost(argv).run);
  const more = line === null ? [] : filesOfLine(line, cwd, home, disk, { missing: closed, streamed: () => (stream = true) });
  for (const { path, program } of more ?? []) {
    const there = found(path, program);
    if (there !== null && !files.includes(there)) files.push(there);
  }
  return { files, all: all && !beyond, tooMany: tooMany || more === null, stream };
}

/** The path where it lies inside the first of these that holds it, or null. */
function insideOf(roots: readonly string[], path: string, disk: Disk): string | null {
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
function filesOfLine(line: string, cwd: string, home: string | undefined, disk: Disk, { missing, streamed }: { missing: (paths: readonly string[]) => void; streamed: () => void }): { path: string; program: boolean }[] | null {
  const named = namedInLine(line);
  if (!named) return null;
  const folders = [cwd];
  for (const to of named.folders) for (const from of new Set([cwd, folders.at(-1)!])) folders.push(pathFrom(from, to, home));
  // A script read from the input is a file only where one is handed to it, and from a substitution or a program never.
  if (named.inputs.some((words) => !words.some((word) => folders.some((folder) => disk.isFile(pathFrom(folder, word, home)))))) streamed();
  return named.files.flatMap(({ words, as }) => {
    const named = words.map((word) => folders.map((folder) => pathFrom(folder, word, home)));
    // In a text a `*` is anything's: `sed 's/. *//'`.
    const there = named.map((paths) => [...new Set(as === "script" ? paths.flatMap((path) => takenIn(path, disk)) : paths)].filter((path) => disk.isFile(path)));
    const files = there.find((paths) => paths.length > 0);
    if (!files) missing(named.flat());
    // A word of a line may be where it is written to (`2>/dev/null`): only the files a shell runs are looked at here.
    if (files?.some((path) => disk.streams(path) && !(as === "word" && WRITTEN_TO.test(path)))) {
      streamed();
      return [];
    }
    return (files ?? []).map((path) => ({ path, program: as === "program" }));
  });
}

/** Where a line writes to, or reads nothing from. */
const WRITTEN_TO = /^\/dev\/(?:null|stdout|stderr|tty|fd\/[12])$/;

/** The paths a pattern stands for as it is completed, `./*.sh`, and any other path as it is. */
function takenIn(path: string, disk: Disk): string[] {
  const [folder, name] = [dirname(path), basename(path)];
  if (!/[*?[]/.test(name) || /[*?[]/.test(folder)) return [path];
  return [path, ...disk.names(folder).filter((one) => completesTo(name, one)).map((one) => join(folder, one))];
}

const at = (folder: string, path: string): string => (path.startsWith("/") ? path : join(folder, path));

/** Where a `cd` leaves the segments after it: the directory it names, home for none, or null for one this cannot know — `cd -`, `cd $X` — or nobody can go to. */
function movedTo(dir: string | null, segment: readonly string[], home: string | undefined): string | null {
  const to = withHome(segment[1] ?? "~", home);
  if (segment.length > 2 || /^[-+~$]/.test(to)) return null;
  const at = to.startsWith("/") ? to : dir === null ? null : join(dir, to);
  return at !== null && at.length <= LONGEST_PATH ? at : null;
}
