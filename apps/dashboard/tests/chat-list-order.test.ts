/**
 * The chat list's order and the Groups tab's, as `lib/chat-list.ts` decides them: the orchestrator always first, then
 * the agents this account pinned in its order, each kept there whatever it last did; then the other agents, rooms and
 * pinned groups mixed by when they last moved, then the agents nobody has talked to here yet, A to Z; Groups newest
 * first, narrowed by an app's chip that counts it, with a group quiet for two weeks folded away; and a group read here
 * as one conversation across the agents in it.
 */

import { describe, expect, test } from "bun:test";
import type { AgentSummary, ChatListGroup, ChatListPayload, ChatListRoom, ChatTurn, LiveTurn, RoomMessage } from "@nouride/wire";
import { chatsView, DASHBOARD, groupsView, QUIET_AFTER_MS, type GroupsRow } from "@/modules/chat/lib/chat-list";
import { chatOpen, onChats } from "@/commons/lib/chat-place";
import { groupStream } from "@/commons/lib/group-stream";

const NOW = 1_800_000_000_000;
const agent = (id: string, displayName = id[0]!.toUpperCase() + id.slice(1)): AgentSummary => ({ id, displayName, enabled: true, state: "running", provider: "p", model: "m", tools: [], approvals: "careful" }) as AgentSummary;
const AGENTS = ["nouva", "nestor", "nix", "nero", "kuro", "nox"].map((id) => agent(id));
const said = (text: string) => ({ from: "agent" as const, text });

const LIST: ChatListPayload = {
  gone: [],
  agents: [
    // The orchestrator's conversation is the oldest of all, and it still comes first.
    { agentId: "nouva", sessionId: "s-nouva", at: NOW - 5_000_000, last: said("morning summary"), working: false, helpers: 0 },
    { agentId: "nestor", sessionId: "s-nestor", at: NOW - 1_000, last: said("reading"), working: true, helpers: 3 },
    { agentId: "nix", sessionId: "s-nix", at: NOW - 300_000, last: said("PR is green"), working: false, helpers: 0 },
    { agentId: "nero", sessionId: "s-nero", at: NOW - 900_000, last: said("draft ready"), working: false, helpers: 0 },
    { agentId: "kuro", working: false, helpers: 0 },
    { agentId: "nox", working: false, helpers: 0 },
  ],
  rooms: [{ chatId: "room-1", title: "Harness research", members: ["nouva", "nix"], at: NOW - 100_000, working: false }],
  groups: [
    { platform: "telegram", chatId: "-100", name: "Office", agents: ["nouva"], sessions: [], at: NOW - 200_000, working: false, people: 2 },
    { platform: "discord", chatId: "881", name: "#general", agents: ["nero"], sessions: [], at: NOW - 50_000, working: false, people: 1 },
  ],
};

const view = (over: Partial<Parameters<typeof chatsView>[0]> = {}) =>
  chatsView({ agents: AGENTS, orchestrator: "nouva", pins: [], list: LIST, pinnedGroups: [], query: "", nameOf: (id) => id, ...over });
const keys = (rows: { key: string }[]) => rows.map((row) => row.key);

