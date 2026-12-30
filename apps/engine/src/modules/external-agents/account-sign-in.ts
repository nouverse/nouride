/**
 * A coding-CLI account signed in once, where it is added on the Models page, for a CLI whose sign-in is files in its
 * folder rather than a token it hands out (every built-in but Claude Code's): an agent is then put on the account, as
 * one is on a Claude Code account, and signs in nowhere itself. Before, each agent on such an account signed in on its
 * own Brain tab, and an account added on the page was a name with no sign-in.
 *
 * The CLI signs in as the daemon's user, in a HOME of the account's own under the data folder, which no agent reads:
 * what it wrote there is the account's sign-in, whatever the CLI names its files (Antigravity's are known only once one
 * has signed in). As an agent's CLI starts on the account they are written into the agent's folder, as the agent, over
 * what was there; after each of its turns, a file the CLI changed there (a token it refreshed) is copied back, so the
 * account holds the newest and the next CLI to start on it takes that.
 *
 * Changed since it was given, not different from what the account holds now: two agents' CLIs run on one account at
 * once, and one that renewed nothing ended its turn after the other had. Its copy, the older one, was then different
 * from the account's and was written over it: the account lost the renewed sign-in to a token its maker had already
 * replaced, and the next CLI to start on it was signed out. What an agent was given is remembered, and only a file
 * its CLI changed from that goes back. A CLI left with the older one is started again on the account's at its next
 * turn (`index.ts`), and one refused as signed out meanwhile is too, and sent its message again (`runner.ts`).
 *
 * Nor does anything go back to an account signed in anew, or deleted, since the agent was given it: what its CLI renewed
 * is of the sign-in before.
 */

import { dirname, ensureDir, fileExistsSync, join, listDir, readBytesSync, removePath, renamePath, runCommand, sha256Text, statFile, writeBytesSync } from "@nouride/runtime";
import { NourideError } from "@nouride/shared";
import type { CliRow } from "@nouride/acp";

/** A file past this is not a sign-in (a log, a cache): left where the CLI wrote it, and copied nowhere. */
const LARGEST = 64 * 1024;
/** A copy is a few small files: one that takes longer is stuck. */
const RUN_MS = 20_000;

export interface SignInFile {
  /** Under the sign-in's folder, `/` between its parts. */
  path: string;
  /** Its bytes, base64. */
  data: string;
}

/** The folder a CLI keeps its sign-in in, under a HOME: its profile folder where it is pointed at one, else the HOME. */
export function signInRoot(row: CliRow, home: string): string {
  return row.profileEnv ? join(home, "profile") : home;
}

/** A folder or file of a CLI's own that is never a sign-in: what it keeps of its work, which is each agent's own. */
const NOT_A_SIGN_IN = /^(logs?|conversations?|sessions?|history|crashes|projects|brain|artifacts)$|\.(db|sqlite3?|log|jsonl|pb)$/i;

/**
 * The files of a sign-in under `root`, small ones: the row's own list where it has one (`signInFiles`), else every
 * file but what a CLI keeps of its work and a starting file the agent keeps its own of (`profileFiles`).
 */
export function signInFiles(row: CliRow, root: string): SignInFile[] {
  const own = new Set(Object.keys(row.profileFiles ?? {}));
  const out: SignInFile[] = [];
  const take = (path: string): void => {
    const at = join(root, ...path.split("/"));
    const file = statFile(at);
    if (file && !file.isDirectory && file.size <= LARGEST) out.push({ path, data: Buffer.from(readBytesSync(at)).toString("base64") });
  };
  if (row.signInFiles) {
    for (const path of row.signInFiles) take(path);
    return out;
  }
  const walk = (dir: string, prefix: string): void => {
    for (const entry of listDir(dir)) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      // A name the copy's lines could not carry (no CLI's sign-in has one), or what a CLI keeps of its work.
      if (/[\t\n\r\\]/.test(path) || NOT_A_SIGN_IN.test(entry.name)) continue;
      if (entry.isDirectory) walk(join(dir, entry.name), path);
      else if (entry.isFile && !own.has(path)) take(path);
    }
  };
  if (fileExistsSync(root)) walk(root, "");
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Written as the agent, in its folder (`$1`): each line a path and its bytes, each file whole or not at all. */
const WRITE = `set -e
mkdir -p "$1"
cd "$1"
while IFS='	' read -r path data; do
  [ -n "$path" ] || continue
  mkdir -p "$(dirname -- "$path")"
  printf '%s' "$data" | base64 -d > "$path.nouride-in"
  chmod 600 "$path.nouride-in"
  mv -f -- "$path.nouride-in" "$path"
done`;

/** Read as the agent, in its folder (`$1`): each path named after it that is a file, with its bytes. */
const READ = `cd "$1" || exit 0
shift
for path; do
  [ -f "$path" ] && printf '%s\\t%s\\n' "$path" "$(base64 < "$path" | tr -d '\\n')"
done
exit 0`;

export class AccountSignIns {
  /** What each agent's folder was last given of its account's sign-in, a hash a file: what its CLI changed is told from it. */
  private readonly gave = new Map<string, { files: Map<string, string>; signIn: number }>();
  /** Which sign-in of each account (`<cli>/<account>`) is the current one. In memory: no turn outlives the daemon. */
  private readonly signIns = new Map<string, number>();

  constructor(private readonly deps: { dir: () => string; run?: typeof runCommand }) {}

