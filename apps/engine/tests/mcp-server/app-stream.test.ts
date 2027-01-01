/**
 * What an app hears without asking again, through `/mcp` as a client reads it: how its call goes while that waits, and
 * between its calls what happens in what it may see. And what it is never told: what is somebody else's, what it has no
 * permission to know of, and anything at all once its key opens nothing any more.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { McpClient, type McpTool, streamableHttpTransport } from "@nouride/mcp";
import { APP_GATEWAY_ID, LOCAL_GATEWAY_ID, sessionIdFor } from "@nouride/shared";
import { newAppChat } from "@/modules/gateways/app.ts";
import { answered } from "@/modules/mcp-server/tool-group.ts";
import type { Mission } from "@/modules/missions/types.ts";
import type { BeginTurn, FinishTurn } from "@/modules/turns/turns.store.ts";
import { eventually } from "../helpers.ts";
import { missionsHarness } from "../missions/harness.ts";
import { type AppBench, appBench, heldModel, MIRA, MIRA_CHAT, turnsOf } from "./app-bench.ts";
import { type CallsBench, callsBench } from "./app-calls-bench.ts";
import { callsHearing, joins, listens, type Listener, listsOf, newsOf, post } from "./app-listener.ts";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

const DAY = 86_400_000;
/** Heard from so rarely that a test of a second never is: what it is told came of what happened. */
const NEVER = { progress: 600_000, stream: 600_000 };
const OFTEN = { progress: 20, stream: 20 };
type Options = NonNullable<Parameters<typeof appBench>[0]>;

async function start(given: Options = {}): Promise<AppBench> {
  const b = await appBench({ everyMs: NEVER, ...given });
  cleanup.push(() => b.close());
  return b;
}
async function startCalls(given: Parameters<typeof callsBench>[0] = {}): Promise<CallsBench> {
  const b = await callsBench({ everyMs: NEVER, ...given });
  cleanup.push(() => b.close());
  return b;
}

const use = (name: string, args: object, id = "c1") => ({ toolCalls: [{ id, name, args }] });
const progressOf = ({ messages }: Listener) => messages.flatMap(({ method, params }) => (method === "notifications/progress" ? [params!] : []));
const answerOf = ({ messages }: Listener) => messages.at(-1)!.result!.structuredContent!;
const audited = (b: AppBench, action: string) => (b.audit.flush(), b.audit.recent(500).filter((row) => row.action === action));

/** A conversation of the app's with an agent, in which a turn is what the test writes. */
function conversationOf(b: AppBench, app: { id: string }, { agentId = "nova", opener = MIRA } = {}) {
  const at = { agentId, gatewayId: APP_GATEWAY_ID, chatId: newAppChat(app.id) };
  b.bench.sessions.keepOpened(at, opener);
  const { turns } = b.bench;
  const begin = (more: Partial<BeginTurn> = {}) => turns.begin({ sessionId: sessionIdFor(at), ...at, senderId: opener, prompt: "Go on", ...more });
  return {
    chatId: at.chatId,
    begin,
    ends: (patch: FinishTurn = { status: "done", reply: "Done." }, more?: Partial<BeginTurn>) => turns.finish(begin(more), patch),
    /** A call of the agent's that waits for a yes, asked in this conversation. */
    asks: (command: string, more: Partial<Parameters<AppBench["gate"]["request"]>[0]> = {}) =>
      void b.gate.request({ ...at, gateway: "web", senderId: opener, tool: "exec", params: { command }, grantable: false, autoCoverable: false, reason: "it deletes", ...more }),
  };
}

