/**
 * Nouride's tools lent to an external agent's CLI (0.8.1): a CLI started as a real process is
 * given `/mcp/agent` when its session opens, lists what the turn lends — Nouride's own, not what the CLI does itself —
 * and its call runs as one of the turn's, through the executor's own tool path. Between turns, from another address,
 * or with no token of its session's, nothing runs.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { CliRow } from "@nouride/acp";
import type { LoadedAgent, Tool, ToolContext } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { serveHttp, type HttpServer } from "@nouride/runtime";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { stderrSaid } from "./fixtures/stderr.ts";
import { situationOf, untold } from "@/modules/external-agents/situation.ts";
import { CLOCK, clockDeps } from "./fixtures/clock.ts";
import { mountAgentMcp } from "@/modules/web/mcp/agent.ts";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import type { AgentToolset } from "@/modules/tools/registry.ts";
import { peerToolset } from "@/modules/pipeline/peer-toolset.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function tool(name: string, run: (args: Record<string, unknown>, ctx: ToolContext) => string): Tool {
  return {
    definition: { name, description: `the ${name} tool`, parameters: { type: "object", properties: {} } },
    requiresApproval: false,
    execute: async (args: Record<string, unknown>, ctx: ToolContext) => ({ content: run(args, ctx), isError: false }),
  } as unknown as Tool;
}

function setup(options: { envHeaders?: boolean; unsaid?: boolean; rowSays?: boolean; asks?: "risky" | "all"; asksFor?: string; unanswered?: boolean; listsAtOpen?: boolean; asksAs?: "grok" | "codex" | "antigravity" | "command"; folded?: boolean; alsoHolds?: string[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "external-lent-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "it is a test", versionArgs: ["--version"], env: { FAKE_MODE: "mcp", ...(options.unsaid ? { FAKE_MCP_UNSAID: "1" } : {}), ...(options.asks ? { FAKE_MCP_ASKS: options.asksFor ?? "notes" } : {}), ...(options.listsAtOpen ? { FAKE_MCP_LISTS: "open" } : {}), ...(options.asksAs ? { FAKE_MCP_ASKS_AS: options.asksAs } : {}) }, instructionFile: "AGENTS.md", ...(options.envHeaders ? { mcpEnvHeaders: true } : {}), ...(options.rowSays ? { mcpHttp: true } : {}), ...(options.folded ? { mcpEverySchema: true } : {}) };
  let server: HttpServer | undefined;
  const service = new ExternalAgents({
    rows: () => [row],
    workspaceDir: () => dir,
    secretsFor: () => ({}),
    sessions: { load: () => ({}), save: () => {} },
    mcpUrl: () => (server ? `http://127.0.0.1:${server.port}/mcp/agent` : undefined),
  });
  cleanups.push(() => service.stopAll());
  const app = new Hono();
  mountAgentMcp(app, { config: { attachments: { maxSizeMb: 1 } }, lent: service.lent, version: "test" });
  server = serveHttp({ port: 0, hostname: "127.0.0.1", fetch: (req, info) => app.fetch(req, { peerAddress: info.address }) });
  cleanups.push(() => server!.stop(true));

  const ran: { name: string; agentId: string; chatId: string }[] = [];
  const tools = new Map<string, Tool>([
    ["notes", tool("notes", (args, ctx) => (ran.push({ name: "notes", agentId: ctx.agentId, chatId: ctx.chatId }), `kept: ${String(args.text)}`))],
    // Held by the turn and never lent (`lent-tools.ts`): what a call to it over MCP is answered.
    ["update", tool("update", () => (ran.push({ name: "update", agentId: "", chatId: "" }), "ran"))],
    ...(options.alsoHolds ?? []).map((name): [string, Tool] => [name, tool(name, () => "ran")]),
  ]);
  // `notes` asks, so a lent call is seen to meet the turn's own gate and approval.
  const toolset = {
    definitions: [...tools.values()].map((entry) => entry.definition),
    get: (name: string) => tools.get(name),
    requiresApproval: (name: string) => name === "notes",
    parallelSafe: () => false,
    gate: (name: string) => (name === "notes" ? { action: "ask", grantable: false, reason: "notes asks in this test" } : { action: "run", via: "allowlist" }),
    blockedPatterns: [],
  } as unknown as AgentToolset;
  const asked: string[] = [];
  /** How long each question's call would wait on its answer, as the gate was told. */
  const waits: (number | undefined)[] = [];
  const agent = { config: { id: "coder", displayName: "Coder", workspaceRoots: [], external: { cli: "fake", ...(options.asks ? { permissions: options.asks } : {}) } }, dir } as unknown as LoadedAgent;
  const deps = {
    ...clockDeps,
    approvals: {
      available: true,
      canAsk: () => true,
      request: async (ask: { tool: string; waitMs?: number }) => {
        asked.push(ask.tool);
        waits.push(ask.waitMs);
        // Nobody answered inside the wait: the question stays open, and the call is told so (`approvals.store.ts`).
        return options.unanswered ? { status: "expired", stillAnswerable: true } : { status: "approved", by: "555", decision: "allow-once" };
      },
    },
    approvalLevel: () => "careful",
    onActivity: () => {},
  } as unknown as ExecutorDeps;
  const req = {
    agent,
    toolset,
    history: [],
    userMessage: { role: "user", content: "hello" },
    gateway: "telegram",
    gatewayId: "telegram:coder",
    chatId: "555",
    senderId: "555",
    senderName: "Mira",
    sessionId: "session-1",
  } as unknown as TurnRequest;
  return { service, agent, runner: service.runnerFor(agent, deps)!, req, ran, asked, waits, app, url: () => `http://127.0.0.1:${server!.port}/mcp/agent` };
}

