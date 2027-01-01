/**
 * A coding CLI installed, updated or uninstalled by the daemon, as a job: what the card's Install, Update and Uninstall
 * buttons start and `nouride agents install|update|uninstall` follow. An update waits until no turn runs in the CLI,
 * installs through the shared tools folder, then checks; an install runs the package or the maker's script, then scans;
 * an uninstall waits as an update does, takes the program off, then scans. One job per CLI, its start and end audited
 * with who asked, admin only, and the daemon's proxy settings reach the installer.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { BUILT_IN_CLIS, type CliRow } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { CliJobs, noNpm, type CliJobsHost, type InstallShared, type JobClock } from "@/modules/external-agents/cli-jobs.ts";
import type { ScannedCli } from "@/modules/external-agents/scan.ts";
import type { UpdateChecked } from "@/modules/external-agents/cli-update.ts";
import { scriptInstall, scriptUninstall } from "@/modules/external-agents/script-install.ts";
import { runShared } from "@/modules/toolchain/run-shared.ts";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { cheapPasswords } from "../helpers.ts";
import { eventually } from "../wait.ts";

const of = (id: string) => BUILT_IN_CLIS.find((row) => row.id === id)!;
const agent = (id: string, cli: string) => ({ config: { id, external: { cli } } }) as unknown as LoadedAgent;
const PKG = "@agentclientprotocol/claude-agent-acp";
const CLAUDE_SCAN: ScannedCli = { id: "claude-code", name: "Claude Code", command: "claude-agent-acp", install: "", login: true, installed: true, version: "0.95.0", package: PKG, tested: { lowest: "0.95.0", highest: "0.100.0" }, standing: { standing: "update", offer: "0.100.0" }, installs: true };

interface Box {
  host: CliJobsHost;
  order: string[];
  audited: { action: string; actor: string; details?: Record<string, unknown> }[];
  clock: JobClock;
  /** What the next installs exit with and print. */
  exits: number[];
  /** Hold answers: how many turns still run, one per hold asked. */
  busy: number[];
  scans: ScannedCli[][];
  checked: UpdateChecked;
  /** What the host was told of a CLI being there: `<cli> there` or `<cli> gone`. */
  told: string[];
}

function box(first: ScannedCli[] = [CLAUDE_SCAN]): Box {
  let now = 0;
  const b: Box = {
    order: [],
    audited: [],
    exits: [],
    busy: [],
    scans: [first],
    told: [],
    checked: { cli: "claude-code", passed: true, version: "0.100.0", before: "0.95.0" },
    clock: { now: () => now, pause: async (ms) => void (b.order.push(`wait ${ms}`), (now += ms)) },
    host: undefined as unknown as CliJobsHost,
  };
  const install: InstallShared = async (command, onOutput) => {
    b.order.push(`install ${command.join(" ")}`);
    onOutput("added 3 packages\nin 2s");
    onOutput("\n");
    const code = b.exits.shift() ?? 0;
    return { exitCode: code, shared: code === 0 ? { ok: true } : null };
  };
  b.host = {
    row: (id) => BUILT_IN_CLIS.find((row) => row.id === id),
    // The first scan is the one before; every later one, the next in line, else the last.
    scan: async () => (b.order.push("scan"), b.scans.length > 1 ? b.scans.shift()! : b.scans[0]!),
    updates: {
      hold: async (cli, removing) => (b.order.push(removing ? `hold ${cli} to remove` : `hold ${cli}`), b.busy.shift() ?? 0),
      release: (cli) => void b.order.push(`release ${cli}`),
      check: async (cli, agents) => (b.order.push(`check ${cli} ${agents.map((one) => one.config.id).join(",")}`), b.checked),
    },
    install,
    there: (cli, there) => void b.told.push(`${cli} ${there ? "there" : "gone"}`),
    audit: { record: (entry) => void b.audited.push(entry as Box["audited"][number]) },
  };
  return b;
}

const ended = async (jobs: CliJobs, cli: string) => {
  await eventually(() => ["done", "failed"].includes(jobs.view(cli)?.phase ?? ""), 4_000, `${cli}'s job to end`);
  return jobs.view(cli)!;
};
const AGENTS = () => [agent("nix", "claude-code"), agent("kuro", "codex")];

