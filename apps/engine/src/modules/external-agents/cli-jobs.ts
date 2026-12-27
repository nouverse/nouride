/**
 * A coding CLI installed, updated or uninstalled by the daemon, as a job: what the Install, Update and Uninstall buttons
 * on its card start, and what `nouride agents install`, `agents update` and `agents uninstall` ask for and follow. One
 * implementation of the steps, so the command and the page cannot drift apart.
 *
 * An update: held until no turn runs in the CLI (ten minutes at most; still running then, nothing is installed),
 * installed through the shared tools folder as `nouride tools run` installs, then checked (`cli-update.ts`): the CLI
 * started again for its first agent and its new version's handshake read. An install: the package, or its maker's own
 * script (`script-install.ts`), then a scan to see it runs where the agents run it. An uninstall: held as an update is,
 * then the program taken off the install's own folders, and a scan to see it is gone. The program only: an account's
 * sign-in is Nouride's, kept apart from it, and is there for the next install.
 *
 * One job per CLI: pressed again while one runs, the press gets that job back. A job is kept in memory for ten minutes
 * after it ends, so a page opened again says how it went; a restart forgets it, and a hold with it (`HOLD_LIMIT_MS`).
 * Its start and its end are audited with who asked (`cli_installed`, `cli_updated`, `cli_uninstalled`).
 */

import type { CliRow } from "@nouride/acp";
import type { CliJobView } from "@nouride/wire";
import type { ScannedCli } from "./scan.ts";
import { runningPlatform } from "@nouride/runtime";
import { NourideError, createLogger, type LoadedAgent } from "@nouride/shared";
import type { CliUpdates } from "./cli-update.ts";
import { scriptInstall, scriptUninstall } from "./script-install.ts";

const log = createLogger("external-agents");

/** How long a turn in the CLI is waited for: a long one ends in minutes, and one that does not is not cut off. */
const WAIT_MS = 10 * 60_000;
const POLL_MS = 2_000;
/** The installer's lines kept for the card's Details. */
const KEPT_LINES = 60;
/** How long an ended job is still shown. */
const SHOWN_MS = 10 * 60_000;
/** What a shell answers for a command it did not find. */
const NOT_FOUND = 127;

/** Why a job failed, as the page says it: what went wrong, and what to do about it. */
export interface FailedWords {
  plain: string;
  todo: string;
}

/**
 * npm not found where Nouride looks. Not "no Node.js": with nvm it is there, in a folder only the person's shell knows,
 * and a person who had it was told to install it.
 */
export function noNpm(cli: string, platform: string): FailedWords {
  const how = platform === "darwin" ? 'Run "brew install node" in Terminal' : "Install Node.js for the whole server";
  return { plain: `Nouride could not find npm, which ${cli} is installed with.`, todo: `It comes with Node.js. ${how}, then press Install again. Node.js from nvm is found by your own terminal only.` };
}

/** What to do about a failure whose reason only the installer's own lines hold, and about one that may not come twice. */
const SEE_DETAILS = "Whoever runs this server can see why under Details.";
const TRY_AGAIN = "Try again. If it stops again, whoever runs this server can see why under Details.";

/** A version as npm names one: never a path, a URL or a tag that would install something else. */
const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/** A program installed for every agent, as `nouride tools run` does: the daemon's own, handed in at boot. */
export type InstallShared = (command: readonly string[], onOutput: (text: string) => void) => Promise<{ exitCode: number | null; shared: { ok: boolean; problem?: string } | null }>;

export interface CliJobsHost {
  row(id: string): CliRow | undefined;
  scan(fresh: boolean): Promise<ScannedCli[]>;
  updates: Pick<CliUpdates, "hold" | "release" | "check">;
  install?: InstallShared;
  /**
   * The CLI was taken off (`false`) or put there (`true`): its agents' standing is said at once, where each would
   * otherwise learn it at its own next message and the page went on showing what was true before.
   */
  there?(cliId: string, there: boolean): void;
  audit?: { record(entry: { action: string; actor: string; details?: Record<string, unknown> }): void };
}

export interface JobClock {
  now(): number;
  pause(ms: number): Promise<void>;
}

