/**
 * Approve and Deny buttons on an approval's prompt (`modules/tools/approval-prompts.ts`).
 *
 * The prompt carries them where the connection does (`Gateway.buttons`), and Always only where `/approve always` would
 * be honoured; it still says how to answer by command. A press is the command's answer — the same `resolve`, the same
 * rule for who may answer — and anybody else's press is refused to them alone and changes nothing. Once settled,
 * however it was, the prompt says how and by whom and its buttons go; a press after that — a second one, one after the
 * dashboard or the CLI answered, after it expired, or after a restart — says it is settled.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { addLogSink, type ChatType, type Tool } from "@nouride/shared";
import { questionOn } from "@/boot/heard-on.ts";
import { approvalPrompt, approvalSettledLine, Notifier } from "@/commons/notify.ts";
import { openAndMigrate } from "@/db/index.ts";
import { approvalButtons, approvalPressed, ApprovalPrompts } from "@/modules/tools/approval-prompts.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import type { ApprovalAsk, ApprovalOutcome } from "@/modules/tools/approval.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { envelope, eventually, FakeGateway, tempDir } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

let dir: string;
let db: SqliteDb;
const gates: SqliteApprovalGate[] = [];

beforeEach(async () => {
  dir = tempDir("approval-buttons");
  db = await openAndMigrate(join(dir, "test.db"));
});

afterEach(() => {
  for (const gate of gates.splice(0)) gate.shutDown();
  db.close();
  removePath(dir);
});

/** One process's gate and prompts over the test's database, posting through `gateway`, as `index.ts` wires them. */
function process(gateway: FakeGateway, o: { timeoutMs?: number; admins?: string[]; nameOf?: (agentId: string) => string } = {}) {
  const gateways = new Map([[gateway.id, gateway]]);
  let gate!: SqliteApprovalGate;
  const prompts = new ApprovalPrompts({
    gateways,
    notifier: new Notifier({ gateways }),
    approvals: () => gate,
    voice: (_agentId, gatewayId) => gatewayId,
    isAdmin: (who) => (o.admins ?? []).includes(who.senderId),
    ...(o.nameOf ? { nameOf: o.nameOf } : {}),
  });
  gate = new SqliteApprovalGate({
    db,
    timeoutMs: o.timeoutMs ?? 60_000,
    onRequest: (notice) => void prompts.post(notice),
    onSettled: (request, settlement) => prompts.settled(request, settlement),
  });
  gates.push(gate);
  routePresses(gateways.values(), [prompts]);
  return { gate, prompts };
}

const ROOM = { gatewayId: "telegram:main", chatId: "room-1" } as const;

function ask(over: Partial<ApprovalAsk> = {}): ApprovalAsk {
  return {
    agentId: "nouva",
    ...ROOM,
    gateway: "telegram",
    senderId: "alice",
    tool: "exec",
    params: { command: ["make", "deploy"] },
    grantable: true,
    autoCoverable: true,
    reason: "first time",
    ...over,
  };
}

/** Asked, and its prompt in the chat: the request's id, the prompt's message id, and the answer the call will get. */
async function asked(gateway: FakeGateway, gate: SqliteApprovalGate, over: Partial<ApprovalAsk> = {}) {
  const before = gateway.sent.length;
  const outcome: Promise<ApprovalOutcome> = gate.request(ask(over));
  await eventually(() => gateway.sent.length > before, 2_000, "the prompt posted");
  const id = gate.pending().at(-1)!.id;
  return { id, messageId: `${gateway.id}#${gateway.sent.length}`, prompt: gateway.sent.at(-1)!, outcome };
}

const press = (gateway: FakeGateway, messageId: string, data: string, senderId: string, chatType: ChatType = "group", chatId: string = ROOM.chatId) =>
  gateway.press({ chatId, chatType, messageId, data, senderId, senderName: senderId[0]!.toUpperCase() + senderId.slice(1) });