describe("Chats", () => {
  test("the orchestrator first, whatever it last did; then the newest; then nobody talked to yet", () => {
    const chats = view();
    expect(keys(chats.pinned)).toEqual(["agent:nouva"]);
    expect(keys(chats.recent)).toEqual(["agent:nestor", "room:room-1", "agent:nix", "agent:nero"]);
    expect(keys(chats.untouched)).toEqual(["agent:kuro", "agent:nox"]);
  });

  test("the pinned come after the orchestrator in the order the Agents page has them, each in its place whatever it last did; the rest newest first", () => {
    // Nero's last word is the oldest of the three that have one, and nobody has talked to Kuro here.
    const chats = view({ pins: ["nero", "kuro"], pinnedGroups: ["discord:881"] });
    expect(keys(chats.pinned)).toEqual(["agent:nouva", "agent:nero", "agent:kuro"]);
    expect(keys(chats.recent)).toEqual(["agent:nestor", "group:discord:881", "room:room-1", "agent:nix"]);
    // One never talked to is among the pinned, and not under Not talked to yet.
    expect(keys(chats.untouched)).toEqual(["agent:nox"]);
    // Its row is what it would be anywhere: its last line, and what it is doing now.
    expect(chats.pinned.map((row) => [row.entry?.last?.text, row.at])).toEqual([["morning summary", NOW - 5_000_000], ["draft ready", NOW - 900_000], [undefined, 0]]);
    // Moved since, it keeps its place among them.
    const moved = { ...LIST, agents: LIST.agents.map((entry) => (entry.agentId === "nero" ? { ...entry, at: NOW } : entry)) };
    expect(keys(view({ pins: ["kuro", "nero"], list: moved }).pinned)).toEqual(["agent:nouva", "agent:kuro", "agent:nero"]);
  });

  test("a pin of an agent that is gone, or of the orchestrator, is nobody's row; and an install with no orchestrator starts with the pinned", () => {
    expect(keys(view({ pins: ["gone", "nouva", "nix"] }).pinned)).toEqual(["agent:nouva", "agent:nix"]);
    expect(keys(view({ orchestrator: null, pins: ["nix"] }).pinned)).toEqual(["agent:nix"]);
  });

  test("nobody talked to yet is A to Z by the name a person reads", () => {
    const box = [agent("nouva"), agent("zed"), agent("nix"), agent("b2", "Kuro"), agent("abe")];
    const chats = view({ agents: box, list: { ...LIST, agents: LIST.agents.filter((entry) => entry.agentId === "nouva" || entry.agentId === "nix") } });
    expect(keys(chats.untouched)).toEqual(["agent:abe", "agent:b2", "agent:zed"]);
  });

  test("an agent and a room are one order: a room that moved after an agent comes before it", () => {
    const moved = { ...LIST, rooms: [{ ...LIST.rooms[0]!, at: NOW }] };
    expect(keys(view({ list: moved }).recent)[0]).toBe("room:room-1");
  });

  test("a group pinned to Chats joins it by when it moved; one not pinned stays in Groups", () => {
    const chats = view({ pinnedGroups: ["discord:881"] });
    expect(keys(chats.recent)).toEqual(["agent:nestor", "group:discord:881", "room:room-1", "agent:nix", "agent:nero"]);
    expect(keys(chats.recent)).not.toContain("group:telegram:-100");
  });

  test("an orchestrator nobody has talked to is still first, and not under Not talked to yet", () => {
    const chats = view({ list: { ...LIST, agents: LIST.agents.filter((entry) => entry.agentId !== "nouva") } });
    expect(keys(chats.pinned)).toEqual(["agent:nouva"]);
    expect(keys(chats.untouched)).not.toContain("agent:nouva");
  });

  test("a deleted agent's kept chat is a row of its own at the end, found by its id or its last line; one made again under the id is an agent's row", () => {
    const gone = [{ agentId: "rex", sessionId: "s-rex", at: NOW - 10, last: said("the durian is in the blue box") }, { agentId: "milo", sessionId: "s-milo", at: NOW - 20 }];
    const chats = view({ list: { ...LIST, gone } });
    expect(keys(chats.gone)).toEqual(["gone:rex", "gone:milo"]);
    // Not among the conversations that can be carried on, however new.
    expect(keys(chats.recent)).not.toContain("gone:rex");
    expect(keys(view({ list: { ...LIST, gone }, query: "durian" }).gone)).toEqual(["gone:rex"]);
    expect(keys(view({ list: { ...LIST, gone }, query: "mil" }).gone)).toEqual(["gone:milo"]);
    expect(keys(view({ list: { ...LIST, gone }, agents: [...AGENTS, agent("rex")] }).gone)).toEqual(["gone:milo"]);
    expect(view().gone).toEqual([]);
  });

  test("a search finds names and last lines, in every part of the list, and keeps the order", () => {
    expect(keys(view({ query: "green" }).recent)).toEqual(["agent:nix"]);
    const kuro = view({ query: "kur" });
    expect(kuro.pinned).toEqual([]);
    expect(keys(kuro.untouched)).toEqual(["agent:kuro"]);
    expect(keys(view({ query: "harness" }).recent)).toEqual(["room:room-1"]);
    // Nox and Nix are pinned in that order, and Nestor moved last of all: found, each is where it was.
    const found = view({ query: "n", pins: ["nox", "nix"] });
    expect([keys(found.pinned), keys(found.recent), keys(found.untouched)]).toEqual([["agent:nouva", "agent:nox", "agent:nix"], ["agent:nestor", "room:room-1", "agent:nero"], []]);
    // The orchestrator left out by the words, the pinned they find lead.
    expect(keys(view({ query: "ni", pins: ["nox", "nix"] }).pinned)).toEqual(["agent:nouva", "agent:nix"]);
  });

  test("before the list has come, every agent is listed, the orchestrator first and the rest not talked to", () => {
    const chats = view({ list: undefined, pins: ["nix"] });
    expect(keys(chats.pinned)).toEqual(["agent:nouva", "agent:nix"]);
    expect(chats.recent).toEqual([]);
    expect(chats.untouched).toHaveLength(4);
  });
});