const REAL_CLOCK: JobClock = { now: Date.now, pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

/** Why a job did not start: `why` for the route to say in a person's words, `error` in the command line's. */
export interface JobRefused {
  error: string;
  why: "unknown" | "other-way" | "not-installed" | "nothing-newer" | "not-a-version" | "not-there" | "not-ours";
  name: string;
  status: 400 | 404;
}

class Job {
  readonly view: CliJobView;
  private partial = "";

  constructor(cli: string, action: CliJobView["action"], startedAt: number, extra: Pick<CliJobView, "to" | "from">) {
    this.view = { cli, action, phase: action === "install" ? "installing" : "waiting", changed: true, output: [], lines: 0, startedAt, ...extra };
  }

  get running(): boolean {
    return this.view.phase !== "done" && this.view.phase !== "failed";
  }

  /** What the installer printed: whole lines kept, the last few dozen. */
  write(text: string): void {
    const lines = (this.partial + text).split(/\r?\n/);
    this.partial = lines.pop() ?? "";
    for (const line of lines) this.line(line);
  }

  flush(): void {
    if (this.partial) this.line(this.partial);
    this.partial = "";
  }

  private line(line: string): void {
    this.view.output.push(line);
    this.view.lines += 1;
    if (this.view.output.length > KEPT_LINES) this.view.output.shift();
  }
}

export class CliJobs {
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly host: CliJobsHost,
    private readonly clock: JobClock = REAL_CLOCK,
  ) {}

  /** The CLI's job: running, or ended in the last ten minutes. */
  view(cliId: string): CliJobView | null {
    const job = this.jobs.get(cliId);
    if (!job) return null;
    if (!job.running && this.clock.now() - (job.view.endedAt ?? 0) > SHOWN_MS) return null;
    return { ...job.view, output: [...job.view.output] };
  }

  /** The CLI installed for every agent: by its package, or its maker's script. */
  async install(cliId: string, actor: string): Promise<CliJobView | JobRefused> {
    const running = this.running(cliId);
    if (running) return running;
    const row = this.host.row(cliId);
    if (!row) return { error: `no coding CLI "${cliId}" here`, why: "unknown", name: cliId, status: 404 };
    if (!row.script && !row.package) return { error: `${row.name} is installed some other way: ${row.install}`, why: "other-way", name: row.name, status: 400 };
    const before = (await this.host.scan(true)).find((cli) => cli.id === cliId);
    return this.begin(cliId, "install", actor, {}, before?.installed ? { version: before.version } : null, (job) => this.runInstall(job, row, actor));
  }

  /** The CLI updated to `version`, or to what is on offer: the newest out. */
  async update(cliId: string, version: string | undefined, actor: string, agents: () => readonly LoadedAgent[]): Promise<CliJobView | JobRefused> {
    const running = this.running(cliId);
    if (running) return running;
    if (version !== undefined && !VERSION.test(version)) return { error: `"${version}" is not a version`, why: "not-a-version", name: cliId, status: 400 };
    const cli = (await this.host.scan(true)).find((one) => one.id === cliId);
    if (!cli) return { error: `no coding CLI "${cliId}" here`, why: "unknown", name: cliId, status: 404 };
    const pkg = cli.package;
    if (!pkg) return { error: `${cli.name} names no package, so Nouride does not update it`, why: "other-way", name: cli.name, status: 400 };
    if (!cli.installed) return { error: `${cli.name} is not installed here`, why: "not-installed", name: cli.name, status: 400 };
    // With no version named: what is on offer, the newest out. With nothing on offer and a version installed, nothing is
    // newer: the newest tested is not installed over a version past it, which put a box on 0.107.0 back to 0.100.0.
    const to = version ?? cli.standing?.offer ?? (cli.version ? cli.version : cli.tested?.highest);
    if (!to) return { error: `no version of ${cli.name} to update to`, why: "nothing-newer", name: cli.name, status: 400 };
    const extra = { to, ...(cli.version ? { from: cli.version } : {}) };
    if (cli.version === to) {
      // Let go of a hold a run cut off before its check left: the version is checked when it first starts all the same.
      this.host.updates.release(cliId);
      return this.begin(cliId, "update", actor, extra, { version: to }, async () => {});
    }
    return this.begin(cliId, "update", actor, extra, null, (job) => this.runUpdate(job, cli, pkg, to, actor, agents));
  }

  /**
   * The CLI taken off this server, where Nouride installed it: the program, never an account or its sign-in. Its agents
   * cannot answer until it is installed again, which whoever asks is told before (the card's confirmation, the command's
   * words); nothing is refused for them, since each agent's settings stay as they are and Install puts it back.
   */
  async uninstall(cliId: string, actor: string): Promise<CliJobView | JobRefused> {
    const running = this.running(cliId);
    if (running) return running;
    const row = this.host.row(cliId);
    if (!row) return { error: `no coding CLI "${cliId}" here`, why: "unknown", name: cliId, status: 404 };
    const cli = (await this.host.scan(true)).find((one) => one.id === cliId);
    if (!cli?.installed) return { error: `${row.name} is not installed here`, why: "not-there", name: row.name, status: 400 };
    if (!cli.uninstalls) return { error: `${row.name} was not installed by Nouride (\`${row.command}\` is not in the install's own bin), so Nouride does not remove it`, why: "not-ours", name: row.name, status: 400 };
    return this.begin(cliId, "uninstall", actor, cli.version ? { from: cli.version } : {}, null, (job) => this.runUninstall(job, row, actor));
  }

  private running(cliId: string): CliJobView | null {
    const job = this.jobs.get(cliId);
    return job?.running ? this.view(cliId) : null;
  }

  /**
   * The job made and started, or the one a press at the same moment made while this one read the scan. `unchanged`: there
   * is nothing to do, and the job ends at once, not audited.
   */
  private begin(cliId: string, action: CliJobView["action"], actor: string, extra: Pick<CliJobView, "to" | "from">, unchanged: { version?: string | undefined } | null, run: (job: Job) => Promise<void>): CliJobView {
    const running = this.running(cliId);
    if (running) return running;
    const job = new Job(cliId, action, this.clock.now(), extra);
    this.jobs.set(cliId, job);
    if (unchanged) {
      Object.assign(job.view, { phase: "done", changed: false, endedAt: this.clock.now(), ...(unchanged.version ? { version: unchanged.version } : {}) });
      return this.view(cliId)!;
    }
    this.host.audit?.record({ action: auditOf(action), actor, details: { cli: cliId, stage: "started", ...extra } });
    void run(job).catch((err: unknown) => {
      if (action !== "install") this.host.updates.release(cliId);
      this.fail(job, actor, { plain: `Something went wrong while ${DOING[action]}.`, todo: TRY_AGAIN, problem: err instanceof Error ? err.message : String(err) });
    });
    return this.view(cliId)!;
  }

  private async runUpdate(job: Job, cli: ScannedCli, pkg: string, to: string, actor: string, agents: () => readonly LoadedAgent[]): Promise<void> {
    const { updates } = this.host;
    const deadline = this.clock.now() + WAIT_MS;
    while ((await updates.hold(cli.id)) > 0) {
      if (this.clock.now() >= deadline) {
        updates.release(cli.id);
        return this.fail(job, actor, { plain: `An agent on ${cli.name} kept working for ten minutes, so nothing was installed.`, todo: "Try again when it is done.", problem: `a turn kept running in ${cli.name} for ten minutes: nothing was installed` });
      }
      await this.clock.pause(POLL_MS);
    }
    job.view.phase = "installing";
    const installed = await this.installer()(["npm", "install", "-g", `${pkg}@${to}`], (text) => job.write(text));
    job.flush();
    if (!installed.shared || !installed.shared.ok) {
      updates.release(cli.id);
      return this.fail(job, actor, installed.shared
        ? { plain: `${cli.name} ${to} is installed, but not every agent can use it yet.`, todo: SEE_DETAILS, problem: `${pkg}@${to} is installed, but not every agent can run it yet: ${installed.shared.problem}` }
        : { plain: `The update did not finish. ${cli.name}'s agents go on with the version they had.`, todo: TRY_AGAIN, problem: `installing ${pkg}@${to} did not finish (exit ${installed.exitCode ?? "killed"})` });
    }
    job.view.phase = "checking";
    const checked = await updates.check(cli.id, agents());
    if (!checked.passed) {
      return this.fail(job, actor, {
        plain: `${cli.name} ${to} does not work with this Nouride, so its agents cannot answer.`,
        todo: checked.before ? `${checked.before} worked here. Go back to it for now.` : "Update it again once a newer version is out.",
        problem: checked.problem ?? `${cli.name} ${to} did not pass Nouride's check`,
        ...(checked.before ? { wayBack: checked.before } : {}),
      });
    }
    const now = (await this.host.scan(true)).find((one) => one.id === cli.id);
    this.finish(job, actor, now?.version ?? checked.version ?? to);
  }

  private async runInstall(job: Job, row: CliRow, actor: string): Promise<void> {
    // The package as npm has it now, the newest out: an update offers the same, and the version is checked when it first starts.
    const command = row.script ? scriptInstall({ ...row, script: row.script }) : ["npm", "install", "-g", row.package!];
    const ran = await this.installer()(command, (text) => job.write(text));
    job.flush();
    // 127 is a command that was not found, and the command here is Nouride's own: npm, which Node.js brings. On a
    // machine with none, the first thing a person with no API key pressed was "did not finish", with no word of why.
    const noNode = !row.script && ran.exitCode === NOT_FOUND;
    const words = noNode ? noNpm(row.name, runningPlatform().platform) : { plain: "The install did not finish. Nothing was set up for the agents.", todo: TRY_AGAIN };
    if (!ran.shared) return this.fail(job, actor, { ...words, problem: `${row.name}'s installer did not finish (exit ${ran.exitCode ?? "killed"})` });
    if (!ran.shared.ok) return this.fail(job, actor, { plain: `${row.name} is installed, but not every agent can use it yet.`, todo: SEE_DETAILS, problem: `${row.name} is installed, but not every agent can run it yet: ${ran.shared.problem}` });
    job.view.phase = "checking";
    const after = (await this.host.scan(true)).find((cli) => cli.id === row.id);
    if (after?.installed) this.host.there?.(row.id, true);
    if (!after?.installed) return this.fail(job, actor, { plain: `The install finished, but ${row.name} does not start where the agents run it.`, todo: SEE_DETAILS, problem: `${row.name}'s installer finished, but \`${row.command}\` does not run where the agents run it` });
    this.finish(job, actor, after.version);
  }

  private async runUninstall(job: Job, row: CliRow, actor: string): Promise<void> {
    const { updates } = this.host;
    const deadline = this.clock.now() + WAIT_MS;
    while ((await updates.hold(row.id, true)) > 0) {
      if (this.clock.now() >= deadline) {
        updates.release(row.id);
        return this.fail(job, actor, { plain: `An agent on ${row.name} kept working for ten minutes, so nothing was removed.`, todo: "Try again when it is done.", problem: `a turn kept running in ${row.name} for ten minutes` });
      }
      await this.clock.pause(POLL_MS);
    }
    job.view.phase = "removing";
    const command = row.script ? scriptUninstall({ ...row, script: row.script }) : ["npm", "uninstall", "-g", row.package!];
    const ran = await this.installer()(command, (text) => job.write(text));
    job.flush();
    // Let go whatever came of it: what is left answers as a CLI that is there or one that is not, never as one held.
    updates.release(row.id);
    if (ran.exitCode !== 0) return this.fail(job, actor, { plain: `${row.name} could not be removed.`, todo: TRY_AGAIN, problem: `removing ${row.name} did not finish (exit ${ran.exitCode ?? "killed"})` });
    job.view.phase = "checking";
    const after = (await this.host.scan(true)).find((cli) => cli.id === row.id);
    // Still found: a second copy further down the agents' PATH, which Nouride did not put there and does not touch.
    if (after?.installed) return this.fail(job, actor, { plain: `Nouride removed its own copy of ${row.name}, but this server has another one, so it is still set up.`, todo: "Whoever runs this server can remove that one.", problem: `\`${row.command}\` still runs after the uninstall: another copy is on the agents' PATH, outside the install's own folders` });
    this.host.there?.(row.id, false);
    this.finish(job, actor, undefined);
  }

  private installer(): InstallShared {
    if (!this.host.install) throw new NourideError("not_implemented", "this daemon was started with no installer for a program every agent runs");
    return this.host.install;
  }

  private finish(job: Job, actor: string, version: string | undefined): void {
    Object.assign(job.view, { phase: "done", endedAt: this.clock.now(), ...(version ? { version } : {}) });
    this.record(job, actor);
  }

  private fail(job: Job, actor: string, why: FailedWords & { problem: string; wayBack?: string }): void {
    job.flush();
    Object.assign(job.view, { phase: "failed", endedAt: this.clock.now(), ...why });
    log.warn("a coding CLI's install or update failed", { cli: job.view.cli, action: job.view.action, problem: why.problem });
    this.record(job, actor);
  }

  private record(job: Job, actor: string): void {
    const { cli, to, from, phase, version, problem, wayBack } = job.view;
    this.host.audit?.record({ action: auditOf(job.view.action), actor, details: { cli, stage: phase, ...(to ? { to } : {}), ...(from ? { from } : {}), ...(version ? { version } : {}), ...(problem ? { problem } : {}), ...(wayBack ? { wayBack } : {}) } });
  }
}

const AUDITED: Record<CliJobView["action"], string> = { install: "cli_installed", update: "cli_updated", uninstall: "cli_uninstalled" };
const auditOf = (action: CliJobView["action"]): string => AUDITED[action];
const DOING: Record<CliJobView["action"], string> = { install: "installing", update: "updating", uninstall: "uninstalling" };
