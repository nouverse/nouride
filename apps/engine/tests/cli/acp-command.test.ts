/**
 * `nouride acp` with this machine's daemon: an editor on one side, the adapter in the middle, and on the other the control
 * API's own routes over HTTP, reached through the CLI's own client, on a real pipeline. A session begins in any folder,
 * and its agent is told which; a prompt is the local connection's message and its turn arrives as it happens; a parked
 * call is the editor's to answer, but for what only a person may; a cancel is the daemon's stop; a session opened again
 * is told whole.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { RESOURCE_NOT_FOUND } from "@nouride/acp";
import { connectTo } from "@nouride/cli-kit";
import { privateWorkspace } from "@nouride/persona";
import { serveHttp } from "@nouride/runtime";
import { createLogger, type HardlineClass, LOCAL_GATEWAY_ID, sessionIdFor, type Tool } from "@nouride/shared";
import { AuditLog } from "@/commons/audit.store.ts";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { createAskChoiceTool } from "@/modules/tools/builtins/ask-choice.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { GrantStore } from "@/modules/tools/grants.store.ts";
import { ApprovalReach } from "@/modules/tools/reachability.ts";
import { TurnInspector } from "@/modules/turns/inspection.store.ts";
import { registerApprovalRoutes } from "@/modules/web/control/routes/approvals.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { registerConversationRoutes } from "@/modules/web/control/routes/conversations.ts";
import { registerEventRoutes } from "@/modules/web/control/routes/events.ts";
import { registerTurnRoutes } from "@/modules/web/control/routes/turns.ts";
import { OpenStreams } from "@/modules/web/control/streams.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";
import { UploadStore } from "@/modules/web/control/uploads.ts";
import { controlDoor, type Daemon } from "../../../cli/src/acp/control.ts";
import { eventually, tempDir } from "../helpers.ts";
import { heldModel } from "../mcp-server/app-bench.ts";
import { type Bench, type BenchOptions, pipelineBench } from "../pipeline-bench.ts";
import { answer, drawn, editor, type Editor, type EditorOptions } from "./acp-editor.ts";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const MB = 1024 * 1024;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0xff, 0xfe, 1, 2]);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const use = (name: string, args: object = {}, id = "c1") => ({ toolCalls: [{ id, name, args }] });

interface House {
  bench: Bench;
  daemon: Daemon;
  gate: SqliteApprovalGate;
  /** How each question was answered, in order. */
  settled: string[];
  /** Whether somebody watched the approvals as a call asked for one, call by call. */
  watched: boolean[];
}

/** The commands no app answers: one only an admin does, and one that is asked at every level of approvals. */
const THEIRS: Readonly<Record<string, HardlineClass>> = { sudo: "system-packages", nohup: "unwatched" };

