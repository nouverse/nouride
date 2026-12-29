/**
 * A helper job's one prompt to an agent's coding CLI (`helper-prompt.ts`): the nightly memory pass on an install with
 * no model of Nouride's, where it asked a provider that was not there and filed nothing. Against the fake CLI, started
 * as a real process: its turn thinks, runs a command, asks leave for `git push`, and answers "Done: " and its prompt.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { HELPER_OPENING, promptOnce } from "@/modules/external-agents/helper-prompt.ts";
import { askThroughCli, cliProviderOf } from "@/modules/external-agents/helper-provider.ts";
import { eventually } from "../wait.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The models the fake CLI was set to, in order: it says each on stderr, and offers `small` (its own) and `big`. */
const modelsSet = (cli: { stderrTail: readonly string[] }) => cli.stderrTail.filter((line) => line.startsWith("model:"));

function setup(row: Partial<CliRow> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "helper-prompt-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const fake: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "it is a test", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: { FAKE_MODE: "" }, modes: { folder: "yolo", risky: "careful", all: "default" }, instructionFile: "AGENTS.md", ...row };
  const service = new ExternalAgents({ rows: () => [fake], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
  services.push(service);
  return { service, agent: { config: { id: "coder", displayName: "Coder", external: { cli: "fake" } }, persona: { identity: "" }, dir } as unknown as LoadedAgent };
}

describe("a helper job's prompt to an agent's coding CLI", () => {
  test("is answered in the CLI's words, opened with who asks and that nothing is to be done; what it asks leave for is refused", async () => {
    const { service, agent } = setup();
    const cli = await service.connection(agent);
    // What the CLI said as it went, beside what the job is handed back.
    const steps: string[] = [];
    const prompt = cli.prompt.bind(cli);
    cli.prompt = (id, blocks, onUpdate, onPermission, held) =>
      prompt(id, blocks, (update) => (update.sessionUpdate === "tool_call_update" ? steps.push(`${update.toolCallId}:${update.status}`) : 0, onUpdate(update)), onPermission, held);
    const said = await promptOnce(cli, "File this conversation as JSON: the disk was full.");
    // Its words alone: not its thought, its step, nor its plan.
    // And what the CLI said the prompt took: nothing, from one that reports none.
    expect(said).toEqual({ text: `Done: ${HELPER_OPENING}\n\nFile this conversation as JSON: the disk was full.`, tokens: null });
    // The words that carry the rule.
    expect(HELPER_OPENING).toBe(
      "[Nouride: a helper job of the daemon's, not a message from a person. Read what follows and answer with exactly the text it asks for, in the form it asks for. Use no tools, change nothing and ask nothing.]",
    );
    // In its most asking mode, and the leave it asked for `git push` was a no: its plan's step stayed undone.
    expect(cli.stderrTail.filter((line) => line.startsWith("mode:"))).toEqual(["mode:default"]);
    expect(steps).toEqual(["t1:completed", "t2:failed"]);
  });

  test("its asker giving up (a time limit, a turn stopped) cancels the CLI's prompt, and no answer is taken", async () => {
    const { service, agent } = setup({ env: { FAKE_MODE: "slow" } });
    const cli = await service.connection(agent);
    let working = false;
    const prompt = cli.prompt.bind(cli);
    cli.prompt = (id, blocks, onUpdate, onPermission, held) => prompt(id, blocks, (update) => ((working = true), onUpdate(update)), onPermission, held);
    const giveUp = new AbortController();
    const asking = promptOnce(cli, "Name this conversation.", undefined, undefined, giveUp.signal);
    await eventually(() => working, 4_000, "the prompt at work");
    giveUp.abort(new Error("gave up"));
    await expect(asking).rejects.toThrow("gave up");
    expect(cli.stderrTail.some((line) => line.startsWith("cancel:"))).toBe(true);
  });

  test("its asker giving up while the CLI's session opens: the CLI is asked nothing, and the session is let go", async () => {
    const { service, agent } = setup();
    const cli = await service.connection(agent);
    const giveUp = new AbortController();
    const opens = cli.session.bind(cli);
    cli.session = async (...args) => {
      const opened = await opens(...args);
      giveUp.abort(new Error("gave up"));
      return opened;
    };
    let asked = 0;
    const prompt = cli.prompt.bind(cli);
    cli.prompt = (...args) => ((asked += 1), prompt(...args));
    await expect(promptOnce(cli, "Name this conversation.", undefined, undefined, giveUp.signal)).rejects.toThrow("gave up");
    expect([asked, cli.busy]).toEqual([0, false]);
    await eventually(() => cli.stderrTail.some((line) => line.startsWith("closed:")), 2_000, "its session closed");
  });

  test("its time is kept as a chat's prompt's is, so a command begun meanwhile is no chat's", async () => {
    const { service, agent } = setup();
    const runs: [string, string, boolean][] = [];
    const ask = askThroughCli({ connection: (one) => service.connection(one), promptRuns: (cli, key, _at, ended) => void runs.push([cli.agentId, key, ended]) });
    await ask(agent, "File this conversation as JSON.");
    expect(runs.map(([agentId, key, ended]) => [agentId, key.startsWith("helper|"), ended])).toEqual([["coder", true, false], ["coder", true, true]]);
    expect(runs[0]![1]).toBe(runs[1]![1]);
  });

  test("each is a session of its own, let go when it has answered, and the CLI is left for the agent's turns", async () => {
    const { service, agent } = setup();
    const cli = await service.connection(agent);
    await promptOnce(cli, "one");
    await promptOnce(cli, "two");
    await eventually(() => cli.stderrTail.filter((line) => line.startsWith("closed:")).length === 2, 2_000, "both sessions closed");
    expect(new Set(cli.stderrTail.filter((line) => line.startsWith("closed:"))).size).toBe(2);
    // Two asked at once (the night's pass, and a person's forget from the dashboard) do not share a session: each is
    // answered for itself, and each session is let go.
    const both = await Promise.all([promptOnce(cli, "three"), promptOnce(cli, "four")]);
    expect(both.map((said) => said.text.split("\n").at(-1))).toEqual(["three", "four"]);
    await eventually(() => new Set(cli.stderrTail.filter((line) => line.startsWith("closed:"))).size === 4, 2_000, "four sessions closed in all");
    expect([cli.busy, cli.closed]).toEqual([false, null]);
  });

  // With nothing at work in it, a CLI is stopped where its agent moves to another account.
  test("holds its CLI from before its session opens until it is answered", async () => {
    const { service, agent } = setup();
    const cli = await service.connection(agent);
    const opens = cli.session.bind(cli);
    let atOpen = false;
    cli.session = (...args) => ((atOpen = cli.busy), opens(...args));
    await promptOnce(cli, "one");
    expect([atOpen, cli.busy]).toEqual([true, false]);
  });

  test("the tokens a CLI reports for the prompt come back with its answer, for a job that counts what it spends", async () => {
    const { service, agent } = setup({ env: { FAKE_MODE: "usage" } });
    const said = await promptOnce(await service.connection(agent), "one");
    expect(said.tokens).toBe(1234);
    expect(said.text).toEndWith("one");
  });

  test("a CLI with no mode that asks for everything is set to the one that asks when risky; a failure is thrown, and the session let go all the same", async () => {
    const risky = setup({ modes: { folder: "yolo", risky: "careful" } });
    const cli = await risky.service.connection(risky.agent);
    await promptOnce(cli, "one");
    expect(cli.stderrTail.filter((line) => line.startsWith("mode:"))).toEqual(["mode:careful"]);
    const failing = setup({ env: { FAKE_MODE: "overloaded" } });
    const broken = await failing.service.connection(failing.agent);
    await expect(promptOnce(broken, "one")).rejects.toThrow("the model is overloaded");
    await eventually(() => broken.stderrTail.some((line) => line.startsWith("closed:")), 2_000, "the failed prompt's session closed");
  });

  // Its session stayed on the CLI's own default whatever the agent's page had chosen, and a job's tier meant nothing.
  test("runs on the model it is handed, set on its own session; handed none, the CLI is asked for none", async () => {
    const { service, agent } = setup();
    const cli = await service.connection(agent);
    await promptOnce(cli, "one");
    expect(modelsSet(cli)).toEqual([]);
    await promptOnce(cli, "two", "big");
    expect(modelsSet(cli)).toEqual(["model:big"]);
    // Each its own session: the next one handed nothing is on the CLI's own again, and was not asked to be.
    await promptOnce(cli, "three");
    expect(modelsSet(cli)).toEqual(["model:big"]);
  });

  test("a model its CLI does not offer leaves the CLI's own, and the prompt is answered all the same", async () => {
    const { service, agent } = setup();
    const cli = await service.connection(agent);
    const said = await promptOnce(cli, "one", "no-such-model");
    expect(said.text).toEndWith("one");
    expect(modelsSet(cli)).toEqual([]);
  });
});

describe("the model a helper job's prompt runs on, for an agent on a coding CLI", () => {
  const on = (external: Record<string, string>) => {
    const made = setup();
    return { ...made, agent: { ...made.agent, config: { ...made.agent.config, external: { cli: "fake", ...external } } } as unknown as LoadedAgent };
  };

  test("the agent's own lighter or stronger model where its job names that; else the one the agent runs on", async () => {
    const { service, agent } = on({ model: "small", highModel: "big" });
    const ask = askThroughCli(service);
    await ask(agent, "one", "big");
    await ask(agent, "two");
    const cli = await service.connection(agent);
    expect(modelsSet(cli)).toEqual(["model:big", "model:small"]);
  });

  test("a name that is not one of its CLI's is never asked of it: a job with no tier carries the agent's `[llm]` model", async () => {
    const { service, agent } = on({ model: "big" });
    await askThroughCli(service)(agent, "one", "claude-left-over");
    expect(modelsSet(await service.connection(agent))).toEqual(["model:big"]);
    // And with no model of its own, nothing is asked: the CLI's default, as it was.
    const plain = on({});
    await askThroughCli(plain.service)(plain.agent, "one", "claude-left-over");
    expect(modelsSet(await plain.service.connection(plain.agent))).toEqual([]);
  });

  test("the provider that stands in for a model hands its request's model on, by the same rule", async () => {
    const { service, agent } = on({ model: "small", smallModel: "big" });
    const provider = cliProviderOf(service as never, () => agent)(agent)!;
    const params = (model: string) => ({ model, messages: [{ role: "user", content: "Is this a skill?", timestamp: 1 }] }) as never;
    await provider.chat(params("big"));
    await provider.chat(params("m-default"));
    await provider.chat(params(""));
    expect(modelsSet(await service.connection(agent))).toEqual(["model:big", "model:small", "model:small"]);
  });
});