/** What to do about a failure, as the page's red box says it under what went wrong. */
const TRY_AGAIN = "Try again. If it stops again, whoever runs this server can see why under Details.";
const SEE_DETAILS = "Whoever runs this server can see why under Details.";
const STOPPED = { phase: "failed", plain: "The install did not finish. Nothing was set up for the agents.", todo: TRY_AGAIN };

describe("an update, as a job", () => {
  test("waits while a turn runs, installs what is on offer, then checks: in that order, its phases said as it goes", async () => {
    const b = box();
    b.busy = [1, 1, 0];
    b.scans.push([{ ...CLAUDE_SCAN, version: "0.100.0" }]);
    const jobs = new CliJobs(b.host, b.clock);
    const started = await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    expect("status" in started).toBe(false);
    expect(started).toMatchObject({ cli: "claude-code", action: "update", phase: "waiting", to: "0.100.0", from: "0.95.0", changed: true });
    const job = await ended(jobs, "claude-code");
    expect(b.order).toEqual(["scan", "hold claude-code", "wait 2000", "hold claude-code", "wait 2000", "hold claude-code", `install npm install -g ${PKG}@0.100.0`, "check claude-code nix,kuro", "scan"]);
    expect(job).toMatchObject({ phase: "done", version: "0.100.0", output: ["added 3 packages", "in 2s"], lines: 2 });
  });

  test("its phases move from waiting to installing to checking", async () => {
    const b = box();
    const seen: string[] = [];
    const jobs: CliJobs = new CliJobs({
      ...b.host,
      updates: { ...b.host.updates, hold: async (cli): Promise<number> => (seen.push(jobs.view(cli)!.phase), 0), check: async (cli) => (seen.push(jobs.view(cli)!.phase), b.checked) },
      install: async (command, onOutput) => (seen.push(jobs.view("claude-code")!.phase), b.host.install!(command, onOutput)),
    }, b.clock);
    await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    await ended(jobs, "claude-code");
    expect(seen).toEqual(["waiting", "installing", "checking"]);
  });

  test("a second press while one runs gets that job back, and starts nothing", async () => {
    const b = box();
    let letGo = () => {};
    const jobs = new CliJobs({ ...b.host, updates: { ...b.host.updates, hold: () => new Promise<number>((resolve) => (letGo = () => resolve(0))) } }, b.clock);
    const first = await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    const again = await jobs.update("claude-code", "0.99.0", "admin:other", AGENTS);
    const install = await jobs.install("claude-code", "admin:other");
    expect(again).toEqual(first);
    expect(install).toEqual(first);
    letGo();
    await ended(jobs, "claude-code");
    expect(b.order.filter((step) => step.startsWith("install"))).toEqual([`install npm install -g ${PKG}@0.100.0`]);
    expect(b.audited.filter((entry) => entry.details?.stage === "started")).toHaveLength(1);
  });

  test("its start and its end are audited as cli_updated, with who asked", async () => {
    const b = box();
    b.scans.push([{ ...CLAUDE_SCAN, version: "0.100.0" }]);
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    await ended(jobs, "claude-code");
    expect(b.audited).toEqual([
      { action: "cli_updated", actor: "admin:mira", details: { cli: "claude-code", stage: "started", to: "0.100.0", from: "0.95.0" } },
      { action: "cli_updated", actor: "admin:mira", details: { cli: "claude-code", stage: "done", to: "0.100.0", from: "0.95.0", version: "0.100.0" } },
    ]);
  });

  test("a failed check: failed, the way back named, said in plain words, and audited so", async () => {
    const b = box();
    b.checked = { cli: "claude-code", passed: false, problem: "Claude Code 0.100.0 did not pass Nouride's check: it no longer offers steering", before: "0.95.0" };
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    const job = await ended(jobs, "claude-code");
    expect(job).toMatchObject({ phase: "failed", wayBack: "0.95.0", problem: b.checked.problem, plain: "Claude Code 0.100.0 does not work with this Nouride, so its agents cannot answer.", todo: "0.95.0 worked here. Go back to it for now." });
    expect(b.audited.at(-1)).toMatchObject({ action: "cli_updated", details: { stage: "failed", wayBack: "0.95.0" } });
  });

  test("an install that does not finish lets the CLI go as it was, and nothing is checked", async () => {
    const b = box();
    b.exits = [1];
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    const job = await ended(jobs, "claude-code");
    expect(b.order.slice(-2)).toEqual([`install npm install -g ${PKG}@0.100.0`, "release claude-code"]);
    expect(job).toMatchObject({ phase: "failed", problem: `installing ${PKG}@0.100.0 did not finish (exit 1)`, plain: "The update did not finish. Claude Code's agents go on with the version they had.", todo: TRY_AGAIN });
    expect(job.wayBack).toBeUndefined();
  });

  test("a turn that keeps running ten minutes: let go, nothing installed", async () => {
    const b = box();
    b.busy = Array.from({ length: 400 }, () => 1);
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    const job = await ended(jobs, "claude-code");
    expect(b.order.some((step) => step.startsWith("install"))).toBe(false);
    expect(b.order.at(-1)).toBe("release claude-code");
    // Ten minutes of two-second waits, and no more: the limit is not loosened.
    expect(b.order.filter((step) => step === "wait 2000")).toHaveLength(300);
    expect([job.plain, job.todo]).toEqual(["An agent on Claude Code kept working for ten minutes, so nothing was installed.", "Try again when it is done."]);
  });

  test("the way back is the same with the version named; a version that is not one is refused", async () => {
    const b = box();
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.update("claude-code", "0.95.1", "admin:mira", AGENTS);
    await ended(jobs, "claude-code");
    expect(b.order).toContain(`install npm install -g ${PKG}@0.95.1`);
    for (const bad of ["latest", "file:../x", "0.95.1 --foo"]) expect(await jobs.update("codex", bad, "admin:mira", AGENTS)).toMatchObject({ status: 400 });
  });

  test("at the version already, or with nothing newer on offer: nothing installed, a hold a cut-off run left let go, nothing audited", async () => {
    const b = box([{ ...CLAUDE_SCAN, version: "0.107.0", standing: { standing: "current" } }]);
    const jobs = new CliJobs(b.host, b.clock);
    expect(await jobs.update("claude-code", undefined, "admin:mira", AGENTS)).toMatchObject({ phase: "done", changed: false, to: "0.107.0" });
    expect(b.order).toEqual(["scan", "release claude-code"]);
    expect(b.audited).toEqual([]);
  });

  test("refused before anything starts: not there, not installed, no package", async () => {
    const b = box([{ ...CLAUDE_SCAN, installed: false }, { ...CLAUDE_SCAN, id: "grok", name: "Grok Build", package: undefined } as ScannedCli]);
    b.scans = [[{ ...CLAUDE_SCAN, installed: false }, { ...CLAUDE_SCAN, id: "grok", name: "Grok Build", package: undefined } as unknown as ScannedCli]];
    const jobs = new CliJobs(b.host, b.clock);
    expect(await jobs.update("nope", undefined, "admin:mira", AGENTS)).toMatchObject({ status: 404 });
    expect(await jobs.update("claude-code", undefined, "admin:mira", AGENTS)).toMatchObject({ status: 400, why: "not-installed" });
    expect(await jobs.update("grok", undefined, "admin:mira", AGENTS)).toMatchObject({ status: 400 });
    expect(b.order.filter((step) => step !== "scan")).toEqual([]);
  });

  test("whatever a job ends on, it says what went wrong and then what to do: put there and not for every agent, a check with nothing to go back to, an error nobody foresaw", async () => {
    const said = async (action: "install" | "update" | "uninstall", over: (b: Box) => Partial<CliJobsHost>) => {
      const b = box([{ ...CLAUDE_SCAN, installed: action !== "install", uninstalls: true } as ScannedCli]);
      const jobs = new CliJobs({ ...b.host, ...over(b) }, b.clock);
      if (action === "install") await jobs.install("claude-code", "admin:mira");
      else if (action === "update") await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
      else await jobs.uninstall("claude-code", "admin:mira");
      const { phase, plain, todo, problem } = await ended(jobs, "claude-code");
      return { phase, plain, todo, problem };
    };
    const notShared = () => ({ install: async () => ({ exitCode: 0, shared: { ok: false, problem: "its folder is closed to them" } }) });
    expect(await said("install", notShared)).toEqual({ phase: "failed", plain: "Claude Code is installed, but not every agent can use it yet.", todo: SEE_DETAILS, problem: "Claude Code is installed, but not every agent can run it yet: its folder is closed to them" });
    expect(await said("update", notShared)).toEqual({ phase: "failed", plain: "Claude Code 0.100.0 is installed, but not every agent can use it yet.", todo: SEE_DETAILS, problem: `${PKG}@0.100.0 is installed, but not every agent can run it yet: its folder is closed to them` });
    const nothingBefore = (b: Box) => ({ updates: { ...b.host.updates, check: async () => ({ cli: "claude-code", passed: false, problem: "it no longer offers steering", before: null }) as unknown as UpdateChecked } });
    expect(await said("update", nothingBefore)).toEqual({ phase: "failed", plain: "Claude Code 0.100.0 does not work with this Nouride, so its agents cannot answer.", todo: "Update it again once a newer version is out.", problem: "it no longer offers steering" });
    const throws = () => ({ install: async () => Promise.reject(new Error("spawn EACCES")) });
    for (const [action, doing] of [["install", "installing"], ["update", "updating"], ["uninstall", "uninstalling"]] as const) {
      expect(await said(action, throws)).toEqual({ phase: "failed", plain: `Something went wrong while ${doing}.`, todo: TRY_AGAIN, problem: "spawn EACCES" });
    }
  });

  test("an ended job is shown for ten minutes, then no longer", async () => {
    let now = 0;
    const b = box();
    const jobs = new CliJobs(b.host, { now: () => now, pause: async () => {} });
    await jobs.update("claude-code", undefined, "admin:mira", AGENTS);
    await ended(jobs, "claude-code");
    now = 10 * 60_000;
    expect(jobs.view("claude-code")?.phase).toBe("done");
    now = 10 * 60_000 + 1;
    expect(jobs.view("claude-code")).toBeNull();
  });
});