/** This machine's daemon: nouva works in /work/projects and holds what an editor is shown the work of. `older`: it says of itself what one from before an update does. */
async function house({ own = {}, publicUrl = null, older = false, ...options }: BenchOptions & { own?: Record<string, string | Uint8Array>; publicUrl?: string | null; older?: boolean } = {}): Promise<House> {
  const local = new LocalGateway();
  const reach = new ApprovalReach();
  const watched: boolean[] = [];
  const settled: string[] = [];
  let gate!: SqliteApprovalGate;
  let audit!: AuditLog;
  const bench = await pipelineBench({
    agents: ["nouva"],
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send", "look", "exec", "read", "settings", "ask_choice"]\n',
    maxAttempts: 1,
    gateways: [local],
    ...options,
    configure: (config) => {
      config.security.approvals = "careful";
      config.queue.steerReply = false;
      config.daemon.orchestrator = "nouva";
    },
    deps: ({ db, dataDir }) => {
      audit = new AuditLog(db);
      const grants = new GrantStore(db);
      gate = new SqliteApprovalGate({ db, audit, grants, timeoutMs: 60_000, onRequest: () => {}, onSettled: (_request, { decision }) => void settled.push(decision ?? "none") });
      return { approvals: gate, grants, audit, attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 8 * MB }) };
    },
  });
  const look: Tool = {
    requiresApproval: false,
    definition: { name: "look", description: "Looks.", parameters: { type: "object", properties: { at: { type: "string" } } } },
    execute: async ({ at }) => ({ content: `saw ${String(at)}`, isError: at === "nothing" }),
  };
  const exec: Tool = {
    requiresApproval: true,
    definition: { name: "exec", description: "Runs a command.", parameters: { type: "object", properties: { command: { type: "string" } } } },
    gate: ({ command }) => {
      watched.push(reach.hasWatcher());
      const hardlineClass = THEIRS[String(command).split(" ")[0]!];
      const reason = String(command).includes("\u001b") ? `it deletes ${String(command)}` : "it deletes";
      return { action: "ask", reason, grantable: !hardlineClass, ...(hardlineClass ? { hardlineClass } : {}) };
    },
    execute: async ({ command }) => ({ content: `ran ${String(command)}`, isError: false }),
  };
  /** Refused at a folder, it asks for that folder. */
  const read: Tool = {
    requiresApproval: true,
    definition: { name: "read", description: "Reads a file.", parameters: { type: "object", properties: { path: { type: "string" } } } },
    gate: () => ({ action: "ask", grantable: false, hardlineClass: "folder", reason: "Nouva asks to read /home/peb/my_photos." }),
    execute: async ({ path }) => ({ content: `read ${String(path)}`, isError: false }),
  };
  /** What no standing yes covers. */
  const settings: Tool = { ...exec, definition: { ...exec.definition, name: "settings" }, gate: () => ({ action: "ask", grantable: false, reason: "it changes a setting" }) };
  bench.pipeline.setTools(
    new Map([
      ["look", look],
      ["exec", exec],
      ["read", read],
      ["settings", settings],
      ["send", createSendTool({ send: (ctx, file) => bench.pipeline.sendAttachment(ctx, file), sendTogether: (ctx, files) => bench.pipeline.sendAttachment(ctx, files), maxBytes: 8 * MB })],
      ["ask_choice", createAskChoiceTool({ ask: (ctx, question, choices) => bench.pipeline.askChoice(ctx, question, choices) })],
    ]),
  );
  bench.pipeline.attach();
  const folder = privateWorkspace(bench.config.daemon.workspaceDir, "nouva");
  for (const [name, content] of Object.entries(own)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  }

  const control = new Hono() as unknown as ControlApp;
  control.use("*", async (c, next) => {
    if (c.req.header("x-nouride-token") !== "the-token") return c.json({ error: "unauthorized" }, 401);
    c.set("principal", { kind: "token", actor: "cli", role: "admin" });
    await next();
  });
  const { pipeline, registry, sessions, turns, events, dataDir, config, db } = bench;
  const uploads = new UploadStore(join(dataDir, "uploads"), { onlyCopies: () => new Set() });
  const deps = { local, pipeline, registry, sessions, turns, events, uploads, audit, approvals: gate, reach, streams: new OpenStreams(), turnInspector: new TurnInspector(db), ctx: { config, logger: createLogger("house") } } as unknown as ControlDeps;
  for (const register of [registerApprovalRoutes, registerChatRoutes, registerConversationRoutes, registerEventRoutes, registerTurnRoutes]) register(control, deps);
  const standing = (id: string, displayName: string, root: string) => ({ id, displayName, ...(older ? {} : { ownFolders: ["/box/shared", `/box/private/${id}`] }), workspaceRoots: [{ path: root, exists: true }] });
  control.get("/status", (c) => c.json({ ...(older ? {} : { publicUrl }), orchestrator: "nouva", agents: [standing("nouva", "Nouva", "/work/projects"), standing("nero", "Nero", "/")] }));
  const app = new Hono();
  app.get("/health", (c) => c.json({ install: "test" }));
  app.route("/api/control", control as never);
  const server = serveHttp({ port: 0, hostname: "127.0.0.1", fetch: (request, info) => app.fetch(request, { keepOpen: info.keepOpen }) });
  writeFileSync(join(dataDir, ".control-token"), "the-token");
  const daemon = await connectTo(async () => ({ port: server.port, dataDir, install: "test", controlEnabled: true, startHint: () => "" }), { soft: true });
  cleanup.push(async () => {
    gate.shutDown();
    await server.stop(true);
    for (const { agentId, chatId } of sessions.list({ gateway: LOCAL_GATEWAY_ID, limit: 50 })) pipeline.cancelTurnFor(agentId, chatId);
    await pipeline.idle();
    bench.dispose();
  });
  return { bench, daemon, gate, settled, watched };
}

/** An editor with a session open in one of nouva's folders. `daemon`: another view of it, that a test has a hand in. */
async function begun(h: House, { agent, daemon = h.daemon, ...options }: EditorOptions & { agent?: string; daemon?: Daemon } = {}): Promise<Editor & { session: string }> {
  const one = editor(controlDoor({ daemon, ...(agent ? { agent } : {}) }), options);
  await one.client.initialize();
  return Object.assign(one, { session: (await one.client.newSession("/work/projects/app")).sessionId });
}

const turnsOf = (h: House, chatId: string) => h.bench.turns.forChat(LOCAL_GATEWAY_ID, chatId);