describe("Nouride's tools, lent to an external agent's CLI", () => {
  test("its session is given them; it lists Nouride's own, and a call runs as the turn's", async () => {
    const { runner, req, ran, asked } = setup();
    const result = await runner.run(req);
    expect(asked).toEqual(["notes"]);
    // The turn's first prompt opens with who is here (`situation.ts`), whose words are its own test.
    expect(result.text).toBe(`listed=notes notes=kept: ${untold(situationOf(req), undefined)}[telegram] Mira: hello\n\n${CLOCK}/false update=update is not one of the tools Nouride lends/true`);
    expect(ran).toEqual([{ name: "notes", agentId: "coder", chatId: "555" }]);
  });

  test("a question its call waits on is waited on for less than the minute a CLI gives a call; unanswered, the call says it is still open", async () => {
    // A coding CLI's MCP client gives one call 60 seconds. A question still open then left the CLI telling its model
    // the call had timed out, and the yes that came after ran the tool with nobody to read what it said.
    const told = setup();
    await told.runner.run({ ...told.req, userMessage: { role: "user", content: 'CALL:notes ARGS:{"text":"papaya"}' } } as typeof told.req);
    expect(told.waits).toEqual([45_000]);
    // A turn with less than that left to wait in waits for what it has, as any call's question does: twenty seconds
    // here, past the forty-five a turn keeps back to say something after. Left on its clock, or of a longest time.
    const at = Date.now() + 65_000;
    for (const left of [{ clock: { deadlineAt: at, stillWorking: () => {} } }, { deadlineAt: at }]) {
      const soon = setup();
      await soon.runner.run({ ...soon.req, ...left, userMessage: { role: "user", content: 'CALL:notes ARGS:{"text":"papaya"}' } } as typeof soon.req);
      expect(soon.waits).toHaveLength(1);
      expect(soon.waits[0]!).toBeLessThanOrEqual(20_000);
      expect(soon.waits[0]!).toBeGreaterThan(10_000);
    }
    // Not answered in time: the tool has not run, and the CLI's model reads that the question stands and what to do.
    const open = setup({ unanswered: true });
    const result = await open.runner.run({ ...open.req, userMessage: { role: "user", content: 'CALL:notes ARGS:{"text":"papaya"}' } } as typeof open.req);
    expect(open.ran).toEqual([]);
    expect(result.text).toStartWith("called=notes Nobody has answered the approval for this yet, and I stopped waiting so this turn could finish. It is still open: if they approve it, you will be asked to carry on from here.");
    expect(result.text).toEndWith("/true");
  });

  test("a call of a model's own waits on its question for as long as its turn has: its clock as it stands, a longest time, the sooner of both, or no end", async () => {
    const waits: (number | undefined)[] = [];
    const approvals = { available: true, canAsk: () => true, request: async (ask: { waitMs?: number }) => (waits.push(ask.waitMs), { status: "approved", by: "555", decision: "allow-once" }) };
    const caller = new ToolCaller({ approvals, approvalLevel: () => "careful", onActivity: () => {} } as unknown as ExecutorDeps);
    const { req } = setup();
    const clock = { deadlineAt: Date.now() + 60_000, stillWorking: () => {} };
    const call = async (turn: Partial<TurnRequest>) => {
      await caller.run({ ...req, ...turn }, { id: "c1", name: "notes", arguments: { text: "papaya" } }, 1_000);
      return waits.at(-1);
    };
    expect(await call({})).toBeUndefined();
    // Read when it asks: a step has started the turn's hour again since the turn began.
    const turn = { clock };
    clock.deadlineAt = Date.now() + 3_600_000;
    const onItsClock = (await call(turn))!;
    expect(onItsClock).toBeGreaterThan(3_500_000);
    expect(onItsClock).toBeLessThanOrEqual(3_555_000);
    const longest = (await call({ deadlineAt: Date.now() + 300_000 }))!;
    expect(longest).toBeGreaterThan(200_000);
    expect(longest).toBeLessThanOrEqual(255_000);
    for (const both of [{ clock, deadlineAt: Date.now() + 300_000 }, { clock: { ...clock, deadlineAt: Date.now() + 300_000 }, deadlineAt: Date.now() + 3_600_000 }]) {
      expect((await call(both))!).toBeLessThanOrEqual(255_000);
    }
  });

  test("a call it makes by name carries its own arguments to the tool, and the tool's words come back to it", async () => {
    const { runner, req, ran } = setup();
    const result = await runner.run({ ...req, userMessage: { role: "user", content: 'CALL:notes ARGS:{"text":"papaya"}' } } as typeof req);
    expect(result.text).toBe("called=notes kept: papaya/false");
    expect(ran).toEqual([{ name: "notes", agentId: "coder", chatId: "555" }]);
  });

  test("a CLI whose handshake names no MCP transport is lent them on its row's word, and without it works with none", async () => {
    // Antigravity's handshake says nothing of MCP, and it takes a server over HTTP all the same. Given none, an agent
    // on it had no tool of Nouride's: asked for an automation, it answered that it had no way to make one.
    const said = setup({ unsaid: true, rowSays: true });
    expect((await said.runner.run(said.req)).text).toStartWith("listed=notes notes=kept: ");
    expect(said.ran).toEqual([{ name: "notes", agentId: "coder", chatId: "555" }]);

    const silent = setup({ unsaid: true });
    expect((await silent.runner.run(silent.req)).text).toBe("no nouride server");
    expect(silent.ran).toEqual([]);
  });

  test("the CLI's own question before a lent call is answered by Nouride, whose gate then asks as for any call; on Ask for everything it is the person's", async () => {
    // On Ask when risky, a CLI that asks before an MCP call had the person asked twice for one call, or, with nobody
    // there, left its read of the agents' list waiting five minutes and then failed it.
    const risky = setup({ asks: "risky" });
    expect((await risky.runner.run(risky.req)).text).toStartWith("listed=notes notes=kept: ");
    expect(risky.asked).toEqual(["notes"]);
    // Grok Build, which names the tool in its question's title and input: the same.
    const grok = setup({ asks: "risky", asksAs: "grok" });
    expect((await grok.runner.run(grok.req)).text).toStartWith("listed=notes notes=kept: ");
    expect(grok.asked).toEqual(["notes"]);
    // Codex, which says the call first and asks for it by its id alone: the same.
    const codex = setup({ asks: "risky", asksAs: "codex" });
    expect((await codex.runner.run(codex.req)).text).toStartWith("listed=notes notes=kept: ");
    expect(codex.asked).toEqual(["notes"]);
    // Antigravity, which calls every server's tools by one of its own: the same.
    const antigravity = setup({ asks: "risky", asksAs: "antigravity" });
    expect((await antigravity.runner.run(antigravity.req)).text).toStartWith("listed=notes notes=kept: ");
    expect(antigravity.asked).toEqual(["notes"]);

    const all = setup({ asks: "all" });
    expect((await all.runner.run(all.req)).text).toStartWith("listed=notes notes=kept: ");
    expect(all.asked).toEqual(["fake:mcp_nouride_notes", "notes"]);

    // A tool of that name the turn is not lent is the CLI's question, the person's to answer.
    const other = setup({ asks: "risky", asksFor: "house_lights" });
    await other.runner.run(other.req);
    expect(other.asked[0]).toBe("fake:mcp_nouride_house_lights");
  });

  test("a command of the CLI's own with a lent tool's name among its words is the person's to answer", async () => {
    const command = setup({ asks: "risky", asksAs: "command" });
    await command.runner.run(command.req);
    expect(command.asked[0]).toBe("fake:execute");
  });

  test("a CLI listed the tools folded asks before a call to the entry: Nouride answers that too, and a person only where the entry is not its own", async () => {
    // Antigravity is listed the tools it calls less behind `use_tool`, and its question names the entry. Read as no
    // tool of Nouride's, the question went to a person: an agent asked to find another agent waited five minutes for
    // its search, and with nobody there the call failed (the dev sandbox, on Ask when risky).
    const behind = ["schedule", "agent_search"];
    const folded = setup({ asks: "risky", asksFor: "use_tool", folded: true, alsoHolds: behind });
    expect((await folded.runner.run(folded.req)).text).toStartWith("listed=notes,use_tool notes=kept: ");
    expect(folded.asked).toEqual(["notes"]);

    // On Ask for everything the question is the person's, as for a tool by name.
    const all = setup({ asks: "all", asksFor: "use_tool", folded: true, alsoHolds: behind });
    await all.runner.run(all.req);
    expect(all.asked).toEqual(["fake:mcp_nouride_use_tool", "notes"]);

    // An entry this conversation is not listed is no tool of Nouride's: `skill` with no skill tool held, and
    // `use_tool` to a CLI listed every tool by name, or with one tool alone behind it.
    const noSkills = setup({ asks: "risky", asksFor: "skill", folded: true, alsoHolds: behind });
    await noSkills.runner.run(noSkills.req);
    expect(noSkills.asked).toEqual(["fake:mcp_nouride_skill", "notes"]);
    const byName = setup({ asks: "risky", asksFor: "use_tool", alsoHolds: behind });
    expect((await byName.runner.run(byName.req)).text).toStartWith("listed=notes,schedule,agent_search notes=kept: ");
    expect(byName.asked).toEqual(["fake:mcp_nouride_use_tool", "notes"]);
    const one = setup({ asks: "risky", asksFor: "use_tool", folded: true, alsoHolds: ["schedule"] });
    expect((await one.runner.run(one.req)).text).toStartWith("listed=notes,schedule notes=kept: ");
    expect(one.asked).toEqual(["fake:mcp_nouride_use_tool", "notes"]);
  });

  test("between turns, from another address, or without its session's token, nothing runs", async () => {
    const { service, runner, req, ran, app, url } = setup();
    await runner.run(req);
    ran.length = 0;
    const token = service.lent.tokenFor("coder", "telegram:coder|555");
    const call = (headers: Record<string, string>) =>
      fetch(url(), { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "notes", arguments: { text: "late" } } }) });
    const late = (await (await call({ authorization: `Bearer ${token}` })).json()) as { result: { content: { type: string; text: string }[]; isError: boolean } };
    expect(late.result).toEqual({ content: [{ type: "text", text: "notes: no turn of this conversation is running, and Nouride's tools answer inside one" }], isError: true });
    expect((await call({ authorization: "Bearer nagt_made_up" })).status).toBe(401);
    expect((await call({})).status).toBe(401);
    const away = await app.request("/mcp/agent", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" }, { peerAddress: "10.0.0.7", clientAddress: "127.0.0.1" });
    expect(away.status).toBe(404);
    expect(ran).toEqual([]);
  });

  test("what one request holds is held to the same limits as an app's", async () => {
    const { service, url } = setup();
    const token = service.lent.tokenFor("coder", "telegram:coder|555");
    const refused = async (body: string) => {
      const response = await fetch(url(), { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body });
      return [response.status, ((await response.json()) as { error?: { message: string } }).error?.message];
    };
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    expect(await refused(JSON.stringify(ping))).toEqual([200, undefined]);
    expect(await refused(JSON.stringify(Array(51).fill(ping)))).toEqual([400, "A request holds 50 messages at most, and this one has 51. Send them in several."]);
    expect(await refused(JSON.stringify({ ...ping, params: { x: Array(100_001).fill(1) } }))).toEqual([413, "A request holds 100000 values at most. Send this in parts."]);
    expect(await refused(JSON.stringify({ ...ping, params: { x: "x".repeat(3 * 1024 * 1024) } }))).toEqual([413, "A request holds 3.0MB at most, files in base64 included. Send this in parts."]);
  });

  test("the server says of itself what it lends: Nouride's shell among it, the one that hands a command its credential", async () => {
    // A CLI reads a server's instructions as its session opens, before any tool's description.
    const { service, url } = setup();
    const token = service.lent.tokenFor("coder", "telegram:coder|555");
    const hello = await fetch(url(), { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }) });
    const said = ((await hello.json()) as { result: { instructions: string } }).result.instructions;
    expect(said).toContain("and Nouride's own shell, files and web where they are on for it (`exec` hands a command the credential kept for it, which the CLI's own shell is not handed).");
    // It names what there is to lend, not what this agent holds: its own list decides that, and the tools it is listed say it.
    expect(said).toStartWith("Nouride's tools for this agent, as its own list gives them: other agents,");
    expect(said).toEndWith("Each call is the agent's, gated and audited as Nouride's own.");
  });

  test("to a CLI that fills its headers from its environment, the token is there, never in the headers its command line carries (0.8.1)", async () => {
    // On the live box Claude Code put the session's headers in its argv, and another agent's user read Nix's bearer from
    // /proc — enough to call Nouride's tools as Nix.
    const { service, agent, runner, req, ran, url } = setup({ envHeaders: true });
    const result = await runner.run(req);
    // The turn's first prompt opens with who is here (`situation.ts`), whose words are its own test.
    expect(result.text).toBe(`listed=notes notes=kept: ${untold(situationOf(req), undefined)}[telegram] Mira: hello\n\n${CLOCK}/false update=update is not one of the tools Nouride lends/true`);
    expect(ran).toEqual([{ name: "notes", agentId: "coder", chatId: "555" }]);
    const given = await stderrSaid(await service.connection(agent), (line) => line.startsWith("mcp-headers:"), 1);
    expect(given).toEqual([`mcp-headers:Bearer \${NOURIDE_MCP_TOKEN} ${service.lent.conversationFor("coder", "telegram:coder|555")}`]);
    // The agent's token with a conversation of another agent's, or with none, is nobody's.
    const call = (headers: Record<string, string>) => fetch(url(), { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    const own = service.lent.agentToken("coder");
    expect((await call({ authorization: `Bearer ${own}` })).status).toBe(401);
    expect((await call({ authorization: `Bearer ${service.lent.agentToken("other")}`, "x-nouride-conversation": service.lent.conversationFor("coder", "telegram:coder|555") })).status).toBe(401);
    expect((await call({ authorization: `Bearer ${own}`, "x-nouride-conversation": service.lent.conversationFor("coder", "telegram:coder|555") })).status).toBe(200);
  });

  test("an asked turn is lent `tell_asker` in a session of its own; the chat's, which the agent's own turn opened, is left as it was", async () => {
    // A CLI lists its tools as its session opens. An ask went on in the chat's session, opened by the agent's own turn
    // there, and had that turn's tools: on the dev sandbox an agent on Codex, asked to send a later word, answered that
    // `tell_asker` was not there, and stopped.
    const { service, agent, runner, req } = setup({ listsAtOpen: true });
    const headers = async (want: number) => stderrSaid(await service.connection(agent), (line) => line.startsWith("mcp-headers:"), want);
    expect((await runner.run(req)).text).toStartWith("listed=notes notes=kept: ");
    const said: string[] = [];
    const tellAsker = tool("tell_asker", (args) => (said.push(String(args.text)), "sent"));
    const asked = (content: string) => ({ ...req, asked: true, toolset: peerToolset(req.toolset as AgentToolset, "nova", tellAsker), userMessage: { role: "user", content } }) as unknown as TurnRequest;
    // Of `notes` an asked turn is lent the plan of its job, and nothing of the notes it does not write.
    expect((await runner.run(asked("[nova is asking you to do something.]"))).text).toStartWith("listed=notes,tell_asker notes=");
    expect((await runner.run(asked('CALL:tell_asker ARGS:{"text":"started"}'))).text).toBe("called=tell_asker sent/false");
    expect(said).toEqual(["started"]);
    expect(await headers(2)).toEqual([`mcp-headers:Bearer ${service.lent.tokenFor("coder", "telegram:coder|555")}`, `mcp-headers:Bearer ${service.lent.tokenFor("coder", "telegram:coder|555|asked")}`]);
    // The agent's own turn goes on in its own session, which still lists what it listed, and is lent no `tell_asker`.
    expect((await runner.run(req)).text).toStartWith("listed=notes notes=kept: ");
    expect((await runner.run({ ...req, userMessage: { role: "user", content: 'CALL:tell_asker ARGS:{"text":"again"}' } })).text).toEndWith("/true");
    expect(said).toEqual(["started"]);
    // A conversation that ends lets both sessions go.
    service.forgetSession("coder", "telegram:coder", "555");
    expect((await runner.run(asked("[nova asks again.]"))).text).toStartWith("listed=notes,tell_asker ");
    expect((await headers(3)).length).toBe(3);
  });
});