describe("an install, as a job", () => {
  const NONE: ScannedCli[] = [{ id: "antigravity", name: "Antigravity", command: "agy", install: "", login: true, installed: false, installs: true }, { ...CLAUDE_SCAN, installed: false }];
  const THERE: ScannedCli[] = [{ ...NONE[0]!, installed: true, version: "1.5.18" }, { ...CLAUDE_SCAN, version: "0.107.0" }];

  test("a maker's script, run as `tools run` installs, then scanned: there for every agent, and audited as cli_installed", async () => {
    const b = box(NONE);
    b.scans.push(THERE);
    const jobs = new CliJobs(b.host, b.clock);
    expect(await jobs.install("antigravity", "admin:mira")).toMatchObject({ action: "install", phase: "installing", changed: true });
    const job = await ended(jobs, "antigravity");
    expect(b.order).toEqual(["scan", `install ${scriptInstall({ ...of("antigravity"), script: of("antigravity").script! }).join(" ")}`, "scan"]);
    expect(job).toMatchObject({ phase: "done", version: "1.5.18" });
    expect(b.audited.map((entry) => [entry.action, entry.actor, entry.details?.stage])).toEqual([["cli_installed", "admin:mira", "started"], ["cli_installed", "admin:mira", "done"]]);
    expect(b.told).toEqual(["antigravity there"]);
  });

  test("an npm one by its package, the newest out", async () => {
    const b = box(NONE);
    b.scans.push(THERE);
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.install("claude-code", "admin:mira");
    expect(await ended(jobs, "claude-code")).toMatchObject({ phase: "done", version: "0.107.0" });
    expect(b.order).toContain(`install npm install -g ${PKG}`);
  });

  test("an installer that did not finish, or a CLI not found after it, fails and says which", async () => {
    const b = box(NONE);
    b.exits = [1];
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.install("antigravity", "admin:mira");
    expect(await ended(jobs, "antigravity")).toMatchObject({ problem: "Antigravity's installer did not finish (exit 1)", ...STOPPED });
    await jobs.install("antigravity", "admin:mira");
    const job = await ended(jobs, "antigravity");
    expect(job.problem).toContain("`agy` does not run where the agents run it");
    expect([job.plain, job.todo]).toEqual(["The install finished, but Antigravity does not start where the agents run it.", SEE_DETAILS]);
    expect(b.told).toEqual([]);
    expect(b.audited.filter((entry) => entry.details?.stage === "failed")).toHaveLength(2);
  });

  test("npm itself not found on the server: said so in plain words, with what to do; a maker's script that ends so is not", async () => {
    // A person with no API key pressed Install on a machine with no Node.js, and read only "did not finish".
    const b = box(NONE);
    b.exits = [127, 127, 1];
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.install("claude-code", "admin:mira");
    expect(await ended(jobs, "claude-code")).toMatchObject({ phase: "failed", problem: "Claude Code's installer did not finish (exit 127)", ...noNpm("Claude Code", process.platform) });
    // A script of its maker's that ended on a command of its own not found says nothing of Node.js.
    await jobs.install("antigravity", "admin:mira");
    expect(await ended(jobs, "antigravity")).toMatchObject(STOPPED);
    // Nor any other end of npm's.
    await jobs.install("claude-code", "admin:mira");
    expect(await ended(jobs, "claude-code")).toMatchObject(STOPPED);
  });

  test("what to do about it is the machine's own: Homebrew's Node on a Mac", () => {
    expect(noNpm("Codex", "darwin")).toEqual({ plain: "Nouride could not find npm, which Codex is installed with.", todo: 'It comes with Node.js. Run "brew install node" in Terminal, then press Install again. Node.js from nvm is found by your own terminal only.' });
    expect(noNpm("Codex", "linux").todo).toContain("Install Node.js for the whole server, then press Install again.");
  });

  test("installed already: nothing run, nothing audited; a CLI it cannot install, or does not know, refused", async () => {
    const b = box(THERE);
    const jobs = new CliJobs({ ...b.host, row: (id) => (id === "mine" ? ({ id: "mine", name: "Mine", install: "make install", command: "mine" } as CliRow) : b.host.row(id)) }, b.clock);
    expect(await jobs.install("antigravity", "admin:mira")).toMatchObject({ phase: "done", changed: false, version: "1.5.18" });
    expect(await jobs.install("mine", "admin:mira")).toMatchObject({ status: 400, why: "other-way" });
    expect(await jobs.install("vim", "admin:mira")).toMatchObject({ status: 404 });
    expect(b.order.some((step) => step.startsWith("install"))).toBe(false);
    expect(b.audited).toEqual([]);
  });
});