describe("a call that waits", () => {
  test("says each step of the agent's as it comes, under the name its client gave it, and then the answer", async () => {
    const model = heldModel(1);
    const b = await start({ turns: [use("look", { at: "the sky" }), { text: "Blue." }], fetch: model.fetch });
    const call = await callsHearing(b, b.connect().value, "agent_ask", { agent: "nova", message: "Look up" }, { progressToken: "look-7", id: "a1" });
    expect([call.status, call.headers.get("content-type")]).toEqual([200, "text/event-stream"]);
    await eventually(() => call.messages.length > 0);
    // Heard while the agent is still at work, with nothing asked for a second time.
    expect(call.over).toBe(false);
    expect(call.messages[0]).toEqual({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: "look-7", progress: 1, message: expect.stringContaining("the sky") } });
    model.letGo();
    await eventually(() => call.over);
    const answers = call.messages.filter((message) => message.id !== undefined);
    expect(answers).toEqual([call.messages.at(-1)!]);
    expect(answers[0]).toMatchObject({ id: "a1", result: { isError: false, structuredContent: { state: "done", reply: "Blue." } } });
    // It is one call, on the record as every other.
    expect(audited(b, "mcp_call")).toHaveLength(1);
  });

  test("is answered in whole characters alone, in one piece or as it goes: a client may take no other", async () => {
    const b = await start();
    const { value } = b.connect();
    const asked = async (accept: string, meta: object) => {
      const headers = { authorization: `Bearer ${value}`, "content-type": "application/json", accept };
      const said = await fetch(b.url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "cut \ud83e", arguments: {}, ...meta } }) });
      return [said.headers.get("content-type"), await said.text()];
    };
    for (const [accept, meta, type] of [
      ["application/json", {}, "application/json"],
      ["application/json, text/event-stream", { _meta: { progressToken: "p" } }, "text/event-stream"],
    ] as const) {
      expect(await asked(accept, meta)).toEqual([type, expect.stringContaining('"text":"No tool cut \\ufffd."')]);
    }
    // The data a client reads out of the words is JSON of its own.
    expect(answered({ reply: "cut \ud83e" }).text).toBe('{"reply":"cut \\ufffd"}');
  });

  test("goes on being heard from while there is nothing new, a step further each time", async () => {
    const model = heldModel(1);
    const b = await start({ turns: [use("look", { at: "the sky" }), { text: "Blue." }], fetch: model.fetch, everyMs: { ...NEVER, progress: 20 } });
    const call = await callsHearing(b, b.connect().value, "agent_ask", { agent: "nova", message: "Look up" }, { progressToken: 0 });
    const repeated = () => progressOf(call).slice(-3);
    // The same step said three times over: nothing came of it yet.
    await eventually(() => repeated().length === 3 && repeated()[0]!.message !== undefined && new Set(repeated().map(({ message }) => message)).size === 1);
    model.letGo();
    await eventually(() => call.over);
    expect(progressOf(call).map(({ progress }) => progress)).toEqual(progressOf(call).map((_, at) => at + 1));
    expect(new Set(progressOf(call).map(({ progressToken }) => progressToken))).toEqual(new Set([0]));
    expect(answerOf(call)).toMatchObject({ reply: "Blue." });
  });

  test("says a step once, however much of the answer is written meanwhile", async () => {
    const b = await start();
    const app = b.connect();
    const { chatId, begin } = conversationOf(b, app);
    const { turns } = b.bench;
    const turn = begin();
    turns.step(turn, "tool", "look at the sky", { callId: "c1", name: "look" });
    const call = await callsHearing(b, app.value, "conversation_read", { conversation: chatId, wait: 20 });
    await eventually(() => progressOf(call).length > 0);
    // Each look at the conversation counts as somebody there to be asked: that is how a test sees them pass.
    const looks = spyOn(b.reach, "notePoll");
    for (let written = "", n = 1; n <= 3; n += 1) {
      turns.setReply(turn, (written += "It is blue. "));
      await eventually(() => looks.mock.calls.length >= n);
    }
    turns.step(turn, "tool_done", "look ok", { callId: "c1", name: "look", error: false });
    turns.step(turn, "note", "now the sea");
    await eventually(() => progressOf(call).length > 1);
    turns.finish(turn, { status: "done", reply: "Both blue." });
    await eventually(() => call.over);
    expect(progressOf(call).map(({ message }) => message)).toEqual(["look at the sky", "now the sea"]);
    expect(answerOf(call)).toMatchObject({ reply: "Both blue." });
  });

  test("hands a program the steps themselves as they come, all of them, and has them again in its answer", async () => {
    const b = await start({ knownSecrets: { FORGE: "tok-of-the-forge-123" } });
    const app = b.connect();
    const { chatId, begin } = conversationOf(b, app);
    const { turns } = b.bench;
    const cursor = b.bench.events.latest();
    const turn = begin();
    // More than one read holds, before the first look at them.
    for (let n = 1; n <= 210; n += 1) turns.step(turn, "note", n === 7 ? "step 7 with tok-of-the-forge-123" : `step ${n}`);
    const rowsOf = (one: Listener) => progressOf(one).flatMap(({ _meta }) => (_meta?.["com.nouride/steps"] ?? []) as { seq: number; kind: string; data: Record<string, unknown> }[]);
    const read = (args: object) => callsHearing(b, app.value, "conversation_read", { conversation: chatId, since: cursor, wait: 20, ...args });
    const [program, model] = [await read({ events: true }), await read({})];
    await eventually(() => rowsOf(program).length > 210);
    turns.setReply(turn, "It is tok-of-the-");
    await eventually(() => rowsOf(program).at(-1)!.kind === "reply");
    expect(program.over).toBe(false);
    turns.setReply(turn, "It is tok-of-the-forge-123.");
    const answered = () => rowsOf(program).flatMap(({ kind, data }) => (kind === "reply" ? [data.text] : []));
    await eventually(() => answered().length > 1);
    // A credential cut between two looks at it, too.
    expect(answered()).toEqual(["It is ", "[REDACTED:FORGE]."]);
    // A helper's step is written in this chat and is no row of the conversation: nothing is said of it.
    const looks = spyOn(b.reach, "notePoll");
    turns.step(begin({ sessionId: "ses_helper", cause: { via: "delegate", parent: turn } }), "note", "a helper's");
    await eventually(() => looks.mock.calls.length > 1);
    turns.step(turn, "steer", "and the last one");
    await eventually(() => rowsOf(program).at(-1)!.kind === "steer");
    expect(progressOf(program).some(({ _meta }) => (_meta?.["com.nouride/steps"] as object[] | undefined)?.length === 0)).toBe(false);
    turns.finish(turn, { status: "done", reply: "It is tok-of-the-forge-123." });
    await eventually(() => program.over && model.over);
    const heard = rowsOf(program);
    expect(heard.map(({ seq }) => seq)).toEqual([...new Set(heard.map(({ seq }) => seq))].sort((one, other) => one - other));
    expect(heard.filter(({ kind }) => kind === "note")).toHaveLength(210);
    const answer = answerOf(program) as { steps: { seq: number }[]; more?: true };
    expect(answer.steps).toEqual(heard.slice(0, answer.steps.length));
    expect(answer).toMatchObject({ state: "done", more: true });
    // Whoever reads lines is told lines.
    expect(rowsOf(model)).toEqual([]);
    for (const one of [program, model]) expect(JSON.stringify(one.messages)).not.toContain("tok-of-the-forge-123");
  });

  test("is answered whole, as JSON, where its client did not ask to hear it, or reads no streams", async () => {
    const b = await start({ turns: Array.from({ length: 6 }, () => ({ text: "Here." })) });
    const { value } = b.connect();
    const ask = (meta?: object) => ({ id: 1, method: "tools/call", params: { name: "agent_ask", arguments: { agent: "nova", message: "Hi" }, ...(meta ? { _meta: meta } : {}) } });
    const both = "application/json, text/event-stream";
    const whole = async (message: object, accept?: string) => {
      const response = await post(b, value, message, accept ? { accept } : {});
      expect(response.headers.get("content-type")).toContain("application/json");
      return (await response.json()) as { result: { structuredContent: { reply: string } } };
    };
    for (const [message, accept] of [[ask(), both], [ask({ progressToken: "p" }), "application/json"], [ask({ progressToken: "p" }), undefined], [ask({ progressToken: { a: 1 } }), both], [ask({ progressToken: null }), both]] as const) {
      expect((await whole(message, accept)).result.structuredContent.reply).toBe("Here.");
    }
    // Nothing else a client asks for takes any time.
    expect(await whole({ id: 1, method: "tools/list", params: { _meta: { progressToken: "p" } } }, both)).toHaveProperty("result.tools");
    // And several in one request are answered in one.
    const batch = await fetch(b.url, { method: "POST", headers: { authorization: `Bearer ${value}`, accept: both }, body: JSON.stringify([{ jsonrpc: "2.0", ...ask({ progressToken: "p" }) }]) });
    expect(await batch.json()).toMatchObject([{ id: 1, result: { structuredContent: { reply: "Here." } } }]);
  });

  test("hides every credential the daemon knows in what it says meanwhile", async () => {
    const model = heldModel(1);
    const b = await start({ turns: [use("look", { at: "tok-of-the-forge-123" }), { text: "Seen." }], fetch: model.fetch, knownSecrets: { FORGE: "tok-of-the-forge-123" } });
    const call = await callsHearing(b, b.connect().value, "agent_ask", { agent: "nova", message: "Look" });
    await eventually(() => progressOf(call).length > 0);
    model.letGo();
    await eventually(() => call.over);
    expect(progressOf(call)[0]!.message).toContain("look");
    expect(JSON.stringify(call.messages)).not.toContain("tok-of-the-forge-123");
  });

  test("says that its owner is asked where the app knows of the question, and the answer once they have", async () => {
    const b = await start({ turns: [use("probe", { target: "disk" }), { text: "Probed." }] });
    const { value } = b.connect();
    const first = await callsHearing(b, value, "agent_ask", { agent: "nova", message: "Probe it" });
    await eventually(() => first.over);
    const { conversation, approvals } = answerOf(first) as { conversation: string; approvals: { id: string }[] };
    expect(answerOf(first).state).toBe("waiting_for_approval");
    const next = await callsHearing(b, value, "conversation_read", { conversation, wait: 20 });
    await eventually(() => progressOf(next).length > 0);
    expect(progressOf(next).map(({ message }) => message)).toEqual(["Waiting for its owner's yes."]);
    b.gate.resolve(approvals[0]!.id, "allow-once", MIRA_CHAT);
    await eventually(() => next.over);
    expect(answerOf(next)).toMatchObject({ state: "done", reply: "Probed." });
  });

  test("a command the app runs itself says that its owner is asked, and then what it prints", async () => {
    const b = await startCalls({ level: "careful", knownSecrets: { FORGE: "tok-of-the-forge-123" } });
    const { value } = b.connect({ scopes: ["exec"] });
    const goOn = join(b.bench.dataDir, "go-on");
    const call = await callsHearing(b, value, "command_run", { agent: "nova", command: `echo building with tok-of-the-forge-123; until [ -e ${goOn} ]; do sleep 0.02; done; rm ${goOn}; echo built` });
    await eventually(() => progressOf(call).length > 0);
    expect(progressOf(call).map(({ message }) => message)).toEqual(["Waiting for its owner's yes."]);
    b.gate.resolve((await b.asked()).id, "allow-once", MIRA_CHAT);
    await eventually(() => progressOf(call).length > 1);
    expect(call.over).toBe(false);
    expect(progressOf(call)[1]!.message).toMatch(/^building with /);
    writeFileSync(goOn, "");
    await eventually(() => call.over);
    expect(answerOf(call)).toMatchObject({ state: "done", exit_code: 0 });
    expect(answerOf(call).output).toContain("built");
    expect(JSON.stringify(call.messages)).not.toContain("tok-of-the-forge-123");
    expect(existsSync(goOn)).toBe(false);
  });

  test("a client that leaves in the middle ends its wait, and the agent works on", async () => {
    const model = heldModel();
    const b = await start({ turns: [{ text: "Done." }], fetch: model.fetch, everyMs: { ...NEVER, progress: 20 } });
    const { value } = b.connect();
    const call = await callsHearing(b, value, "agent_ask", { agent: "nova", message: "Build", wait: 80 });
    await eventually(() => progressOf(call).length > 1);
    call.leave();
    // Its call is on the record once it has ended.
    await eventually(() => audited(b, "mcp_call").length === 1);
    model.letGo();
    const { conversation } = (await b.call(value, "conversations_list")).data.conversations[0]!;
    expect((await b.call(value, "conversation_read", { conversation })).data).toMatchObject({ state: "done", reply: "Done." });
  });
});