describe("a session", () => {
  test("has its agent told which folder is open, with each message and in none of the person's words", async () => {
    const h = await house({ turns: [{ text: "Here." }, { text: "Still here." }] });
    const { client, session, prompt } = await begun(h);
    await prompt(session, "What is this project?");
    await client.loadSession(session, "/box/shared/site");
    await prompt(session, "And this one?");
    const asked = h.bench.requests.map((request) => JSON.stringify(request.messages.at(-1)));
    expect(asked[0]).toContain("(Written in an editor on this machine, with this folder open: /work/projects/app)");
    expect(asked[1]).toContain("(Written in an editor on this machine, with this folder open: /box/shared/site)");
    expect(turnsOf(h, session).map(({ prompt: words }) => words)).toEqual(["What is this project?", "And this one?"]);
  });

  test("has its turn's answer waited for however long the turn takes", async () => {
    const h = await house({ turns: [{ text: "Here." }] });
    const { session, prompt } = await begun(h);
    const asked = spyOn(globalThis, "fetch");
    cleanup.push(() => asked.mockRestore());
    await prompt(session, "Hello");
    const message = asked.mock.calls.filter(([url]) => String(url).endsWith("/api/control/message"));
    expect(message.map(([, init]) => (init as { timeout?: boolean }).timeout)).toEqual([false]);
  });

  test("begins in any folder, the agent's or not, and goes on in any other; an agent that is not there is refused", async () => {
    const h = await house({ turns: [{ text: "Hello." }, { text: "And here." }] });
    const { client, session, prompt } = await begun(h);
    expect(session).toStartWith("acp-");
    const theirs = (await client.newSession("/home/peb/site/../my things")).sessionId;
    expect(theirs).toStartWith("acp-");
    expect(theirs).not.toBe(session);
    // Told as it is, for the agent to ask for. A chat app's own folder is nothing it needs.
    expect(answer((await prompt(theirs, "What is in it?")).shown)).toBe("Hello.");
    await client.loadSession(theirs, "/opt/chat-app/sessions/1");
    expect(answer((await prompt(theirs, "And in this one?")).shown)).toBe("And here.");
    const told = h.bench.requests.map((request) => JSON.stringify(request.messages.at(-1)));
    expect(told[0]).toContain("with this folder open: /home/peb/my things)");
    expect(told[1]).toContain("with this folder open: /opt/chat-app/sessions/1)");
    await expect(begun(h, { agent: "nobody" })).rejects.toThrow('no agent "nobody" on this daemon');
  });

  test("begins and goes on with the daemon from before an update, which runs until nothing is at work", async () => {
    const h = await house({ turns: [use("send", { path: "chart.png" }), { text: "Here." }, { text: "And here." }], own: { "chart.png": PNG }, older: true });
    const { client, session, prompt } = await begun(h);
    expect(answer((await prompt(session, "Draw it")).shown)).toContain(`Here.\n\n[chart.png](${h.daemon.baseUrl}/api/control/`);
    await client.loadSession(session, "/work/projects");
    expect(answer((await prompt(session, "And now?")).shown)).toBe("And here.");
  });

  test("opened again, by another start of the adapter, it is told whole and goes on", async () => {
    const long = `Remember this: ${"one word after another, ".repeat(200)}and done.`;
    const h = await house({ turns: [use("look", { at: "it" }), use("send", { path: "chart.png" }, "c2"), { text: "Here." }, { text: `${"Every word of it. ".repeat(400)}End.` }, { text: "The build is done." }, { text: "Go on." }], own: { "chart.png": PNG } });
    const first = await begun(h, { agent: "nouva" });
    await first.prompt(first.session, "Draw it");
    await first.prompt(first.session, long);
    await first.prompt(first.session, "/help");
    h.bench.pipeline.wakeForMission({ agentId: "nouva", gatewayId: LOCAL_GATEWAY_ID, chatId: first.session }, "nouva", () => ({ text: "Its job is over.", raw: { via: "mission word" } }));
    await eventually(() => turnsOf(h, first.session).filter(({ status }) => status === "done").length >= 4);

    const next = editor(controlDoor({ daemon: h.daemon, agent: "nouva" }));
    await next.client.initialize();
    await next.client.loadSession(first.session, "/work/projects");
    const [link] = /\((http\S+)\)/.exec(answer(next.told))!.slice(1);
    const lines = drawn(next.told);
    expect(lines.slice(0, 8)).toEqual(["person: Draw it", "c1 begins", "c1 completed", "c2 begins", "c2 completed", `agent: Here.\n\n[chart.png](${link})`, "agent: <image/png>", `person: ${long}`]);
    expect(lines[8]).toBe(`agent: ${"Every word of it. ".repeat(400)}End.`);
    expect(lines[9]).toBe("person: /help");
    // What the daemon said to the agent itself is nobody's words, and only its answer shows.
    expect(lines[10]).toEndWith("\n\nThe build is done.");
    expect(lines).toHaveLength(11);
    // Told of once: a prompt after it brings its own answer alone.
    expect(answer((await next.prompt(first.session, "And now?")).shown)).toBe("Go on.");
  });

  test("opened again it is its own agent's, whoever answers by now, and not found by an editor that names another", async () => {
    const h = await house({ agents: ["nouva", "nero"], turns: [{ text: "Here." }] });
    const first = await begun(h, { agent: "nero" });
    // The oldest there is of it may be a turn it handed to another agent: what came before is swept after a time.
    const handOn = (chatId: string) => h.bench.turns.finish(h.bench.turns.begin({ agentId: "nouva", gatewayId: LOCAL_GATEWAY_ID, chatId, sessionId: `ses_${chatId}`, prompt: "Count them", cause: { via: "ask_agent" } }), { status: "done", reply: "Three." });
    handOn(first.session);
    await first.prompt(first.session, "Hello");
    // No agent named, and in a folder the orchestrator has no part in: a new one here would be refused.
    const next = editor(controlDoor({ daemon: h.daemon }));
    await next.client.initialize();
    await next.client.loadSession(first.session, "/elsewhere");
    expect(answer((await next.prompt(first.session, "And now?")).shown)).toBe("Here.");
    expect(turnsOf(h, first.session).map(({ agentId }) => agentId)).toEqual(["nero", "nero"]);

    const other = editor(controlDoor({ daemon: h.daemon, agent: "nouva" }));
    await other.client.initialize();
    await expect(other.client.loadSession(first.session, "/work/projects")).rejects.toMatchObject({
      code: RESOURCE_NOT_FOUND,
      data: { sessionId: first.session },
      message: expect.stringContaining(`Session not found: ${first.session} with nouva. It is with nero: start a new one`),
    });
    expect(other.told).toEqual([]);

    // Where that is all there is left of one, it is the agent's that the editor names.
    const { session: old } = await begun(h, { agent: "nero" });
    handOn(old);
    const again = editor(controlDoor({ daemon: h.daemon, agent: "nero" }));
    await again.client.initialize();
    await again.client.loadSession(old, "/elsewhere");
    await again.prompt(old, "Hello");
    expect(turnsOf(h, old).map(({ agentId }) => agentId)).toEqual(["nero"]);
  });

  test("longer than one answer holds, it is read to its end", async () => {
    const h = await house();
    const { client, session, told } = await begun(h);
    const { turns } = h.bench;
    const at = { agentId: "nouva", gatewayId: LOCAL_GATEWAY_ID, chatId: session };
    const turn = turns.begin({ sessionId: sessionIdFor(at), ...at, senderId: "web:usr_mira", prompt: "Look everywhere" });
    for (let n = 1; n <= 1_100; n++) turns.step(turn, "tool", `look ${n}`, { callId: `c${n}`, name: "look" });
    turns.finish(turn, { status: "done", reply: "Looked everywhere." });
    await client.loadSession(session, "/work/projects");
    expect(drawn(told)).toEqual(["person: Look everywhere", ...Array.from({ length: 1_100 }, (_, n) => `c${n + 1} begins`), "agent: Looked everywhere."]);
  });

  test("one that never was is not found, and nothing is told", async () => {
    const h = await house();
    const { client, told } = await begun(h);
    const error = await client.loadSession("acp-never-was", "/work/projects").catch((err: unknown) => err);
    expect(error).toMatchObject({ code: RESOURCE_NOT_FOUND, data: { sessionId: "acp-never-was" } });
    expect(told).toEqual([]);
  });
});