  private signIn(cli: string, account: string): number {
    return this.signIns.get(`${cli}/${account}`) ?? 0;
  }

  /** The account's own HOME, where its CLI signed in. */
  home(cli: string, account: string): string {
    return join(this.deps.dir(), cli, account);
  }

  files(row: CliRow, account: string): SignInFile[] {
    return signInFiles(row, signInRoot(row, this.home(row.id, account)));
  }

  /** Whether the account was signed in here: its HOME holds what the sign-in wrote. */
  signedIn(row: CliRow, account: string): boolean {
    return this.files(row, account).length > 0;
  }

  /** What tells one sign-in of the account from the next: a CLI started with an older one is started again. Empty: none. */
  stamp(row: CliRow, account: string): string {
    const files = this.files(row, account);
    return files.length > 0 ? sha256Text(files.map((file) => `${file.path}\t${file.data}`).join("\n")) : "";
  }

  /**
   * The account's sign-in written into the agent's folder (`target`), as the agent, before its CLI starts: the paths
   * written, none where the account was not signed in here (the agent's own sign-in, from its Brain tab, is used then).
   */
  async copyIn(row: CliRow, account: string, agentId: string, target: string): Promise<string[]> {
    const files = this.files(row, account);
    if (files.length === 0) return [];
    // Taken as the files are read: one signed in while they are being written is newer than what is given.
    const signIn = this.signIn(row.id, account);
    const out = await (this.deps.run ?? runCommand)(["sh", "-c", WRITE, "nouride-sign-in", target], {
      cwd: "/",
      env: { PATH: "/usr/bin:/bin" },
      timeoutMs: RUN_MS,
      maxOutputBytes: 4096,
      agent: agentId,
      stdin: files.map((file) => `${file.path}\t${file.data}\n`).join(""),
    });
    if (out.exitCode !== 0) {
      const why = out.stderr.trim() || (out.timedOut ? "it took too long" : `exit ${out.exitCode}`);
      throw new NourideError("external_agent", `${row.name}'s sign-in of the account ${account} could not be written into ${agentId}'s folder: ${why}`, `The account ${account}'s sign-in could not be given to this agent: ${why}`);
    }
    this.gave.set(agentId, { files: new Map(files.map((file) => [file.path, sha256Text(file.data)])), signIn });
    return files.map((file) => file.path);
  }

  /**
   * What the agent's CLI changed of the account's sign-in in its folder (a token it refreshed) since it was given it,
   * kept as the account's, each file whole: the paths changed. A file gone or emptied there is not taken back, nor one
   * the CLI left as it was given: the account keeps its own, which another agent's CLI may have renewed since.
   */
  async copyBack(row: CliRow, account: string, agentId: string, target: string, paths: readonly string[]): Promise<string[]> {
    if (paths.length === 0) return [];
    const out = await (this.deps.run ?? runCommand)(["sh", "-c", READ, "nouride-sign-in", target, ...paths], {
      cwd: "/",
      env: { PATH: "/usr/bin:/bin" },
      timeoutMs: RUN_MS,
      maxOutputBytes: paths.length * LARGEST * 2,
      agent: agentId,
    });
    if (out.exitCode !== 0) return [];
    const given = this.gave.get(agentId);
    // Asked after the read, so that a sign-in finished while it ran counts too.
    if (given && given.signIn !== this.signIn(row.id, account)) return [];
    const root = signInRoot(row, this.home(row.id, account));
    const kept = new Map(signInFiles(row, root).map((file) => [file.path, file.data]));
    const changed: string[] = [];
    for (const line of out.stdout.split("\n")) {
      const tab = line.indexOf("\t");
      const path = line.slice(0, tab);
      const data = line.slice(tab + 1);
      if (tab <= 0 || !data || !paths.includes(path) || kept.get(path) === data) continue;
      // As it was given: its CLI renewed nothing, and what the account holds now is another's newer one.
      if (given?.files.get(path) === sha256Text(data)) continue;
      const to = join(root, path);
      ensureDir(dirname(to), 0o700);
      writeBytesSync(`${to}.nouride-in`, Buffer.from(data, "base64"), 0o600);
      renamePath(`${to}.nouride-in`, to);
      // Only once it is the account's: remembered first, one that failed to be written was never taken again.
      given?.files.set(path, sha256Text(data));
      changed.push(path);
    }
    return changed;
  }

  /**
   * Whether the account holds a sign-in other than the one this agent's folder was last given: another agent's CLI
   * renewed it since. An agent given none (its own sign-in, from its Brain tab) has nothing of the account's to be
   * behind.
   */
  renewedSince(row: CliRow, account: string, agentId: string): boolean {
    const given = this.gave.get(agentId)?.files;
    return given !== undefined && this.files(row, account).some((file) => given.get(file.path) !== sha256Text(file.data));
  }

  /** A sign-in that ended well, in the HOME `signing`: the account's from here, over the one before. */
  replace(cli: string, account: string, signing: string): void {
    this.forget(cli, account);
    renamePath(signing, this.home(cli, account));
  }

  /** What agents were given before is no longer the account's sign-in. */
  private signedOut(cli: string, account: string): void {
    this.signIns.set(`${cli}/${account}`, this.signIn(cli, account) + 1);
  }

  /** The account's sign-in, gone with the account. */
  forget(cli: string, account: string): void {
    this.signedOut(cli, account);
    removePath(this.home(cli, account));
  }
}
