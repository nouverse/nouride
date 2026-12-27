/**
 * A file a scheduled job's run sends goes to the chat its job reports to.
 *
 * The live case: asked in the dashboard to send a PDF to a WhatsApp group, an agent made a one-off job that reports to
 * the group. The run's `send` put the file in the run's own chat, `cron:<job>`, which nobody reads and no platform
 * delivers to, and the run said the group had it. Through a real pipeline: a run's file arrives in its job's delivery
 * chat, or in its job's own chat where no other was named; a copy is kept with that chat's files while the run's turn
 * keeps the record; and the call says where it went. A turn that is no job's run sends to its own chat, and so does a
 * mission's, whose files go with its report.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JobDelivery, ToolContext } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { openDatabase } from "@nouride/runtime";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { migrate } from "@/db/index.ts";
import { CronStore } from "@/modules/cron/cron.store.ts";
import { Quiet } from "@/modules/cron/quiet.ts";
import { CronScheduler, type CronExecutors, type JobTurnRequest } from "@/modules/cron/scheduler.ts";
import { WatchStore } from "@/modules/cron/watch.store.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { fileGoesTo } from "@/modules/tools/builtins/attach.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

let bench: Bench | undefined;
afterEach(() => bench?.dispose());

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const GROUP = { gatewayId: "whatsapp:main", chatId: "1203@g.us" };

async function runOf(delivery: Partial<JobDelivery>, kept = false) {
  const telegram = new FakeGateway("telegram:main", "telegram");
  const whatsapp = new FakeGateway("whatsapp:main", "whatsapp");
  let index: ChatAttachmentIndex | undefined;
  let store: AttachmentStore | undefined;
  bench = await pipelineBench({
    turns: [{ toolCalls: [{ id: "f1", name: "send", args: { path: "grafik/harga.png", text: "Harga minggu ini." } }] }, { text: "Sent." }],
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["send"]\n',
    gateways: [telegram, whatsapp],
    deps: ({ db, dataDir }) => ({
      attachments: (store = new AttachmentStore({ rootDir: join(dataDir, "attachments"), maxBytes: 1_000_000 })),
      attachmentIndex: (index = new ChatAttachmentIndex(db)),
    }),
  });
  const made = bench;
  made.pipeline.setTools(new Map([["send", createSendTool({ send: (ctx, file) => made.pipeline.sendAttachment(ctx, file), maxBytes: 1_000_000 })]]));
  made.pipeline.attach();
  const own = privateWorkspace(made.config.daemon.workspaceDir, "nouva");
  mkdirSync(join(own, "grafik"), { recursive: true });
  writeFileSync(join(own, "grafik/harga.png"), PNG);

  const jobs = new CronStore({ db: made.db, config: made.config.cron, timezone: "UTC" });
  const job = jobs.create({
    agentId: "nouva",
    name: "Weekly prices",
    trigger: { kind: "cron", expr: "0 7 * * 1", tz: "UTC" },
    payload: { kind: "agentTurn", message: "Send this week's price chart." },
    // Made in the Telegram one-to-one: its own chat. Where it reports is `delivery`'s, when that names another.
    target: { gatewayId: telegram.id, chatId: "814" },
    delivery: { mode: "announce", ...delivery },
    session: "isolated",
    createdBy: "agent:nouva",
  });
  const run = { gatewayId: telegram.id, chatId: `cron:${job.id}` };
  const result = await made.pipeline.cronExecutors().runTurn({ job, session: run, message: "Send this week's price chart.", signal: new AbortController().signal, ...(kept ? { kept: true as const } : {}) });
  const files = (gateway: FakeGateway) => gateway.sent.flatMap((sent) => (sent.attachments ?? []).map((file) => `${sent.chatId}|${file.filename}|${file.caption}`));
  return { result, telegram, whatsapp, made, run, files, index: index!, store: store! };
}

describe("a file a scheduled job's run sends", () => {
  test("arrives in the chat its job reports to, is kept with that chat's files, and the run is told where it went", async () => {
    const { result, telegram, whatsapp, made, run, files, index, store } = await runOf(GROUP);
    expect(files(whatsapp)).toEqual(["1203@g.us|harga.png|Harga minggu ini."]);
    // Never the run's own chat, which no platform delivers to.
    expect(files(telegram)).toEqual([]);
    expect(result.text).toBe("Sent.");
    expect(JSON.stringify(made.requests.at(-1))).toContain("Sent `harga.png` (16B) to the chat this job reports to.");
    // Told before its own instructions, since a file with no `to` is what it knows as "into this chat" and it is in none.
    expect(JSON.stringify(made.requests.at(-1))).toContain("is delivered as-is and recorded. `send` with no `to` sends a file to the chat this job reports to. Do not");

    // The group's file now, for whoever is asked about it there; and the run's turn keeps the record of what it sent.
    const inGroup = () => index.recent({ gateway: "whatsapp", ...GROUP, chatType: "group" }, 10);
    await eventually(() => inGroup().length === 1, 4_000, "the copy kept in the group");
    expect(inGroup()[0]).toMatchObject({ name: "harga.png", fromAgent: "nouva" });
    expect(inGroup()[0]!.localPath).toStartWith(`${store.rootFor({ agentId: "nouva", ...GROUP })}/`);
    expect(index.recent({ gateway: "telegram", ...run, chatType: "dm" }, 10)).toEqual([]);
    const kept = made.turns.forChat(run.gatewayId, run.chatId).flatMap((turn) => turn.attachments ?? []);
    expect(kept.map((file) => ({ name: file.name, direction: file.direction, path: file.path }))).toEqual([{ name: "harga.png", direction: "out", path: inGroup()[0]!.localPath }]);
  });

  test("with no other chat named for its results, arrives in its job's own chat", async () => {
    const { telegram, whatsapp, made, files } = await runOf({});
    expect(files(telegram)).toEqual(["814|harga.png|Harga minggu ini."]);
    expect(files(whatsapp)).toEqual([]);
    expect(JSON.stringify(made.requests.at(-1))).toContain("Sent `harga.png` (16B) to the chat this job reports to.");
  });
});

describe("inside the quiet hours, where a run's words are kept", () => {
  test("its file does not go to the chat its job reports to, and the run is told why and what to do", async () => {
    const { telegram, whatsapp, made, run, files, index } = await runOf(GROUP, true);
    expect(files(whatsapp)).toEqual([]);
    expect(files(telegram)).toEqual([]);
    expect(JSON.stringify(made.requests.at(-1))).toContain("Not sent: it is the quiet hours of the chat this job reports to, and nothing of a run goes there until they end. Say in your reply what the file is and where it lies: your reply is kept and said then.");
    // Nothing is kept as sent: not in the group's files, not on the run's turn.
    expect(index.recent({ gateway: "whatsapp", ...GROUP, chatType: "group" }, 10)).toEqual([]);
    expect(made.turns.forChat(run.gatewayId, run.chatId).flatMap((turn) => turn.attachments ?? [])).toEqual([]);
  });

  test("the scheduler tells a run on its job's own time that it is kept, by hand or outside the hours that it is not", async () => {
    const db = openDatabase(":memory:");
    migrate(db);
    let clock = Date.parse("2026-08-19T03:10:00Z");
    const config = { ...DEFAULT_CONFIG.cron };
    const jobs = new CronStore({ db, config, timezone: "UTC", now: () => clock });
    const turns: JobTurnRequest[] = [];
    const executors: CronExecutors = {
      runTurn: async (request) => (turns.push(request), { text: "done" }),
      dispatchTurn: () => "sent",
      deliver: async () => ({ ok: true }),
      commandSandbox: () => ({ cwd: "/", env: {} }),
    };
    const quiet = new Quiet({ hours: () => "22:00-07:00", timeZone: () => "UTC", now: () => clock });
    const scheduler = new CronScheduler({ store: jobs, config, executors, watch: new WatchStore(db, () => clock), quiet, now: () => clock, maxSleepMs: 5 });
    const turn = jobs.create({ agentId: "nouva", name: "chart", trigger: { kind: "webhook" }, payload: { kind: "agentTurn", message: "Send the chart." }, target: { gatewayId: "telegram:main", chatId: "814" }, session: "isolated", createdBy: "tester" });
    const steps = jobs.create({ agentId: "nouva", name: "steps", trigger: { kind: "webhook" }, payload: { kind: "steps", steps: [{ id: "a", kind: "agentTurn", message: "Send the chart." }] }, target: { gatewayId: "telegram:main", chatId: "814" }, createdBy: "tester" });
    await scheduler.runNow(turn.id, "hook", {});
    await scheduler.runNow(steps.id, "hook", {});
    // A person who starts it by hand is there: nothing is kept from them.
    await scheduler.runNow(turn.id, "tester");
    clock = Date.parse("2026-08-18T12:00:00Z");
    await scheduler.runNow(turn.id, "hook", {});
    expect(turns.map((request) => request.kept ?? false)).toEqual([true, true, false, false]);
    db.close();
  });
});

describe("where a sent file goes", () => {
  const here = { gatewayId: "telegram:main", chatId: "814" };

  test("a turn that is no job's run: the chat its call came from", () => {
    expect(fileGoesTo(here as ToolContext)).toEqual(here);
  });

  test("a job's run: the chat its job reports to; one in that chat already, that chat", () => {
    expect(fileGoesTo({ gatewayId: "telegram:main", chatId: "cron:cron_1", sendsTo: GROUP })).toEqual(GROUP);
    expect(fileGoesTo({ ...here, sendsTo: here })).toEqual(here);
  });

  test("a mission's own conversation keeps it, a job's mission too: its files go with its report", () => {
    const mission = { gatewayId: MISSION_GATEWAY_ID, chatId: "msn_1" };
    expect(fileGoesTo({ ...mission, sendsTo: GROUP })).toEqual(mission);
  });
});
