/**
 * `nouride acp` with a connected app's key, when the work or the line to it does not go straight on: cut off, stopped by
 * somebody else, never taken, more than one answer holds. What becomes of a message is written here into the daemon's own
 * stores, in states a scripted model does not come to by itself; the rest is the real `/mcp`, reached through a line a
 * test can cut.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { SessionUpdate } from "@nouride/acp";
import { serveHttp } from "@nouride/runtime";
import { APP_GATEWAY_ID, newId, sessionIdFor } from "@nouride/shared";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import { inboxId } from "@/modules/pipeline/inbox.store.ts";
import type { BeginTurn, FinishTurn } from "@/modules/turns/turns.store.ts";
import { appDoor, type Patience } from "../../../cli/src/acp/app.ts";
import { AppLine, Lost } from "../../../cli/src/acp/app-line.ts";
import type { Door, Prompt } from "../../../cli/src/acp/door.ts";
import { serveAcp } from "../../../cli/src/commands/acp.ts";
import { eventually } from "../helpers.ts";
import { type AppBench, appBench, heldModel, MIRA, MIRA_CHAT } from "../mcp-server/app-bench.ts";
import { answer, drawn, editor } from "./acp-editor.ts";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

/** An answer that ends where its line was cut, as through a proxy that lost what is behind it. */
function untilCut(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream({
    pull: async (into) => {
      const read = await reader.read().catch(() => null);
      if (read?.value) into.enqueue(read.value);
      else into.close();
    },
    cancel: () => reader.cancel(),
  });
}

/** A line between an editor and the daemon: `cut` ends what is on it and lets nothing through, `hold` keeps a call's answer back. */
function between(b: AppBench) {
  const under = new Set<AbortController>();
  const line = {
    calls: [] as string[],
    /** How often one was opened. */
    opened: 0,
    down: false,
    /** How many calls found nobody. */
    missed: 0,
    hold: undefined as ((tool: string) => Promise<void> | undefined) | undefined,
    url: "",
    cut: () => {
      line.down = true;
      for (const one of under) one.abort();
    },
  };
  const server = serveHttp({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const body = await request.text();
      const { method, params } = JSON.parse(body || "{}") as { method?: string; params?: { name?: string } };
      const tool = params?.name ?? "";
      if (line.down) return (line.missed += 1), new Response("nothing behind this", { status: 502 });
      if (method === "initialize") line.opened += 1;
      const off = new AbortController();
      under.add(off);
      if (tool) line.calls.push(tool);
      const theirs = await fetch(b.url, { method: request.method, headers: request.headers, signal: off.signal, ...(body ? { body } : {}) }).catch(() => null);
      if (!theirs) return new Response("nothing behind this", { status: 502 });
      await line.hold?.(tool);
      return new Response(theirs.body && untilCut(theirs.body), { status: theirs.status, headers: theirs.headers });
    },
  });
  cleanup.push(() => server.stop(true));
  line.url = `http://127.0.0.1:${server.port}/mcp`;
  return line;
}

type Turn = { step: (kind: "note" | "tool", text: string) => void; finish: (patch: FinishTurn) => void };

