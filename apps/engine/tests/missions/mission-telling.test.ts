/**
 * What the missions say, through the daemon's own wiring (`boot/mission-telling.ts`): the notifier every connection is
 * sent through, a chat app that draws buttons and rewrites its messages, and the dashboard's conversation, which keeps
 * each notice as its card and hands it back to the mission's agent in words.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import type { ButtonPress, Gateway, GatewayName, ToolContext } from "@nouride/shared";
import { missionTelling } from "@/boot/mission-telling.ts";
import { Notifier } from "@/commons/notify.ts";
import { openAndMigrate } from "@/db/index.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { formatMissionNotices } from "@/modules/chat-events/format.ts";
import { LOCAL_GATEWAY_ID, LocalGateway } from "@/modules/gateways/local.ts";
import { ActionPresses } from "@/modules/missions/actions.ts";
import { DraftCardStore } from "@/modules/missions/draft-cards.store.ts";
import { OptionPresses } from "@/modules/missions/options.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { linksFor } from "@/modules/web/links.ts";
import { FakeGateway, tempDir } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { missionsHarness } from "./harness.ts";

const BASE = "https://box.example";
const TITLE = "The shop page";

const opened: (() => void)[] = [];
afterEach(() => {
  for (const close of opened.splice(0).reverse()) close();
});

interface Chat {
  /** The dashboard's address, "" for none. */
  publicUrl?: string;
  platform?: GatewayName;
  /** The chat rewrites a message. */
  edits?: boolean;
  /** The chat draws buttons under one. */
  draws?: boolean;
  account?: boolean;
  /** The connection an agent speaks on in a chat, as `Pipeline.voiceGatewayId` says it. */
  speaksOn?: (agentId: string, gatewayId: string) => string;
  options?: Parameters<typeof missionsHarness>[0];
}

/** The missions told through the daemon's wiring, to one chat app. */
async function daemon({ publicUrl = BASE, platform = "telegram", edits = true, draws = true, account = true, speaksOn = (_agentId, gatewayId) => gatewayId, options = {} }: Chat = {}) {
  const chat: FakeGateway = edits ? new FakeGateway(`${platform}:nova`, platform) : new (class extends FakeGateway { override async settleButtons(): Promise<boolean> { return false; } })(`${platform}:nova`, platform);
  chat.buttons = draws;
  const local = new LocalGateway();
  const dataDir = tempDir("mission-telling");
  const db = await openAndMigrate(join(dataDir, "t.db"));
  opened.push(() => (db.close(), removePath(dataDir)));
  const events = new ChatEventStore(db);
  const notifier = new Notifier({ gateways: new Map<string, Gateway>([[chat.id, chat], [local.id, local]]) });
  let at = 0;
  /** The missions' own database, which holds what a daemon started again knows of their messages. */
  const cards = (): DraftCardStore => new DraftCardStore(h.db);
  /** Who was woken to speak of a mission, where, whose work it tells of, and what with. */
  const woken: { agentId: string; gatewayId: string; chatId: string; by: string; text: string | undefined }[] = [];
  const wired = () => missionTelling({
    notifier,
    // A moment for each, as a mission's notices have: two in one millisecond have no order of their own.
    chatEvents: { record: (event) => events.record({ ...event, at: (at += 1) }) },
    cards: { of: (id) => cards().of(id), add: (id, card) => cards().add(id, card), drop: (id, card) => cards().drop(id, card), forget: (id) => cards().forget(id) },
    reportsTo: (mission) => ({ gatewayId: speaksOn(mission.agentId, mission.gatewayId), chatId: mission.chatId }),
    wake: (chat, by, made) => void woken.push({ ...chat, by, text: made()?.text }),
    // The daemon's own rule for a link: an address, and a person who holds an account (the dashboard's chat always does).
    linkFor: linksFor({ dashboard: () => ({ publicUrl }), hasAccount: (who) => account || who.gatewayId === LOCAL_GATEWAY_ID, chatTypeOf: () => "dm" }),
  });
  let telling = wired();
  /** The daemon starts again: what was said is in the chat, and nothing of it in memory. */
  const restart = () => void (telling = wired());
  const { forget, moved, answering, ...ports }: ReturnType<typeof wired> = {
    tell: (...said) => telling.tell(...said),
    tellDraft: (...said) => telling.tellDraft(...said),
    draftOver: (...said) => telling.draftOver(...said),
    drawsButtons: (mission) => telling.drawsButtons(mission),
    progress: (...said) => telling.progress(...said),
    pageOf: (mission) => telling.pageOf(mission),
    word: (...said) => telling.word(...said),
    forget: (missionId) => telling.forget(missionId),
    moved: (mission) => telling.moved(mission),
    answering: (presses) => telling.answering(presses),
  };
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, ...options, ports: { ...ports, changed: moved } });
  // As boot routes a press on a mission's button: 777 is an admin.
  const parts = { missions: h.missions, isAdmin: (who: { senderId: string }) => who.senderId === "777", pageOf: ports.pageOf };
  const presses = answering([new ActionPresses(parts), new OptionPresses(parts)]);
  chat.onPress((press) => presses.find((one) => one.owns(press.data))!.press(press));
  /** Somebody presses a button under a message of the chat, the newest with buttons unless `at` says which. */
  const press = async (label: string, { at = chat.sent.findLastIndex((one) => one.buttons), ...who }: Partial<ButtonPress> & { at?: number } = {}) => {
    const { data } = chat.sent[at]!.buttons!.find((button) => button.label === label)!;
    const answer = await chat.press({ chatId: "8142", chatType: "dm", messageId: `${chat.id}#${at + 1}`, data, senderId: "8142", senderName: "Sam", ...who });
    await h.settle();
    return answer;
  };
  /** What the dashboard's conversation of a chat holds, oldest first. */
  const kept = (gatewayId: string, chatId = "8142") => events.toldByMissions({ gatewayId, chatId, agentId: "nova", after: 0, before: 1_000, limit: 50 });
  /** A draft made before its messages were kept: they are in the chat, and nothing says whose they are. */
  const unknown = (missionId: string) => cards().forget(missionId);
  return { h, chat, kept, forget, ports, woken, press, restart, unknown };
}

