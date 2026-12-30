/**
 * Coding-CLI accounts (0.8.1): a CLI with a shared sign-in signs an account in once — its token kept in the secret
 * store, never shown — and every agent on the account then answers; any other CLI's account is signed in once per
 * agent. Sign-ins are kept in one place, apart from which account an agent uses.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { spawnInteractive } from "@nouride/runtime";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { CliAccounts } from "@/modules/external-agents/accounts.ts";
import { cliAccountsState } from "@/commons/daemon-state.ts";
import { stateRows } from "../helpers.ts";
import { eventually } from "../wait.ts";

const FAKE_SETUP = join(import.meta.dir, "fixtures/fake-setup-token.ts");
const FAKE_RAW_SETUP = join(import.meta.dir, "fixtures/fake-raw-setup-token.ts");
const FAKE_CLI = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SHARED: CliRow = {
  id: "fake",
  name: "Fake CLI",
  command: process.execPath,
  args: [FAKE_CLI],
  install: "it is a test",
  versionArgs: ["--version"],
  profileEnv: "FAKE_HOME",
  instructionFile: "AGENTS.md",
  // Signed in where the variable carries the account's token.
  status: ["-e", "process.exit(process.env.FAKE_TOKEN ? 0 : 1)"],
  sharedLogin: { args: [FAKE_SETUP], env: "FAKE_TOKEN", tokenPrefix: "fk-tok-" },
};
/**
 * One whose sign-in is a file in its folder, as Codex's is. It fails where the accounts' folder holds `fail` (three up
 * from the profile folder it signs in: the account's sign-in HOME, the CLI's, the accounts').
 */
const SOLO_LOGIN = `const fs = require("fs"); if (fs.existsSync(process.env.FAKE_HOME + "/../../../fail")) { console.log("refused"); process.exit(1); } fs.writeFileSync(process.env.FAKE_HOME + "/auth.json", "solo-token-1"); console.log("signed in")`;
const PER_AGENT: CliRow = { ...SHARED, id: "solo", name: "Solo CLI", sharedLogin: undefined, login: ["-e", SOLO_LOGIN], status: ["-e", "process.exit(1)"] } as CliRow;
/** One whose sign-in is a terminal UI in raw mode, as Claude Code's `setup-token` is. */
const RAW: CliRow = { ...SHARED, id: "raw", name: "Raw CLI", sharedLogin: { args: [FAKE_RAW_SETUP], env: "FAKE_TOKEN", tokenPrefix: "fk-tok-" } };
const RAW_NO_TOKEN: CliRow = { ...RAW, id: "bare", name: "Bare CLI", sharedLogin: { args: [FAKE_RAW_SETUP, "--no-token"], env: "FAKE_TOKEN", tokenPrefix: "fk-tok-" } };

/** On pipes, unless `terminal`: then in `script(1)`'s terminal, as the daemon runs a sign-in. */
function setup(terminal = false) {
  const dir = mkdtempSync(join(tmpdir(), "external-accounts-"));
  dirs.push(dir);
  const secrets = new Map<string, string>();
  const audits: { action: string; actor?: string; details?: Record<string, unknown> }[] = [];
  const service = new ExternalAgents({
    rows: () => [SHARED, PER_AGENT, RAW, RAW_NO_TOKEN],
    workspaceDir: () => dir,
    secretsFor: () => ({}),
    sessions: { load: () => ({}), save: () => {} },
    scan: async (row) => ({ id: row.id, name: row.name, command: row.command, installed: true, version: "1.0", install: row.install, login: true }),
    // Pipes: what it exits with is its own.
    ...(terminal ? {} : { interactive: (cmd: string[], opts: Parameters<typeof spawnInteractive>[1]) => spawnInteractive(cmd, { ...opts, tty: false }) }),
    accounts: {
      file: cliAccountsState(stateRows()),
      tokens: { get: (name) => secrets.get(name), set: async (name, value) => void secrets.set(name, value), delete: async (name) => secrets.delete(name) },
    },
    audit: { record: (entry) => void audits.push(entry) },
  });
  services.push(service);
  const agent = (id: string, cli: string, profile: string, accounts?: string[]) => {
    mkdirSync(privateWorkspace(dir, id), { recursive: true });
    return { config: { id, displayName: id[0]!.toUpperCase() + id.slice(1), external: { cli, profile, accounts } }, persona: { identity: "" }, dir } as unknown as LoadedAgent;
  };
  return { service, secrets, agent, audits, dir };
}