const status = (id: string) => db.prepare<{ status: string; resolved_by: string | null; decision: string | null }>("SELECT status, resolved_by, decision FROM approvals WHERE id = ?").get(id)!;

describe("the prompt", () => {
  test("goes out through the connection the agent speaks with in that chat: a group only another of its numbers is in", async () => {
    // Nouva has a number of her own, not in this group; the shop's number is, and she answered there through it. Her
    // question must go the same way: put on her own number, it went to a group it is not in, and was lost.
    const home = new FakeGateway("whatsapp:home", "whatsapp");
    const shop = new FakeGateway("whatsapp:shop", "whatsapp");
    const gateways = new Map([[home.id, home], [shop.id, shop]]);
    const asked: unknown[] = [];
    let gate!: SqliteApprovalGate;
    const prompts = new ApprovalPrompts({
      gateways,
      notifier: new Notifier({ gateways }),
      approvals: () => gate,
      // As the pipeline's voice: her own number, unless the chat is one it is not in (`Gateway.sees`).
      voice: (agentId, gatewayId, chatId) => (asked.push([agentId, gatewayId, chatId]), chatId === "room-1" ? gatewayId : "whatsapp:home"),
      isAdmin: () => false,
    });
    gate = new SqliteApprovalGate({ db, timeoutMs: 60_000, onRequest: (notice) => void prompts.post(notice), onSettled: (request, settlement) => prompts.settled(request, settlement) });
    gates.push(gate);
    void gate.request(ask({ gatewayId: "whatsapp:shop", gateway: "whatsapp", chatId: "room-1" }));
    await eventually(() => shop.sent.length + home.sent.length > 0, 2_000, "the prompt posted");
    expect({ shop: shop.sent.length, home: home.sent.length }).toEqual({ shop: 1, home: 0 });
    expect(asked[0]).toEqual(["nouva", "whatsapp:shop", "room-1"]);
  });

  describe("of an agent with a bot of its own, asked for the work by another agent", () => {
    /** One process over the test's database: Nova's bot, and Claude's, whose chat with the person this is. */
    function both(chatType: ChatType) {
      const nova = Object.assign(new FakeGateway("telegram:nova"), { buttons: true });
      const claude = Object.assign(new FakeGateway("telegram:claude"), { buttons: true });
      const gateways = new Map([[nova.id, nova], [claude.id, claude]]);
      const pipeline = { voiceGatewayId: () => nova.id, chatTypeOf: () => chatType };
      let gate!: SqliteApprovalGate;
      const prompts = new ApprovalPrompts({ gateways, notifier: new Notifier({ gateways }), approvals: () => gate, voice: (...asked) => questionOn(pipeline, ...asked), isAdmin: () => false });
      gate = new SqliteApprovalGate({ db, timeoutMs: 60_000, onRequest: (notice) => void prompts.post(notice), onSettled: (request, settlement) => prompts.settled(request, settlement) });
      gates.push(gate);
      routePresses(gateways.values(), [prompts]);
      return { nova, claude, gate };
    }
    const novas = (over: Partial<ApprovalAsk> = {}) => ask({ agentId: "nova", gatewayId: "telegram:claude", chatId: "8142", askedBy: "claude", ...over });
    const said = (gateway: FakeGateway) => gateway.sent.map((message) => message.text.split("\n")[0]);

    test("stands in the one-to-one chat it was asked in, under that chat's bot, and names whose it is; a press there answers it", async () => {
      const { nova, claude, gate } = both("dm");
      const outcome = gate.request(novas());
      await eventually(() => claude.sent.length + nova.sent.length > 0, 2_000, "the prompt posted");
      expect([said(claude), said(nova)]).toEqual([["⏸ **nova** is waiting on you before running **exec**."], []]);
      const id = gate.pending()[0]!.id;
      expect(await press(claude, "telegram:claude#1", `approval:once:${id}`, "8142", "dm", "8142")).toMatchObject({ notice: "Approved." });
      expect((await outcome).status).toBe("approved");
    });

    test("is asked there again after a restart", async () => {
      const first = both("dm");
      void first.gate.request(novas());
      await eventually(() => first.claude.sent.length > 0, 2_000, "the prompt posted");
      first.gate.shutDown();
      const second = both("dm");
      expect(second.gate.carryOver().kept).toHaveLength(1);
      second.gate.showKept();
      await eventually(() => second.claude.sent.length + second.nova.sent.length > 0, 2_000, "the prompt posted again");
      expect([said(second.claude), said(second.nova)]).toEqual([["⏸ **nova** is still waiting on you before running **exec**. It was asked before the daemon restarted, and is still open."], []]);
    });

    test("what it asks in work of its own there is under its own bot, as its answer is", async () => {
      const { nova, claude, gate } = both("dm");
      void gate.request(ask({ agentId: "nova", gatewayId: "telegram:claude", chatId: "8142" }));
      await eventually(() => claude.sent.length + nova.sent.length > 0, 2_000, "the prompt posted");
      expect([claude.sent.length, nova.sent.length]).toEqual([0, 1]);
    });

    test("is under its own bot in a room; where that one cannot write there, under the bot it was asked through, which answers it", async () => {
      const inRoom = both("group");
      void inRoom.gate.request(novas({ chatId: "room-1" }));
      await eventually(() => inRoom.claude.sent.length + inRoom.nova.sent.length > 0, 2_000, "the prompt posted");
      expect([inRoom.claude.sent.length, inRoom.nova.sent.length]).toEqual([0, 1]);

      const { nova, claude, gate } = both("group");
      nova.failSend = new Error("Forbidden: bot is not a member of the supergroup chat");
      const outcome = gate.request(novas({ chatId: "room-1", tool: "write" }));
      await eventually(() => claude.sent.length > 0, 2_000, "the prompt on the chat's own bot");
      const id = gate.pending().find((request) => request.tool === "write")!.id;
      expect(await press(claude, "telegram:claude#1", `approval:deny:${id}`, "alice")).toMatchObject({ notice: "Denied." });
      expect((await outcome).status).toBe("denied");

      // Answered elsewhere, that prompt says so and its buttons go, on the bot it went out on.
      void gate.request(novas({ chatId: "room-1", tool: "edit" }));
      await eventually(() => claude.sent.length > 1 && gate.pending().some((request) => request.tool === "edit"), 2_000, "the next prompt");
      gate.resolve(gate.pending().find((request) => request.tool === "edit")!.id, "allow-once", { id: "usr_1", name: "Ana" });
      await eventually(() => claude.settled.some((one) => one.messageId === "telegram:claude#2" && one.text.startsWith("✅ Approved by Ana")), 2_000, "the prompt settled");
    });
  });

  test("carries Approve, Always and Deny where the connection carries buttons — and still says how to answer by command", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { id, prompt } = await asked(gateway, gate);

    expect(prompt.buttons?.map((button) => button.label)).toEqual(["Approve", "Always", "Deny"]);
    expect(prompt.buttons?.map((button) => approvalPressed(button.data))).toEqual([
      { id, decision: "allow-once", similar: false },
      { id, decision: "allow-always", similar: false },
      { id, decision: "deny", similar: false },
    ]);
    expect(prompt.text).toContain("Tap a button below");
    expect(prompt.text).toContain("`/approve`");
    expect(prompt.text).toContain("`/deny`");
  });

  test("one of a job's guards offers Always for this job — and that answer is written on the job, not the agent (0.8.0)", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const allowed: unknown[] = [];
    const gateways = new Map([[gateway.id, gateway]]);
    let gate!: SqliteApprovalGate;
    const prompts = new ApprovalPrompts({ gateways, notifier: new Notifier({ gateways }), approvals: () => gate, voice: (_agentId, gatewayId) => gatewayId, isAdmin: () => false });
    gate = new SqliteApprovalGate({
      db,
      timeoutMs: 60_000,
      jobGrants: { allow: (grant, by) => void allowed.push({ grant, by }) },
      onRequest: (notice) => void prompts.post(notice),
      onSettled: (request, settlement) => prompts.settled(request, settlement),
    });
    gates.push(gate);
    routePresses(gateways.values(), [prompts]);
    const jobGrant = { jobId: "cron_1", keys: ["chat:telegram:main:555"], label: "sends a message to the telegram one-to-one with Mira" };
    const { id, prompt, messageId, outcome } = await asked(gateway, gate, { tool: "send", grantable: true, jobGrant });

    expect(prompt.buttons?.map((button) => button.label)).toEqual(["Approve", "Always for this job", "Deny"]);
    expect(prompt.text).toContain("**Always for this job** lets this job's runs send there without asking");
    const answer = await press(gateway, messageId, `approval:always:${id}`, "alice");
    expect((await outcome).status).toBe("approved");
    expect(allowed).toEqual([{ grant: jobGrant, by: "alice" }]);
    expect(answer?.notice).toContain("this job's runs send there from now on without asking");
    expect(answer?.settled).toContain("Approved for this job by Alice");
  });

  test("offers no Always where `/approve always` would not be honoured", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { prompt } = await asked(gateway, gate, { grantable: false });
    expect(prompt.buttons?.map((button) => button.label)).toEqual(["Approve", "Deny"]);
    expect(prompt.text).toContain("cannot be granted permanently");
  });

  test("a connection with no buttons gets the prompt as it was: the text, the commands", async () => {
    const gateway = new FakeGateway("whatsapp:main", "whatsapp");
    const { gate } = process(gateway);
    const { prompt } = await asked(gateway, gate, { gatewayId: "whatsapp:main", gateway: "whatsapp" });
    expect(prompt.buttons).toBeUndefined();
    expect(prompt.text).not.toContain("Tap a button");
    expect(prompt.text).toContain("`/approve` · `/approve always` to stop asking for this exact command · `/deny`");
  });
});

