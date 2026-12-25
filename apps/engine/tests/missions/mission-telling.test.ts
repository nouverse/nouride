/**
 * What the missions say, through the daemon's own wiring (`boot/mission-telling.ts`): the notifier every connection is
 * sent through, a chat app that draws buttons and rewrites its messages, and the dashboard's conversation, which keeps
 * each notice as its card and hands it back to the mission's agent in words.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import type { Gateway } from "@nouride/shared";
import { heardOn, missionTelling } from "@/boot/mission-telling.ts";
import { Notifier } from "@/commons/notify.ts";
import { openAndMigrate } from "@/db/index.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { formatMissionNotices } from "@/modules/chat-events/format.ts";
import { LOCAL_GATEWAY_ID, LocalGateway } from "@/modules/gateways/local.ts";
import { linksFor } from "@/modules/web/links.ts";
import { FakeGateway, tempDir } from "../helpers.ts";
import { missionsHarness } from "./harness.ts";

const BASE = "https://box.example";
const TITLE = "The shop page";

const opened: (() => void)[] = [];
afterEach(() => {
  for (const close of opened.splice(0).reverse()) close();
});

/** The missions told through the daemon's wiring. `publicUrl`: the dashboard's address, "" for none; `edits`: the chat rewrites a message. */
async function daemon({ publicUrl = BASE, edits = true, account = true, speaksOn = (_agentId, gatewayId) => gatewayId }: { publicUrl?: string; edits?: boolean; account?: boolean; /** The connection an agent speaks on in a chat, as `Pipeline.voiceGatewayId` says it. */ speaksOn?: (agentId: string, gatewayId: string) => string } = {}) {
  const chat: FakeGateway = edits ? new FakeGateway("telegram:nova") : new (class extends FakeGateway { override async settleButtons(): Promise<boolean> { return false; } })("telegram:nova");
  chat.buttons = true;
  const local = new LocalGateway();
  const dataDir = tempDir("mission-telling");
  const db = await openAndMigrate(join(dataDir, "t.db"));
  opened.push(() => (db.close(), removePath(dataDir)));
  const events = new ChatEventStore(db);
  const notifier = new Notifier({ gateways: new Map<string, Gateway>([[chat.id, chat], [local.id, local]]) });
  let at = 0;
  /** Who was woken to speak of a mission, where, whose work it tells of, and what with. */
  const woken: { agentId: string; gatewayId: string; chatId: string; by: string; text: string | undefined }[] = [];
  const { forget, ...ports } = missionTelling({
    notifier,
    // A moment for each, as a mission's notices have: two in one millisecond have no order of their own.
    chatEvents: { record: (event) => events.record({ ...event, at: (at += 1) }) },
    reportsTo: (mission) => ({ gatewayId: speaksOn(mission.agentId, mission.gatewayId), chatId: mission.chatId }),
    wake: (chat, by, made) => void woken.push({ ...chat, by, text: made()?.text }),
    // The daemon's own rule for a link: an address, and a person who holds an account (the dashboard's chat always does).
    linkFor: linksFor({ dashboard: () => ({ publicUrl }), hasAccount: (who) => account || who.gatewayId === LOCAL_GATEWAY_ID, chatTypeOf: () => "dm" }),
  });
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, ports });
  /** What the dashboard's conversation of a chat holds, oldest first. */
  const kept = (gatewayId: string, chatId = "8142") => events.toldByMissions({ gatewayId, chatId, agentId: "nova", after: 0, before: 1_000, limit: 50 });
  return { h, chat, kept, forget, ports, woken };
}

