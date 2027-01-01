/**
 * `nouride acp` with the key of a connected app: an editor on one side, the adapter in the middle, and on the other the
 * daemon's own `/mcp` over HTTP, on a real pipeline (`mcp-server/app-bench.ts`). What the editor is shown, and that it
 * reaches no more than the connection's person, agents and permissions.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { RESOURCE_NOT_FOUND } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import { APP_GATEWAY_ID, type Tool } from "@nouride/shared";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { createAskChoiceTool } from "@/modules/tools/builtins/ask-choice.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { appDoor, type Patience } from "../../../cli/src/acp/app.ts";
import { AppLine } from "../../../cli/src/acp/app-line.ts";
import { eventually, tempDir } from "../helpers.ts";
import { type AppBench, appBench, heldModel, MIRA, MIRA_CHAT } from "../mcp-server/app-bench.ts";
import { answer, drawn, editor, type Editor, type EditorOptions } from "./acp-editor.ts";

const open: AppBench[] = [];
afterEach(async () => {
  for (const one of open.splice(0)) await one.close();
});

const MB = 1024 * 1024;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0xff, 0xfe, 1, 2]);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/** Three that ask first: a command, and a change of the install's settings and a folder, which only a person says yes to. */
const exec: Tool = {
  requiresApproval: true,
  definition: { name: "exec", description: "Runs a command.", parameters: { type: "object", properties: { command: { type: "string" } } } },
  gate: ({ command }) => ({ action: "ask", grantable: false, reason: String(command).includes("\u001b") ? `it deletes ${String(command)}` : "it deletes" }),
  execute: async ({ command }) => ({ content: `ran ${String(command)}`, isError: false }),
};
const settings: Tool = {
  requiresApproval: true,
  definition: { name: "settings", description: "Changes a setting.", parameters: { type: "object", properties: {} } },
  gate: () => ({ action: "ask", grantable: false, reason: "it changes a setting", hardlineClass: "setting" }),
  execute: async () => ({ content: "changed", isError: false }),
};

const read: Tool = {
  requiresApproval: true,
  definition: { name: "read", description: "Reads a file.", parameters: { type: "object", properties: { path: { type: "string" } } } },
  gate: () => ({ action: "ask", grantable: false, reason: "Nova asks to read /home/peb/my_photos.", hardlineClass: "folder" }),
  execute: async ({ path }) => ({ content: `read ${String(path)}`, isError: false }),
};

type Options = NonNullable<Parameters<typeof appBench>[0]>;

/** A daemon whose agents hold what an editor is shown the work of; `own`: files of nova's to send. */
async function start({ own = {}, ...options }: Options & { own?: Record<string, string | Uint8Array> } = {}): Promise<AppBench> {
  const made = await appBench({
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send", "look", "probe", "exec", "read", "settings", "ask_choice"]\n',
    deps: ({ dataDir }) => ({ attachments: new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 8 * MB }) }),
    tools: ({ bench }) => [
      ["send", createSendTool({ send: (ctx, file) => bench.pipeline.sendAttachment(ctx, file), sendTogether: (ctx, files) => bench.pipeline.sendAttachment(ctx, files), maxBytes: 8 * MB })],
      ["ask_choice", createAskChoiceTool({ ask: (ctx, question, choices) => bench.pipeline.askChoice(ctx, question, choices) })],
      ["exec", exec],
      ["read", read],
      ["settings", settings],
    ],
    ...options,
  });
  open.push(made);
  const folder = privateWorkspace(made.bench.config.daemon.workspaceDir, "nova");
  for (const [name, content] of Object.entries(own)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  }
  return made;
}

interface Zed extends EditorOptions {
  agent?: string;
  url?: string;
  patience?: Partial<Patience>;
}

/** An editor whose `nouride acp` has that key. */
function zed(b: AppBench, key: string, { agent, url = b.url, patience, ...options }: Zed = {}): Editor {
  return editor(appDoor({ line: new AppLine({ url, key, version: "0.0.0" }), patience: { pause: 20, ...patience }, ...(agent ? { agent } : {}) }), options);
}