describe("the journal", () => {
  // Live on 0.7.17 a prompt never reached the chat, and the journal said only "approval waiting for a human": the same
  // line a prompt nobody answered leaves. Whether it arrived is a line of its own now.
  const said: { message: string; approval?: unknown }[] = [];
  addLogSink((entry) => void said.push({ message: entry.message, approval: entry.data?.approval }));

  test("says the prompt was sent, by the request's id", async () => {
    const gateway = new FakeGateway("telegram:main");
    const { gate } = process(gateway);
    const { id } = await asked(gateway, gate);
    await eventually(() => said.some((line) => line.message === "approval prompt sent" && line.approval === id), 2_000, "the sent line");
  });

  test("and says so when it could not be: the chat refused it", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), {
      send: async () => {
        throw new Error("bot was blocked by the user");
      },
    });
    const { gate } = process(gateway);
    void gate.request(ask());
    await eventually(() => said.some((line) => line.message.startsWith("approval prompt not delivered")), 2_000, "the not-delivered line");
  });
});

describe("the agent", () => {
  test("is called what people know it by, when it asks, when the line behind grows, and once it is answered", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate, prompts } = process(gateway, { nameOf: (agentId) => (agentId === "nouva" ? "Nouva _Prime_" : "another") });
    const named = "**Nouva \\_Prime\\_**";
    const asks = `⏸ ${named} is waiting on you before running **exec**.`;

    const first = await asked(gateway, gate);
    expect(first.prompt.text).toStartWith(asks);
    prompts.behind(first.id, 1);
    await eventually(() => gateway.settled.length === 1, 2_000, "the prompt said again");
    expect(gateway.settled[0]!.text).toStartWith(asks);
    expect(gateway.settled[0]!.text).toContain("One more question is waiting");
    await press(gateway, first.messageId, `approval:once:${first.id}`, "alice");
    expect(gateway.settled.at(-1)!.text).toStartWith(`✅ Approved by Alice: ${named} may run **exec**`);
    expect((await press(gateway, first.messageId, `approval:deny:${first.id}`, "alice")).settled).toStartWith(`✅ Approved by Alice: ${named} may run **exec**`);

    const second = await asked(gateway, gate);
    const before = gateway.settled.length;
    gate.resolve(second.id, "deny", { id: "cli", name: "the operator" });
    await eventually(() => gateway.settled.length > before, 2_000, "the prompt settled");
    expect(gateway.settled.at(-1)!.text).toStartWith(`🚫 Denied by the operator: ${named} will not run **exec**`);
  });

  test("is that beside an app whose own call it is too", () => {
    const request = { id: "apr_1", agentId: "nouva", tool: "exec", params: { command: "ls" } };
    const app = { name: "Zed", itself: true as const };
    const nameOf = () => "Nouva";
    expect(approvalPrompt({ request, grantable: true, reason: "", app }, { nameOf })).toStartWith("⏸ **Zed**, a connected app, is waiting on you before running **exec** as **Nouva**.");
    expect(approvalSettledLine({ ...request, grantable: true, reason: "", status: "approved", decision: "allow-once", app }, "Mira", false, nameOf)).toStartWith("✅ Approved by Mira: **Zed** may run **exec** as **Nouva**");
  });
});