describe("Groups", () => {
  const group = (chatId: string, platform: string, at: number, name = chatId): ChatListGroup => ({ platform, chatId, name, agents: ["nouva"], sessions: [], at, working: false, people: 1 });
  const GROUPS = [
    group("a", "telegram", NOW - 60_000),
    group("b", "discord", NOW - 1_000),
    group("c", "telegram", NOW - QUIET_AFTER_MS - 1),
    group("d", "discord", NOW - 3 * QUIET_AFTER_MS, "#bookmarks"),
    group("e", "telegram", NOW - 120_000),
  ];
  const ROOMS: ChatListRoom[] = [
    { chatId: "r1", title: "Harness research", members: ["nouva", "nix"], at: NOW - 30_000, working: false },
    { chatId: "r2", title: "Old plans", members: ["nero"], at: NOW - 2 * QUIET_AFTER_MS, working: false },
  ];
  const groups = (over: Partial<Parameters<typeof groupsView>[2]> = {}, rooms: ChatListRoom[] = []) =>
    groupsView(GROUPS, rooms, { platform: "all", query: "", now: NOW, nameOf: (id) => id, platformName: (id) => id[0]!.toUpperCase() + id.slice(1), ...over });
  /** A row by what it is: a group's chat id, a room's `room:` chat id. */
  const id = (row: GroupsRow) => (row.kind === "group" ? row.group.chatId : `room:${row.room.chatId}`);

  test("newest first, and two weeks of quiet folds a group away, newest first there too", () => {
    const view = groups();
    expect(view.active.map(id)).toEqual(["b", "a", "e"]);
    expect(view.quiet.map(id)).toEqual(["c", "d"]);
  });

  test("a chip for All and for each app there is a group on, with how many: the busiest app first", () => {
    expect(groups().chips).toEqual([
      { value: "all", label: "All", count: 5 },
      { value: "telegram", label: "Telegram", count: 3 },
      { value: "discord", label: "Discord", count: 2 },
    ]);
  });

  test("a chip narrows the list to its app; a search narrows it further, the chips' counts unchanged", () => {
    expect(groups({ platform: "telegram" }).active.map(id)).toEqual(["a", "e"]);
    const searched = groups({ platform: "discord", query: "bookmarks" });
    expect([...searched.active, ...searched.quiet].map(id)).toEqual(["d"]);
    expect(searched.chips[0]).toEqual({ value: "all", label: "All", count: 5 });
  });

  test("the rooms made here: a Dashboard chip after the apps', counted, and All counting them with the groups", () => {
    expect(groups({}, ROOMS).chips).toEqual([
      { value: "all", label: "All", count: 7 },
      { value: "telegram", label: "Telegram", count: 3 },
      { value: "discord", label: "Discord", count: 2 },
      { value: DASHBOARD, label: "Dashboard", count: 2 },
    ]);
    // None made here, no chip that leads to nothing.
    expect(groups().chips.map((chip) => chip.value)).not.toContain(DASHBOARD);
  });

  test("All mixes the rooms in with the groups by when they moved, and two weeks of quiet folds a room away too", () => {
    const view = groups({}, ROOMS);
    expect(view.active.map(id)).toEqual(["b", "room:r1", "a", "e"]);
    expect(view.quiet.map(id)).toEqual(["c", "room:r2", "d"]);
  });

  test("the Dashboard chip lists the rooms alone, an app's chip none of them, and a search finds a room by its members", () => {
    const dashboard = groups({ platform: DASHBOARD }, ROOMS);
    expect([...dashboard.active, ...dashboard.quiet].map(id)).toEqual(["room:r1", "room:r2"]);
    const telegram = groups({ platform: "telegram" }, ROOMS);
    expect([...telegram.active, ...telegram.quiet].map(id)).toEqual(["a", "e", "c"]);
    const nero = groups({ query: "nero" }, ROOMS);
    expect([...nero.active, ...nero.quiet].map(id)).toEqual(["room:r2"]);
  });
});