describe("a prompt", () => {
  test("is the local connection's message: the agent's steps and its answer arrive as they are, each once", async () => {
    const h = await house({ turns: [{ text: "Let me look. ", ...use("look", { at: "the sky" }) }, { text: "It is blue." }] });
    const { session, prompt } = await begun(h);
    const { ended, shown } = await prompt(session, "What colour is it?");
    expect([ended, drawn(shown)]).toEqual(["end_turn", ["agent: Let me look. ", "c1 begins", "c1 completed", expect.stringMatching(/^agent: \s*It is blue\.$/)]]);
    expect(turnsOf(h, session)).toMatchObject([{ agentId: "nouva", prompt: "What colour is it?", status: "done" }]);
  });

  test("a command is answered once, and so is a question with its answers under it", async () => {
    const h = await house({ turns: [{ text: "One thing first.", ...use("ask_choice", { question: "Which day?", choices: ["Monday", "Tuesday"] }) }] });
    const { session, prompt } = await begun(h);
    const help = answer((await prompt(session, "/help")).shown);
    expect(help.split("/stop")).toHaveLength(2);
    expect(answer((await prompt(session, "Book it")).shown)).toBe("One thing first.\n\nWhich day?\n\n1. Monday\n2. Tuesday");
  });

  test("one that fails says so once, and one nobody answers says why", async () => {
    const h = await house({ turns: [{ text: "First, a look. ", ...use("look", { at: "it" }) }, { refuse: 402 }] });
    const { session, prompt } = await begun(h, { agent: "nouva" });
    const { ended, shown } = await prompt(session, "Look at it");
    const [turn] = turnsOf(h, session);
    expect([ended, turn!.status]).toEqual(["end_turn", "failed"]);
    expect(answer(shown)).toStartWith("First, a look.");
    expect(answer(shown).split(turn!.reply.replace(/^First, a look\.\s*/, ""))).toHaveLength(2);
    expect(answer(shown)).not.toContain("(corrected)");
    h.bench.registry.pause("nouva");
    expect(answer((await prompt(session, "Are you there?")).shown)).toContain("asleep");
    // An agent that takes messages from somebody else alone says nothing at all, so the daemon does.
    const shut = await house({ agentToml: '[llm]\nprovider = "test"\n\n[security]\nsender_allowlist = ["telegram:814"]\n' });
    const other = await begun(shut);
    expect(answer((await other.prompt(other.session, "Are you there?")).shown)).toStartWith("no agent answered");
    expect(shut.bench.requests).toEqual([]);
  });

  test("what the agent said between two of them comes with the next, apart from its answer", async () => {
    const h = await house({ turns: [{ text: "Started." }, { text: "The build is done." }, { text: "Three files." }] });
    const { session, prompt } = await begun(h);
    await prompt(session, "Start the build");
    h.bench.pipeline.wakeForMission({ agentId: "nouva", gatewayId: LOCAL_GATEWAY_ID, chatId: session }, "nouva", () => ({ text: "Its job is over.", raw: { via: "mission word" } }));
    await eventually(() => turnsOf(h, session).length === 2 && turnsOf(h, session)[1]!.status === "done");
    expect(drawn((await prompt(session, "How many files?")).shown)).toEqual(["agent: The build is done.\n\nThree files."]);
  });

  /** The daemon through a proxy that ends each of the first `times` streams right behind the first step it brings; `from`: where each began. */
  function cutting(h: House, times: number): { daemon: Daemon; from: number[] } {
    const from: number[] = [];
    const open: Daemon["open"] = async (where) => {
      const body = await h.daemon.open(where);
      if (!where.startsWith("/events/stream")) return body;
      if (from.push(Number(new URLSearchParams(where.split("?")[1]).get("since"))) > times) return body;
      const transform = (piece: Uint8Array, into: TransformStreamDefaultController<Uint8Array>): void => {
        const words = new TextDecoder().decode(piece);
        const step = words.indexOf('"kind":"tool"');
        if (step < 0) return into.enqueue(piece);
        into.enqueue(new TextEncoder().encode(words.slice(0, words.indexOf("\n\n", step) + 2)));
        into.terminate();
      };
      return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform }));
    };
    return { daemon: { ...h.daemon, open }, from };
  }

  test("where its stream drops, the rest is read all the same, and nothing is told twice", async () => {
    const h = await house({ turns: [use("look", { at: "one" }), use("look", { at: "two" }, "c2"), { text: "Both." }] });
    const { daemon, from } = cutting(h, Infinity);
    const { session, prompt } = await begun(h, { daemon });
    expect(drawn((await prompt(session, "Look twice")).shown)).toEqual(["c1 begins", "c1 completed", "c2 begins", "c2 completed", "agent: Both."]);
    expect(from.length).toBeGreaterThan(0);
  });

  test("while the agent still works, it is opened again from where it was", async () => {
    const { fetch, letGo } = heldModel(1);
    const h = await house({ turns: [use("look", { at: "it" }), { text: "Seen." }], fetch });
    cleanup.push(letGo);
    const { daemon, from } = cutting(h, 1);
    const one = await begun(h, { daemon });
    const prompting = one.prompt(one.session, "Look");
    // The model says nothing more yet: the end of the step comes through a second stream or not at all.
    await eventually(() => drawn(one.shown).includes("c1 completed"));
    letGo();
    expect(drawn((await prompting).shown)).toEqual(["c1 begins", "c1 completed", "agent: Seen."]);
    expect(from).toHaveLength(2);
    expect(from[1]).toBeGreaterThan(from[0]!);
  });

  test("pictures and texts the editor put in go with it, and a file it only links to stays an address the agent opens itself", async () => {
    const h = await house({ turns: [{ text: "Read." }] });
    const { session, prompt } = await begun(h);
    const long = "const a = 1;\n".repeat(2_000);
    const { shown } = await prompt(session, "Look at these", { type: "image", data: base64(PNG), mimeType: "image/png" }, { type: "resource", resource: { uri: "file:///code/long.ts", text: long } }, { type: "resource_link", uri: "file:///work/projects/app/a.ts", name: "a.ts" });
    // The person's own are not given back to them as what the agent sent.
    expect(drawn(shown)).toEqual(["agent: Read."]);
    const [turn] = turnsOf(h, session);
    expect(turn!.prompt).toContain("Look at these\n\n(long.ts, attached)\n\n(file:///work/projects/app/a.ts)");
    expect(turn!.attachments!.map(({ name, mimeType, path }) => [name, mimeType, new Uint8Array(readFileSync(path!))])).toEqual([
      ["image-1.png", "image/png", PNG],
      ["long.ts", expect.stringMatching(/^text\//), new TextEncoder().encode(long)],
    ]);
  });

  test("a file from outside the agent's folders goes along, and from any of them it stays an address", async () => {
    const h = await house({ agents: ["nouva", "nero"], turns: [{ text: "Read." }] });
    const path = join(tempDir("elsewhere"), "b.ts");
    writeFileSync(path, "const b = 2;");
    const asked = async (agent: string) => {
      const { session, prompt } = await begun(h, { agent });
      await prompt(session, "Look", { type: "resource_link", uri: `file://${path}`, name: "b.ts" });
      const [turn] = turnsOf(h, session);
      return [turn!.prompt.split("\n\n").at(-1), (turn!.attachments ?? []).map(({ name }) => name)];
    };
    expect(await asked("nouva")).toEqual(["(b.ts, attached)", ["b.ts"]]);
    // One let in everywhere, whichever folder the editor has open.
    expect(await asked("nero")).toEqual([`(file://${path})`, []]);
  });

  test("what the agent sends stands under its answer: a picture drawn, and each behind a link of the dashboard's", async () => {
    const h = await house({ turns: [use("send", { paths: ["chart.png", "report.txt"], text: "October, and its chart" }), { text: "Both are yours." }], own: { "chart.png": PNG, "report.txt": "Fine." } });
    const { session, prompt } = await begun(h);
    const { shown } = await prompt(session, "Send the report");
    const links = [...answer(shown).matchAll(/\]\((\S+)\)/g)].map(([, link]) => link!);
    expect(answer(shown)).toBe(`Both are yours.\n\nOctober, and its chart\n\n[chart.png](${links[0]})\n\n[report.txt](${links[1]})`);
    expect(shown.filter((update) => update.sessionUpdate === "agent_message_chunk" && update.content.type !== "text")).toEqual([{ sessionUpdate: "agent_message_chunk", content: { type: "image", data: base64(PNG), mimeType: "image/png" } }]);
    expect(await (await fetch(links[1]!, { headers: { "x-nouride-token": "the-token" } })).text()).toBe("Fine.");
  });

  test("its links lead to the address the install is opened at, where a browser is signed in, and a site it made to its page", async () => {
    const h = await house({ turns: [use("send", { path: "artifacts/shop/index.html" }), { text: "Here." }], own: { "artifacts/shop/index.html": "<title>Shop</title>" }, publicUrl: "https://nouride.example" });
    const first = await begun(h, { agent: "nouva" });
    const told = answer((await first.prompt(first.session, "Show the shop")).shown);
    const at = `https://nouride.example/api/control/sessions/${encodeURIComponent(turnsOf(h, first.session)[0]!.sessionId)}/turns/${turnsOf(h, first.session)[0]!.id}/files/0`;
    expect(told).toBe(`Here.\n\n[index.html](${at}) · [see it as a page](https://nouride.example/dashboard/artifacts/nouva/artifacts/shop/index.html)`);
    // And opened again, by another start of the adapter.
    const next = await begun(h, { agent: "nouva" });
    await next.client.loadSession(first.session, "/work/projects/app");
    expect(answer(next.told)).toContain(told);
  });
});