describe("an uninstall, as a job", () => {
  const AGY: ScannedCli = { id: "antigravity", name: "Antigravity", command: "agy", install: "", login: true, installed: true, version: "1.5.18", installs: true, uninstalls: true };
  const OURS: ScannedCli[] = [AGY, { ...CLAUDE_SCAN, installs: true, uninstalls: true }];
  const gone = (id: string): ScannedCli[] => OURS.map((cli) => (cli.id === id ? { id: cli.id, name: cli.name, command: cli.command, install: "", login: true, installed: false, installs: true } : cli));
  const steps = (b: Box) => b.audited.map((entry) => [entry.action, entry.actor, entry.details?.stage]);

  test("waits while a turn runs, held as an uninstall, takes the package off, then scans: in that order, and audited as cli_uninstalled", async () => {
    const b = box(OURS);
    b.busy = [1, 0];
    b.scans.push(gone("claude-code"));
    const jobs = new CliJobs(b.host, b.clock);
    expect(await jobs.uninstall("claude-code", "admin:mira")).toMatchObject({ action: "uninstall", phase: "waiting", changed: true, from: "0.95.0" });
    expect(await ended(jobs, "claude-code")).toMatchObject({ phase: "done" });
    expect(b.order).toEqual(["scan", "hold claude-code to remove", "wait 2000", "hold claude-code to remove", `install npm uninstall -g ${PKG}`, "release claude-code", "scan"]);
    expect(steps(b)).toEqual([["cli_uninstalled", "admin:mira", "started"], ["cli_uninstalled", "admin:mira", "done"]]);
    // Its agents are told now, not each at its own next message.
    expect(b.told).toEqual(["claude-code gone"]);
  });

  test("one its maker's script installed is taken off by the script's own steps, never by npm", async () => {
    const b = box(OURS);
    b.scans.push(gone("antigravity"));
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.uninstall("antigravity", "admin:mira");
    expect(await ended(jobs, "antigravity")).toMatchObject({ phase: "done" });
    expect(b.order).toContain(`install ${scriptUninstall({ ...of("antigravity"), script: of("antigravity").script! }).join(" ")}`);
    expect(b.order.some((step) => step.includes("npm"))).toBe(false);
  });

  test("a turn that kept running for ten minutes: nothing is removed, and the hold is let go", async () => {
    const b = box(OURS);
    b.busy = Array.from({ length: 400 }, () => 1);
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.uninstall("claude-code", "admin:mira");
    const job = await ended(jobs, "claude-code");
    expect(job).toMatchObject({ phase: "failed", plain: "An agent on Claude Code kept working for ten minutes, so nothing was removed.", todo: "Try again when it is done." });
    expect(b.order.some((step) => step.startsWith("install"))).toBe(false);
    expect(b.order.at(-1)).toBe("release claude-code");
  });

  test("a remover that failed, or a copy still found after it, fails and says which; the hold is let go both times", async () => {
    const b = box(OURS);
    b.exits = [1];
    const jobs = new CliJobs(b.host, b.clock);
    await jobs.uninstall("claude-code", "admin:mira");
    expect(await ended(jobs, "claude-code")).toMatchObject({ phase: "failed", problem: "removing Claude Code did not finish (exit 1)", plain: "Claude Code could not be removed.", todo: TRY_AGAIN });
    // Removed, and still found: the scan after it is the one before, a copy Nouride did not put there.
    await jobs.uninstall("claude-code", "admin:mira");
    const job = await ended(jobs, "claude-code");
    expect([job.plain, job.todo]).toEqual(["Nouride removed its own copy of Claude Code, but this server has another one, so it is still set up.", "Whoever runs this server can remove that one."]);
    expect(job.problem).toContain("`claude-agent-acp` still runs after the uninstall");
    // Still set up: no agent is told it is gone.
    expect(b.told).toEqual([]);
    expect(b.order.filter((step) => step === "release claude-code")).toHaveLength(2);
    expect(steps(b).filter((step) => step[2] === "failed")).toHaveLength(2);
  });

  test("not there, not Nouride's to remove, or not known: refused before anything is held, run or audited", async () => {
    const b = box([{ ...CLAUDE_SCAN, installed: false }, { ...AGY, uninstalls: undefined } as unknown as ScannedCli]);
    const jobs = new CliJobs(b.host, b.clock);
    expect(await jobs.uninstall("claude-code", "admin:mira")).toMatchObject({ status: 400, why: "not-there" });
    expect(await jobs.uninstall("antigravity", "admin:mira")).toMatchObject({ status: 400, why: "not-ours" });
    expect(await jobs.uninstall("vim", "admin:mira")).toMatchObject({ status: 404, why: "unknown" });
    expect(b.order.filter((step) => step !== "scan")).toEqual([]);
    expect(b.audited).toEqual([]);
  });

  test("pressed again while it runs, the press gets the same job back", async () => {
    const b = box(OURS);
    b.busy = [1, 1, 0];
    b.scans.push(gone("claude-code"));
    const jobs = new CliJobs(b.host, b.clock);
    const first = await jobs.uninstall("claude-code", "admin:mira");
    const second = await jobs.uninstall("claude-code", "admin:other");
    expect(second).toMatchObject({ action: "uninstall", startedAt: (first as { startedAt: number }).startedAt });
    await ended(jobs, "claude-code");
    expect(b.order.filter((step) => step.startsWith("install"))).toHaveLength(1);
  });
});

