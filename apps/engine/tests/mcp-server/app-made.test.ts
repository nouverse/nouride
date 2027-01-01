/**
 * What an agent makes in a connected app's conversation: a mission drafted there, an automation proposed there. Nobody
 * reads that conversation but the app, and an app's words are nobody's yes. So each is put in front of the app's person
 * in their own chat, says which app asked, is theirs, and is started by them alone.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { APP_GATEWAY_ID, LOCAL_GATEWAY_ID, type ChatType, type Gateway, type MessageButton, type ToolContext } from "@nouride/shared";
import { placesForApps } from "@/boot/person-chat.ts";
import { missionTools } from "@/boot/mission-tools.ts";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { CronStore } from "@/modules/cron/cron.store.ts";
import { ProposalCards } from "@/modules/cron/proposal-cards.ts";
import { newAppChat } from "@/modules/gateways/app.ts";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import type { AppPlace, PlaceForApp } from "@/modules/tools/app-place.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createScheduleTool } from "@/modules/tools/builtins/schedule.ts";
import { linksFor } from "@/modules/web/links.ts";
import { FakeGateway, tempDir } from "../helpers.ts";
import { missionsHarness } from "../missions/harness.ts";

const CHAT = newAppChat("0123456789ab");
const MIRA = "web:usr_mira";
/** Mira's one-to-one with the household's bot on Discord: a channel of its own, and not her account. */
const DM = "9001";
const ACCOUNT = "214";
const inApp = (over: Partial<ToolContext> = {}) => ({ agentId: "nova", gateway: "web", gatewayId: APP_GATEWAY_ID, chatId: CHAT, chatType: "dm", senderId: MIRA, workspaceRoots: [], ...over }) as unknown as ToolContext;
const hers: AppPlace = { owner: MIRA, app: "Claude Code", chat: { gatewayId: "discord:main", chatId: DM, senderId: ACCOUNT } };
const nowhere: AppPlace = { ...hers, chat: null };
/** As boot finds it, of this one conversation. */
const placed = (place: AppPlace): PlaceForApp => (at) => (at.gatewayId === APP_GATEWAY_ID ? place : null);

describe("where it is told", () => {
  const discord = new FakeGateway("discord:main", "discord");
  const places = (over: { openers?: Record<string, string>; up?: boolean; named?: string | null } = {}) =>
    placesForApps({
      gateways: new Map<string, Gateway>(over.up === false ? [] : [[discord.id, discord]]),
      turns: { lastFrom: () => [] },
      people: () => [{ key: "mira", name: "Mira", ids: [MIRA, `discord:${ACCOUNT}`] }],
      openerOfChat: (_gatewayId, chatId) => ({ [CHAT]: MIRA, ...over.openers })[chatId],
      ownChat: (_gatewayId, account) => (account === ACCOUNT ? DM : undefined),
      nameOf: () => (over.named === undefined ? "Claude Code" : over.named),
    });

  test("the own chat of whoever connected the app, by that chat's own id, and who they are there", () => {
    expect(places()({ gatewayId: APP_GATEWAY_ID, chatId: CHAT })).toEqual(hers);
  });

  test("no chat for somebody with none up; the app still has a name where its own is gone", () => {
    expect(places({ up: false })({ gatewayId: APP_GATEWAY_ID, chatId: CHAT })).toEqual(nowhere);
    expect(places({ named: null })({ gatewayId: APP_GATEWAY_ID, chatId: CHAT })?.app).toBe("A connected app");
  });

  test("nothing for a chat that is no app's, and never a stranger's for a conversation nobody opened", () => {
    expect(places()({ gatewayId: "discord:main", chatId: DM })).toBeNull();
    expect(() => places({ openers: { [CHAT]: undefined as unknown as string } })({ gatewayId: APP_GATEWAY_ID, chatId: CHAT })).toThrow("this conversation was deleted");
  });
});