describe("a call that needs a yes", () => {
  test("is put to the editor, which counts as somebody watching: once, for good, or no", async () => {
    const commands = ["rm a", "rm b", "rm c"];
    const h = await house({ turns: commands.flatMap((command, n) => [use("exec", { command }, `c${n}`), { text: `Done ${n}.` }]) });
    const answers = ["allow-once", "allow-always", "deny"];
    const { session, prompt, asked } = await begun(h, { answer: () => ({ outcome: "selected", optionId: answers.shift()! }) });
    for (const command of commands) expect((await prompt(session, `Run ${command}`)).ended).toBe("end_turn");
    expect(asked.map(({ toolCall }) => toolCall)).toEqual(
      commands.map((command, n) => ({ toolCallId: `c${n}`, title: `exec ${command}`, rawInput: { command }, content: [{ type: "content", content: { type: "text", text: "it deletes" } }] })),
    );
    expect(asked[0]!.options.map(({ kind }) => kind)).toEqual(["allow_once", "allow_always", "reject_once"]);
    const told = JSON.stringify(h.bench.requests);
    for (const command of ["rm a", "rm b"]) expect(told).toContain(`ran ${command}`);
    expect(told).not.toContain("ran rm c");
    expect(h.settled).toEqual(["allow-once", "allow-always", "deny"]);
    expect(h.watched).toEqual([true, true, true]);
  });

  test("an approval reaches the editor with its control characters written out, in its title and its arguments", async () => {
    const h = await house({ turns: [use("exec", { command: "rm a\u001b[2K\rls" }), { text: "Done." }] });
    const { session, prompt, asked } = await begun(h, { answer: () => ({ outcome: "selected", optionId: "allow-once" }) });
    await prompt(session, "Tidy up");
    const { title, rawInput, content } = asked[0]!.toolCall;
    expect(content).toEqual([{ type: "content", content: { type: "text", text: "it deletes rm a\\u{1b}[2K\\u{d}ls" } }]);
    expect([title, rawInput]).toEqual(["exec rm a\\u{1b}[2K\\u{d}ls", { command: "rm a\\u{1b}[2K\\u{d}ls" }]);
  });

  test("a standing yes is offered only where one can be given", async () => {
    const h = await house({ turns: [use("settings"), { text: "Changed." }] });
    const { session, prompt, asked } = await begun(h, { answer: () => ({ outcome: "selected", optionId: "allow-once" }) });
    expect(answer((await prompt(session, "Change it")).shown)).toBe("Changed.");
    expect(asked[0]!.options.map(({ kind }) => kind)).toEqual(["allow_once", "reject_once"]);
  });

  describe("which an app may not answer, since one may be set to say yes to all it is asked", () => {
    /** What the answer says while it waits, and after somebody allowed it on the dashboard. */
    const waits = async (h: House, words: string, daemon = h.daemon): Promise<string> => {
      const one = await begun(h, { daemon, answer: () => ({ outcome: "selected", optionId: "allow-once" }) });
      const prompting = one.prompt(one.session, words);
      await eventually(() => answer(one.shown).includes("your yes"));
      const [waiting, ...more] = h.gate.pending();
      expect([one.asked, more]).toEqual([[], []]);
      h.gate.resolve(waiting!.id, "allow-once", "somebody");
      const { shown } = await prompting;
      expect(one.asked).toEqual([]);
      return answer(shown);
    };

    test("a folder, in its question's own words; this machine's packages and what nobody would watch, by their command", async () => {
      const h = await house({ turns: [use("read", { path: "/home/peb/my_photos/a.jpg" }), { text: "A cat." }, use("exec", { command: "sudo apt install jq" }, "c2"), { text: "Installed." }, use("exec", { command: "nohup ./sync" }, "c3"), { text: "Off it goes." }] });
      expect(await waits(h, "What is in it?")).toBe("Waiting for your yes in Nouride. Nouva asks to read /home/peb/my\\_photos. Answer it on the dashboard, or with `nouride approvals`.\n\nA cat.");
      expect(await waits(h, "Install it")).toBe("Waiting for your yes in Nouride, to use exec.\n\n```\nsudo apt install jq\n```\n\nAnswer it on the dashboard, or with `nouride approvals`.\n\nInstalled.");
      expect(await waits(h, "Start it")).toContain("```\nnohup ./sync\n```");
      expect(h.settled).toEqual(["allow-once", "allow-once", "allow-once"]);
    });

    test("one that cannot be looked at, for it may be such a one", async () => {
      const h = await house({ turns: [use("exec", { command: "rm a" }), { text: "Done." }] });
      const softGet = async <T>(where: string): Promise<T> => {
        if (where === "/approvals") throw new Error("out of reach");
        return await h.daemon.softGet<T>(where);
      };
      expect(await waits(h, "Run it", { ...h.daemon, softGet })).toBe("Waiting for your yes in Nouride, to use exec. Answer it on the dashboard, or with `nouride approvals`.\n\nDone.");
    });
  });

  test("answered elsewhere before the editor was asked, it is not put there any more", async () => {
    const h = await house({ turns: [use("exec", { command: "rm a" }), { text: "Done." }] });
    // Whoever looks at the approvals finds that somebody was quicker.
    const softGet = async <T>(where: string): Promise<T> => {
      if (where === "/approvals") for (const { id } of h.gate.pending()) h.gate.resolve(id, "allow-once", "somebody");
      return await h.daemon.softGet<T>(where);
    };
    const { session, prompt, asked } = await begun(h, { daemon: { ...h.daemon, softGet } });
    expect(answer((await prompt(session, "Run it")).shown)).toBe("Done.");
    expect(asked).toEqual([]);
  });

  test("answered elsewhere meanwhile, the agent goes on, and the editor's late answer changes nothing", async () => {
    const h = await house({ turns: [use("exec", { command: "rm a" }), { text: "Done." }] });
    const late = Promise.withResolvers<{ outcome: "selected"; optionId: string }>();
    let refused = 0;
    const softPost = async <T>(where: string, body?: unknown): Promise<T> => {
      try {
        return await h.daemon.softPost<T>(where, body);
      } catch (err) {
        refused++;
        throw err;
      }
    };
    const { session, prompt, asked } = await begun(h, { daemon: { ...h.daemon, softPost }, answer: () => late.promise });
    const prompting = prompt(session, "Run it");
    await eventually(() => asked.length === 1);
    h.gate.resolve(h.gate.pending()[0]!.id, "allow-once", "somebody");
    expect((await prompting).ended).toBe("end_turn");
    late.resolve({ outcome: "selected", optionId: "deny" });
    await eventually(() => refused === 1);
    expect(JSON.stringify(h.bench.requests[1])).toContain("ran rm a");
  });
});

