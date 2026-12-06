/**
 * What a coding CLI says is masked of every credential it could have met before Nouride keeps any of it
 * (`kept-masked.ts`). Its own shell holds the credentials kept for every command, and what its own tools print is its
 * own to read: `echo $TOKEN` there put the value in a step's line and in its reply, and the turn's record, the event
 * stream and the conversation kept them as they came. Only the line sent to the chat was masked.
 *
 * Through the runner, against the fake CLI started as a real process and scripted to say a value in each place: a
 * thought, a command's title, what the command printed, the reply in one piece and the reply cut in two.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { LoadedAgent } from "@nouride/shared";
import { startExternalAgents } from "@/boot/external-agents.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { KeptMasked } from "@/modules/external-agents/kept-masked.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
/** A token's shape, made here rather than written out: a scanner reads the source too. */
const VALUE = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;
const KNOWN = { GITHUB_TOKEN: VALUE };
const MASK = "[REDACTED:GITHUB_TOKEN]";

const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the mask itself", () => {
  test("a whole value in a line is masked by its name; a line without one is as it came", () => {
    const kept = new KeptMasked(() => KNOWN);
    expect(kept.whole(`Bash ok: ${VALUE}`)).toBe(`Bash ok: ${MASK}`);
    expect(kept.whole("Bash ok: 3 files")).toBe("Bash ok: 3 files");
    expect(kept.whole("")).toBe("");
  });

  test("a value cut in two by the reply's pieces is held until the rest comes, and masked as one", () => {
    const kept = new KeptMasked(() => KNOWN);
    const first = kept.delta(`The token is ${VALUE.slice(0, 12)}`);
    expect(first).toBe("The token is ");
    expect(kept.delta(`${VALUE.slice(12)}, kept.`)).toBe(`${MASK}, kept.`);
    expect(kept.rest()).toBe("");
  });

  test("an end that only looked like a value's start is released at the prompt's end", () => {
    const kept = new KeptMasked(() => KNOWN);
    expect(kept.delta(`It starts with ${VALUE.slice(0, 6)}`)).toBe("It starts with ");
    expect(kept.rest()).toBe(VALUE.slice(0, 6));
  });

  test("read at each use: a credential kept after the turn began counts", () => {
    let known: Record<string, string> = {};
    const kept = new KeptMasked(() => known);
    expect(kept.whole(VALUE)).toBe(VALUE);
    known = KNOWN;
    expect(kept.whole(VALUE)).toBe(MASK);
  });

  test("a value too short or too plain to be told from a word is left, as in what leaves the daemon", () => {
    const kept = new KeptMasked(() => ({ PLAIN: "postgres", SHORT: "ab12" }));
    expect(kept.whole("postgres on ab12")).toBe("postgres on ab12");
  });
});

describe("what the daemon hands it to mask", () => {
  test("the values this agent's commands are handed, and every one the daemon holds: a key of another agent's, or one sent in chat", () => {
    // Its own shell holds its own; what a file or another agent's answer showed it is the daemon's to know.
    const childEnv = Object.assign((agentId: string) => (agentId === "coder" ? { GITHUB_TOKEN: VALUE } : {}), { forCommand: () => ({ env: {}, secrets: [], bound: [] }) });
    const service = startExternalAgents({
      config: { externalClis: {}, daemon: { workspaceDir: "/nowhere", dataDir: "/nowhere/data", orchestrator: "" }, dashboard: { host: "127.0.0.1" } },
      state: { get: () => null, set: () => {}, delete: () => {} },
      machine: { memoryBytes: 8192 * 1024 * 1024 },
      commands: {},
      childEnv,
      knownSecrets: () => ({ TMP_SECRET_ab12: "held-in-chat-0123456789" }),
    } as never);
    expect(service.known("coder")).toEqual({ GITHUB_TOKEN: VALUE, TMP_SECRET_ab12: "held-in-chat-0123456789" });
    expect(service.known("other")).toEqual({ TMP_SECRET_ab12: "held-in-chat-0123456789" });
  });
});

