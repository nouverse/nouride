/**
 * A credential sent to a coding CLI's turn while its prompt runs, through the pipeline with a real CLI process: the
 * note beside its handle says how this turn can use it. Where the turn holds Nouride's `exec`, lent to the CLI, the
 * handle is the credential in a command run with that tool; without it the handle is kept first, with `secret_save`,
 * which an agent on a coding CLI holds whatever its pack names; and where the daemon built no `secret_save`, the person
 * keeps it.
 *
 * The turn's own question is composed with its toolset in hand. A message steered into it is composed later, from the
 * running turn's state, which has to carry whether the turn holds `exec`: left out, the steered key was said to need
 * keeping by an agent that could have used it at once.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import { TransientSecrets } from "@nouride/secrets";
import type { Tool } from "@nouride/shared";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const FAKE = join(import.meta.dir, "../external-agents/fixtures/fake-cli.ts");
/** A GitHub token's shape, made here rather than written out: a scanner reads the source too. */
const TOKEN = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;
const WITH_EXEC = "In a command you run with Nouride's `exec` tool (the `nouride` MCP server's) the handle is the credential";
const KEEP_FIRST = "Where the person wants it used, keep it under a name with secret_save";
const ASK_THE_PERSON = "No tool of yours uses or keeps one. Where the person wants it used, ask them to keep it under a name themselves";

const benches: Bench[] = [];
const services: ExternalAgents[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const bench of benches.splice(0)) bench.dispose();
});

/** What the CLI was handed mid-prompt, as it said it back, for an agent whose pack names these tools, on a daemon that built `built`. */
async function steered(tools: string, built: readonly string[] = ["exec", "read", "secret_save"]): Promise<string> {
  // The CLI's prompt says "Working." and waits for a steer, which it answers as "Steered: <what it was handed>".
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "it is a test", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: { FAKE_MODE: "steer", FAKE_STEER: "injected", FAKE_STEER_WAIT_MS: "8000" }, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
  const stub = (name: string) => ({ definition: { name, description: `the ${name} tool`, parameters: { type: "object", properties: {} } }, requiresApproval: false, execute: async () => ({ content: "", isError: false }) }) as unknown as Tool;
  const gateway = new FakeGateway();
  const bench = await pipelineBench({
    gateway,
    agentToml: `[llm]\nprovider = "test"\n\n[tools]\nenabled = ${tools}\n\n[external]\ncli = "fake"\n`,
    deps: (made) => {
      const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => made.config.daemon.workspaceDir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
      services.push(service);
      mkdirSync(privateWorkspace(made.config.daemon.workspaceDir, "nouva"), { recursive: true });
      return { externalAgents: service, heldSecrets: new TransientSecrets(), tools: new Map(built.map((name) => [name, stub(name)])) };
    },
  });
  benches.push(bench);
  bench.pipeline.attach();
  gateway.receive(envelope({ id: "m1", text: "deploy the site", timestamp: Date.now() }));
  await eventually(() => bench.events.list({ limit: 1_000 }).some((row) => row.kind === "reply"), 10_000, "the CLI's prompt to begin");
  gateway.receive(envelope({ id: "m2", text: `use this token: ${TOKEN}`, timestamp: Date.now() }));
  await eventually(() => bench.turns.forChat("telegram:main", "chat-1").some((turn) => turn.status !== "running"), 15_000, "the turn's end");
  await bench.pipeline.idle();
  const answer = gateway.sent.map((message) => message.text).join("\n");
  // The value never reached the CLI: what it was handed holds the handle.
  expect(answer).toContain("Steered: ");
  expect(answer).not.toContain(TOKEN);
  expect(answer).toContain("$TMP_SECRET_");
  return answer;
}

describe("a credential steered into a coding CLI's running prompt", () => {
  test("a turn that holds Nouride's `exec` is told the handle is the credential in a command run with it", async () => {
    const answer = await steered('["read", "exec"]');
    expect(answer).toContain(WITH_EXEC);
    expect(answer).not.toContain(KEEP_FIRST);
  }, 30_000);

  test("a turn that holds `secret_save` alone is told to keep it first, as before", async () => {
    const answer = await steered('["read", "secret_save"]');
    expect(answer).toContain(KEEP_FIRST);
    expect(answer).not.toContain(WITH_EXEC);
  }, 30_000);

  test("a turn whose pack names neither tool is told to keep it first all the same, and not to ask the person for a `/secret set` line", async () => {
    // Its agent is on a coding CLI, so its toolset holds `secret_save` whatever its pack names.
    const answer = await steered('["read"]');
    expect(answer).toContain(KEEP_FIRST);
    expect(answer).not.toContain(ASK_THE_PERSON);
    expect(answer).not.toContain("/secret set");
    expect(answer).not.toContain(WITH_EXEC);
  }, 30_000);

  test("on a daemon that built no `secret_save`, a turn without `exec` is told no tool of its does, and to ask the person to keep it", async () => {
    const answer = await steered('["read"]', ["exec", "read"]);
    expect(answer).toContain(ASK_THE_PERSON);
    expect(answer).toContain("`/secret set <name> <value>` in this chat or on the dashboard's Secrets page");
    expect(answer).not.toContain(KEEP_FIRST);
    expect(answer).not.toContain(WITH_EXEC);
  }, 30_000);
});