describe("a call its client calls off", () => {
  const cancel = (b: AppBench, value: string, requestId: string | number, session?: string) => post(b, value, { method: "notifications/cancelled", params: { requestId } }, session ? { session } : {});

  test("ends its wait at once, and the agent goes on; nobody else ends it", async () => {
    const model = heldModel();
    const b = await start({ turns: [{ text: "First." }, { text: "Second." }], fetch: model.fetch });
    const zed = b.connect();
    const other = b.connect({ label: "other" });
    const [mine, another] = [await joins(b, zed.value), await joins(b, zed.value)];
    const call = await callsHearing(b, zed.value, "agent_ask", { agent: "nova", message: "Build", wait: 80 }, { id: 7, session: mine });
    await eventually(() => b.bench.inbox.openIn(APP_GATEWAY_ID, String(b.bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 1 })[0]?.chatId)));

    // Another window of the same app, one that names no session, an id of another kind, and another app that guessed it.
    for (const [value, id, session] of [[zed.value, 7, another], [zed.value, 7, undefined], [zed.value, "7", mine], [other.value, 7, mine]] as const) {
      expect((await cancel(b, value, id, session)).status).toBe(202);
    }
    expect((await post(b, zed.value, { id: 2, method: "ping" }, { session: mine })).status).toBe(200);
    expect(call.over).toBe(false);

    expect((await cancel(b, zed.value, 7, mine)).status).toBe(202);
    await eventually(() => call.over);
    // Nothing is said to a client of a call it wants no answer to; it is on the record as every other.
    expect(call.messages.filter(({ id }) => id !== undefined)).toEqual([]);
    expect(audited(b, "mcp_call").map(({ details }) => details!.tool)).toEqual(["agent_ask"]);
    const { conversation } = (await b.call(zed.value, "conversations_list")).data.conversations[0]!;
    expect((await b.call(zed.value, "conversation_read", { conversation })).data.state).toBe("working");
    model.letGo();
    expect((await b.call(zed.value, "conversation_read", { conversation, wait: 5 })).data).toMatchObject({ state: "done", reply: "First." });
  });

  test("gets no answer as JSON either, and the others in its batch get theirs", async () => {
    const b = await start();
    const app = b.connect();
    const session = await joins(b, app.value);
    const { chatId, begin } = conversationOf(b, app);
    begin();
    const waits = (id: number) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "conversation_read", arguments: { conversation: chatId, wait: 80 } } });
    // Each look at the conversation counts as somebody there to be asked: that is how a test sees that one is waiting.
    const looks = spyOn(b.reach, "notePoll");
    const alone = post(b, app.value, waits(7), { session });
    await eventually(() => looks.mock.calls.length > 0);
    await cancel(b, app.value, 7, session);
    const answer = await alone;
    expect([answer.status, await answer.text()]).toEqual([202, ""]);

    looks.mockClear();
    const both = fetch(b.url, { method: "POST", headers: { authorization: `Bearer ${app.value}`, "mcp-session-id": session }, body: JSON.stringify([waits(8), { jsonrpc: "2.0", id: 9, method: "ping" }]) });
    await eventually(() => looks.mock.calls.length > 0);
    await cancel(b, app.value, 8, session);
    expect(await (await both).json()).toEqual([{ jsonrpc: "2.0", id: 9, result: {} }]);
  });

  test("stops a command of the app's own", async () => {
    const b = await startCalls();
    const { value } = b.connect({ scopes: ["exec"] });
    const session = await joins(b, value);
    const call = await callsHearing(b, value, "command_run", { agent: "nova", command: "echo $$; sleep 30" }, { id: 7, session });
    await eventually(() => progressOf(call).length > 0);
    const shell = Number(progressOf(call)[0]!.message);
    const runs = () => {
      try {
        return process.kill(shell, 0);
      } catch {
        return false;
      }
    };
    expect(runs()).toBe(true);
    await cancel(b, value, 7, session);
    await eventually(() => call.over);
    await eventually(() => !runs());
    expect(call.messages.filter(({ id }) => id !== undefined)).toEqual([]);
  });
});