describe("a turn of a coding CLI that printed a credential", () => {
  /** A turn of the fake CLI saying `script`, and everything the turn's deps were handed with what it returned. */
  async function turn(script: Record<string, unknown>[], known: Record<string, string> | null = KNOWN, keepPlan?: (steps: string[]) => void) {
    const dir = mkdtempSync(join(tmpdir(), "kept-masked-"));
    dirs.push(dir);
    mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
    const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "it is a test", versionArgs: ["--version"], env: { FAKE_MODE: "script", FAKE_SCRIPT: JSON.stringify(script) }, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
    const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} }, ...(known ? { knownSecrets: () => known } : {}), ...(keepPlan ? { keepPlan: async (_key, _task, steps) => keepPlan(steps.map((step) => step.text)) } : {}) });
    services.push(service);
    const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake" } }, persona: { identity: "# IDENTITY\nCoder" }, dir } as unknown as LoadedAgent;
    const steps: string[] = [];
    const pieces: string[] = [];
    const openings: string[] = [];
    const deps = { onActivity: (_kind: string, said: string) => void steps.push(said), onText: (delta: string) => void pieces.push(delta), onPreamble: (words: string) => (openings.push(words), true) } as unknown as ExecutorDeps;
    const req = { agent, toolset: { definitions: [], get: () => undefined }, history: [], userMessage: { role: "user", content: "check the token" }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", senderId: "555", senderName: "Mira" } as unknown as TurnRequest;
    const result = await service.runnerFor(agent, deps)!.run(req);
    return { result, steps, pieces, openings, everything: JSON.stringify({ result, steps, pieces, openings }) };
  }

  const chunk = (text: string) => ({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
  const SCRIPT = [
    { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: `The variable holds ${VALUE}.` } },
    chunk(`Checking ${VALUE} first.`),
    { sessionUpdate: "tool_call", toolCallId: "t1", title: `echo ${VALUE}`, kind: "execute", name: "Bash", status: "in_progress" },
    { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", rawOutput: VALUE },
    chunk(`It is set: ${VALUE.slice(0, 15)}`),
    chunk(`${VALUE.slice(15)}. Done.`),
  ];

  test("its thought, its command, what the command printed, its opening line and its reply are kept masked", async () => {
    const { result, steps, pieces, openings, everything } = await turn(SCRIPT);
    expect(everything).not.toContain(VALUE);
    // Each place said it, so each is seen masked: a test that found no value because none was said proves nothing.
    expect(steps.some((line) => line.includes(`The variable holds ${MASK}.`))).toBe(true);
    expect(steps).toContain(`echo ${MASK}`);
    expect(steps.some((line) => line.startsWith(`Bash ok: ${MASK}`))).toBe(true);
    expect(openings).toEqual([`Checking ${MASK} first.`]);
    // The reply's value came in two pieces: what streamed is masked as one, and so is what the conversation keeps.
    expect(pieces.join("")).toContain(`It is set: ${MASK}. Done.`);
    expect(result.turnMessages.at(-1)?.content).toBe(`Checking ${MASK} first.\n\nIt is set: ${MASK}. Done.`);
    expect(result.text).toContain(`It is set: ${MASK}. Done.`);
  });

  test("a step of its plan is kept masked too", async () => {
    const kept: string[] = [];
    await turn([{ sessionUpdate: "plan", entries: [{ content: `export GITHUB_TOKEN=${VALUE}`, priority: "high", status: "pending" }] }, chunk("Planned.")], KNOWN, (entries) => void kept.push(...entries));
    expect(kept).toEqual([`export GITHUB_TOKEN=${MASK}`]);
  });

  test("with nothing known to mask, every word is kept as the CLI said it", async () => {
    const { result, steps } = await turn(SCRIPT, null);
    expect(result.turnMessages.at(-1)?.content).toBe(`Checking ${VALUE} first.\n\nIt is set: ${VALUE}. Done.`);
    expect(steps).toContain(`echo ${VALUE}`);
  });

  test("a reply that ends on what only looked like a value's start is said whole", async () => {
    const { result, pieces } = await turn([chunk(`The prefix is ${VALUE.slice(0, 6)}`)]);
    expect(pieces.join("")).toBe(`The prefix is ${VALUE.slice(0, 6)}`);
    expect(result.text).toBe(`The prefix is ${VALUE.slice(0, 6)}`);
  });
});