describe("a press", () => {
  test("is /approve's answer: the call runs, the gate records who pressed, and the prompt says so with its buttons gone", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { id, messageId, outcome } = await asked(gateway, gate);

    const answer = await press(gateway, messageId, `approval:once:${id}`, "alice");
    expect(answer.notice).toBe("Approved.");
    expect(await outcome).toMatchObject({ status: "approved", by: "alice", decision: "allow-once" });
    expect(status(id)).toEqual({ status: "approved", resolved_by: "alice", decision: "allow-once" });
    expect(gateway.settled).toEqual([{ messageId, text: "✅ Approved by Alice: **nouva** may run **exec**\n`make deploy`" }]);
    expect(gateway.sent.at(-1)?.buttons).toBeUndefined();
  });

  test("Always is `/approve always` — a standing grant where one is on offer — and Deny is `/deny`", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const always = await asked(gateway, gate);
    expect((await press(gateway, always.messageId, `approval:always:${always.id}`, "alice")).notice).toContain("won't ask again");
    expect(status(always.id).decision).toBe("allow-always");
    expect(gateway.settled.at(-1)?.text).toContain("Approved for good by Alice");

    const deny = await asked(gateway, gate);
    expect((await press(gateway, deny.messageId, `approval:deny:${deny.id}`, "alice")).notice).toBe("Denied.");
    expect(await deny.outcome).toMatchObject({ status: "denied", by: "alice" });
    expect(gateway.settled.at(-1)?.text).toContain("🚫 Denied by Alice");
  });

  test("in a room, anybody but the person who asked or an admin is refused — to them alone — and nothing changes", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway, { admins: ["operator"] });
    const first = await asked(gateway, gate);

    const refused = await press(gateway, first.messageId, `approval:always:${first.id}`, "bob");
    expect(refused).toEqual({ notice: "Only the person who asked, or an admin, can answer this one." });
    expect(status(first.id).status).toBe("pending");
    expect(gateway.settled).toEqual([]);
    // An admin may.
    expect((await press(gateway, first.messageId, `approval:once:${first.id}`, "operator")).notice).toBe("Approved.");
    expect(status(first.id).resolved_by).toBe("operator");

    // And the person who asked.
    const second = await asked(gateway, gate);
    expect((await press(gateway, second.messageId, `approval:deny:${second.id}`, "alice")).notice).toBe("Denied.");
  });

  test("in a one-to-one chat, the person in it answers", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const dm = await asked(gateway, gate, { chatId: "814", senderId: "814" });
    expect((await press(gateway, dm.messageId, `approval:once:${dm.id}`, "gading", "dm", "814")).notice).toBe("Approved.");
  });

  test("a second press says it is settled and changes nothing", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { id, messageId } = await asked(gateway, gate);
    await press(gateway, messageId, `approval:once:${id}`, "alice");

    const again = await press(gateway, messageId, `approval:deny:${id}`, "alice");
    expect(again.notice).toBe("Already settled: approved by Alice.");
    expect(again.settled).toContain("✅ Approved by Alice");
    expect(status(id).status).toBe("approved");
    // Whoever presses it now — one who could never have answered it too — is told it is settled, not refused.
    expect((await press(gateway, messageId, `approval:deny:${id}`, "bob")).notice).toBe("Already settled: approved by Alice.");
  });

  test("a request answered while its prompt was being posted has that prompt settled, its buttons gone", async () => {
    let answerAsItPosts: (() => void) | undefined;
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const send = gateway.send.bind(gateway);
    gateway.send = async (message) => {
      const ids = await send(message);
      // The dashboard lists a request at once, and is answered there before the chat's prompt is back.
      answerAsItPosts?.();
      return ids;
    };
    const { gate } = process(gateway);
    answerAsItPosts = () => void gate.resolve(gate.pending().at(-1)!.id, "allow-once", { id: "gading", name: "gading, on the dashboard" });
    expect(await gate.request(ask())).toMatchObject({ status: "approved", by: "gading" });
    await eventually(() => gateway.settled.length === 1, 2_000, "the prompt settled");
    expect(gateway.settled[0]).toEqual({ messageId: `${gateway.id}#1`, text: expect.stringContaining("✅ Approved by gading, on the dashboard") });
    expect(gateway.sent[0]?.buttons).toBeUndefined();
  });

  test("answered elsewhere — the CLI, the dashboard, `/approve` — the prompt says so and loses its buttons; a press after is told", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { id, messageId } = await asked(gateway, gate);

    expect(gate.resolve(id, "deny", { id: "cli", name: "the operator, from the command line" })).toBe(true);
    await eventually(() => gateway.settled.length === 1, 2_000, "the prompt settled");
    expect(gateway.settled[0]).toEqual({ messageId, text: "🚫 Denied by the operator, from the command line: **nouva** will not run **exec**\n`make deploy`" });

    const late = await press(gateway, messageId, `approval:once:${id}`, "alice");
    expect(late.notice).toBe("Already settled: denied by the operator, from the command line.");
    expect(status(id).status).toBe("denied");
  });

  test("after the request expired, the prompt says nobody answered, and a press says it expired", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway, { timeoutMs: 40 });
    const { id, messageId, outcome } = await asked(gateway, gate);
    expect(await outcome).toMatchObject({ status: "expired" });
    await eventually(() => gateway.settled.length === 1, 2_000, "the prompt settled");
    expect(gateway.settled[0]?.text).toContain("⌛ Nobody answered in time");

    expect((await press(gateway, messageId, `approval:once:${id}`, "alice")).notice).toBe("Already settled: it expired.");
  });

  test("after a restart, a press on the prompt the last process posted answers the request it kept", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const first = process(gateway);
    const { id, messageId } = await asked(gateway, first.gate);
    first.gate.handOver();
    first.gate.shutDown();

    // The next process: the request is kept, with who asked; nothing it posted yet — the old prompt is still in the chat.
    const next = process(gateway);
    expect(next.gate.carryOver().kept.map((request) => request.id)).toEqual([id]);
    const answer = await press(gateway, messageId, `approval:once:${id}`, "alice");
    expect(answer.notice).toBe("Approved.");
    expect(status(id)).toMatchObject({ status: "approved", resolved_by: "alice" });
    expect(gateway.settled.at(-1)).toEqual({ messageId, text: expect.stringContaining("✅ Approved by Alice") });
  });

  test("after a restart that could not keep it, a press says it is no longer waiting", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const first = process(gateway, { timeoutMs: 1_000 });
    const { id, messageId } = await asked(gateway, first.gate);
    first.gate.handOver();
    first.gate.shutDown();

    // Too little of its window left to be kept: the next process expires it as it starts.
    const next = process(gateway, { timeoutMs: 1_000 });
    expect(next.gate.carryOver().lapsed.map((request) => request.id)).toEqual([id]);
    const answer = await press(gateway, messageId, `approval:once:${id}`, "alice");
    expect(answer.notice).toBe("Already settled: it is no longer waiting.");
    expect(answer.settled).toContain("⌛ No longer waiting");
    expect(status(id).status).toBe("expired");
  });

  test("a press from a chat that was not asked is refused, and a button that is not an approval's says so", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { id, messageId } = await asked(gateway, gate);
    expect((await press(gateway, messageId, `approval:once:${id}`, "alice", "group", "room-2")).notice).toBe("That request was not asked here.");
    expect((await press(gateway, messageId, "approval:maybe:apr_1", "alice")).notice).toBe("That button is not one I know any more.");
    expect((await press(gateway, messageId, "approval:once:apr_00000000000000000000", "alice")).notice).toBe("That request is no longer on record.");
    expect(status(id).status).toBe("pending");
  });
});