/** A daemon that keeps an app's messages and gives them to nobody: `takes` writes what comes of each. */
async function byHand(takes: (turn: () => Turn, message: string) => void, patience: Partial<Patience> = {}) {
  let jobs!: JobStore;
  const b = await appBench({ deps: ({ db, dataDir }) => ({ jobs: (jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 4 })) }) });
  cleanup.push(() => b.close(), () => jobs.killAll());
  const { turns, db } = b.bench;
  let at = { agentId: "nova", gatewayId: APP_GATEWAY_ID, chatId: "" };
  const begin = (prompt: string, more: Partial<BeginTurn> = {}): Turn => {
    const id = turns.begin({ sessionId: sessionIdFor(at), ...at, senderId: MIRA, prompt, ...more });
    return { step: (kind, text) => void turns.step(id, kind, text, kind === "tool" ? { callId: text, name: "look" } : {}), finish: (patch) => turns.finish(id, patch) };
  };
  b.apps.dispatch = ({ chatId, text }) => {
    at = { ...at, chatId };
    const messageId = newId("msg");
    const now = Date.now();
    db.prepare("INSERT INTO inbox (id, gateway_id, chat_id, received_at, sent_at, status, envelope) VALUES (?, ?, ?, ?, ?, 'done', '{}')").run(inboxId(APP_GATEWAY_ID, chatId, messageId), APP_GATEWAY_ID, chatId, now, now);
    takes(() => begin(text), text);
    return { messageId };
  };
  const line = between(b);
  const one = editor(appDoor({ line: new AppLine({ url: line.url, key: b.connect().value, version: "0.0.0" }), patience: { pause: 20, ...patience } }));
  await one.client.initialize();
  const { sessionId } = await one.client.newSession("/home/somebody/code");
  return { b, jobs, line, one, begin, at: () => at, sessionId, prompt: (words: string) => one.prompt(sessionId, words) };
}