describe("coding-CLI accounts", () => {
  test("a shared account signs in once: its token kept, never shown, and every agent on it can answer", async () => {
    const { service, secrets, agent, audits } = setup();
    const agents = [agent("nix", "fake", "team"), agent("nox", "fake", "team")];
    // Each agent's CLI asked and answered first: the list says what was last found, and waits for no CLI itself.
    for (const one of agents) await service.profiles(one);
    const before = (await service.accountList(agents)).find((cli) => cli.id === "fake")!;
    expect(before.shared).toBe(true);
    const found = (signedIn: boolean) => [{ id: "nix", name: "Nix", signedIn, checkedAt: expect.any(Number) }, { id: "nox", name: "Nox", signedIn, checkedAt: expect.any(Number) }];
    expect(before.accounts).toEqual([{ name: "team", signedIn: false, agents: found(false) }]);

    service.startAccountLogin("fake", "team", "ada");
    await eventually(() => (service.login("@fake/team")?.output ?? "").includes("paste the code"), 10_000, "the sign-in to ask for its code");
    expect(service.login("@fake/team")?.links).toEqual(["https://login.example.test/token?c=1"]);
    await service.answerLogin("@fake/team", "CODE123");
    // The first part of the token, on its own: already hidden.
    await eventually(() => (service.login("@fake/team")?.output ?? "").includes("Your token"), 10_000, "the token's first part");
    expect(service.login("@fake/team")!.output).not.toContain("AAAABBBB");
    await service.answerLogin("@fake/team", "more");
    // Its second part too, which arrives without the prefix in front of it: it showed on the page (0.8.1).
    await eventually(() => (service.login("@fake/team")?.output ?? "").includes("Store it safely"), 10_000, "the token's second part");
    expect(service.login("@fake/team")!.output).not.toContain("CCCCDDDD");
    await eventually(() => service.login("@fake/team")?.running === false, 10_000, "the sign-in to end");
    await eventually(() => secrets.has("cli-fake-team"), 4_000, "the token kept");
    expect(secrets.get("cli-fake-team")).toBe("fk-tok-AAAABBBBCCCCDDDDEEEEFFFF");
    // What the page sees has no token in it, even where it arrived in two pieces.
    const shown = service.login("@fake/team")!.output;
    expect(shown).not.toContain("AAAABBBB");
    expect(shown).not.toContain("CCCCDDDD");
    expect(shown).toContain("[saved to Nouride's secret store]");

    // Audited with who started it, the CLI and the account — and no part of the token (0.8.9).
    await eventually(() => audits.length > 0, 4_000, "the sign-in audited");
    expect(audits).toEqual([{ action: "cli_account_signed_in", actor: "ada", details: { cli: "fake", account: "team" } }]);
    for (const part of ["fk-tok", "AAAABBBB", "CCCCDDDD", "EEEEFFFF"]) expect(JSON.stringify(audits)).not.toContain(part);

    // What was found of the account before its sign-in is forgotten with it: until its CLIs are asked again, the
    // list has no answer for its agents, and says they are being asked. Not "not signed in", which was true before.
    const during = (await service.accountList(agents)).find((cli) => cli.id === "fake")!;
    expect(during.accounts).toEqual([{ name: "team", signedIn: true, agents: [{ id: "nix", name: "Nix", signedIn: null, checking: true }, { id: "nox", name: "Nox", signedIn: null, checking: true }] }]);
    for (const one of agents) await service.profiles(one);
    const after = (await service.accountList(agents)).find((cli) => cli.id === "fake")!;
    expect(after.accounts).toEqual([{ name: "team", signedIn: true, agents: found(true) }]);
  });

  test("a sign-in drawn in raw mode gets its answer as Enter: the code is taken, and the token kept, never shown (0.8.8)", async () => {
    // Ended with a line feed, Claude Code's `setup-token` took the code into its field and never submitted it.
    const { service, secrets, agent } = setup(true);
    service.startAccountLogin("raw", "team", "ada");
    await eventually(() => (service.login("@raw/team")?.output ?? "").includes("Paste code here if prompted >"), 10_000, "the sign-in to ask for its code");
    // Each space drawn as a jump to a column, read as a space.
    expect(service.login("@raw/team")!.output).toContain(" Open https://login.example.test/token?c=1 and sign in");
    expect(service.login("@raw/team")!.links).toEqual(["https://login.example.test/token?c=1"]);
    await service.answerLogin("@raw/team", "CODE123");
    await eventually(() => service.login("@raw/team")?.running === false, 10_000, "the sign-in to end");
    const view = service.login("@raw/team")!;
    expect(view).toMatchObject({ exitCode: 0, signedIn: true, stopped: false });
    // Drawn over the prompt's row with a cell skipped: read as a stream, its tail showed without its prefix.
    expect(view.output).not.toContain("AAAABBBB");
    expect(view.output).toContain(" [saved to Nouride's secret store]\n Store it safely.");
    await eventually(() => secrets.has("cli-raw-team"), 4_000, "the token kept");
    expect(secrets.get("cli-raw-team")).toBe("fk-tok-AAAABBBBCCCCDDDDEEEEFFFF");
    const after = (await service.accountList([agent("nix", "raw", "team")], true)).find((cli) => cli.id === "raw")!;
    expect(after.accounts[0]).toMatchObject({ name: "team", signedIn: true });
  });

  test("a code it turns down says so on the page, Enter alone asks again, and the right one then signs in (0.8.8)", async () => {
    const { service, secrets } = setup(true);
    service.startAccountLogin("raw", "team", "ada");
    await eventually(() => (service.login("@raw/team")?.output ?? "").includes("Paste code here if prompted >"), 10_000, "the code asked for");
    await service.answerLogin("@raw/team", "nope");
    await eventually(() => (service.login("@raw/team")?.output ?? "").includes(" OAuth error: Request failed with status code 400"), 10_000, "the refusal");
    expect(service.login("@raw/team")).toMatchObject({ running: true, signedIn: false });
    expect(service.login("@raw/team")!.output).toContain(" Press Enter to retry.");
    await service.answerLogin("@raw/team", "");
    await eventually(() => !(service.login("@raw/team")?.output ?? "").includes("OAuth error"), 10_000, "it to ask again");
    expect(service.login("@raw/team")!.output).toContain(" Paste code here if prompted >");
    await service.answerLogin("@raw/team", "CODE123");
    await eventually(() => service.login("@raw/team")?.running === false, 10_000, "the sign-in to end");
    expect(service.login("@raw/team")).toMatchObject({ exitCode: 0, signedIn: true });
    await eventually(() => secrets.has("cli-raw-team"), 4_000, "the token kept");
  });

  test("one that ends 0 with no token in what it printed is not signed in, and says nothing was kept (0.8.8)", async () => {
    // The page showed nothing at all, as though it had worked, and the account stayed signed out.
    const { service, secrets, audits } = setup(true);
    service.startAccountLogin("bare", "team", "ada");
    await eventually(() => (service.login("@bare/team")?.output ?? "").includes("Paste code here if prompted >"), 10_000, "the code asked for");
    await service.answerLogin("@bare/team", "CODE123");
    await eventually(() => service.login("@bare/team")?.running === false, 10_000, "the sign-in to end");
    const view = service.login("@bare/team")!;
    expect(view).toMatchObject({ exitCode: 0, signedIn: false, stopped: false });
    expect(view.output).toContain("Nouride found no token in what it printed, so nothing was kept. Start the sign-in again.");
    expect(secrets.size).toBe(0);
    // Nothing kept, nothing audited as signed in.
    expect(audits).toEqual([]);
  });

  test("a wrong code keeps nothing", async () => {
    const { service, secrets } = setup();
    service.startAccountLogin("fake", "team", "ada");
    await eventually(() => (service.login("@fake/team")?.output ?? "").includes("paste the code"), 10_000, "the code asked for");
    await service.answerLogin("@fake/team", "nope");
    await eventually(() => service.login("@fake/team")?.running === false, 10_000, "the sign-in to end");
    expect(secrets.size).toBe(0);
  });

  test("a CLI whose sign-in is files is signed in on the account too, and its agents take it as their CLI starts", async () => {
    const { service, agent, audits, dir } = setup();
    const coder = agent("coder", "solo", "work");
    const before = (await service.accountList([coder])).find((cli) => cli.id === "solo")!;
    expect(before.shared).toBe(false);
    expect(before.accounts[0]).toMatchObject({ name: "work", signedIn: false });

    service.startAccountLogin("solo", "work", "ada");
    await eventually(() => service.login("@solo/work")?.running === false, 10_000, "the sign-in to end");
    expect(service.login("@solo/work")).toMatchObject({ exitCode: 0, signedIn: true });
    expect(audits).toEqual([{ action: "cli_account_signed_in", actor: "ada", details: { cli: "solo", account: "work" } }]);
    expect((await service.accountList([coder])).find((cli) => cli.id === "solo")!.accounts[0]).toMatchObject({ name: "work", signedIn: true });

    // The agent's CLI, started on the account, finds the account's sign-in in its own folder.
    await service.connection(coder);
    expect(readFileSync(join(privateWorkspace(dir, "coder"), ".cli", "solo", "work", "auth.json"), "utf8")).toBe("solo-token-1");
  });

  test("after a turn, a token its CLI refreshed is the account's; its own CLI is not started again for it, another's is", async () => {
    const { service, agent, dir } = setup();
    const coder = agent("coder", "solo", "work");
    const nox = agent("nox", "solo", "work");
    service.startAccountLogin("solo", "work", "ada");
    await eventually(() => service.login("@solo/work")?.running === false, 10_000, "the sign-in to end");
    const coders = await service.connection(coder);
    const noxes = await service.connection(nox);
    writeFileSync(join(privateWorkspace(dir, "coder"), ".cli", "solo", "work", "auth.json"), "solo-token-2, refreshed");
    await service.keepSignIn("coder");
    expect(readFileSync(join(dir, ".cli-accounts", "solo", "work", "profile", "auth.json"), "utf8")).toBe("solo-token-2, refreshed");
    expect(await service.connection(coder)).toBe(coders);
    // Nox's CLI runs on the older one, which the account has renewed since: said, so a turn of its refused as signed
    // out is started again on the newer one and not left for a person to sign in. Coder's own is the newest.
    expect([service.signInRenewed("coder"), service.signInRenewed("nox")]).toEqual([false, true]);
    // Nox's turn ends on its older copy, unchanged: it is not written over what Coder's CLI renewed.
    await service.keepSignIn("nox");
    expect(readFileSync(join(dir, ".cli-accounts", "solo", "work", "profile", "auth.json"), "utf8")).toBe("solo-token-2, refreshed");
    // Nox's CLI started with the older one: started again, and given the newest.
    expect(await service.connection(nox)).not.toBe(noxes);
    expect(readFileSync(join(privateWorkspace(dir, "nox"), ".cli", "solo", "work", "auth.json"), "utf8")).toBe("solo-token-2, refreshed");
    expect(service.signInRenewed("nox")).toBe(false);
  });

  test("an account signed in anew during a turn keeps the new sign-in, not the old one's renewed token", async () => {
    const { service, agent, dir } = setup();
    const coder = agent("coder", "solo", "work");
    service.startAccountLogin("solo", "work", "ada");
    await eventually(() => service.login("@solo/work")?.running === false, 10_000, "the first sign-in to end");
    await service.connection(coder);
    service.startAccountLogin("solo", "work", "ada");
    await eventually(() => service.login("@solo/work")?.running === false, 10_000, "the second sign-in to end");
    writeFileSync(join(privateWorkspace(dir, "coder"), ".cli", "solo", "work", "auth.json"), "the old sign-in's, refreshed");
    await service.keepSignIn("coder");
    expect(readFileSync(join(dir, ".cli-accounts", "solo", "work", "profile", "auth.json"), "utf8")).toBe("solo-token-1");
  });

  test("a token its CLI renewed before the agent moves to its next account is kept for the account it is of", async () => {
    const { service, agent, dir } = setup();
    for (const account of ["work", "spare"]) {
      service.startAccountLogin("solo", account, "ada");
      await eventually(() => service.login(`@solo/${account}`)?.running === false, 10_000, "the sign-in to end");
    }
    const coder = agent("coder", "solo", "work", ["work", "spare"]);
    await service.connection(coder, "default");
    const its = join(privateWorkspace(dir, "coder"), ".cli", "solo", "work", "auth.json");
    writeFileSync(its, "work's, renewed");
    // Refused at its limit in the same turn: its CLI is started again on the next, whose sign-in goes into that folder.
    service.rotation.marked(PER_AGENT, { id: "coder", name: "Coder", external: coder.config.external! }, "work", { until: Date.now() + 3_600_000, known: true }, "default");
    writeFileSync(join(dir, ".cli-accounts", "solo", "spare", "profile", "auth.json"), "spare's");
    await service.connection(coder, "default");
    expect(readFileSync(its, "utf8")).toBe("spare's");
    const kept = (account: string) => readFileSync(join(dir, ".cli-accounts", "solo", account, "profile", "auth.json"), "utf8");
    expect([kept("work"), kept("spare")]).toEqual(["work's, renewed", "spare's"]);
  });

  test("a sign-in that fails leaves the account's sign-in as it was", async () => {
    const { service, agent, dir } = setup();
    service.startAccountLogin("solo", "work", "ada");
    await eventually(() => service.login("@solo/work")?.running === false, 10_000, "the first sign-in to end");
    writeFileSync(join(dir, ".cli-accounts", "fail"), "");
    service.startAccountLogin("solo", "work", "ada");
    await eventually(() => service.login("@solo/work")?.running === false, 10_000, "the second sign-in to end");
    expect(service.login("@solo/work")).toMatchObject({ exitCode: 1, signedIn: false });
    expect((await service.accountList([agent("coder", "solo", "work")])).find((cli) => cli.id === "solo")!.accounts[0]).toMatchObject({ signedIn: true });
  });

  test("a CLI with no sign-in Nouride can run is refused one on the account, saying so", () => {
    const { service } = setup();
    expect(() => service.startAccountLogin("nope", "work", "ada")).toThrow("nope has no sign-in Nouride can run");
  });

  test("an account is added before any agent uses it, and removed only once none does", async () => {
    const { service, secrets, agent } = setup();
    expect(service.accounts.add("fake", "Not A Name")).toEqual({ ok: false, error: "An account's name is lowercase letters, digits and dashes, at most 24." });
    expect(service.accounts.add("fake", "spare")).toEqual({ ok: true });
    expect((await service.accountList([])).find((cli) => cli.id === "fake")!.accounts.map((account) => account.name)).toEqual(["spare"]);
    secrets.set("cli-fake-spare", "fk-tok-x");
    const nix = agent("nix", "fake", "spare");
    expect(await service.accounts.remove("fake", "spare", [nix])).toEqual({ ok: false, error: "Nix uses it. Move it to another account first.", users: ["Nix"], todo: "Move it to another account first." });
    expect(await service.accounts.remove("fake", "spare", [])).toEqual({ ok: true, tokenRemoved: true });
    expect(secrets.has("cli-fake-spare")).toBe(false);
    // Removed again, nothing was kept to remove — what the audit row says (0.8.9).
    expect(await service.accounts.remove("fake", "spare", [])).toEqual({ ok: true, tokenRemoved: false });
  });

  test("an account an agent only moves on to at its limit is listed as its next, and is not removed", async () => {
    const { service, secrets, agent } = setup();
    service.accounts.add("fake", "work");
    secrets.set("cli-fake-work", "fk-tok-x");
    const nix = agent("nix", "fake", "default");
    nix.config.external!.accounts = ["default", "work"];
    const listed = (await service.accountList([nix])).find((cli) => cli.id === "fake")!.accounts;
    expect(listed.map((account) => [account.name, account.agents.map((one) => one.id), account.next])).toEqual([["default", ["nix"], undefined], ["work", [], [{ id: "nix", name: "Nix" }]]]);
    const todo = "Take it off that agent's accounts on the Brain tab first.";
    expect(await service.accounts.remove("fake", "work", [nix])).toEqual({ ok: false, error: `Nix uses it. ${todo}`, users: ["Nix"], todo });
    expect(secrets.has("cli-fake-work")).toBe(true);
  });

  test("a token the store would not delete is said, not thrown: the account is off the list already (Nox's review, N5)", async () => {
    const file = cliAccountsState(stateRows());
    const accounts = new CliAccounts({ file, tokens: { get: () => "fk-tok-x", set: async () => {}, delete: async () => { throw new Error("secrets.json: read-only file system"); } } });
    accounts.add("fake", "spare");
    expect(await accounts.remove("fake", "spare", [])).toEqual({ ok: true, tokenRemoved: false, tokenError: "secrets.json: read-only file system" });
    expect(file.load()).toEqual({ fake: [] });
  });

  test("each account's kept token is named as the secret store names it, with whose sign-in it is; one with no token is not", () => {
    // What the Secrets page says uses it: unsaid, the token read as a secret nothing needs.
    const accounts = new CliAccounts({ file: { load: () => ({ fake: ["default", "work"] }), save: () => {} }, tokens: { get: (name) => (name === "cli-fake-default" ? "fk-tok-x" : undefined), set: async () => {}, delete: async () => true } });
    const row = { id: "fake", name: "Fake CLI", install: "", sharedLogin: { args: [], env: "FAKE_TOKEN", tokenPrefix: "fk-" } } as unknown as CliRow;
    const files = { id: "other", name: "Other CLI", install: "" } as unknown as CliRow;
    expect(accounts.tokenSecrets([row, files])).toEqual([{ name: "cli-fake-default", usedBy: "Fake CLI's sign-in (account default)" }]);
  });

  test("listed: every account an agent moves through, the limits each is at, and where an agent is now", async () => {
    const accounts = new CliAccounts({ file: { load: () => ({ fake: ["spare"] }), save: () => {} }, tokens: { get: (name) => (name === "cli-fake-work" ? undefined : "fk-tok-x"), set: async () => {}, delete: async () => true } });
    const row = { id: "fake", name: "Fake CLI", install: "", sharedLogin: { args: [], env: "FAKE_TOKEN", tokenPrefix: "fk-" } } as unknown as CliRow;
    const nix = { config: { id: "nix", displayName: "Nix", external: { cli: "fake", profile: "rina", accounts: ["rina", "work"] } } } as unknown as LoadedAgent;
    const nox = { config: { id: "nox", displayName: "Nox", external: { cli: "fake", profile: "rina" } } } as unknown as LoadedAgent;
    const turn = { says: (_cli: string, account: string) => (account === "rina" ? ["At its limit for `fable`: for about 5 days more."] : []), accountOf: (agentId: string) => (agentId === "nix" ? "work" : "rina") };
    // What is known of each agent's sign-in now: one found a while ago and asked again, one never asked.
    const known = (agent: LoadedAgent) => (agent.config.id === "nix" ? { signedIn: true, reason: null, checkedAt: 5_000, checking: true as const } : { signedIn: null, reason: null, checking: true as const });
    const [view] = accounts.list([row], [], [nix, nox], known, turn);
    expect(view!.accounts).toEqual([
      // Where its agents start; one of them moved off it, said beside it. Its limit in words. Each as last found, with
      // when and whether it is asked again: the one never asked has no answer and no time.
      { name: "rina", signedIn: true, agents: [{ id: "nix", name: "Nix", signedIn: true, checkedAt: 5_000, checking: true, on: "work" }, { id: "nox", name: "Nox", signedIn: null, checking: true }], limits: ["At its limit for `fable`: for about 5 days more."] },
      // Added by hand, used by none.
      { name: "spare", signedIn: true, agents: [] },
      // Named only in an agent's list: an account of the CLI all the same, here not signed in.
      { name: "work", signedIn: false, agents: [], next: [{ id: "nix", name: "Nix" }] },
    ]);
    // Its maker's terms are said where its row names the page, and not where it names none.
    expect(view!.terms).toBeUndefined();
    const found = () => ({ signedIn: true, reason: null, checkedAt: 7_000 });
    const [termed] = accounts.list([{ ...row, terms: "https://maker.example/terms" }], [], [nox], found);
    expect(termed!.terms).toBe("https://maker.example/terms");
    // An agent whose CLI refused its last message: said under it, in the CLI's words, and not under another.
    const [refusedView] = accounts.list([row], [], [nox], found, undefined, (agentId) => (agentId === "nox" ? "Fake CLI refused the message: switch its mode" : null));
    expect(refusedView!.accounts[0]!.agents).toEqual([{ id: "nox", name: "Nox", signedIn: true, checkedAt: 7_000, refused: "Fake CLI refused the message: switch its mode" }]);
    // Whether the orchestrator may be on it: a CLI Nouride can set to ask before a command, and not one with no such mode.
    expect([termed!.asks, accounts.list([{ ...row, modes: { risky: "ask" } } as unknown as CliRow], [], [nox], found)[0]!.asks]).toEqual([undefined, true]);
    // With nothing that says: as it was listed before.
    const [plain] = accounts.list([row], [], [nox], found);
    expect(plain!.accounts).toEqual([{ name: "rina", signedIn: true, agents: [{ id: "nox", name: "Nox", signedIn: true, checkedAt: 7_000 }] }, { name: "spare", signedIn: true, agents: [] }]);
  });

  test("an account added on the Models page is one each agent of its CLI may pick", async () => {
    const { service, agent } = setup();
    service.accounts.add("fake", "team");
    const nix = agent("nix", "fake", "default");
    expect((await service.profiles(nix)).map((profile) => [profile.name, profile.inUse])).toEqual([["default", true], ["team", false]]);
  });
});
