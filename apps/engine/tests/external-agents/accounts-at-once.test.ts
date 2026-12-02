/**
 * The coding CLIs' accounts, listed at once (`ExternalAgents.accountList`, `profilesNow`).
 *
 * Measured on a live box of four agents and eight accounts: the list took ten seconds with nothing kept, at the first
 * look in ten minutes and after every restart. It waited for every agent's CLI to be asked about every account that
 * CLI has, one after another, where the list shows only the account each agent answers with. Through the service that
 * runs, with a CLI whose status words a test holds open: the list answers before the CLI does, asks one account an
 * agent, and after a restart says what was found before.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { LoadedAgent } from "@nouride/shared";
import { cliAccountsState, cliSignInChecksState } from "@/commons/daemon-state.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { stateRows } from "../helpers.ts";
import { eventually } from "../wait.ts";

const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A CLI that keeps each account's sign-in in a folder of the agent's, and says whether it is signed in by its status words. */
const ROW = { id: "solo", name: "Solo CLI", command: "solo", args: [], install: "it is a test", versionArgs: ["--version"], profileEnv: "SOLO_HOME", instructionFile: "AGENTS.md", status: ["status"], login: ["login"] } as unknown as CliRow;

/**
 * One install: its folder and what it keeps across a restart. `boot()` is a process over it, with the CLI's status
 * words answered by the test: every ask waits at `gate` until `open()`, and says signed out.
 */
function install() {
  const dir = mkdtempSync(join(tmpdir(), "accounts-at-once-"));
  dirs.push(dir);
  const state = stateRows();
  let clock = 5_000_000;
  const agent = (id: string, profile: string): LoadedAgent => {
    mkdirSync(privateWorkspace(dir, id), { recursive: true });
    return { config: { id, displayName: id[0]!.toUpperCase() + id.slice(1), external: { cli: "solo", profile } }, persona: { identity: "" }, dir } as unknown as LoadedAgent;
  };
  const boot = () => {
    /** Which agent each status command was run as, in order. */
    const ran: string[] = [];
    let open!: () => void;
    const gate = new Promise<void>((done) => void (open = done));
    const service = new ExternalAgents({
      rows: () => [ROW],
      workspaceDir: () => dir,
      secretsFor: () => ({}),
      sessions: { load: () => ({}), save: () => {} },
      scan: async (row) => ({ id: row.id, name: row.name, command: row.command, installed: true, version: "1.0", install: row.install, login: true }),
      accounts: { file: cliAccountsState(state), tokens: { get: () => undefined, set: async () => {}, delete: async () => true } },
      signInChecks: cliSignInChecksState(state),
      now: () => clock,
      run: (async (_cmd: string[], opts: { agent?: string }) => {
        ran.push(opts.agent ?? "");
        await gate;
        return { exitCode: 1, stdout: "", stderr: "", timedOut: false };
      }) as never,
    });
    services.push(service);
    return { service, ran, open: () => open() };
  };
  return { boot, agent, pass: (ms: number) => void (clock += ms), now: () => clock };
}

/** The agents of the CLI's accounts as the list says them, by agent id. */
const listed = async (service: ExternalAgents, agents: LoadedAgent[], fresh = false) =>
  Object.fromEntries((await service.accountList(agents, fresh))[0]!.accounts.flatMap((account) => account.agents.map((one) => [one.id, one])));