describe("a prompt called off", () => {
  test("is the daemon's stop, and the session goes on after it", async () => {
    const { fetch, letGo } = heldModel();
    const h = await house({ turns: [{ text: "Here." }], fetch });
    const { session, prompt, client } = await begun(h);
    const prompting = prompt(session, "Think hard");
    await eventually(() => turnsOf(h, session)[0]?.status === "running");
    client.cancel(session);
    expect((await prompting).ended).toBe("cancelled");
    expect(turnsOf(h, session)).toMatchObject([{ status: "cancelled" }]);
    letGo();
    expect(await prompt(session, "Now be quick")).toMatchObject({ ended: "end_turn" });
  });

  test("is what one that was stopped on the dashboard was, too", async () => {
    const { fetch, letGo } = heldModel();
    const h = await house({ turns: [{ text: "Here." }], fetch });
    cleanup.push(letGo);
    const { session, prompt } = await begun(h);
    const prompting = prompt(session, "Think hard");
    await eventually(() => turnsOf(h, session)[0]?.status === "running");
    await h.daemon.softPost("/stop", { chatId: session, gateway: LOCAL_GATEWAY_ID });
    expect((await prompting).ended).toBe("cancelled");
  });

  test("before its message went, sends none; just as it goes, stops the turn it begins", async () => {
    const { fetch, letGo } = heldModel();
    const h = await house({ turns: [{ text: "Here." }], fetch });
    cleanup.push(letGo);
    let at = "/events?";
    let stops = 0;
    let one!: Editor & { session: string };
    const cancelled = (off = one.heard.length) => (one.client.cancel(one.session), eventually(() => one.heard.includes("session/cancel", off)));
    const daemon: Daemon = {
      ...h.daemon,
      softGet: async <T>(where: string) => (where.startsWith(at) && (await cancelled()), await h.daemon.softGet<T>(where)),
      softPost: async <T>(where: string, body?: unknown) => {
        // The first stop finds nothing at work yet.
        if (where === at) (await cancelled(), await eventually(() => stops > 0));
        const answered = await h.daemon.softPost<T>(where, body);
        if (where === "/stop") stops += 1;
        return answered;
      },
    };
    one = await begun(h, { daemon });
    expect((await one.prompt(one.session, "Think hard")).ended).toBe("cancelled");
    expect(turnsOf(h, one.session)).toEqual([]);
    at = "/message";
    expect((await one.prompt(one.session, "Think hard")).ended).toBe("cancelled");
    expect(turnsOf(h, one.session)).toMatchObject([{ status: "cancelled" }]);
  });
});