describe("a question put to somebody's account", () => {
  test("is answered by a press in their one-to-one, which on Discord has an id of its own; not in another's, nor in a room they are in", async () => {
    const gateway = Object.assign(new FakeGateway("discord:main", "discord"), { buttons: true });
    const { gate } = process(gateway);
    const { id, messageId } = await asked(gateway, gate, { gatewayId: "discord:main", gateway: "discord", chatId: "214", senderId: "214" });
    expect((await press(gateway, messageId, `approval:once:${id}`, "999", "dm", "channel-of-999")).notice).toBe("That request was not asked here.");
    expect((await press(gateway, messageId, `approval:once:${id}`, "214", "channel", "general")).notice).toBe("That request was not asked here.");
    expect(status(id).status).toBe("pending");
    expect((await press(gateway, messageId, `approval:once:${id}`, "214", "dm", "channel-of-214")).notice).toBe("Approved.");
  });
});

describe("through the pipeline, as a turn asks", () => {
  test("the turn waits on its prompt, a press answers it, and the call runs", async () => {
    let runs = 0;
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    let gate!: SqliteApprovalGate;
    let prompts!: ApprovalPrompts;
    const bench = await pipelineBench({
      gateway,
      maxAttempts: 1,
      turns: [{ toolCalls: [{ id: "c1", name: "probe", args: {} }] }, { text: "done" }],
      agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["probe"]\n',
      config: { security: { approvals: "careful" } },
      deps: ({ db: benchDb, gateways }) => {
        prompts = new ApprovalPrompts({ gateways, notifier: new Notifier({ gateways }), approvals: () => gate, voice: (_agent, gatewayId) => gatewayId, isAdmin: (who) => bench.pipeline.isAdmin(who) });
        gate = new SqliteApprovalGate({ db: benchDb, timeoutMs: 60_000, onRequest: (notice) => void prompts.post(notice), onSettled: (request, settlement) => prompts.settled(request, settlement) });
        return { approvals: gate };
      },
    });
    try {
      const probe: Tool = {
        requiresApproval: true,
        definition: { name: "probe", description: "touches the box", parameters: { type: "object", properties: {} } },
        gate: () => ({ action: "ask", grantable: false, reason: "it touches the box" }),
        execute: async () => ((runs += 1), { content: "probed", isError: false }),
      };
      bench.pipeline.setTools(new Map([["probe", probe]]));
      bench.pipeline.attach();
      routePresses([gateway], [prompts]);
      gateway.receive(envelope({ id: "m1", gatewayId: "telegram:main", chatId: "814", senderId: "814", text: "probe it", timestamp: Date.now() }));
      await eventually(() => gateway.sent.some((message) => message.buttons?.length), 4_000, "the prompt with its buttons");
      const prompt = gateway.sent.findIndex((message) => message.buttons?.length);
      const id = approvalPressed(gateway.sent[prompt]!.buttons![0]!.data)!.id;

      expect((await press(gateway, `telegram:main#${prompt + 1}`, `approval:once:${id}`, "gading", "dm", "814")).notice).toBe("Approved.");
      await bench.pipeline.idle();
      expect(runs).toBe(1);
      expect(gateway.sent.map((message) => message.text)).toContain("done");
    } finally {
      gate.shutDown();
      bench.dispose();
    }
  });
});