describe("the stream between its calls", () => {
  test("tells an app that an agent is done, and what it reads then is the answer", async () => {
    const model = heldModel();
    const b = await start({ turns: [{ text: "Done at last." }], fetch: model.fetch, agents: [{ id: "nova", configToml: '[agent]\ndisplay_name = "Kak Nova"\n\n[llm]\nprovider = "test"\n' }, "kelana"] });
    const { id, value } = b.connect();
    const stream = await listens(b, value);
    expect([stream.status, stream.headers.get("content-type")]).toEqual([200, "text/event-stream"]);
    const { conversation } = (await b.call(value, "agent_ask", { agent: "nova", message: "Build it", wait: 0 })).data;
    expect(newsOf(stream)).toEqual([]);
    model.letGo();
    await eventually(() => newsOf(stream).length > 0);
    expect(stream.messages).toEqual([
      { jsonrpc: "2.0", method: "notifications/message", params: { level: "info", logger: "nouride", data: { event: "conversation", text: "Kak Nova is done.", conversation, agent: "nova", state: "done" } } },
    ]);
    // Told once it is so: there is nothing left to wait for.
    expect((await b.call(value, "conversation_read", { conversation, wait: 0 })).data).toMatchObject({ state: "done", reply: "Done at last." });
    expect(audited(b, "mcp_stream")).toMatchObject([{ actor: "mcp:zed", details: { connection: id, person: "mira" } }]);
  });

  test("says how a turn ended that was not simply done, louder where it came to nothing", async () => {
    const b = await start();
    const app = b.connect();
    const stream = await listens(b, app.value);
    const { ends, begin, chatId } = conversationOf(b, app);
    ends({ status: "failed", error: "The model is over its limit." });
    ends({ status: "cancelled" });
    ends({ status: "interrupted" });
    const asking = begin();
    b.bench.turns.askedQuestion(asking, { text: "Which day?", choices: ["Monday", "Tuesday"] });
    b.bench.turns.finish(asking, { status: "done", reply: "Which day?" });
    await eventually(() => newsOf(stream).length === 4);
    expect(newsOf(stream).map(({ level, data }) => [level, data!.text, data!.state, data!.conversation])).toEqual([
      ["warning", "Nova could not finish.", "failed", chatId],
      ["warning", "Nova was stopped.", "stopped", chatId],
      ["warning", "Nova was cut off before it finished.", "interrupted", chatId],
      ["info", "Nova asks something back.", "done", chatId],
    ]);
  });

  test("tells of a conversation as it stands: at work again where another message waited behind the turn that ended", async () => {
    const model = heldModel();
    const b = await start({ turns: [{ text: "First." }, { text: "Second." }], fetch: model.fetch });
    const { value } = b.connect();
    const stream = await listens(b, value);
    const { conversation } = (await b.call(value, "agent_ask", { agent: "nova", message: "Begin", wait: 0 })).data;
    // One with a file is read by a turn of its own.
    await b.call(value, "conversation_send", { conversation, message: "And this", files: [{ name: "a.txt", text: "eggs" }], wait: 0 });
    model.letGo();
    await eventually(() => newsOf(stream).length === 2);
    expect(newsOf(stream).map(({ data }) => [data!.text, data!.state])).toEqual([["Nova is done.", "working"], ["Nova is done.", "done"]]);
  });

  test("leaves to a waiting call what that call will say", async () => {
    const b = await start({ turns: [use("probe", { target: "disk" }), { text: "Probed." }, { text: "Second." }] });
    const app = b.connect({ scopes: ["agents", "approvals"] });
    const { value } = app;
    const stream = await listens(b, value);
    // Another app of the same person's, which nothing waits for: it is told of the question as it comes up.
    const other = await listens(b, b.connect({ scopes: ["approvals"], label: "other" }).value);
    const { conversation, approvals } = (await b.call(value, "agent_ask", { agent: "nova", message: "Probe it" })).data;
    const read = await callsHearing(b, value, "conversation_read", { conversation, wait: 20 });
    // It waits by now, since it says for what. That is for this conversation alone.
    await eventually(() => progressOf(read).length > 0);
    const elsewhere = conversationOf(b, app);
    elsewhere.ends();
    b.gate.resolve(approvals[0]!.id, "allow-once", MIRA_CHAT);
    await eventually(() => read.over);
    expect(answerOf(read).reply).toBe("Probed.");
    // Neither the question nor the answer: what is told is what came with nobody waiting for it.
    await b.call(value, "conversation_send", { conversation, message: "And now?", wait: 0 });
    await eventually(() => newsOf(stream).length > 1);
    expect(turnsOf(b, conversation).map(({ status, reply }) => [status, reply])).toEqual([["done", "Probed."], ["done", "Second."]]);
    expect(newsOf(stream).map(({ data }) => [data!.event, data!.conversation])).toEqual([["conversation", elsewhere.chatId], ["conversation", conversation]]);
    expect(newsOf(other).map(({ data }) => (data!.approval as { id: string }).id)).toEqual([approvals[0]!.id]);
  });

  test("tells nothing of another app's conversation, another person's, an agent it lost, or a helper's turn", async () => {
    const b = await start();
    const zed = b.connect({ agents: ["nova", "kelana"] });
    const [same, rios] = [b.connect({ label: "same person" }), b.connect({ person: "rio", label: "rio" })];
    const streams = [await listens(b, zed.value), await listens(b, same.value), await listens(b, rios.value)] as const;
    const own = conversationOf(b, zed);
    own.ends(undefined, { cause: { via: "delegate", parent: "trn_0" } });
    conversationOf(b, zed, { opener: "telegram:555" }).ends();
    const kelanas = conversationOf(b, zed, { agentId: "kelana" });
    kelanas.ends();
    b.tokens.change(zed.id, { agents: ["nova"] }, Date.now());
    kelanas.ends();
    // The last thing each hears is its own, so whatever came before it was told by then.
    own.ends();
    conversationOf(b, same).ends();
    conversationOf(b, rios, { opener: "telegram:555" }).ends();
    await eventually(() => newsOf(streams[0]).length > 1 && newsOf(streams[1]).length > 0 && newsOf(streams[2]).length > 0);
    expect(newsOf(streams[0]).map(({ data }) => data!.conversation)).toEqual([kelanas.chatId, own.chatId]);
    expect(newsOf(streams[1])).toHaveLength(1);
    expect(newsOf(streams[2])).toHaveLength(1);
  });

  test("hides every credential the daemon knows in what it tells", async () => {
    const b = await start({ knownSecrets: { FORGE: "tok-of-the-forge-123" } });
    const app = b.connect();
    const stream = await listens(b, app.value);
    conversationOf(b, app).asks("push --with tok-of-the-forge-123");
    await eventually(() => newsOf(stream).length > 0);
    expect(newsOf(stream)[0]!.data!.approval).toMatchObject({ what: expect.stringMatching(/^push --with /) });
    expect(JSON.stringify(stream.messages)).not.toContain("tok-of-the-forge-123");
  });
});