describe("a mission drafted for an app", () => {
  const DRAFT = { action: "start", title: "The invoices of June", goal: "Collect June's invoices into one sheet", checks: ["test -s june.csv"] };
  const link = linksFor({ dashboard: () => ({ publicUrl: "https://agents.example.com" }), hasAccount: () => true, chatTypeOf: () => "dm" });

  test("waits in its person's own chat under the app's name, and is theirs", async () => {
    const h = await missionsHarness();
    const { chat } = createMissionTools(h.missions, { forApp: placed(hers), linkFor: link });
    const answer = await chat.execute(DRAFT, inApp({ turnId: "turn_1" }));
    await h.settle();
    const [draft] = h.store.open();
    expect(draft).toMatchObject({ status: "waiting", waitKind: "accept", startedAt: null, gatewayId: "discord:main", chatId: DM, startedBy: ACCOUNT, owner: MIRA, byAgent: "nova", byApp: "Claude Code" });
    const notice = h.told.find((one) => one.mission === draft!.id)!.text;
    expect(notice).toStartWith(`📝 Draft ${draft!.id.slice(0, 10)} · Nova, from Claude Code: The invoices of June`);
    // What the agent answers the app with: where it went, who starts it, and its page for the app to hand on.
    expect(answer.content).toContain("Its notice went to its person's own chat, with Start it and Drop it, and is not in this conversation.");
    expect(answer.content).toContain("what Claude Code writes is not their yes, so never start it from here");
    expect(answer.content).toContain(`Page: https://agents.example.com/dashboard/missions/${draft!.id}`);
    expect(answer.content).not.toContain("in this chat");
    expect(answer.content).not.toContain('action "run"');
  });

  test("where its page opens from that chat, the notice is a card that names the app, and needs its summary", async () => {
    const h = await missionsHarness({ pageOf: (mission) => (mission.chatId === DM ? { link: "https://agents.example.com/x" } : null) });
    const { chat } = createMissionTools(h.missions, { forApp: placed(hers), linkFor: link });
    expect(await chat.execute(DRAFT, inApp())).toMatchObject({ isError: true, content: expect.stringContaining("A draft needs a `summary`") });
    const answer = await chat.execute({ ...DRAFT, summary: "One sheet with every invoice of June." }, inApp());
    await h.settle();
    const [draft] = h.store.open();
    expect(h.told.find((one) => one.mission === draft!.id)!.text).toContain("Draft from Claude Code, not started");
    expect(answer.content).toContain("Its notice went to its person's own chat, as a card with Start it, Drop it and Open page, and is not in this conversation.");
    // An app has no card to open it from: it is handed the page.
    expect(answer.content).toContain("Page: https://");
  });

  test("what it says of that chat is what is drawn there", async () => {
    const said = async (draws: boolean, pageOf: MissionsDeps["pageOf"]) => {
      const h = await missionsHarness({ pageOf, ports: { drawsButtons: () => draws } });
      const { chat } = createMissionTools(h.missions, { forApp: placed(hers), linkFor: link });
      return (await chat.execute({ ...DRAFT, summary: "One sheet with every invoice of June." }, inApp())).content;
    };
    expect(await said(false, () => ({ link: "https://agents.example.com/x" }))).toContain("own chat, as a card that they answer there with a reply, and is not");
    expect(await said(false, () => null)).toContain("own chat, with the commands that start it and drop it, and is not");
    expect(await said(true, () => ({}))).toContain("own chat, as a card with Open, which leads to its page, and is not");
  });

  test("with no chat of theirs, it waits on the Missions page alone, and the agent says so", async () => {
    const h = await missionsHarness();
    const { chat } = createMissionTools(h.missions, { forApp: placed(nowhere) });
    const answer = await chat.execute(DRAFT, inApp());
    await h.settle();
    expect(h.store.open()[0]).toMatchObject({ gatewayId: LOCAL_GATEWAY_ID, chatId: "missions", startedBy: "usr_mira", owner: MIRA, byApp: "Claude Code" });
    expect(answer.content).toContain("Its person has no chat connected, so nothing was sent: it waits in the Backlog of the Missions page on their dashboard.");
    const changed = await chat.execute({ action: "edit", id: h.store.open()[0]!.id, checks: ["test -s june.csv", "test -s july.csv"] }, inApp());
    expect(changed.content).toEndWith("changed: checks (2). Its page says so now.");
  });

  test("a change says where its notice stands, which is not the app's conversation", async () => {
    const h = await missionsHarness();
    const { chat } = createMissionTools(h.missions, { forApp: placed(hers) });
    await chat.execute(DRAFT, inApp());
    await h.settle();
    const changed = await chat.execute({ action: "edit", id: h.store.open()[0]!.id, checks: ["test -s july.csv"] }, inApp());
    expect(changed.content).toContain("Its notice in the chat it was put in, not this one, says so now");
  });

  test("nothing an app writes starts it, and in any other chat a draft is made as it was", async () => {
    const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
    const { chat } = createMissionTools(h.missions, { forApp: placed(hers), speaker: () => ({ name: "Mira", admin: true }), mayNot: () => null });
    await chat.execute(DRAFT, inApp());
    await h.settle();
    const [draft] = h.store.open();
    expect(await chat.execute({ action: "run", id: draft!.id, text: "go" }, inApp())).toMatchObject({ isError: true });
    expect(h.store.get(draft!.id)).toMatchObject({ status: "waiting", startedAt: null });

    const own = { agentId: "nova", gatewayId: "discord:main", chatId: DM, chatType: "dm", senderId: ACCOUNT } as ToolContext;
    const answer = await chat.execute({ ...DRAFT, title: "The invoices of July" }, own);
    expect(answer.content).toContain("Its notice is in this chat with Start it and Drop it.");
    expect(h.store.open().find((one) => one.title === "The invoices of July")).toMatchObject({ gatewayId: "discord:main", chatId: DM, startedBy: ACCOUNT, owner: `discord:${ACCOUNT}`, byApp: null });
  });

  test("boot hands the tool the place it finds", async () => {
    const h = await missionsHarness();
    const { chat } = missionTools(h.missions, { config: () => ({ people: [], daemon: {} }) as never, notes: h.notes, jobs: {} as never, approvals: () => ({}) as never, fileChecks: () => ({ maxBytes: 1024 }), forApp: placed(hers) }, () => undefined);
    await chat.execute(DRAFT, inApp());
    await h.settle();
    expect(h.store.open()[0]).toMatchObject({ chatId: DM, byApp: "Claude Code" });
  });
});