describe("a group read here", () => {
  const turn = (id: string, agentId: string, prompt: string, startedAt: number, status: ChatTurn["status"] = "done") =>
    ({ id, agentId, chatId: "-100", prompt, reply: `${agentId} answers`, status, toolCalls: 0, startedAt, steps: [] }) as ChatTurn;

  const line = (id: string, senderName: string, text: string, at: number, gatewayId = "tg-nouva"): RoomMessage => ({ id, gatewayId, chatId: "-100", senderId: senderName.toLowerCase(), senderName, text, at });
  const turnsOf = (stream: ReturnType<typeof groupStream>) => stream.flatMap((entry) => (entry.kind === "turn" ? [entry] : []));
  const shape = (stream: ReturnType<typeof groupStream>) => stream.map((entry) => (entry.kind === "message" ? `${entry.message.senderName}: ${entry.message.text}` : `${entry.turn.agentId} ${entry.showPrompt ? "asked+" : ""}answers`));

  test("each agent's turns there in the order they happened, a message two agents answered drawn once", () => {
    const stream = groupStream(
      [turn("t3", "nix", "and the build?", 9_000), turn("t1", "nouva", "@nouva @nestor deploy?", 1_000), turn("t2", "nestor", "@nouva @nestor deploy?", 1_500)],
      [],
    );
    expect(turnsOf(stream).map((entry) => [entry.turn.id, entry.showPrompt])).toEqual([["t1", true], ["t2", false], ["t3", true]]);
  });

  test("the same words asked again later, or by the same agent, are drawn again", () => {
    const later = groupStream([turn("a", "nouva", "status?", 0), turn("b", "nestor", "status?", 120_000), turn("c", "nestor", "status?", 121_000)], []);
    expect(turnsOf(later).map((entry) => entry.showPrompt)).toEqual([true, true, true]);
  });

  test("a turn at work is the live feed's until the transcript has it finished", () => {
    const live = { ...turn("t9", "nouva", "go", 5_000, "running"), cursor: 3 } as LiveTurn;
    expect(turnsOf(groupStream([], [live])).map((entry) => entry.live)).toEqual([true]);
    expect(turnsOf(groupStream([turn("t9", "nouva", "go", 5_000)], [live])).map((entry) => entry.live)).toEqual([false]);
  });

  test("what people said is in it whether or not an agent answered, and an answered line is not drawn again in the turn", () => {
    const stream = groupStream(
      [turn("t1", "nouva", "@nouva deploy?", 1_200), turn("t2", "nestor", "@nouva deploy?", 1_400)],
      [],
      [line("m1", "Gading", "@nouva deploy?", 1_000), line("m2", "Rani", "thanks everyone", 5_000)],
    );
    expect(shape(stream)).toEqual(["Gading: @nouva deploy?", "nouva answers", "nestor answers", "Rani: thanks everyone"]);
  });

  test("a line two of our bots each kept is drawn once, and a line said with the turn it started comes first", () => {
    const stream = groupStream([turn("t1", "nouva", "hi", 1_000)], [], [line("m1", "Gading", "hi", 1_000, "tg-nouva"), line("m1-b", "Gading", "hi", 1_000, "tg-nestor")]);
    expect(shape(stream)).toEqual(["Gading: hi", "nouva answers"]);
  });

  test("the pictures of an album, sent in one second with no words, are a line each, however many of our bots kept them", () => {
    const photo = (id: string, name: string, gatewayId: string, url?: string) => ({ ...line(id, "Gading", "", 1_000, gatewayId), attachments: [{ name, mimeType: "image/jpeg", kind: "image", ...(url ? { url } : {}) }] });
    const said = [photo("57", "a.jpg", "tg-nouva"), photo("58", "b.jpg", "tg-nouva"), photo("102", "a.jpg", "tg-nestor", "/a"), photo("103", "b.jpg", "tg-nestor")];
    const drawn = (messages: RoomMessage[]) => groupStream([], [], messages).map((entry) => (entry.kind === "message" ? entry.message.attachments?.[0] : null)).map((file) => `${file?.name} ${file?.url ?? "-"}`);
    // The copy of the bot whose agent opened it, whichever came first.
    expect(drawn(said)).toEqual(["a.jpg /a", "b.jpg -"]);
    expect(drawn([...said.slice(2), ...said.slice(0, 2)])).toEqual(["a.jpg /a", "b.jpg -"]);
    // Two agents behind one bot each hand over its whole log.
    expect(drawn([...said.slice(0, 2), ...said.slice(0, 2)])).toEqual(["a.jpg -", "b.jpg -"]);
  });

  test("a turn from before the oldest kept line, and a wake-up, draw what they were asked", () => {
    const wake = { ...turn("t3", "nix", "Your background job finished.", 9_000), system: true } as ChatTurn;
    const stream = groupStream([turn("t0", "nouva", "older question", 500), turn("t1", "nouva", "@nouva deploy?", 1_200), wake], [], [line("m1", "Gading", "@nouva deploy?", 1_000)]);
    expect(shape(stream)).toEqual(["nouva asked+answers", "Gading: @nouva deploy?", "nouva answers", "nix asked+answers"]);
  });
});

describe("where the chat page is", () => {
  test("Chats is the chat page and anything under it, and nothing named like it", () => {
    expect(onChats("/chat")).toBe(true);
    expect(onChats("/chat/room/r1")).toBe(true);
    expect(onChats("/chatbot")).toBe(false);
    expect(onChats("/agents/chat")).toBe(false);
  });

  test("a conversation is open by its address, or by the agent or draft a new chat names; the bare list is not", () => {
    expect(chatOpen("/chat", "")).toBe(false);
    expect(chatOpen("/chat/ses_1", "")).toBe(true);
    expect(chatOpen("/chat/group/telegram/-100", "")).toBe(true);
    expect(chatOpen("/chat", "?agent=nix")).toBe(true);
    expect(chatOpen("/chat", "?draft=hello")).toBe(true);
    expect(chatOpen("/agents", "?agent=nix")).toBe(false);
  });
});