/** An editor that speaks the protocol's own lines, to have two prompts at once: a client of ours sends one at a time. */
async function byLines(door: Door) {
  const updates: SessionUpdate[] = [];
  const answers: ((result: unknown) => void)[] = [];
  const adapter = serveAcp({
    door,
    version: "0.0.0",
    send: (line) => {
      const { id, result, params } = JSON.parse(line) as { id?: number; result?: unknown; params?: { update: SessionUpdate } };
      if (id === undefined) updates.push(params!.update);
      else answers[id]!(result);
    },
  });
  const send = (message: object) => adapter.receive(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const call = <T>(method: string, params: object) => new Promise<T>((resolve) => send({ id: answers.push(resolve as (result: unknown) => void) - 1, method, params }));
  await call("initialize", { protocolVersion: 1, clientCapabilities: {} });
  const { sessionId } = await call<{ sessionId: string }>("session/new", { cwd: "/home/somebody/code", mcpServers: [] });
  return {
    updates,
    prompt: (words: string) => call<{ stopReason: string }>("session/prompt", { sessionId, prompt: [{ type: "text", text: words }] }),
    cancel: () => send({ method: "session/cancel", params: { sessionId } }),
  };
}

describe("the line", () => {
  test("is opened once for two calls at once, and again with the next call where it could not be", async () => {
    const b = await appBench();
    cleanup.push(() => b.close());
    const to = between(b);
    const line = new AppLine({ url: to.url, key: b.connect().value, version: "0.0.0" });
    to.down = true;
    await expect(line.tools()).rejects.toThrow(`Nouride cannot be reached at ${to.url}.`);
    to.down = false;
    await Promise.all([line.tools(), line.call("agents_list", {})]);
    await line.tools();
    expect(to.opened).toBe(1);
  });

  test("says what is wrong with a message that is too much for it, and with too many", async () => {
    const b = await appBench({ configure: (config) => void (config.attachments.maxSizeMb = 1) });
    cleanup.push(() => b.close());
    const { value } = b.connect();
    const line = new AppLine({ url: b.url, key: value, version: "0.0.0" });
    const large = { agent: "nova", message: "Look", files: [{ name: "a.png", data: "QUJD".repeat(1_000_000) }] };
    await expect(line.call("agent_ask", large)).rejects.toThrow("This is more than goes with one message there. Send fewer files, or smaller ones.");

    const fifty = JSON.stringify(Array(50).fill({ jsonrpc: "2.0", id: 1, method: "ping" }));
    while ((await fetch(b.url, { method: "POST", headers: { authorization: `Bearer ${value}` }, body: fifty })).ok);
    const asked = async () => {
      while (await line.tools());
    };
    // Gone about as a line that is down for a moment: what an agent is at is read again.
    const refused = await asked().catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(Lost);
    expect((refused as Error).message).toBe("Nouride was asked too much in a minute. Try again in a moment.");
  });

  test("to a server switched off in the middle of an answer is said to be at once, and is there again once it is on", async () => {
    const turns: Turn[] = [];
    const h = await byHand((take) => turns.push(take()), { read: 40 });
    const prompting = h.prompt("Go on");
    await eventually(() => turns.length === 1);
    h.b.bench.config.mcpServer.enabled = false;
    await expect(prompting).rejects.toThrow(`There is no Nouride at ${h.line.url}, or its connected apps are switched off there.`);
    turns[0]!.finish({ status: "done", reply: "The first answer." });
    h.b.bench.config.mcpServer.enabled = true;
    const next = h.prompt("Still there?");
    await eventually(() => turns.length === 2);
    turns[1]!.finish({ status: "done", reply: "Yes." });
    expect(drawn((await next).shown)).toEqual(["agent: The first answer.\n\nYes."]);
  });
});

describe("a line that drops", () => {
  test("is taken up again where it was: nothing is lost, nothing told twice, and the message is sent once", async () => {
    let turn!: Turn;
    const h = await byHand((take) => (turn = take()).step("tool", "first"));
    const prompting = h.prompt("Go on");
    await eventually(() => drawn(h.one.shown).length === 1);
    h.line.cut();
    turn.step("tool", "second");
    turn.finish({ status: "done", reply: "All done." });
    // Still down for the next looks: each of them finds nobody.
    await eventually(() => h.line.missed >= 2);
    expect(drawn(h.one.shown)).toEqual(["first begins"]);
    h.line.down = false;
    const { ended, shown } = await prompting;
    expect([ended, drawn(shown)]).toEqual(["end_turn", ["first begins", "second begins", "agent: All done."]]);
    expect(h.line.calls.filter((tool) => tool === "agent_ask")).toEqual(["agent_ask"]);
  });

  test("that stays down ends the prompt with why, and the next one has what came meanwhile", async () => {
    const turns: Turn[] = [];
    const h = await byHand((take) => turns.push(take()), { lost: 80 });
    const prompting = h.prompt("Go on");
    await eventually(() => h.line.calls.includes("conversation_read"));
    h.line.cut();
    await expect(prompting).rejects.toThrow(`Nouride cannot be reached at ${h.line.url}.`);
    turns[0]!.finish({ status: "done", reply: "The first answer." });
    h.line.down = false;
    const next = h.prompt("Still there?");
    await eventually(() => turns.length === 2);
    turns[1]!.finish({ status: "done", reply: "Yes." });
    expect(drawn((await next).shown)).toEqual(["agent: The first answer.\n\nYes."]);
  });

  test("just as the message was taken ends it too, and what comes of that message is there with the next", async () => {
    const turns: Turn[] = [];
    const h = await byHand((take) => turns.push(take()));
    const cut = Promise.withResolvers<void>();
    h.line.hold = (tool) => (tool === "agent_ask" ? cut.promise : undefined);
    const prompting = h.prompt("Go on");
    await eventually(() => turns.length === 1);
    h.line.cut();
    cut.resolve();
    await expect(prompting).rejects.toThrow(`Nouride cannot be reached at ${h.line.url}.`);
    turns[0]!.finish({ status: "done", reply: "The first answer." });
    h.line.down = false;
    const next = h.prompt("Still there?");
    await eventually(() => turns.length === 2);
    turns[1]!.finish({ status: "done", reply: "Yes." });
    expect(drawn((await next).shown)).toEqual(["agent: The first answer.\n\nYes."]);
  });

  test("where the message itself does not get through, it is said, and not sent again by itself", async () => {
    const h = await byHand((take) => take().finish({ status: "done", reply: "Here." }));
    h.line.cut();
    await expect(h.prompt("Are you there?")).rejects.toThrow(`Nouride cannot be reached at ${h.line.url}.`);
    h.line.down = false;
    expect(h.b.bench.turns.forChat(APP_GATEWAY_ID, h.at().chatId)).toEqual([]);
    expect(answer((await h.prompt("Are you there?")).shown)).toBe("Here.");
  });
});

describe("work that ends otherwise", () => {
  test("cut off by a restart, or by its own clock, it is followed where it is taken up again", async () => {
    for (const status of ["interrupted", "cancelled"] as const) {
      let first: Turn | undefined;
      const h = await byHand((take) => (first = take()));
      const prompting = h.prompt("A long job");
      await eventually(() => first !== undefined);
      first!.finish({ status });
      // As the daemon does it, a moment after the editor learned of the cut: the same work, in a turn of its own.
      await eventually(() => h.line.calls.filter((tool) => tool === "conversation_read").length === 2);
      const again = h.begin("A long job");
      again.step("tool", "second");
      again.finish({ status: "done", reply: "Finished after all." });
      expect(drawn((await prompting).shown)).toEqual(["second begins", "agent: Finished after all."]);
    }
  });

  test("and where nobody takes it up, or somebody stopped it in Nouride, the prompt was called off, with what is known", async () => {
    const ends: FinishTurn[] = [{ status: "interrupted" }, { status: "cancelled", reply: "Half of it" }];
    const h = await byHand((take) => take().finish(ends.shift()!), { takenUp: 50 });
    const ended = async () => {
      const { ended: how, shown } = await h.prompt("A long job");
      return [how, answer(shown)];
    };
    expect(await ended()).toEqual(["cancelled", "It was cut off before it finished. Write to it again to go on."]);
    expect(await ended()).toEqual(["cancelled", "Half of it"]);
  });

  test("a message no agent took is an error, in the words its person would have read", async () => {
    const h = await byHand(() => {});
    await expect(h.prompt("One")).rejects.toThrow("The message did not reach the agent. Send it again.");
  });

  test("called off while its message is on its way, it is stopped as soon as it begins", async () => {
    const { fetch, letGo } = heldModel();
    const b = await appBench({ turns: [{ text: "Too late." }], fetch });
    cleanup.push(() => (letGo(), b.close()));
    const line = between(b);
    const one = editor(appDoor({ line: new AppLine({ url: line.url, key: b.connect().value, version: "0.0.0" }), patience: { pause: 20 } }));
    await one.client.initialize();
    const { sessionId } = await one.client.newSession("/home/somebody/code");
    line.hold = (tool) => (tool === "agent_ask" ? (one.client.cancel(sessionId), eventually(() => one.heard.includes("session/cancel"))) : undefined);
    expect((await one.prompt(sessionId, "Think hard")).ended).toBe("cancelled");
    const { chatId } = b.bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 1 })[0]!;
    expect(b.bench.turns.forChat(APP_GATEWAY_ID, chatId).map(({ status }) => status)).toEqual(["cancelled"]);
  });
});