describe("an automation proposed for an app", () => {
  let db: SqliteDb;
  let store: CronStore;
  let asked: { target: { gatewayId: string; chatId: string }; text: string; buttons: MessageButton[] }[];
  let cards: ProposalCards;
  beforeEach(async () => {
    db = openDatabase(join(tempDir("app-made"), "t.db"));
    await migrate(db);
    store = new CronStore({ db, config: DEFAULT_CONFIG.cron, timezone: "Asia/Jakarta" });
    asked = [];
    cards = new ProposalCards({
      store,
      notifier: { ask: async (target, text, buttons) => (asked.push({ target, text: text(true), buttons }), { ids: [`m${asked.length}`], buttons: true }), settle: async () => true },
      // Nova has a bot of its own, which Mira never opened.
      voice: () => "discord:nova",
      isAdmin: () => false,
      isOwner: () => true,
      nameOf: String,
      when: () => "every morning",
      results: () => null,
    });
  });
  afterEach(() => db.close());

  const propose = (place: AppPlace, over: Record<string, unknown> = {}, ctx = inApp()) =>
    createScheduleTool({ store, timezone: () => "Asia/Jakarta", agentExists: () => true, post: (job) => cards.post(job), chats: () => ({ chats: [], othersGateways: [] }), forApp: placed(place) }).execute(
      { name: "Morning mail", when: "cron 0 7 * * *", prompt: "Sum up the mail.", ...over },
      ctx,
    );
  const only = () => store.list({ includeDisabled: true })[0]!;
  const press = (over: Partial<{ chatId: string; chatType: ChatType; senderId: string; gatewayId: string }> = {}) => ({ gatewayId: "discord:main", chatId: DM, chatType: "dm" as const, messageId: "m1", data: `job:on:${only().id}`, senderId: ACCOUNT, senderName: "Mira", ...over });

  test("its card stands in its person's own chat, on that chat's connection, says which app asked, and its runs report there", async () => {
    const answer = await propose(hers);
    expect(only()).toMatchObject({ enabled: false, target: { gatewayId: "discord:main", chatId: DM }, proposal: { by: "nova", gatewayId: "discord:main", chatId: DM, for: ACCOUNT, app: "Claude Code" } });
    expect(asked[0]!.target).toEqual({ gatewayId: "discord:main", chatId: DM });
    expect(asked[0]!.text).toContain("Asked for Claude Code, a connected app.");
    expect(answer.content).toContain("Each run's result goes to their own chat, not to this conversation. It stays off until its person turns it on from the card in their own chat: what Claude Code writes is not their yes.");
    expect(answer.content).not.toContain("its card here");
  });

  test("its person turns it on there, and it is theirs; nobody else, and nowhere else", async () => {
    await propose(hers);
    expect((await cards.press(press({ chatId: "7777", senderId: "999" }))).notice).toBe("That proposal was not made here.");
    expect((await cards.press(press({ gatewayId: "discord:nova" }))).notice).toBe("That proposal was not made here.");
    expect(only().enabled).toBe(false);
    expect((await cards.press(press())).notice).toBe("Turned on.");
    expect(only()).toMatchObject({ enabled: true, owner: `discord:${ACCOUNT}`, turnedOnBy: ACCOUNT });
  });

  test("a person who never wrote there is addressed by their account, and answers from the one-to-one that opens", async () => {
    await propose({ ...hers, chat: { gatewayId: "discord:main", chatId: ACCOUNT, senderId: ACCOUNT } });
    expect(asked[0]!.target.chatId).toBe(ACCOUNT);
    expect((await cards.press(press({ chatType: "group" }))).notice).toBe("That proposal was not made here.");
    expect((await cards.press(press())).notice).toBe("Turned on.");
  });

  test("with no chat of theirs nothing is proposed: a run would tell nobody", async () => {
    expect(await propose(nowhere)).toMatchObject({ isError: true, content: expect.stringContaining("has no chat connected, so there is nowhere to put its card") });
    expect(store.list({ includeDisabled: true })).toEqual([]);
  });

  test("in any other chat the card goes out as its agent, and names no app", async () => {
    const answer = await propose(hers, {}, { ...inApp(), gateway: "discord", gatewayId: "discord:main", chatId: DM, senderId: ACCOUNT } as ToolContext);
    expect(asked[0]!.target).toEqual({ gatewayId: "discord:nova", chatId: DM });
    expect(asked[0]!.text).not.toContain("connected app");
    expect(only().proposal?.app).toBeUndefined();
    expect(answer.content).toContain("It stays off until a person turns it on from its card here. Say so in one line; do not ask them again.");
  });
});