/** The same with a session open. */
async function begun(b: AppBench, key: string, options: Zed = {}): Promise<Editor & { session: string }> {
  const one = zed(b, key, options);
  await one.client.initialize();
  return Object.assign(one, { session: (await one.client.newSession("/home/somebody/code")).sessionId });
}

const use = (name: string, args: object = {}, id = "c1") => ({ toolCalls: [{ id, name, args }] });
/** The turns of the newest conversation an app has here, oldest first. */
const turns = (b: AppBench) => b.bench.turns.forChat(APP_GATEWAY_ID, b.bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 1 })[0]?.chatId ?? "");

describe("a prompt", () => {
  test("is a message of that connection's: the agent's steps and its answer arrive, each once", async () => {
    const b = await start({ turns: [{ text: "Let me look. ", ...use("look", { at: "the sky" }) }, { text: "It is blue." }] });
    const { value, id } = b.connect({ name: null });
    const { session, prompt } = await begun(b, value);
    const { ended, shown } = await prompt(session, "What colour is it?");
    expect(ended).toBe("end_turn");
    expect(shown.filter(({ sessionUpdate }) => sessionUpdate !== "agent_message_chunk")).toEqual([
      { sessionUpdate: "tool_call", toolCallId: "c1", title: expect.stringContaining("look"), kind: "other", status: "in_progress" },
      { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed", content: [{ type: "content", content: { type: "text", text: expect.stringContaining("look") } }] },
    ]);
    expect(answer(shown)).toMatch(/^Let me look\.\s+It is blue\.$/);

    // The conversation is that connection's own, held for its person under the session's id, and it goes by the editor's name.
    expect(b.tokens.nameOf(id)).toBe("zed");
    expect(turns(b)).toMatchObject([{ agentId: "nova", prompt: "What colour is it?", senderId: MIRA }]);
    expect((await b.call(value, "conversation_read", { conversation: session })).data).toMatchObject({ state: "done", reply: "It is blue." });
  });

  test("a question the agent asks back has its answers under it, and what it said before stays", async () => {
    const b = await start({ turns: [{ text: "One thing first.", ...use("ask_choice", { question: "Which day?", choices: ["Monday", "Tuesday"] }) }] });
    const { session, prompt } = await begun(b, b.connect().value);
    const { ended, shown } = await prompt(session, "Book it");
    expect([ended, answer(shown)]).toEqual(["end_turn", "One thing first.\n\nWhich day?\n\n1. Monday\n2. Tuesday"]);
  });

  test("where the model cannot be reached, the answer says so once, and corrects nothing", async () => {
    const b = await start({ turns: [{ text: "First, a look. ", ...use("look", { at: "it" }) }, { refuse: 402 }] });
    const { session, prompt } = await begun(b, b.connect().value);
    const { ended, shown } = await prompt(session, "Look at it");
    expect(ended).toBe("end_turn");
    const [turn] = turns(b);
    expect(turn!.status).toBe("failed");
    expect(answer(shown)).toStartWith("First, a look.");
    expect(answer(shown)).toEndWith(turn!.reply.replace(/^First, a look\.\s*/, ""));
    expect(answer(shown)).not.toContain("(corrected)");
  });

  test("what the agent said between two of them comes with the next, apart from its answer", async () => {
    const b = await start({ turns: [{ text: "Started." }, { text: "The build is done." }, { text: "Three files." }] });
    const { session, prompt } = await begun(b, b.connect().value);
    await prompt(session, "Start the build");
    const { chatId } = turns(b)[0]!;
    b.bench.pipeline.wakeForMission({ agentId: "nova", gatewayId: APP_GATEWAY_ID, chatId }, "nova", () => ({ text: "Its job is over.", raw: { via: "mission word" } }));
    await eventually(() => turns(b).length === 2 && turns(b)[1]!.status === "done");
    expect(drawn((await prompt(session, "How many files?")).shown)).toEqual(["agent: The build is done.\n\nThree files."]);
  });
});

describe("who answers", () => {
  test("the agent asked for, or else the connection's first; and never one the key may not ask", async () => {
    const b = await start({ turns: [{ text: "Here." }] });
    const { value } = b.connect({ agents: ["nova", "kelana"] });
    const [named, unsaid] = [await begun(b, value, { agent: "kelana" }), await begun(b, value)];
    await named.prompt(named.session, "Who are you?");
    expect(turns(b)[0]!.agentId).toBe("kelana");
    await unsaid.prompt(unsaid.session, "Who are you?");
    expect(turns(b)[0]!.agentId).toBe("nova");
    await expect(begun(b, value, { agent: "nox" })).rejects.toThrow("This key may not ask nox. It may ask nova, kelana.");
    await expect(begun(b, b.connect({ agents: [] }).value)).rejects.toThrow("This key may ask no agent. Choose one for it on Nouride's Connected apps page.");
  });

  test("a key without the permission, one that is dead, a server switched off and an address with no Nouride: each says what to do", async () => {
    const b = await start();
    await expect(begun(b, b.connect({ scopes: ["memory"] }).value)).rejects.toThrow("This app may not ask agents.");
    await expect(begun(b, b.connect().value, { url: "http://127.0.0.1:9/mcp" })).rejects.toThrow("Nouride cannot be reached at http://127.0.0.1:9/mcp.");
    const gone = b.connect();
    const one = await begun(b, gone.value);
    b.tokens.revoke(gone.id, Date.now());
    const DEAD = "This key opens nothing any more. Make a new one on Nouride's Connected apps page, and give it to this app as NOURIDE_TOKEN.";
    await expect(begun(b, gone.value)).rejects.toThrow(DEAD);
    // In the middle of a session as well: nothing goes on under a key that was taken back.
    await expect(one.prompt(one.session, "Are you there?")).rejects.toThrow(DEAD);
    b.bench.config.mcpServer.enabled = false;
    await expect(begun(b, b.connect().value)).rejects.toThrow(`There is no Nouride at ${b.url}, or its connected apps are switched off there.`);
    expect(b.bench.requests).toEqual([]);
  });

  test("an agent that takes no messages now says so, and is asked nothing", async () => {
    const b = await start({ turns: [{ text: "Here." }] });
    const { session, prompt } = await begun(b, b.connect().value);
    b.bench.registry.pause("nova");
    await expect(prompt(session, "Are you there?")).rejects.toThrow(/asleep/);
    expect(b.bench.requests).toEqual([]);
  });
});

describe("a call that needs a yes", () => {
  test("is put to the person at the editor where the key may answer for them: once, or no", async () => {
    const b = await start({ turns: [use("exec", { command: "rm -r build" }), { text: "Gone." }, use("exec", { command: "rm -r src" }, "c2"), { text: "I left it." }] });
    const { value } = b.connect({ scopes: ["agents", "approvals"] });
    const said = ["allow", "deny"];
    const { session, prompt, asked } = await begun(b, value, { answer: () => ({ outcome: "selected", optionId: said.shift()! }) });
    const { shown } = await prompt(session, "Clean up");
    expect(drawn(shown)).toEqual(["c1 begins", "c1 completed", "agent: Gone."]);
    expect(asked).toEqual([
      {
        sessionId: session,
        toolCall: { toolCallId: "c1", title: "exec rm -r build", content: [{ type: "content", content: { type: "text", text: "it deletes" } }] },
        options: [
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      },
    ]);
    // The step keeps the name it was shown with.
    expect(shown.find(({ sessionUpdate }) => sessionUpdate === "tool_call")).toMatchObject({ title: "exec rm -r build" });
    expect(JSON.stringify(b.bench.requests[1])).toContain("ran rm -r build");
    expect(answer((await prompt(session, "And the sources")).shown)).toBe("I left it.");
    expect(JSON.stringify(b.bench.requests[3])).not.toContain("ran rm -r src");
    expect(asked).toHaveLength(2);
  });

  test("reaches the editor with the control characters of its reason and title written out", async () => {
    const b = await start({ turns: [use("exec", { command: "rm a\u001b[2K" }), { text: "Gone." }] });
    const { value } = b.connect({ scopes: ["agents", "approvals"] });
    const { session, prompt, asked } = await begun(b, value, { answer: () => ({ outcome: "selected", optionId: "allow" }) });
    await prompt(session, "Clean up");
    expect(JSON.stringify(asked[0]!.toolCall)).not.toContain("\\u001b");
    expect(asked[0]!.toolCall.content).toEqual([{ type: "content", content: { type: "text", text: expect.stringContaining("rm a\\u{1b}[2K") } }]);
  });

  test("one closed at the editor without an answer waits on, for whoever answers it in Nouride", async () => {
    const b = await start({ turns: [use("probe", { target: "the disk" }), { text: "Probed." }] });
    const { session, prompt, asked } = await begun(b, b.connect({ scopes: ["agents", "approvals"] }).value);
    const prompting = prompt(session, "Probe the disk");
    await eventually(() => asked.length === 1);
    expect(asked[0]!.toolCall).toMatchObject({ toolCallId: "c1", title: expect.stringMatching(/^probe .*the disk/) });
    const [waiting] = b.gate.pending();
    b.gate.resolve(waiting!.id, "allow-once", MIRA_CHAT);
    expect(await prompting).toMatchObject({ ended: "end_turn" });
    expect(asked).toHaveLength(1);
  });

  test("without the permission, or where no app may answer, the answer says where to", async () => {
    const b = await start({ turns: [use("exec", { command: "rm -r build" }), { text: "Gone." }, use("settings", {}, "c2"), { text: "Changed." }, use("read", { path: "/home/peb/my_photos/a.jpg" }, "c3"), { text: "A cat." }] });
    const may = async (scopes: ("agents" | "approvals")[], words: string) => {
      const one = await begun(b, b.connect({ scopes }).value, { answer: () => ({ outcome: "selected", optionId: "allow" }) });
      const prompting = one.prompt(one.session, words);
      await eventually(() => answer(one.shown).includes("your yes"));
      b.gate.resolve(b.gate.pending()[0]!.id, "allow-once", MIRA_CHAT);
      const { shown } = await prompting;
      expect(one.asked).toEqual([]);
      return answer(shown);
    };
    expect(await may(["agents"], "Clean up")).toBe("Waiting for your yes in Nouride, to use exec.\n\n```\nrm -r build\n```\n\nAnswer it in your chat there, or on the dashboard.\n\nGone.");
    expect(await may(["agents", "approvals"], "Change it")).toBe("Waiting for your yes in Nouride, to use settings. Answer it in your chat there, or on the dashboard.\n\nChanged.");
    expect(await may(["agents", "approvals"], "What is in it?")).toBe("Waiting for your yes in Nouride. Nova asks to read /home/peb/my\\_photos. Answer it in your chat there, or on the dashboard.\n\nA cat.");
  });
});

describe("a prompt called off", () => {
  test("stops the agent, however far it is, and nothing goes on", async () => {
    const { fetch, letGo } = heldModel();
    const b = await start({ turns: [{ text: "Too late." }], fetch });
    const { session, prompt, client } = await begun(b, b.connect().value);
    const prompting = prompt(session, "Think hard");
    await eventually(() => turns(b)[0]?.status === "running");
    client.cancel(session);
    expect((await prompting).ended).toBe("cancelled");
    expect(turns(b)).toMatchObject([{ status: "cancelled" }]);
    letGo();
    // The session is as good as before.
    expect(await prompt(session, "Now be quick")).toMatchObject({ ended: "end_turn" });
  });

  test("before its message went, sends none", async () => {
    const b = await start({ turns: [{ text: "Here." }] });
    const { prompt, client } = await begun(b, b.connect().value);
    // A session this adapter does not know has its agent asked for first, and the cancel comes meanwhile.
    const prompting = prompt("acp-from-before", "Think hard");
    client.cancel("acp-from-before");
    expect((await prompting).ended).toBe("cancelled");
    expect([turns(b), b.bench.requests]).toEqual([[], []]);
  });
});

describe("files", () => {
  test("a picture, a text the editor put in and a file it links to go with the prompt, under their names", async () => {
    const b = await start({ turns: [{ text: "Read." }] });
    const folder = tempDir("linked");
    writeFileSync(join(folder, "catatan ä.md"), "# Senin\n");
    writeFileSync(join(folder, "belanja.txt"), "beras 2\n");
    const { session, prompt } = await begun(b, b.connect().value);
    await prompt(
      session,
      "Look at these",
      { type: "image", data: base64(PNG), mimeType: "image/png" },
      { type: "resource", resource: { uri: "file:///code/a.ts", text: "const a = 1;" } },
      { type: "resource_link", uri: pathToFileURL(join(folder, "catatan ä.md")).href, name: "catatan ä.md" },
      { type: "resource_link", uri: "https://example.com/spec", name: "the spec" },
      { type: "resource_link", uri: "file:///code/no%20such.ts#L3:9", name: "no such.ts" },
      { type: "text", text: `Attached local file: ${join(folder, "belanja.txt")}` },
    );
    const [turn] = turns(b);
    expect(turn!.prompt).toContain(
      "Look at these\n\n/code/a.ts, which is on my computer and not on yours:\n```\nconst a = 1;\n```\n\n(catatan ä.md, attached)\n\n(https://example.com/spec)\n\n(/code/no such.ts#L3:9, which is on my computer and not on yours)",
    );
    expect(turn!.prompt).toContain(`(${join(folder, "belanja.txt")}, attached as belanja.txt)`);
    expect(turn!.attachments!.map(({ name, mimeType, direction, path }) => [name, mimeType, direction, new Uint8Array(readFileSync(path!))])).toEqual([
      ["image-1.png", "image/png", "in", PNG],
      ["catatan ä.md", "text/markdown", "in", new TextEncoder().encode("# Senin\n")],
      ["belanja.txt", "text/plain", "in", new TextEncoder().encode("beras 2\n")],
    ]);
    // By its name on the disk as well, which is what the agent is told.
    expect(turn!.attachments![1]!.path).toEndWith("-catatan_ä.md");
  });

  test("what the agent sends stands under its answer, with what it said of it: a picture drawn, and each behind a link", async () => {
    const b = await start({ turns: [use("send", { paths: ["chart.png", "report.txt"], text: "October, and its chart" }), { text: "Both are yours." }], own: { "chart.png": PNG, "report.txt": "Fine." } });
    const { session, prompt } = await begun(b, b.connect().value);
    const { shown } = await prompt(session, "Send the report");
    const links = [...answer(shown).matchAll(/\]\((\S+)\)/g)].map(([, link]) => link!);
    expect(answer(shown)).toBe(`Both are yours.\n\nOctober, and its chart\n\n[chart.png](${links[0]})\n\n[report.txt](${links[1]})`);
    expect(shown.filter((update) => update.sessionUpdate === "agent_message_chunk" && update.content.type !== "text")).toEqual([{ sessionUpdate: "agent_message_chunk", content: { type: "image", data: base64(PNG), mimeType: "image/png" } }]);
    // With no key: the link is for the person at the editor to open.
    expect(await (await fetch(links[1]!)).text()).toBe("Fine.");
  });
});

describe("a session opened again", () => {
  test("is told whole, by another start of the adapter, and goes on", async () => {
    const b = await start({
      turns: [use("look", { at: "it" }), use("send", { path: "chart.png" }, "c2"), { text: "Here." }, { text: "Noted." }, { text: "The build is done." }, { text: "Go on." }],
      own: { "chart.png": PNG },
    });
    const { value } = b.connect();
    const first = await begun(b, value);
    await first.prompt(first.session, "Draw it");
    await first.prompt(first.session, `Remember this: ${"one word after another, ".repeat(200)}and done.`);
    const { chatId } = turns(b)[0]!;
    b.bench.pipeline.wakeForMission({ agentId: "nova", gatewayId: APP_GATEWAY_ID, chatId }, "nova", () => ({ text: "Its job is over.", raw: { via: "mission word" } }));
    await eventually(() => turns(b).length === 3 && turns(b)[2]!.status === "done");

    const next = zed(b, value);
    await next.client.initialize();
    await next.client.loadSession(first.session, "/home/somebody/code");
    const [link] = /\((http\S+)\)/.exec(answer(next.told))!.slice(1);
    expect(drawn(next.told)).toEqual([
      "person: Draw it",
      "c1 begins",
      "c1 completed",
      "c2 begins",
      "c2 completed",
      `agent: Here.\n\n[chart.png](${link})`,
      "agent: <image/png>",
      `person: Remember this: ${"one word after another, ".repeat(200)}and done.`,
      // What the daemon said to the agent itself is nobody's words, and only its answer shows.
      "agent: Noted.\n\nThe build is done.",
    ]);
    // Told of once: a prompt after it brings its own answer alone.
    expect(answer((await next.prompt(first.session, "And now?")).shown)).toBe("Go on.");
    expect(turns(b)).toHaveLength(4);
  });

  test("goes on with the agent it was with, whichever is the connection's first", async () => {
    const b = await start({ turns: [{ text: "Here." }] });
    const { value } = b.connect({ agents: ["nova", "kelana"] });
    const first = await begun(b, value, { agent: "kelana" });
    await first.prompt(first.session, "Hello");
    for (const named of [{}, { agent: "kelana" }]) {
      const next = zed(b, value, named);
      await next.client.initialize();
      await next.client.loadSession(first.session, "/home/somebody/code");
      expect(answer((await next.prompt(first.session, "And now?")).shown)).toBe("Here.");
    }
    expect(turns(b).map(({ agentId }) => agentId)).toEqual(["kelana", "kelana", "kelana"]);
  });

  test("is not found by an app that names another agent since, so that it begins one with that agent", async () => {
    const b = await start({ turns: [{ text: "Here." }] });
    const { value } = b.connect({ agents: ["nova", "kelana"] });
    const first = await begun(b, value, { agent: "kelana" });
    await first.prompt(first.session, "Hello");
    const next = zed(b, value, { agent: "nova" });
    await next.client.initialize();
    await expect(next.client.loadSession(first.session, "/home/somebody/code")).rejects.toMatchObject({
      code: RESOURCE_NOT_FOUND,
      data: { sessionId: first.session },
      message: expect.stringContaining(`Session not found: ${first.session} with nova. It is with kelana: start a new one`),
    });
    expect(next.told).toEqual([]);
  });

  test("one that is not there, and another connection's, are both not found", async () => {
    const b = await start({ turns: [{ text: "Here." }] });
    const { value } = b.connect();
    const mine = await begun(b, value);
    await mine.prompt(mine.session, "Hello");
    const missing = async (key: string, session: string) => {
      const one = zed(b, key);
      await one.client.initialize();
      const error = (await one.client.loadSession(session, "/home/somebody/code").catch((err: unknown) => err)) as { code: number; data: unknown; message: string };
      expect(one.told).toEqual([]);
      return { code: error.code, data: error.data, message: error.message };
    };
    const refused = (session: string) => ({ code: RESOURCE_NOT_FOUND, data: { sessionId: session }, message: expect.stringContaining(`Session not found: ${session}`) });
    expect(await missing(value, "acp-never-was-here")).toEqual(refused("acp-never-was-here"));
    expect(await missing(b.connect({ name: "OpenBot" }).value, mine.session)).toEqual(refused(mine.session));
  });
});