describe("a mission's notice in a chat app", () => {
  test("is its card in words, its buttons, and Open page; the dashboard keeps the card, and its agent reads it with the id", async () => {
    const { h, chat, kept } = await daemon();
    const mission = await h.start("Put the product on the shop.", { title: TITLE });
    h.turn(mission, {}, () => void h.missions.ask(mission.id, { question: "Which picture first?", options: ["the front", "the box"] }));
    await h.settle();
    const open = [{ label: "Open page", url: `${BASE}/dashboard/missions/${mission.id}` }];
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
  test("it is the card with or without an address: the page is where the chat is, and a draft is started there", async () => {
    for (const publicUrl of [BASE, ""]) {
      const { h, kept, ports } = await daemon({ publicUrl });
      const mission = await h.start("Put the product on the shop.", { title: TITLE, gatewayId: LOCAL_GATEWAY_ID, chatId: "room-1", byAgent: "nova", proposed: true });
      await h.settle();
      const [event] = kept(LOCAL_GATEWAY_ID, "room-1");
      expect(event).toMatchObject({ text: `📝 The shop page (${mission.id.slice(0, 10)}): Draft, not started.\n\nPut the product on the shop.`, details: { card: { mark: "draft" } } });
      // Its brief and its start are on its page, and nothing under the card says otherwise.
      expect(h.briefsSent).toEqual([]);
      expect([ports.pageOf(mission), h.missions.draftAnswered(mission)]).toEqual([{}, "page"]);
      h.missions.stop(mission.id, "Mira");
      await h.settle();
      expect(kept(LOCAL_GATEWAY_ID, "room-1").map((one) => one.details!.card)).toEqual([
        { mark: "draft", title: TITLE, state: "Draft, not started", words: "Put the product on the shop." },
        { mark: "stopped", title: TITLE, state: "Dropped by Mira" },
      ]);
    }
  });
});

/** A draft its agent made, told in the chat it was made in; `extra` as a start takes it. */
const draft = ({ h, chat }: Pick<Awaited<ReturnType<typeof daemon>>, "h" | "chat">, extra: Record<string, unknown> = {}) => h.start("Put the product on the shop.", { title: TITLE, byAgent: "nova", proposed: true, gatewayId: chat.id, ...extra });
/** A message as it stands in the chat: its words, what can be pressed under it, and what is on the row under that. */
const shown = (chat: FakeGateway) => chat.sent.map((one) => ({ text: one.text, buttons: (one.buttons ?? []).map((button) => button.label), links: (one.links ?? []).map((link) => link.label) }));
const DRAFT = "📝 **The shop page**\nDraft, not started\n\nPut the product on the shop.";
const TO_PRESS = ["Start it", "Drop it"];
/** How each card the dashboard's conversation keeps says it stands. */
const states = (events: readonly { details?: Record<string, unknown> | null | undefined }[]) => events.map((event) => (event.details!.card as { state: string }).state);

for (const platform of ["telegram", "discord"] as const) {
  describe(`a draft's card on ${platform}`, () => {
    test("has Start it and Drop it under it, and the way to its page; pressed, it says Started and still opens the page", async () => {
      const it = await daemon({ platform });
      const mission = await draft(it);
      await it.h.settle();
      expect(shown(it.chat)).toEqual([{ text: DRAFT, buttons: TO_PRESS, links: ["Open page"] }]);
      expect(it.chat.sent[0]!.links![0]!.url).toBe(`${BASE}/dashboard/missions/${mission.id}`);
      expect(await it.press("Start it")).toMatchObject({ notice: `The shop page (${mission.id.slice(0, 10)}) started.` });
      expect(it.h.store.get(mission.id)!.status).toBe("running");
      expect(it.chat.settled).toHaveLength(1);
      expect(shown(it.chat)).toEqual([
        { text: "▶ **The shop page**\nStarted by Sam", buttons: [], links: ["Open page"] },
        { text: "▶ **The shop page**\nStarted", buttons: [], links: ["Open page"] },
      ]);
      // Its conversation on the dashboard keeps the draft and that it started, each once.
      expect(states(it.kept(it.chat.id))).toEqual(["Draft, not started", "Started"]);
    });

    test("dropped from it, it says so in place, and nothing else is sent", async () => {
      const it = await daemon({ platform });
      const mission = await draft(it);
      await it.h.settle();
      expect(await it.press("Drop it")).toMatchObject({ notice: `The shop page (${mission.id.slice(0, 10)}) dropped.` });
      expect(it.h.store.get(mission.id)!.status).toBe("stopped");
      expect(shown(it.chat)).toEqual([{ text: "✗ **The shop page**\nDropped by Sam", buttons: [], links: ["Open page"] }]);
      // Rewritten by the answer to the press, and not a second time beside it.
      expect(it.chat.settled).toHaveLength(1);
      expect(states(it.kept(it.chat.id))).toEqual(["Draft, not started", "Dropped by Sam"]);
    });

    test("changed, it is rewritten with its buttons, and is started from there", async () => {
      const it = await daemon({ platform });
      const mission = await draft(it);
      await it.h.missions.edit(mission.id, { goal: "Put both products on the shop." }, {});
      await it.h.settle();
      expect(shown(it.chat)).toEqual([{ text: "📝 **The shop page**\nDraft changed: goal. Not started\n\nPut both products on the shop.", buttons: TO_PRESS, links: ["Open page"] }]);
      await it.press("Start it");
      expect(it.h.store.get(mission.id)!.status).toBe("running");
      expect(shown(it.chat)[0]).toEqual({ text: "▶ **The shop page**\nStarted by Sam", buttons: [], links: ["Open page"] });
    });

    test("started or dropped on its page, it loses its buttons and says by whom", async () => {
      const started = await daemon({ platform });
      const one = await draft(started);
      started.h.missions.accept(one.id, "Mira");
      await started.h.settle();
      expect(shown(started.chat)[0]).toEqual({ text: "▶ **The shop page**\nStarted by Mira", buttons: [], links: ["Open page"] });

      const dropped = await daemon({ platform });
      const other = await draft(dropped);
      await dropped.h.settle();
      dropped.h.missions.stop(other.id, "Mira");
      await dropped.h.settle();
      expect(shown(dropped.chat)).toEqual([{ text: "✗ **The shop page**\nDropped by Mira", buttons: [], links: ["Open page"] }]);
      expect(states(dropped.kept(dropped.chat.id))).toEqual(["Draft, not started", "Dropped by Mira"]);
    });

    test("in a room, somebody else's press is refused and the card stays; its starter's and an admin's are taken", async () => {
      const room = { chatId: "-100team", chatType: "group" as const };
      for (const [senderId, taken] of [["555", false], ["8142", true], ["777", true]] as const) {
        const it = await daemon({ platform });
        const mission = await draft(it, { chatId: room.chatId });
        await it.h.settle();
        const before = shown(it.chat);
        const answer = await it.press("Drop it", { ...room, senderId, senderName: "Lena" });
        expect([senderId, it.h.store.get(mission.id)!.status]).toEqual([senderId, taken ? "stopped" : "waiting"]);
        if (taken) expect(shown(it.chat)[0]!.text).toBe("✗ **The shop page**\nDropped by Lena");
        else expect([answer, shown(it.chat)]).toEqual([{ notice: "Only the person who started this mission, or an admin, can answer it." }, before]);
      }
    });
  });
}

describe("a question or a wait that is answered somewhere else", () => {
  const PICK = { question: "Which picture first?", options: ["the front", "the box"] };
  const ASKED = "❓ **The shop page**\nAsks you\n\nWhich picture first?\n\nA) the front\nB) the box\n\nTap an answer, or reply to this in your own words.";
  const sam = { name: "Sam" };
  /** A mission that asks, and what its chat holds of the question. */
  async function asking(how: Chat = {}, meanwhile = false) {
    const it = await daemon(how);
    const mission = await it.h.start("Put the product on the shop.", { title: TITLE });
    it.h.turn(mission, {}, () => void it.h.missions.ask(mission.id, { ...PICK, meanwhile }));
    await it.h.settle();
    return { ...it, mission, answer: (text: string) => it.h.missions.answer(mission.id, text, sam) };
  }

  test("the question in the chat says the answer, its buttons gone and its page still a tap away", async () => {
    const it = await asking();
    expect(shown(it.chat)[1]).toEqual({ text: ASKED, buttons: ["A: the front", "B: the box"], links: ["Open page"] });
    it.answer("the box");
    await it.h.settle();
    expect(shown(it.chat)[1]).toEqual({ text: "❓ **The shop page**\nAnswered by Sam: the box\n\nWhich picture first?", buttons: [], links: ["Open page"] });
    // Rewritten, and nothing new is said.
    expect(it.chat.sent).toHaveLength(2);
  });

  test("so it does after a restart, and as a line where the page does not open from there", async () => {
    const it = await asking({ account: false });
    it.restart();
    it.answer("the box");
    await it.h.settle();
    expect(shown(it.chat)[1]).toEqual({ text: `❓ The shop page (${it.mission.id.slice(0, 10)}), answered by Sam: the box`, buttons: [], links: [] });
  });

  test("answered by a press, the message pressed is rewritten by the answer to the press alone, and another of the same question with it", async () => {
    const it = await asking();
    // Hours later it is asked again, in a message of its own.
    await it.ports.tell(it.h.store.get(it.mission.id)!, "Still waiting.", { buttons: it.chat.sent[1]!.buttons! });
    expect(await it.press("B: the box")).toMatchObject({ notice: "Answered B." });
    const over = { text: "❓ **The shop page**\nAnswered by Sam: the box\n\nWhich picture first?", buttons: [], links: ["Open page"] };
    await eventually(() => it.chat.settled.length === 2, 2_000, "both rewritten");
    expect(shown(it.chat).slice(1)).toEqual([over, over]);
    expect(it.chat.settled.map((one) => one.messageId).sort()).toEqual([`${it.chat.id}#2`, `${it.chat.id}#3`]);
  });

  test("a question it works on beside stays, until it is answered or the mission ends", async () => {
    const it = await asking({}, true);
    it.h.missions.tell(it.mission.id, "Use the big one.", sam);
    await it.h.settle();
    expect(shown(it.chat)[1]!.buttons).toEqual(["A: the front", "B: the box"]);
    it.h.missions.stop(it.mission.id, "Sam");
    await it.h.settle();
    expect(shown(it.chat)[1]).toEqual({ text: "▶ **The shop page**\nHas ended", buttons: [], links: ["Open page"] });
  });

  test("a wait that is over says so, and an open question beside it is asked still", async () => {
    const it = await asking({}, true);
    it.h.missions.wait(it.h.store.get(it.mission.id)!, "limit", "its time limit (8h of work)");
    await it.h.settle();
    const limit = it.chat.sent.length - 1;
    // Told something meanwhile, it waits as before.
    it.h.missions.tell(it.mission.id, "Use the big one.", sam);
    await it.h.settle();
    expect(shown(it.chat)[limit]!.buttons).toEqual(["Continue", "Accept as it is", "Stop"]);
    it.h.missions.continueMission(it.mission.id, sam);
    await it.h.settle();
    expect(shown(it.chat)[limit]).toEqual({ text: "▶ **The shop page**\nGoes on", buttons: [], links: ["Open page"] });
    expect(shown(it.chat)[1]!.buttons).toEqual(["A: the front", "B: the box"]);
  });

  test("answered while the question is still on its way to the chat, it says so once it is there", async () => {
    let there = () => {};
    const it = await daemon();
    const mission = await it.h.start("Put the product on the shop.", { title: TITLE });
    await it.h.settle();
    const send = it.chat.send.bind(it.chat);
    it.chat.send = async (message) => (await new Promise<void>((resolve) => (there = resolve)), send(message));
    it.h.turn(mission, {}, () => void it.h.missions.ask(mission.id, PICK));
    it.h.missions.answer(mission.id, "the front", sam);
    await eventually(() => (there(), it.chat.settled.length > 0), 4_000, "the question settled");
    expect(shown(it.chat)[1]).toMatchObject({ text: "❓ **The shop page**\nAnswered by Sam: the front\n\nWhich picture first?", buttons: [] });
  });
});

/** The one an agent talks to in the chat its draft is in, passed on in the turn their own message started. */
async function reply(it: Awaited<ReturnType<typeof daemon>>, args: Record<string, unknown>) {
  const tools = createMissionTools(it.h.missions, { speaker: () => ({ name: "Sam", admin: false }), mayNot: () => null });
  const answer = await tools.chat.execute(args, { agentId: "nova", gatewayId: it.chat.id, chatId: "8142", chatType: "dm", senderId: "8142" } as ToolContext);
  await it.h.settle();
  return answer;
}

describe("where the chat draws no buttons", () => {
  const plain = () => daemon({ platform: "whatsapp", draws: false, edits: false });
  const BY_REPLY = "\n\nReply here to start it or drop it.";

  test("the card says a reply starts it or drops it, and so does the line at a change", async () => {
    const it = await plain();
    const mission = await draft(it);
    await it.h.missions.edit(mission.id, { checks: ["true"] }, {});
    await it.h.settle();
    expect(it.h.missions.draftAnswered(mission)).toBe("reply");
    expect(shown(it.chat)).toEqual([
      { text: `${DRAFT}${BY_REPLY}`, buttons: [], links: ["Open page"] },
      { text: `📝 **The shop page**\nDraft changed: checks \\(1\\). Not started${BY_REPLY}`, buttons: [], links: ["Open page"] },
    ]);
  });

  test("a plain reply starts it, and the chat hears that it did", async () => {
    const it = await plain();
    const mission = await draft(it);
    const answer = await reply(it, { action: "run", id: mission.id, text: "ok gas" });
    expect(answer.isError).toBe(false);
    expect(it.h.store.get(mission.id)!.status).toBe("running");
    expect(shown(it.chat).map((one) => one.text)).toEqual([`${DRAFT}${BY_REPLY}`, "▶ **The shop page**\nStarted"]);
  });

  test("a plain reply drops it, and the chat hears that it did, once", async () => {
    const it = await plain();
    const mission = await draft(it);
    await it.h.settle();
    const answer = await reply(it, { action: "stop", id: mission.id });
    expect(answer.content).toBe(`Draft ${mission.id.slice(0, 10)} dropped, its brief with it. Its notice says so.`);
    expect(it.h.store.get(mission.id)!.status).toBe("stopped");
    expect(shown(it.chat).map((one) => one.text)).toEqual([`${DRAFT}${BY_REPLY}`, "✗ **The shop page**\nDropped by Nova"]);
  });
});

describe("a draft's one notice", () => {
  test("a reply in a chat with buttons settles the card as a press does", async () => {
    const started = await daemon();
    const one = await draft(started);
    await reply(started, { action: "run", id: one.id, text: "ok gas" });
    expect(shown(started.chat)[0]).toEqual({ text: "▶ **The shop page**\nStarted by Sam", buttons: [], links: ["Open page"] });
    const dropped = await daemon();
    const other = await draft(dropped);
    await dropped.h.settle();
    await reply(dropped, { action: "stop", id: other.id });
    expect(shown(dropped.chat)).toEqual([{ text: "✗ **The shop page**\nDropped by Nova", buttons: [], links: ["Open page"] }]);
  });

  test("a start that is refused leaves its buttons", async () => {
    const it = await daemon();
    const mission = await draft(it);
    await it.h.settle();
    it.h.missionOff.add("nova");
    const answer = await it.press("Start it");
    expect(answer.settled).toBeUndefined();
    expect(answer.notice).toContain("Nova");
    expect(it.h.store.get(mission.id)!.startedAt).toBeNull();
    expect(shown(it.chat)).toEqual([{ text: DRAFT, buttons: TO_PRESS, links: ["Open page"] }]);
  });

  test("dropped while its folder is being made, its chat is told that and never asked to start it", async () => {
    let written = () => {};
    const it = await daemon({ options: { briefWritten: () => new Promise((resolve) => (written = resolve)) } });
    const starting = draft(it, { brief: "Read the catalogue first." });
    await it.h.settle();
    const [mission] = it.h.store.open();
    it.h.missions.stop(mission!.id, "Mira");
    written();
    await starting;
    await it.h.settle();
    expect(shown(it.chat)).toEqual([{ text: "✗ **The shop page**\nDropped by Mira", buttons: [], links: ["Open page"] }]);
  });

  test("a restart in between changes nothing: a change is on the card that is there, and the card still starts it", async () => {
    const it = await daemon();
    const mission = await draft(it);
    await it.h.settle();
    it.restart();
    await it.h.missions.edit(mission.id, { goal: "Put both products on the shop." }, {});
    await it.h.settle();
    expect(shown(it.chat)).toEqual([{ text: "📝 **The shop page**\nDraft changed: goal. Not started\n\nPut both products on the shop.", buttons: TO_PRESS, links: ["Open page"] }]);
    it.restart();
    await it.press("Start it");
    expect(it.h.store.get(mission.id)!.status).toBe("running");
    expect(shown(it.chat)[0]).toEqual({ text: "▶ **The shop page**\nStarted by Sam", buttons: [], links: ["Open page"] });
  });

  test("started or dropped elsewhere after a restart, its card says so and its buttons go", async () => {
    const started = await daemon();
    const one = await draft(started);
    await started.h.settle();
    started.restart();
    started.h.missions.accept(one.id, "Mira");
    await started.h.settle();
    expect(shown(started.chat)[0]).toEqual({ text: "▶ **The shop page**\nStarted by Mira", buttons: [], links: ["Open page"] });
    const dropped = await daemon();
    const other = await draft(dropped);
    await dropped.h.settle();
    dropped.restart();
    dropped.h.missions.stop(other.id, "Mira");
    await dropped.h.settle();
    expect(shown(dropped.chat)).toEqual([{ text: "✗ **The shop page**\nDropped by Mira", buttons: [], links: ["Open page"] }]);
  });

  test("a card nothing was kept of still starts it, and a change since is on a line of its own with the buttons", async () => {
    const it = await daemon();
    const mission = await draft(it);
    await it.h.settle();
    it.unknown(mission.id);
    await it.h.missions.edit(mission.id, { goal: "Put both products on the shop." }, {});
    await it.h.settle();
    const line = { text: "📝 **The shop page**\nDraft changed: goal. Not started\n\nPut both products on the shop.", buttons: TO_PRESS, links: ["Open page"] };
    expect(shown(it.chat)).toEqual([{ text: DRAFT, buttons: TO_PRESS, links: ["Open page"] }, line]);
    // That line is what is rewritten from then on.
    await it.h.missions.edit(mission.id, { goal: "Put every product on the shop." }, {});
    await it.h.settle();
    expect(shown(it.chat)).toEqual([{ text: DRAFT, buttons: TO_PRESS, links: ["Open page"] }, { ...line, text: line.text.replace("both products", "every product") }]);
    await it.press("Start it", { at: 0 });
    const started = { text: "▶ **The shop page**\nStarted by Sam", buttons: [], links: ["Open page"] };
    expect(shown(it.chat).slice(0, 2)).toEqual([started, started]);
  });

  test("a card nothing was kept of still drops it, and that is said on it alone", async () => {
    const it = await daemon();
    const mission = await draft(it);
    await it.h.settle();
    it.unknown(mission.id);
    await it.press("Drop it");
    expect(it.h.store.get(mission.id)!.status).toBe("stopped");
    expect(shown(it.chat)).toEqual([{ text: "✗ **The shop page**\nDropped by Sam", buttons: [], links: ["Open page"] }]);
  });

  test("a card nothing was kept of says it has moved on, once it is pressed", async () => {
    const it = await daemon();
    const mission = await draft(it);
    await it.h.settle();
    it.unknown(mission.id);
    it.h.missions.accept(mission.id, "Mira");
    await it.h.settle();
    expect(shown(it.chat)[0]!.buttons).toEqual(TO_PRESS);
    await it.press("Drop it", { at: 0 });
    expect(it.h.store.get(mission.id)!.status).toBe("running");
    expect(shown(it.chat)[0]).toEqual({ text: "▶ **The shop page**\nMoved on before this was answered \\(running\\)", buttons: [], links: ["Open page"] });
  });

  test("is rewritten where it stands when the draft changes, still opening its page; each change is kept as its own line", async () => {
    const { h, chat, kept } = await daemon();
    const mission = await draft({ h, chat });
    await h.missions.edit(mission.id, { goal: "Put both products on the shop." }, {});
    await h.settle();
    expect(chat.sent).toHaveLength(1);
    expect(chat.sent[0]).toMatchObject({ text: "📝 **The shop page**\nDraft changed: goal. Not started\n\nPut both products on the shop.", links: [{ label: "Open page" }] });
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

  test("where the chat rewrites nothing, the change is a line of its own", async () => {
    const plain = await daemon({ edits: false });
    const one = await draft(plain);
    await plain.h.missions.edit(one.id, { checks: ["true"] }, {});
    // What it is about, told anew: the card above still says the old one, so the line says it.
    await plain.h.missions.edit(one.id, { goal: "Put both products on the shop." }, {});
    await plain.h.settle();
    expect(plain.chat.sent.map((sent) => sent.text)).toEqual([
      "📝 **The shop page**\nDraft, not started\n\nPut the product on the shop.",
      "📝 **The shop page**\nDraft changed: checks \\(1\\). Not started",
      "📝 **The shop page**\nDraft changed: goal. Not started\n\nPut both products on the shop.",
    ]);
    // Each says how the draft stands now, so it is started from any of them.
    expect(shown(plain.chat).map((sent) => sent.buttons)).toEqual([TO_PRESS, TO_PRESS, TO_PRESS]);
  });

  test("in words, its buttons go with it and stay under it when it is rewritten", async () => {
    const { h, chat, press } = await daemon({ publicUrl: "" });
    const mission = await draft({ h, chat });
    const labels = () => chat.sent[0]!.buttons!.map((button) => button.label);
    expect([labels(), chat.sent[0]!.text.endsWith("\nOr tap a button below.")]).toEqual([["Start it", "Drop it"], true]);
    await h.missions.edit(mission.id, { goal: "Put both products on the shop." }, {});
    await h.settle();
    expect(chat.sent.filter((one) => one.buttons)).toHaveLength(1);
    expect([labels(), chat.sent[0]!.text.startsWith("✎ Draft"), chat.sent[0]!.text.endsWith("\nOr tap a button below.")]).toEqual([["Start it", "Drop it"], true, true]);
    // Pressed, the notice is one line of what was done, as it was.
    await press("Drop it");
    expect(shown(chat)).toEqual([{ text: `The shop page (${mission.id.slice(0, 10)}): dropped by Sam.`, buttons: [], links: [] }]);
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