describe("the installer, run by the daemon for real", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "nr-cli-jobs-"));
    mkdirSync(join(root, "bin"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test("the daemon's proxy settings reach it, and its lines reach the job (hosted pods reach npm only through a proxy)", async () => {
    // A stand-in npm first on the PATH the install is given: it prints what it was handed.
    const npm = join(root, "bin", "npm");
    writeFileSync(npm, '#!/bin/sh\necho "https=$HTTPS_PROXY lower=$https_proxy no=$NO_PROXY home=$HOME"\necho "installing $3"\n');
    chmodSync(npm, 0o755);
    const from = { HTTPS_PROXY: "http://egress-proxy:8888", https_proxy: "http://egress-proxy:8888", NO_PROXY: "localhost,127.0.0.1", SECRET_TOKEN: "never-passed" };
    const b = box([{ id: "antigravity", name: "Antigravity", command: "agy", install: "", login: true, installed: false }, { ...CLAUDE_SCAN, installed: false }]);
    b.scans.push([{ ...CLAUDE_SCAN, version: "0.107.0" }]);
    const jobs = new CliJobs({ ...b.host, install: (command, onOutput) => runShared(root, command, { from, onOutput: (_stream, text) => onOutput(text) }) }, b.clock);
    await jobs.install("claude-code", "admin:mira");
    const job = await ended(jobs, "claude-code");
    expect(job.phase).toBe("done");
    expect(job.output).toEqual([`https=http://egress-proxy:8888 lower=http://egress-proxy:8888 no=localhost,127.0.0.1 home=${join(root, "home")}`, `installing ${PKG}`]);
    expect(job.output.join("\n")).not.toContain("never-passed");
  });

  test("with no proxy set, none is made up", async () => {
    const out = join(root, "env.txt");
    const ran = await runShared(root, ["sh", "-c", `env > ${out}`], { from: { LANG: "C.UTF-8" } });
    expect(ran.exitCode).toBe(0);
    expect(readFileSync(out, "utf8")).not.toMatch(/proxy=/i);
  });
});

