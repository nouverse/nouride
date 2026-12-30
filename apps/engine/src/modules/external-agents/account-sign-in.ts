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
 *
 * A sign-in the agent made itself (`nouride agents login`, or its Brain tab in an install from before the Models page
 * had accounts) is in that same folder, and no other copy of it is kept anywhere: written over as the agent moved to an
 * account, it was gone, and an agent said to be back on its own sign-in went on under the other account's. So it is set
 * aside before the first account is written, and put back where the agent goes on with its own.
 */

import { basename, dirname, ensureDir, fileExistsSync, join, listDir, readBytesSync, removePath, renamePath, runCommand, sha256Text, statFile, writeBytesSync } from "@nouride/runtime";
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

/**
 * Written as the agent, in its folder (`$1`): each line a path, whose the file there is, and its bytes, each file whole
 * or not at all. Before the first time one is written, the agent's own is set aside (`$2`), or an empty file is put
 * there for one it did not have.
 */
const WRITE = `set -e
mkdir -p "$1"
cd "$1"
while IFS='	' read -r path whose data; do
  [ -n "$path" ] || continue
  mkdir -p "$(dirname -- "$path")"
  printf '%s' "$data" | base64 -d > "$path.nouride-in"
  chmod 600 "$path.nouride-in"
  if [ ! -e "$2/$path" ] && [ ! -L "$2/$path" ]; then
    (umask 077; mkdir -p "$(dirname -- "$2/$path")")
    if [ "$whose" = own ] && [ -f "$path" ]; then mv -f -- "$path" "$2/$path"; else : > "$2/$path"; fi
  fi
  mv -f -- "$path.nouride-in" "$path"
done`;

/** The agent's own put back in its folder (`$1`) from where it was set aside (`$2`), and what it did not have taken away. */
const PUT_BACK = `[ -d "$2" ] || exit 0
set -e
mkdir -p "$1"
cd "$1"
(cd "$2" && find . -type f -o -type l) | while IFS= read -r path; do
  if [ -s "$2/$path" ] || [ -L "$2/$path" ]; then mv -f -- "$2/$path" "$path"; else rm -f -- "$path" "$2/$path"; fi
done
find "$2" -depth -type d -exec rmdir {} \\; 2>/dev/null || true`;

/** Read as the agent, in its folder (`$1`): each path named after it that is a file, with its bytes. */
const READ = `cd "$1" || exit 0
shift
for path; do
  [ -f "$path" ] && printf '%s\\t%s\\n' "$path" "$(base64 < "$path" | tr -d '\\n')"
done
exit 0`;

/** Where an agent's own sign-in is set aside, by the same paths: beside its CLI's folder (`target`), with what its CLIs keep. */
function asideOf(row: CliRow, target: string): string {
  return row.profileEnv ? join(dirname(target), ".own-sign-in", basename(target)) : join(target, ".cli", row.id, ".own-sign-in");
}

/** What an agent's running CLI was given: its account's sign-in, by the paths written into its folder. */
export interface GivenSignIn {
  row: CliRow;
  account: string;
  target: string;
  paths: string[];
}

/** Whether a sign-in the agent makes itself, on `profile`, is written into the folder where another account's is. */
function isOver(given: GivenSignIn, profile: string): boolean {
  return given.account !== profile && (!given.row.profileEnv || basename(given.target) === profile);
}