describe("a mission's notice in a chat app", () => {
  test("is its card in words, its buttons, and Open; the dashboard keeps the card, and its agent reads it with the id", async () => {
    const { h, chat, kept } = await daemon();
    const mission = await h.start("Put the product on the shop.", { title: TITLE });
    h.turn(mission, {}, () => void h.missions.ask(mission.id, { question: "Which picture first?", options: ["the front", "the box"] }));
    await h.settle();
    const open = [{ label: "Open", url: `${BASE}/dashboard/missions/${mission.id}` }];
    expect(chat.sent).toHaveLength(2);
    expect(chat.sent[0]).toMatchObject({ text: "▶ **The shop page**\nStarted", links: open });
    expect(chat.sent[1]).toMatchObject({ text: "❓ **The shop page**\nAsks you\n\nWhich picture first?\n\nA) the front\nB) the box\n\nTap an answer, or reply to this in your own words.", links: open });
    expect(chat.sent[1]!.buttons!.map((button) => button.label)).toEqual(["A: the front", "B: the box"]);

    const events = kept("telegram:nova");
    expect(events.map((event) => event.details)).toEqual([
      { mission: mission.id, card: { mark: "working", title: TITLE, state: "Started" } },
      { mission: mission.id, card: { mark: "needs_you", title: TITLE, state: "Asks you", words: "Which picture first?\n\nA) the front\nB) the box" } },
    ]);
    const block = formatMissionNotices(events, () => "19:00");
    expect(block).toContain(`❓ The shop page (${mission.id.slice(0, 10)}): Asks you. Which picture first?`);
  });

  test("where no link may go, the notice in words is sent and kept, and the dashboard still has the card", async () => {
    for (const how of [{ publicUrl: "" }, { account: false }]) {
      const { h, chat, kept } = await daemon(how);
      const mission = await h.start("Put the product on the shop.", { title: TITLE });
      await h.settle();
      expect(chat.sent.map((one) => one.links)).toEqual([undefined]);
      expect(chat.sent[0]!.text).toStartWith(`▶ The shop page (${mission.id.slice(0, 10)})\n\nPut the product on the shop.`);
      const [event] = kept("telegram:nova");
      expect(event!.text).toBe(chat.sent[0]!.text);
      expect(event!.details).toEqual({ mission: mission.id, card: { mark: "working", title: TITLE, state: "Started" } });
    }
  });
});

describe("in the dashboard's own chat", () => {
  test("it is the card with or without an address: the page is where the chat is", async () => {
    for (const publicUrl of [BASE, ""]) {
      const { h, kept } = await daemon({ publicUrl });
      const mission = await h.start("Put the product on the shop.", { title: TITLE, gatewayId: LOCAL_GATEWAY_ID, chatId: "room-1", byAgent: "nova", proposed: true });
      await h.settle();
      const [event] = kept(LOCAL_GATEWAY_ID, "room-1");
      expect(event).toMatchObject({ text: `📝 The shop page (${mission.id.slice(0, 10)}): Draft, not started.\n\nPut the product on the shop.`, details: { card: { mark: "draft" } } });
      // Its brief and its start are on its page, and nothing under the card says otherwise.
      expect(h.briefsSent).toEqual([]);
    }
  });
});

describe("a draft's one notice", () => {
  const draft = (h: Awaited<ReturnType<typeof daemon>>["h"]) => h.start("Put the product on the shop.", { title: TITLE, byAgent: "nova", proposed: true });

  test("is rewritten where it stands when the draft changes, still opening its page; each change is kept as its own line", async () => {
    const { h, chat, kept } = await daemon();
    const mission = await draft(h);
    await h.missions.edit(mission.id, { goal: "Put both products on the shop." }, {});
    await h.settle();
    expect(chat.sent).toHaveLength(1);
    expect(chat.sent[0]).toMatchObject({ text: "📝 **The shop page**\nDraft changed: goal. Not started\n\nPut both products on the shop.", links: [{ label: "Open" }] });
    // What it is about is in the card already there: a change that leaves it says itself alone.
    await h.missions.edit(mission.id, { checks: ["true"] }, {});
    await h.settle();
    expect(chat.sent).toHaveLength(1);
    expect(kept("telegram:nova").map((event) => event.details!.card)).toEqual([
      { mark: "draft", title: TITLE, state: "Draft, not started", words: "Put the product on the shop." },
      { mark: "draft", title: TITLE, state: "Draft changed: goal. Not started", words: "Put both products on the shop." },
      { mark: "draft", title: TITLE, state: "Draft changed: checks (1). Not started" },
    ]);
  });

  test("where the chat rewrites nothing, or the message is not known any more, the change is a line of its own", async () => {
    const plain = await daemon({ edits: false });
    const one = await draft(plain.h);
    await plain.h.missions.edit(one.id, { checks: ["true"] }, {});
    // What it is about, told anew: the card above still says the old one, so the line says it.
    await plain.h.missions.edit(one.id, { goal: "Put both products on the shop." }, {});
    await plain.h.settle();
    expect(plain.chat.sent.map((sent) => sent.text)).toEqual([
      "📝 **The shop page**\nDraft, not started\n\nPut the product on the shop.",
      "📝 **The shop page**\nDraft changed: checks \\(1\\). Not started",
      "📝 **The shop page**\nDraft changed: goal. Not started\n\nPut both products on the shop.",
    ]);

    const gone = await daemon();
    const other = await draft(gone.h);
    gone.forget(other.id);
    await gone.h.missions.edit(other.id, { goal: "Put both products on the shop." }, {});
    await gone.h.settle();
    expect(gone.chat.sent).toHaveLength(2);
  });

  test("in words, its buttons go with it and stay under it when it is rewritten", async () => {
    const { h, chat } = await daemon({ publicUrl: "" });
    const mission = await draft(h);
    const labels = () => chat.sent[0]!.buttons!.map((button) => button.label);
    expect([labels(), chat.sent[0]!.text.endsWith("\nOr tap a button below.")]).toEqual([["Start it", "Drop it"], true]);
    await h.missions.edit(mission.id, { goal: "Put both products on the shop." }, {});
    await h.settle();
    expect(chat.sent.filter((one) => one.buttons)).toHaveLength(1);
    expect([labels(), chat.sent[0]!.text.startsWith("✎ Draft"), chat.sent[0]!.text.endsWith("\nOr tap a button below.")]).toEqual([["Start it", "Drop it"], true, true]);
  });
});