describe("the parts, on their own", () => {
  test("what a button carries fits Telegram's 64 bytes, and only an approval's own reads as one", () => {
    const buttons = approvalButtons({ grantable: true, request: { id: "apr_0123456789abcdef0123" } });
    for (const button of buttons) expect(new TextEncoder().encode(button.data).length).toBeLessThanOrEqual(64);
    expect(approvalPressed("approval:once:apr_0123456789abcdef0123")).toEqual({ id: "apr_0123456789abcdef0123", decision: "allow-once", similar: false });
    expect(approvalPressed("approval:once:apr_x; DROP")).toBeNull();
    expect(approvalPressed("other:once:apr_1")).toBeNull();
  });

  test("the prompt's words with buttons and without", () => {
    const notice = { request: { id: "apr_1", agentId: "nouva", tool: "exec", params: { command: "ls" } }, grantable: true, reason: "" };
    expect(approvalPrompt(notice, { buttons: true })).toContain("Tap a button below (**Always** stops asking for this exact command)");
    expect(approvalPrompt(notice)).not.toContain("Tap a button");
  });

  test("names the app the agent works for: its question is read in a chat where nothing was asked of the agent", () => {
    const request = { id: "apr_1", agentId: "nouva", tool: "exec", params: { command: "ls" } };
    expect(approvalPrompt({ request, grantable: true, reason: "", app: { name: "My _app_" } })).toContain("**nouva** is waiting on you before running **exec**, for My \\_app\\_, a connected app.");
    // One whose reason says all of it, with no tool to name.
    const copy = { ...request, tool: "agent_copy", hardlineClass: "agent-copy" as const, params: {} };
    expect(approvalPrompt({ request: copy, grantable: false, reason: "nouva wants a copy of nix's sign-in to x.com.", app: { name: "Zed" } }).split("\n")).toContain("Asked for Zed, a connected app.");
    expect(approvalPrompt({ request, grantable: true, reason: "" })).not.toContain("a connected app");
  });

  test("names the app itself where the call is its own, and the agent as whom it would run", () => {
    const app = { name: "My _app_", itself: true as const };
    const request = { id: "apr_1", agentId: "nouva", tool: "exec", params: { command: "ls" } };
    const first = (notice: Partial<Parameters<typeof approvalPrompt>[0]>) => approvalPrompt({ request, grantable: true, reason: "", app, ...notice }).split("\n")[0];
    expect(first({})).toBe("⏸ **My \\_app\\_**, a connected app, is waiting on you before running **exec** as **nouva**.");
    expect(first({ kept: true })).toBe("⏸ **My \\_app\\_**, a connected app, is still waiting on you before running **exec** as **nouva**. It was asked before the daemon restarted, and is still open.");
    expect(first({ elsewhere: true })).toStartWith("⏸ **My \\_app\\_**, a connected app, is waiting on an admin before running **exec** as **nouva**.");
    const copy = { ...request, tool: "agent_copy", hardlineClass: "agent-copy" as const, params: {} };
    expect(approvalPrompt({ request: copy, grantable: false, reason: "A copy.", app }).split("\n")).toContain("Asked by My \\_app\\_, a connected app.");

    const settled = { ...request, grantable: true, reason: "", status: "approved" as const, decision: "allow-once" as const };
    expect(approvalSettledLine({ ...settled, app }, "Mira")).toContain("**My \\_app\\_** may run **exec** as **nouva**");
    expect(approvalSettledLine({ ...settled, app: { name: "Zed" } }, "Mira")).toContain("**nouva** may run **exec**");
    expect(approvalSettledLine({ ...settled, app: { name: "Zed" } }, "Mira")).not.toContain("Zed");
  });
});