describe("a question for its person", () => {
  /** A call of an agent's that waits for a yes in somebody's own chat with the household's bot. */
  const asksInTheirs = (b: AppBench, command: string, { agentId = "nova", chatId = MIRA_CHAT, ...more }: Partial<Parameters<AppBench["gate"]["request"]>[0]> = {}) => {
    const at = { agentId, gatewayId: "telegram:main", chatId };
    b.bench.sessions.keepOpened(at, `telegram:${chatId}`);
    void b.gate.request({ ...at, gateway: "telegram", senderId: chatId, tool: "exec", params: { command }, grantable: false, autoCoverable: false, reason: "it deletes", ...more });
  };
  const denied = (b: AppBench, command: string) => b.gate.resolve(b.gate.pending().find(({ params }) => (params as { command?: string }).command === command)!.id, "deny", MIRA_CHAT);

  test("is told where it came up in the app's conversation, to an app that may not answer it too", async () => {
    const b = await start({ turns: [use("probe", { target: "disk" }), { text: "Probed." }] });
    const { value } = b.connect();
    const stream = await listens(b, value);
    // One in its person's own chat is not the app's to know of.
    asksInTheirs(b, "rm hers");
    denied(b, "rm hers");
    const { conversation } = (await b.call(value, "agent_ask", { agent: "nova", message: "Probe it", wait: 0 })).data;
    await eventually(() => newsOf(stream).length > 0);
    const [waiting] = b.gate.pending();
    expect(newsOf(stream)).toEqual([
      {
        level: "notice",
        logger: "nouride",
        data: { event: "approval", text: "Nova waits for its owner's yes.", approval: { id: waiting!.id, agent: "nova", tool: "probe", what: expect.stringContaining("disk"), why: "it touches the box", asked: expect.any(String), conversation } },
      },
    ]);
    // Read at once, it says the same.
    const read = (await b.call(value, "conversation_read", { conversation, wait: 0 })).data;
    expect(read.approvals[0]).not.toHaveProperty("only_they_answer");
    expect([read.state, read.approvals.map(({ id }) => id)]).toEqual(["waiting_for_approval", [waiting!.id]]);
  });

  test("one that may answer is told once, of all its person's agents ask them, and which are theirs alone", async () => {
    const b = await start();
    b.accounts.set("usr_mira", { role: "admin" });
    const app = b.connect({ scopes: ["agents", "approvals"] });
    const [only, neither] = [b.connect({ scopes: ["approvals"], label: "only" }), b.connect({ scopes: ["memory"], label: "neither" })];
    const [stream, alone, deaf] = [await listens(b, app.value), await listens(b, only.value), await listens(b, neither.value)];
    const own = conversationOf(b, app);
    own.asks("rm -rf build", { hardlineClass: "people" });
    asksInTheirs(b, "rm rios", { chatId: "555" });
    asksInTheirs(b, "rm kelanas", { agentId: "kelana" });
    asksInTheirs(b, "rm hers");
    // One question at a time in a chat: each is put, and told, once the one before it there is answered.
    denied(b, "rm -rf build");
    denied(b, "rm kelanas");
    const told = (one: Listener) => newsOf(one).map(({ data }) => data!.approval as { what: string; conversation?: string; only_they_answer?: true });
    await eventually(() => told(stream).length === 2 && told(alone).length === 2);
    for (const one of [stream, alone]) expect(told(one).map(({ what, only_they_answer }) => [what, only_they_answer])).toEqual([["rm -rf build", true], ["rm hers", undefined]]);
    expect(told(stream).map(({ conversation }) => conversation)).toEqual([own.chatId, undefined]);
    expect(told(alone).map(({ conversation }) => conversation)).toEqual([undefined, undefined]);
    // One without either permission is told nothing, not even of a conversation from when it had one.
    conversationOf(b, neither).ends();
    b.tokens.change(neither.id, { scopes: ["memory", "agents"] }, Date.now());
    const later = conversationOf(b, neither);
    later.ends();
    await eventually(() => newsOf(deaf).length > 0);
    expect(newsOf(deaf).map(({ data }) => data!.conversation)).toEqual([later.chatId]);
  });

  test("one an own call of the app's waits on is that call's to tell", async () => {
    const b = await startCalls({ level: "careful" });
    const app = b.connect({ scopes: ["agents", "exec", "approvals"] });
    const other = b.connect({ scopes: ["approvals"], label: "other" });
    const [stream, others] = [await listens(b, app.value), await listens(b, other.value)];
    const call = await callsHearing(b, app.value, "command_run", { agent: "nova", command: "touch made && echo hello" });
    const { id } = await b.asked();
    // Another app of the same person is told, and that it is theirs alone to answer.
    await eventually(() => newsOf(others).length > 0);
    expect(newsOf(others)[0]!.data!.approval).toMatchObject({ id, only_they_answer: true });
    b.gate.resolve(id, "allow-once", MIRA_CHAT);
    await eventually(() => call.over);
    conversationOf(b, app).ends();
    await eventually(() => newsOf(stream).length > 0);
    expect(newsOf(stream).map(({ data }) => data!.event)).toEqual(["conversation"]);
  });
});