describe("work left running in the background", () => {
  test("is said at the end of the answer, once, until there is more of it", async () => {
    const h = await byHand((take) => take().finish({ status: "done", reply: "Under way." }));
    const helper = (goal: string) =>
      h.jobs.startHelper({
        ...h.at(),
        cwd: h.b.bench.dataDir,
        brief: { goal, context: "", deliverable: "A number" },
        senderId: MIRA,
        limit: 4,
        run: ({ signal }) => new Promise<never>((_, stop) => signal.addEventListener("abort", () => stop(new Error("stopped")), { once: true })),
      });
    const said = async () => answer((await h.prompt("How is it going?")).shown);
    const RUNS = "Under way.\n\nWork goes on in the background. What comes of it is shown here with your next message.";
    expect(await said()).toBe("Under way.");
    helper("Count the stars");
    expect([await said(), await said()]).toEqual([RUNS, "Under way."]);
    helper("Count the moons");
    expect(await said()).toBe(RUNS);
  });
});

describe("more than one", () => {
  test("two prompts of a session at once are both answered, and what happens is told once", async () => {
    const { fetch, letGo } = heldModel();
    const b = await appBench({ turns: [{ text: "Both of them." }, { text: "And the rest." }], fetch });
    cleanup.push(() => b.close());
    const { updates, prompt } = await byLines(appDoor({ line: new AppLine({ url: b.url, key: b.connect().value, version: "0.0.0" }), patience: { pause: 20 } }));
    const first = prompt("Read this");
    await eventually(() => b.bench.requests.length === 0 && b.bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 1 }).length === 1);
    const second = prompt("and this too");
    const { chatId } = b.bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 1 })[0]!;
    await eventually(() => b.bench.db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM inbox WHERE chat_id = ?").get(chatId)!.n === 2);
    letGo();
    expect((await Promise.all([first, second])).map(({ stopReason }) => stopReason)).toEqual(["end_turn", "end_turn"]);
    const said = b.bench.turns.forChat(APP_GATEWAY_ID, chatId).map(({ reply }) => reply);
    expect(answer(updates)).toBe(said.join("\n\n"));
  });

  test("two prompts called off are both answered as that, whatever comes of them", async () => {
    const begun: Prompt[] = [];
    const ends = [() => "end_turn" as const, () => { throw new Error("the line went away"); }];
    const { prompt, cancel } = await byLines({
      open: async () => {},
      again: async () => {},
      prompt: async (one) => {
        const end = ends[begun.push(one) - 1]!;
        await new Promise((off) => one.signal.addEventListener("abort", off, { once: true }));
        return end();
      },
    });
    const both = [prompt("Read this"), prompt("and this too")];
    await eventually(() => begun.length === 2);
    cancel();
    expect(await Promise.all(both)).toEqual([{ stopReason: "cancelled" }, { stopReason: "cancelled" }]);
  });

  test("a session longer than one answer holds is read to its end, opened again as in a prompt", async () => {
    const h = await byHand((take) => {
      // A helper's own work is left out of what is read: whole answers with nothing in them come first.
      const helper = h.begin("Count the files", { cause: { via: "delegate" } });
      for (let n = 1; n <= 450; n++) helper.step("tool", `count ${n}`);
      helper.finish({ status: "done", reply: "Twelve." });
      const turn = take();
      for (let n = 1; n <= 450; n++) turn.step("tool", `look ${n}`);
      turn.finish({ status: "done", reply: "Looked everywhere." });
    });
    const whole = [...Array.from({ length: 450 }, (_, n) => `look ${n + 1} begins`), "agent: Looked everywhere."];
    expect(drawn((await h.prompt("Look everywhere")).shown)).toEqual(whole);
    await h.one.client.loadSession(h.sessionId, "/home/somebody/code");
    expect(drawn(h.one.told)).toEqual(["person: Look everywhere", ...whole]);
  });

  test("a question is put to the editor once, however often the work is looked at while it waits", async () => {
    const b = await appBench({ turns: [{ toolCalls: [{ id: "c1", name: "probe", args: { target: "the disk" } }] }, { text: "Probed." }] });
    cleanup.push(() => b.close());
    const line = between(b);
    const one = editor(appDoor({ line: new AppLine({ url: line.url, key: b.connect({ scopes: ["agents", "approvals"] }).value, version: "0.0.0" }), patience: { pause: 5, read: 20 } }));
    await one.client.initialize();
    const { sessionId } = await one.client.newSession("/home/somebody/code");
    const prompting = one.prompt(sessionId, "Probe the disk");
    await eventually(() => one.asked.length > 0);
    const looks = line.calls.length;
    await eventually(() => line.calls.length >= looks + 4);
    b.gate.resolve(b.gate.pending()[0]!.id, "allow-once", MIRA_CHAT);
    expect(answer((await prompting).shown)).toBe("Probed.");
    expect(one.asked).toHaveLength(1);
  });

  test("a daemon that holds no read open is asked again after a pause, not as fast as it answers", async () => {
    let turn!: Turn;
    const h = await byHand((take) => (turn = take()), { pause: 60 });
    h.b.bench.config.mcpServer.maxWaitSeconds = 0;
    const prompting = h.prompt("Go on");
    await eventually(() => turn !== undefined);
    const [before, since] = [h.line.calls.length, performance.now()];
    await eventually(() => h.line.calls.length >= before + 5);
    // Four pauses at least lie between five looks, whatever else the machine is at.
    expect(performance.now() - since).toBeGreaterThan(4 * 55);
    turn.finish({ status: "done", reply: "Done." });
    expect(answer((await prompting).shown)).toBe("Done.");
  });
});