describe("where a shared install looks for npm", () => {
  let machine = "";
  let nouride = "";
  const program = (path: string, body: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  /** Runs `npm` as the Install button does, and answers with what it printed. */
  const npm = async (from: Record<string, string>) => {
    let said = "";
    const ran = await runShared(nouride, ["npm", "--version"], { from, onOutput: (_stream, text) => void (said += text) });
    return { exitCode: ran.exitCode, said: said.trim() };
  };

  beforeEach(() => {
    machine = mkdtempSync(join(tmpdir(), "cli-jobs-npm-"));
    nouride = join(machine, "someone", "nouride", ".nouride");
    mkdirSync(join(nouride, "bin"), { recursive: true });
  });
  afterEach(() => rmSync(machine, { recursive: true, force: true }));

  test("on a person's own machine, Homebrew's folder too, which the daemon has on its PATH", async () => {
    program(join(machine, "homebrew", "bin", "npm"), "echo homebrew");
    program(join(machine, "homebrew", "bin", "node"), "exit 1");
    expect(await npm({ HOME: join(machine, "someone"), PATH: `${join(machine, "homebrew", "bin")}:/usr/bin:/bin` })).toEqual({ exitCode: 0, said: "homebrew" });
  });

  test.each([".proto/shims", ".volta/bin", ".local/share/mise/shims", ".asdf/shims"])("Node from a version manager in ~/%s: the npm beside the Node.js that runs", async (shims) => {
    const home = join(machine, "someone");
    const real = join(home, "versions", "24", "bin");
    // A version manager's commands read its settings in the person's home, and fail under any other.
    for (const name of ["node", "npm"]) program(join(home, shims, name), `[ "$HOME" = "${home}" ] || exit 9\nexec "${join(real, name)}" "$@"`);
    program(join(real, "node"), `echo "${join(real, "node")}"`);
    program(join(real, "npm"), "echo real");
    expect(await npm({ HOME: home, PATH: `${join(home, shims)}:/usr/bin:/bin` })).toEqual({ exitCode: 0, said: "real" });
    // Not on the PATH, as for a service on a Mac: looked in all the same, behind the system's own.
    program(join(home, shims, "theirs-alone"), "exit 0");
    expect((await runShared(nouride, ["theirs-alone"], { from: { HOME: home, PATH: "/usr/bin:/bin" } })).exitCode).toBe(0);
  });

  test("a service looks in the system's folders alone: nothing of the PATH it was started with", async () => {
    program(join(machine, "elsewhere", "npm"), "echo elsewhere");
    for (const home of [join(nouride, "home"), dirname(nouride)]) {
      expect((await npm({ HOME: home, PATH: `${join(machine, "elsewhere")}:/usr/bin:/bin` })).said).not.toBe("elsewhere");
    }
  });
});

describe("the job's routes", () => {
  const TOKEN = "control-token-for-tests-0000000000";
  const OPERATOR_PASSWORD = "operator-password-1";
  let dir = "";
  let db: SqliteDb;
  let app: Hono;
  let b: Box;
  let audit: AuditLog;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "cli-jobs-routes-"));
    db = openDatabase(join(dir, "t.db"));
    await migrate(db);
    const users = new UserStore({ db, passwords: cheapPasswords });
    await users.create({ username: "opal", password: OPERATOR_PASSWORD, role: "operator", createdBy: "test" });
    b = box();
    b.scans.push([{ ...CLAUDE_SCAN, version: "0.100.0" }]);
    audit = new AuditLog(db);
    const jobs = new CliJobs({ ...b.host, audit }, b.clock);
    app = new Hono();
    mountControlRoutes(app, {
      ctx: { config: structuredClone(DEFAULT_CONFIG), db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 1, providerErrors: new Map() },
      token: TOKEN,
      audit,
      users,
      files: {},
      registry: { all: () => [agent("nix", "claude-code")], get: () => undefined },
      externalAgents: { jobs },
    } as unknown as ControlDeps);
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const call = (method: string, path: string, body?: unknown, cookie?: string) =>
    app.request(`/api/control${path}`, { method, headers: { ...(cookie ? { cookie } : { "x-nouride-token": TOKEN }), "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }, { clientAddress: "203.0.113.10" });

  test("an admin starts an update and reads it to its end; the audit has both, with who", async () => {
    const started = (await (await call("POST", "/external-clis/claude-code/update", {})).json()) as { job: { phase: string } };
    expect(started.job.phase).toBe("waiting");
    await eventually(() => b.order.includes("check claude-code nix"), 4_000, "the check");
    const read = async () => ((await (await call("GET", "/external-clis/claude-code/job")).json()) as { job: { phase: string } | null }).job;
    let job = await read();
    for (let tries = 0; job?.phase !== "done" && tries < 50; tries += 1) job = await read();
    expect(job?.phase).toBe("done");
    audit.flush();
    const rows = db.prepare("SELECT action, actor, details FROM audit_log WHERE action = 'cli_updated' ORDER BY rowid").all() as { action: string; actor: string; details: string }[];
    expect(rows.map((row) => [row.actor, JSON.parse(row.details).stage])).toEqual([["cli", "started"], ["cli", "done"]]);
  });

  test("an operator starts nothing and reads nothing; a version that is not text is refused", async () => {
    const login = await call("POST", "/auth/login", { username: "opal", password: OPERATOR_PASSWORD });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    expect((await call("POST", "/external-clis/claude-code/update", {}, cookie)).status).toBe(403);
    expect((await call("POST", "/external-clis/claude-code/install", {}, cookie)).status).toBe(403);
    expect((await call("POST", "/external-clis/claude-code/uninstall", {}, cookie)).status).toBe(403);
    expect((await call("GET", "/external-clis/claude-code/job", undefined, cookie)).status).toBe(403);
    expect((await call("POST", "/external-clis/claude-code/update", { version: 1 })).status).toBe(400);
    expect(b.order).toEqual([]);
  });

  test("a refusal is said in plain words with its status", async () => {
    const answer = await call("POST", "/external-clis/vim/install", {});
    expect(answer.status).toBe(404);
    expect(await answer.json()).toMatchObject({ plain: "Nouride does not know that coding CLI. Reload the page." });
  });

  test("an admin's uninstall of a CLI that is not Nouride's to remove is refused, in a person's words", async () => {
    // The routes' scan has Claude Code installed, and not by Nouride: no `uninstalls` on it.
    const answer = await call("POST", "/external-clis/claude-code/uninstall", {});
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ plain: "Nouride did not install Claude Code here, so it does not remove it. Whoever runs this server needs to do it." });
    expect(b.order.filter((step) => step !== "scan")).toEqual([]);
  });

  test("an admin's uninstall of one Nouride installed starts the job, read to its end and audited with who", async () => {
    b.scans = [[{ ...CLAUDE_SCAN, installs: true, uninstalls: true }], [{ ...CLAUDE_SCAN, installed: false }]];
    const started = (await (await call("POST", "/external-clis/claude-code/uninstall", {})).json()) as { job: { action: string; phase: string } };
    expect(started.job).toMatchObject({ action: "uninstall", phase: "waiting" });
    const read = async () => ((await (await call("GET", "/external-clis/claude-code/job")).json()) as { job: { phase: string } | null }).job;
    let job = await read();
    for (let tries = 0; job?.phase !== "done" && tries < 50; tries += 1) job = await read();
    expect(job?.phase).toBe("done");
    audit.flush();
    const rows = db.prepare("SELECT actor, details FROM audit_log WHERE action = 'cli_uninstalled' ORDER BY rowid").all() as { actor: string; details: string }[];
    expect(rows.map((row) => [row.actor, JSON.parse(row.details).stage])).toEqual([["cli", "started"], ["cli", "done"]]);
  });
});