describe("how a mission stands", () => {
  const hers = { startedBy: "usr_mira", gatewayId: LOCAL_GATEWAY_ID, chatId: "missions", owner: MIRA };
  async function withMissions() {
    let tell = (_: Mission): void => {};
    const h = await missionsHarness({ agents: ["nova", "kelana"], ports: { changed: (mission) => tell(mission) } });
    const before = await h.start("Sweep the yard", hers);
    const b = await start({ missions: h.missions, notes: h.notes });
    tell = b.missionChanged;
    return { b, h, before };
  }

  test("is told each time it stands otherwise, once, to an app that may see it", async () => {
    const { b, h, before } = await withMissions();
    const { value } = b.connect({ scopes: ["missions"] });
    const stream = await listens(b, value);
    h.missions.pause(before.id, "Mira");
    h.missions.stop(before.id, "Mira");
    // What is still counted for one that ended is no news.
    b.missionChanged(h.store.get(before.id)!);
    const draft = await h.start("Count the stock", { ...hers, proposed: true, title: "The stock" });
    b.missionChanged(h.store.get(draft.id)!);
    await eventually(() => newsOf(stream).length >= 3);
    expect(newsOf(stream).map(({ level, data }) => [level, data!.event, data!.text, data!.mission, data!.state])).toEqual([
      ["notice", "mission", 'The mission "Sweep the yard" is paused.', before.id, "paused"],
      ["info", "mission", 'The mission "Sweep the yard" was stopped.', before.id, "stopped"],
      ["notice", "mission", 'The mission "The stock" is a draft, for its owner to start.', draft.id, "draft"],
    ]);
  });

  test("one that waits says for what, louder where that is a person", async () => {
    const { b, h, before } = await withMissions();
    const { value } = b.connect({ scopes: ["missions"] });
    const stream = await listens(b, value);
    h.missions.wait(h.store.get(before.id)!, "retry", "The model is over its limit.");
    h.missions.wait(h.store.get(before.id)!, "input", "Which shelf first?");
    await eventually(() => newsOf(stream).length > 1);
    expect(newsOf(stream).map(({ level, data }) => [level, data!.text, data!.state])).toEqual([
      ["info", 'The mission "Sweep the yard" waits for nobody: it was held up, and tries again by itself.', "waiting"],
      ["notice", 'The mission "Sweep the yard" waits for its owner\'s answer to its question.', "waiting"],
    ]);
    // Under the names, and in the words, a read has them.
    const read = (await b.call(value, "mission_read", { mission: before.id })).data as unknown as { waits_for: string; why: string };
    expect(newsOf(stream)[1]!.data).toMatchObject({ mission: before.id, title: "Sweep the yard", agent: "nova", waits_for: read.waits_for, why: read.why });
  });

  test("tells nothing of another person's, of an agent it does not have, or without the permission", async () => {
    const { b, h, before } = await withMissions();
    const app = b.connect({ scopes: ["missions"] });
    const other = b.connect({ scopes: ["agents", "approvals", "missions:start"], label: "other" });
    const [stream, without] = [await listens(b, app.value), await listens(b, other.value)];
    await h.start("Rio's own", { startedBy: "555", gatewayId: "telegram:main", chatId: "555", owner: "telegram:555", proposed: true });
    await h.start("Kelana's", { ...hers, agentId: "kelana", proposed: true });
    h.missions.stop(before.id, "Mira");
    conversationOf(b, other).ends();
    await eventually(() => newsOf(stream).length > 0 && newsOf(without).length > 0);
    expect(newsOf(stream).map(({ data }) => data!.mission)).toEqual([before.id]);
    expect(newsOf(without).map(({ data }) => data!.event)).toEqual(["conversation"]);
  });
});