test("a progress line is one message, rewritten where it stands, and is kept as a progress line with no card", async () => {
  const { h, chat, kept, ports, forget } = await daemon();
  const mission = await h.start("Put the product on the shop.", { title: TITLE });
  await ports.progress(mission, "1 of 4 steps done");
  await ports.progress(mission, "2 of 4 steps done");
  expect(chat.sent.map((one) => one.text)).toEqual(["▶ **The shop page**\nStarted", "2 of 4 steps done"]);
  const lines = kept("telegram:nova").slice(1);
  expect(lines.map((event) => [event.text, event.details])).toEqual([["1 of 4 steps done", { mission: mission.id, progress: true }], ["2 of 4 steps done", { mission: mission.id, progress: true }]]);
  // Let go as the mission ends: opened again, its next line is a new message under what was said since.
  forget(mission.id);
  await ports.progress(mission, "3 of 4 steps done");
  expect(chat.sent).toHaveLength(3);
});

test("a mission is heard in the one-to-one chat it was asked for in, whichever agent works on it; in a room its agent speaks as itself", () => {
  const types: Record<string, string> = { "8142": "dm", "-100": "group", general: "channel" };
  const pipeline = { voiceGatewayId: (agentId: string) => `telegram:${agentId}`, chatTypeOf: (_gatewayId: string, chatId: string) => types[chatId] };
  const on = (chatId: string) => heardOn(pipeline, "nova", "telegram:nox", chatId);
  expect([on("8142"), on("-100"), on("general")]).toEqual(["telegram:nox", "telegram:nova", "telegram:nova"]);
  // Not known, as a one-to-one chat is after a restart until somebody writes there: the connection it was asked on reaches it.
  expect(on("9001")).toBe("telegram:nox");
});

describe("the agent woken to say it in its own words", () => {
  const ended = async (extra: Record<string, unknown>, speaksOn?: (agentId: string, gatewayId: string) => string) => {
    const { h, woken } = await daemon(speaksOn ? { speaksOn } : {});
    const mission = await h.start("Put the product on the shop.", { title: TITLE, ...extra });
    h.missions.stop(mission.id, "Sam");
    await h.settle();
    return woken.map(({ text, ...where }) => ({ ...where, to: text?.split("\n")[1] }));
  };
  // Nox gave Nova the work from Nox's own chat with the person.
  const given = { byAgent: "nox", gatewayId: "telegram:nox" };

  test("is the mission's own, in the chat it reports to", async () => {
    expect(await ended({})).toEqual([{ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", by: "nova", to: "@nova" }]);
  });

  test("is the one that gave it the work, where the mission's own agent has no connection of its own there", async () => {
    expect(await ended(given)).toEqual([{ agentId: "nox", gatewayId: "telegram:nox", chatId: "8142", by: "nova", to: "@nox" }]);
  });

  test("is the mission's own, on its own connection, where it has one there: the notice went out under its name", async () => {
    expect(await ended(given, (agentId) => `telegram:${agentId}`)).toEqual([{ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", by: "nova", to: "@nova" }]);
  });
});