/** Whether the agent is signing in itself now, in that folder: what is there may be its own by now, and no renewal of the account's. */
export function signsInOver(given: GivenSignIn, signing: { profile: string; login: { running: boolean } } | undefined): boolean {
  return signing?.login.running === true && isOver(given, signing.profile);
}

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
   * written, none where the account was not signed in here. The agent's own sign-in is used then, back from where it was
   * set aside when an account's was written over it.
   */
  async copyIn(row: CliRow, account: string, agentId: string, target: string): Promise<string[]> {
    const files = this.files(row, account);
    const aside = asideOf(row, target);
    if (files.length === 0) {
      this.gave.delete(agentId);
      const why = await this.asAgent(agentId, PUT_BACK, [target, aside]);
      if (why !== null) throw new NourideError("external_agent", `${agentId}'s own sign-in of ${row.name} could not be put back in its folder: ${why}`, `This agent's own sign-in could not be put back in its folder: ${why}`);
      return [];
    }
    // Taken as the files are read: one signed in while they are being written is newer than what is given.
    const signIn = this.signIn(row.id, account);
    // Not known to be an account's (the first time since the daemon started): what is there is looked at first. One that
    // could not be read is the agent's own, which is lost if it is taken for a copy.
    const there = this.gave.has(agentId) ? new Map<string, string>() : await this.read(agentId, target, files.map((file) => file.path));
    const copies = this.copies(row);
    const whose = (path: string) => (copies.has(`${path}\t${there.get(path) ?? ""}`) ? "account" : "own");
    const why = await this.asAgent(agentId, WRITE, [target, aside], files.map((file) => `${file.path}\t${whose(file.path)}\t${file.data}\n`).join(""));
    if (why !== null) throw new NourideError("external_agent", `${row.name}'s sign-in of the account ${account} could not be written into ${agentId}'s folder: ${why}`, `The account ${account}'s sign-in could not be given to this agent: ${why}`);
    this.gave.set(agentId, { files: new Map(files.map((file) => [file.path, sha256Text(file.data)])), signIn });
    return files.map((file) => file.path);
  }

  /**
   * The agent signed in itself, on `profile`. Where that was in the folder another account's sign-in is in, what is
   * there now is its own, set aside in place of the one before, and the account's, which its CLI runs on, is written again.
   */
  async signedInItself(given: GivenSignIn | undefined, agentId: string, profile: string): Promise<void> {
    if (!given || !isOver(given, profile)) return;
    this.gave.delete(agentId);
    await this.asAgent(agentId, 'rm -rf -- "$1"', [asideOf(given.row, given.target)]);
    await this.copyIn(given.row, given.account, agentId, given.target);
  }

  /** Every file the accounts of this CLI hold, with its bytes: one in an agent's folder that is among them is a copy, not a sign-in of its own. */
  private copies(row: CliRow): Set<string> {
    const accounts = listDir(join(this.deps.dir(), row.id)).filter((entry) => entry.isDirectory);
    return new Set(accounts.flatMap((entry) => this.files(row, entry.name)).map((file) => `${file.path}\t${file.data}`));
  }

  /** A script run as the agent over its own folder: null once it ended well, else why not. */
  private async asAgent(agentId: string, script: string, args: readonly string[], stdin?: string): Promise<string | null> {
    const out = await (this.deps.run ?? runCommand)(["sh", "-c", script, "nouride-sign-in", ...args], {
      cwd: "/",
      env: { PATH: "/usr/bin:/bin" },
      timeoutMs: RUN_MS,
      maxOutputBytes: 4096,
      agent: agentId,
      ...(stdin === undefined ? {} : { stdin }),
    });
    return out.exitCode === 0 ? null : out.stderr.trim() || (out.timedOut ? "it took too long" : `exit ${out.exitCode}`);
  }

  /** What the files at `paths` hold in the agent's folder, read as the agent: those that are there and could be read. */
  private async read(agentId: string, target: string, paths: readonly string[]): Promise<Map<string, string>> {
    const out = await (this.deps.run ?? runCommand)(["sh", "-c", READ, "nouride-sign-in", target, ...paths], {
      cwd: "/",
      env: { PATH: "/usr/bin:/bin" },
      timeoutMs: RUN_MS,
      maxOutputBytes: paths.length * LARGEST * 2,
      agent: agentId,
    });
    const held = new Map<string, string>();
    for (const line of out.exitCode === 0 ? out.stdout.split("\n") : []) {
      const tab = line.indexOf("\t");
      const path = line.slice(0, tab);
      if (tab > 0 && paths.includes(path)) held.set(path, line.slice(tab + 1));
    }
    return held;
  }

  /**
   * What the agent's CLI changed of the account's sign-in in its folder (a token it refreshed) since it was given it,
   * kept as the account's, each file whole: the paths changed. A file gone or emptied there is not taken back, nor one
   * the CLI left as it was given: the account keeps its own, which another agent's CLI may have renewed since.
   */
  async copyBack(row: CliRow, account: string, agentId: string, target: string, paths: readonly string[]): Promise<string[]> {
    if (paths.length === 0) return [];
    const held = await this.read(agentId, target, paths);
    const given = this.gave.get(agentId);
    // Asked after the read, so that a sign-in finished while it ran counts too. And with nothing given, what is there is
    // the agent's own.
    if (!given || given.signIn !== this.signIn(row.id, account)) return [];
    const root = signInRoot(row, this.home(row.id, account));
    const kept = new Map(signInFiles(row, root).map((file) => [file.path, file.data]));
    const changed: string[] = [];
    for (const [path, data] of held) {
      if (!data || kept.get(path) === data) continue;
      // As it was given: its CLI renewed nothing, and what the account holds now is another's newer one.
      if (given.files.get(path) === sha256Text(data)) continue;
      const to = join(root, path);
      ensureDir(dirname(to), 0o700);
      writeBytesSync(`${to}.nouride-in`, Buffer.from(data, "base64"), 0o600);
      renamePath(`${to}.nouride-in`, to);
      // Only once it is the account's: remembered first, one that failed to be written was never taken again.
      given.files.set(path, sha256Text(data));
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