describe("what it may use changes", () => {
  test("a client is told to ask for its tools again, once, and has the others when it does", async () => {
    const b = await start({ everyMs: OFTEN });
    const { id, value } = b.connect();
    const stream = await listens(b, value, await joins(b, value));
    await eventually(() => stream.beats > 2);
    // It has the lists it was given when it connected.
    expect(stream.messages).toEqual([]);
    b.tokens.change(id, { scopes: ["agents", "approvals"] }, Date.now());
    await eventually(() => listsOf(stream).length > 0);
    const beats = stream.beats;
    await eventually(() => stream.beats > beats + 2);
    expect(listsOf(stream)).toEqual(["tools"]);
    expect(((await b.rpc(value, "tools/list")).result!.tools as { name: string }[]).map(({ name }) => name)).toContain("approvals_list");
    b.tokens.change(id, { scopes: ["agents", "personas"] }, Date.now());
    await eventually(() => listsOf(stream).length > 1);
    expect(listsOf(stream)).toEqual(["tools", "tools", "prompts", "resources"]);
  });

  test("before anything else is told by what it did not have", async () => {
    const b = await start();
    const app = b.connect({ scopes: ["memory"] });
    const stream = await listens(b, app.value, await joins(b, app.value));
    b.tokens.change(app.id, { scopes: ["memory", "agents"] }, Date.now());
    conversationOf(b, app).ends();
    await eventually(() => newsOf(stream).length > 0);
    expect(stream.messages.map(({ method }) => method)).toEqual(["notifications/tools/list_changed", "notifications/message"]);
  });

  test("one that connected before this daemon started is told at once; one that names no session, from here on", async () => {
    const b = await start({ everyMs: OFTEN });
    const { id, value } = b.connect();
    const [known, nameless, strange] = [await listens(b, value, "mcp_0123456789abcdef0123"), await listens(b, value), await listens(b, value, "a session of somebody's")];
    await eventually(() => listsOf(known).length > 0 && nameless.beats > 2 && strange.beats > 2);
    expect(listsOf(known)).toEqual(["tools", "prompts", "resources"]);
    expect([...nameless.messages, ...strange.messages]).toEqual([]);
    b.tokens.change(id, { scopes: ["agents", "approvals"] }, Date.now());
    await eventually(() => [nameless, strange].every((one) => listsOf(one).includes("tools")) && listsOf(known).length > 3);
  });

  test("two windows of an app are each told everything; one that listens twice is told it once, on the newer", async () => {
    const b = await start();
    const app = b.connect();
    const [one, two] = [await joins(b, app.value), await joins(b, app.value)];
    expect(one).toMatch(/^mcp_[0-9a-f]{20}$/);
    expect(two).not.toBe(one);
    const [older, newer, window] = [await listens(b, app.value, one), await listens(b, app.value, one), await listens(b, app.value, two)];
    const talk = conversationOf(b, app);
    talk.ends();
    await eventually(() => newsOf(newer).length === 1 && newsOf(window).length === 1);
    // The newer one closed: the older goes on as the one that is told.
    newer.leave();
    await eventually(() => {
      talk.ends();
      return newsOf(older).length > 0;
    });
    expect(newsOf(older).length).toBeLessThan(newsOf(window).length);
    expect(newsOf(newer)).toHaveLength(1);
  });

  test("one that listens twice is told of its lists once, on the newer", async () => {
    const b = await start({ everyMs: OFTEN });
    const app = b.connect();
    const session = await joins(b, app.value);
    const [older, newer] = [await listens(b, app.value, session), await listens(b, app.value, session)];
    b.tokens.change(app.id, { scopes: ["agents", "approvals"] }, Date.now());
    await eventually(() => listsOf(newer).length > 0 && older.beats > 5);
    expect([listsOf(older), listsOf(newer)]).toEqual([[], ["tools"]]);
  });

  test("our own client, connected here, lists its tools again by itself", async () => {
    const b = await start({ everyMs: OFTEN });
    const { id, value } = b.connect();
    const client = new McpClient({ name: "nouride", transport: streamableHttpTransport({ url: b.url, headers: { Authorization: `Bearer ${value}` }, listenRetryMs: 5 }), relistAfterMs: 5, timeoutMs: 4_000 });
    cleanup.push(() => client.close());
    const handed: McpTool[][] = [];
    client.onToolsChanged((tools) => handed.push(tools));
    await client.connect();
    expect((await client.listTools()).map(({ name }) => name)).not.toContain("approvals_list");
    await eventually(() => audited(b, "mcp_stream").length === 1);
    b.tokens.change(id, { scopes: ["agents", "approvals"] }, Date.now());
    await eventually(() => handed.at(-1)?.some(({ name }) => name === "approvals_list") === true);
  });
});

describe("how much it wants to hear", () => {
  test("a client that asked for warnings alone hears no more than those, and its other windows go on as before", async () => {
    const b = await start();
    const app = b.connect();
    const [quiet, other] = [await joins(b, app.value), await joins(b, app.value)];
    const level = async (named: unknown) => (await (await post(b, app.value, { id: 1, method: "logging/setLevel", params: { level: named } }, { session: quiet })).json()) as Record<string, unknown>;
    expect(await level("warning")).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect(await level("loud")).toMatchObject({ error: { code: -32602, message: "no such level: debug, info, notice, warning, error, critical, alert, emergency" } });
    const [some, all] = [await listens(b, app.value, quiet), await listens(b, app.value, other)];
    const { ends } = conversationOf(b, app);
    ends();
    ends({ status: "failed" });
    await eventually(() => newsOf(some).length > 0 && newsOf(all).length === 2);
    expect(newsOf(some).map(({ level: said }) => said)).toEqual(["warning"]);
    expect(newsOf(all).map(({ level: said }) => said)).toEqual(["info", "warning"]);
  });
});