describe("the list of accounts", () => {
  test("answers before any CLI has: each agent being asked, with no answer made up for it", async () => {
    const box = install();
    const agents = [box.agent("nix", "work"), box.agent("nox", "home")];
    const { service, ran } = box.boot();
    // The CLI's status words are held open: a list that waited for them would not come back.
    const now = await listed(service, agents);
    expect(now).toEqual({ nix: { id: "nix", name: "Nix", signedIn: null, checking: true }, nox: { id: "nox", name: "Nox", signedIn: null, checking: true } });
    await eventually(() => ran.length === 2, 2_000, "both CLIs asked");
  });

  test("asks one account an agent, the one it answers with, however many its CLI has", async () => {
    const box = install();
    const agents = [box.agent("nix", "work"), box.agent("nox", "home")];
    const { service, ran, open } = box.boot();
    // Four accounts of the CLI: every agent was asked about each of them, a CLI started for each.
    for (const account of ["work", "home", "team", "spare"]) service.accounts.add("solo", account);
    await listed(service, agents);
    open();
    // Each agent's answer waited for, then the list read again: nothing more is asked by either.
    for (const one of agents) await service.profiles(one).then(() => undefined);
    ran.length = 0;
    await listed(service, agents);
    await new Promise((done) => setImmediate(done));
    expect(ran).toEqual([]);
  });

  test("says what each CLI answered once it has, with when, and asks nothing again while that stands", async () => {
    const box = install();
    const agents = [box.agent("nix", "work")];
    const { service, ran, open } = box.boot();
    await listed(service, agents);
    open();
    await eventually(() => ran.length === 1, 2_000, "the CLI asked");
    // The answer is kept a turn of the loop after the CLI gave it.
    for (let turn = 0; turn < 20 && (await listed(service, agents)).nix!.checking; turn += 1) await new Promise((done) => setImmediate(done));
    expect(await listed(service, agents)).toEqual({ nix: { id: "nix", name: "Nix", signedIn: false, checkedAt: box.now() } });
    box.pass(9 * 60_000);
    await listed(service, agents);
    expect(ran).toEqual(["nix"]);
  });

  test("asked fresh shows the answer before while every CLI is asked again", async () => {
    const box = install();
    const agents = [box.agent("nix", "work")];
    const first = box.boot();
    first.open();
    await listed(first.service, agents);
    await eventually(() => first.ran.length === 1, 2_000, "the CLI asked");
    for (let turn = 0; turn < 20 && (await listed(first.service, agents)).nix!.checking; turn += 1) await new Promise((done) => setImmediate(done));
    const found = box.now();
    box.pass(60_000);
    expect(await listed(first.service, agents, true)).toEqual({ nix: { id: "nix", name: "Nix", signedIn: false, checkedAt: found, checking: true } });
    await eventually(() => first.ran.length === 2, 2_000, "asked again");
  });
});

describe("after a restart", () => {
  test("the list says what was found before, and when, without waiting for a CLI", async () => {
    const box = install();
    const agents = [box.agent("nix", "work"), box.agent("nox", "home")];
    const before = box.boot();
    before.open();
    for (const one of agents) await before.service.profiles(one);
    const found = box.now();
    await before.service.stopAll();

    // The next process, two minutes later: its CLIs' status words held open, and nothing in its memory.
    box.pass(120_000);
    const after = box.boot();
    expect(await listed(after.service, agents)).toEqual({ nix: { id: "nix", name: "Nix", signedIn: false, checkedAt: found }, nox: { id: "nox", name: "Nox", signedIn: false, checkedAt: found } });
    // What it kept still stands: no CLI is asked.
    await new Promise((done) => setImmediate(done));
    expect(after.ran).toEqual([]);

    // Past its standing, it is shown all the same, and asked again behind.
    box.pass(10 * 60_000);
    expect((await listed(after.service, agents)).nix).toEqual({ id: "nix", name: "Nix", signedIn: false, checkedAt: found, checking: true });
  });
});

describe("an agent's own accounts", () => {
  test("are listed at once, the one in use first, each as last found, and asked one at a time", async () => {
    const box = install();
    const nix = box.agent("nix", "work");
    const { service, ran, open } = box.boot();
    service.accounts.add("solo", "home");
    expect(service.profilesNow(nix)).toEqual([
      { name: "work", inUse: true, signedIn: null, reason: null, checking: true },
      { name: "home", inUse: false, signedIn: null, reason: null, checking: true },
    ]);
    // One at a time for the agent: each ask may start a CLI of a few hundred MB.
    await new Promise((done) => setImmediate(done));
    expect(ran).toEqual(["nix"]);
    open();
    await eventually(() => ran.length === 2, 2_000, "the second asked after the first");
    for (let turn = 0; turn < 20 && service.profilesNow(nix).some((profile) => profile.checking); turn += 1) await new Promise((done) => setImmediate(done));
    expect(service.profilesNow(nix).map((profile) => [profile.name, profile.signedIn, profile.checking ?? false, typeof profile.checkedAt])).toEqual([
      ["work", false, false, "number"],
      ["home", false, false, "number"],
    ]);
  });
});