describe("an end to it", () => {
  /** Two things that happened to the key, each with nothing told in between. */
  const ENDS: Record<string, (b: AppBench, app: { id: string }, clock: { now: number }) => unknown> = {
    "taken back": (b, app) => b.tokens.revoke(app.id, Date.now()),
    "past its time": (_b, _app, clock) => (clock.now += 2 * DAY),
    "made again, the new one in use": (b, app) => b.tokens.use(b.tokens.renew(app.id, Date.now())!.value!, Date.now()),
    "the server turned off": (b) => (b.bench.config.mcpServer.enabled = false),
  };
  for (const [what, happens] of Object.entries(ENDS)) {
    test(`${what}: nothing more is told, and the stream is over`, async () => {
      const clock = { now: Date.now() };
      const b = await start({ now: () => clock.now });
      const app = b.connect({ lastsDays: 1 });
      const stream = await listens(b, app.value, await joins(b, app.value));
      await happens(b, app, clock);
      // Asked again as there is something to tell, and not only every few seconds.
      conversationOf(b, app).ends();
      await eventually(() => stream.over);
      expect(stream.messages).toEqual([]);
      expect((await listens(b, app.value)).status).toBe(what.startsWith("the server") ? 404 : 401);
    });
  }

  test("a key taken back ends it with nothing to tell as well, a few seconds later", async () => {
    const b = await start({ everyMs: OFTEN });
    const app = b.connect();
    const stream = await listens(b, app.value);
    await eventually(() => stream.beats > 1);
    expect(stream.over).toBe(false);
    b.tokens.revoke(app.id, Date.now());
    await eventually(() => stream.over);
  });

  test("a key made again opens nothing new until it is used, and the stream goes on", async () => {
    const b = await start({ everyMs: OFTEN });
    const app = b.connect();
    const stream = await listens(b, app.value);
    b.tokens.renew(app.id, Date.now());
    conversationOf(b, app).ends();
    await eventually(() => newsOf(stream).length === 1);
    expect(stream.over).toBe(false);
  });

  test("the daemon that stops ends every stream, and answers every call that waits", async () => {
    const b = await start({ turns: [{ text: "Never." }], fetch: heldModel().fetch });
    const { value } = b.connect();
    const stream = await listens(b, value);
    const heard = await callsHearing(b, value, "agent_ask", { agent: "nova", message: "Build", wait: 80 });
    const call = b.call(value, "agent_ask", { agent: "nova", message: "And this", wait: 80 });
    await eventually(() => b.bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 5 }).length === 2);
    b.streams.closeAll();
    expect((await call).data.state).toBe("working");
    await eventually(() => stream.over && heard.over);
    expect(answerOf(heard).state).toBe("working");
  });
});

describe("who may listen", () => {
  test("one with a key, that reads streams, in a version spoken here", async () => {
    const b = await start();
    const { value } = b.connect();
    const status = async (method: string, headers: Record<string, string>) => {
      const response = await fetch(b.url, { method, headers });
      await response.body?.cancel();
      return [response.status, response.headers.get("allow")];
    };
    const reads = { accept: "text/event-stream" };
    expect(await status("GET", reads)).toEqual([401, null]);
    expect(await status("GET", { ...reads, authorization: "Bearer nmcp_wrong" })).toEqual([401, null]);
    // A page opened in a browser, a check whether anything is there, and a client that says it is done.
    for (const [method, accept] of [["GET", "text/html"], ["GET", "*/*"], ["HEAD", "text/event-stream"], ["DELETE", "text/event-stream"]] as const) {
      expect(await status(method, { accept, authorization: `Bearer ${value}` })).toEqual([405, "GET, POST"]);
    }
    expect(await status("GET", { ...reads, authorization: `Bearer ${value}`, "mcp-protocol-version": "2020-01-01" })).toEqual([400, null]);
    expect(await status("GET", { ...reads, authorization: `Bearer ${value}`, "mcp-protocol-version": "2025-06-18" })).toEqual([200, null]);
  });

  test("so many streams of one connection at a time, and room again once one is closed", async () => {
    const b = await start();
    const { value } = b.connect();
    const open = await Promise.all(Array.from({ length: 32 }, () => listens(b, value)));
    expect(open.map(({ status }) => status)).toEqual(Array.from({ length: 32 }, () => 200));
    expect((await listens(b, value)).status).toBe(429);
    // Another connection has its own.
    expect((await listens(b, b.connect({ label: "other" }).value)).status).toBe(200);
    open[0]!.leave();
    let again: Listener | undefined;
    const tries = async () => {
      while (again?.status !== 200) again = await listens(b, value);
    };
    await tries();
    expect(again!.status).toBe(200);
  });

  test("an app that listens is somebody there to be asked, for as long as it does, where a question would be told to it", async () => {
    const b = await start({ everyMs: OFTEN });
    const missions = await listens(b, b.connect({ scopes: ["missions"], label: "missions" }).value);
    await eventually(() => missions.beats > 2);
    expect(b.reach.hasWatcher()).toBe(false);
    for (const scope of ["agents", "approvals"] as const) {
      const counted = spyOn(b.reach, "notePoll");
      const stream = await listens(b, b.connect({ scopes: [scope], label: scope }).value);
      expect(counted.mock.calls.length).toBeGreaterThan(0);
      await eventually(() => stream.beats > 3 && counted.mock.calls.length > 3);
      stream.leave();
      await eventually(() => b.streams.closeAll() === 0);
      counted.mockRestore();
    }
  });

  test("one that has left leaves nothing behind: its key is asked for no more, and the daemon's stop finds nothing to end", async () => {
    const b = await start({ everyMs: OFTEN });
    const [left, stays] = [b.connect(), b.connect({ label: "stays" })];
    const [stream, other] = [await listens(b, left.value), await listens(b, stays.value)];
    await eventually(() => stream.beats > 1);
    stream.leave();
    const asked: string[] = [];
    const { opens } = b.tokens;
    b.tokens.opens = (value, now) => (asked.push(value), opens.call(b.tokens, value, now));
    // What is under way of it as it leaves is over by the first of the other's next beats.
    const beats = other.beats;
    await eventually(() => other.beats > beats + 1);
    asked.length = 0;
    conversationOf(b, left).ends();
    await eventually(() => other.beats > beats + 4);
    expect(asked.length).toBeGreaterThan(2);
    expect(new Set(asked)).toEqual(new Set([stays.value]));
    await b.call(stays.value, "agents_list");
    expect(b.streams.closeAll()).toBe(1);
  });
});
