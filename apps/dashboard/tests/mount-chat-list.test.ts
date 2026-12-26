/**
 * The chat page as a person meets it: the list beside the conversation (its order, the agents this account pinned,
 * Groups, a group pinned to Chats), a conversation from a chat app read here with nothing to write in, and an agent's
 * History holding only its own conversations.
 */

import { describe, expect, test } from "bun:test";
import type { ChatListPayload } from "@nouride/wire";
import { platformTint } from "@/commons/lib/platform";
import { answer, dom, dropdown, press, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const agent = (id: string) => ({ ...STATUS.agents[0], id, displayName: id[0]!.toUpperCase() + id.slice(1), headline: null });
const status = { ...STATUS, orchestrator: "nouva", agents: ["nouva", "nestor", "nix", "kuro"].map(agent) };
const NOW = Date.now();
const LIST: ChatListPayload = {
  gone: [],
  agents: [
    { agentId: "nouva", sessionId: "ses_1", at: NOW - 3_600_000, last: { from: "agent", name: "nouva", text: "Morning summary is ready" }, working: false, helpers: 0 },
    { agentId: "nestor", sessionId: "ses_nestor", at: NOW - 60_000, last: { from: "person", text: "compare the caching" }, working: true, helpers: 3 },
    { agentId: "nix", sessionId: "ses_nix", at: NOW - 600_000, last: { from: "agent", name: "nix", text: "PR is green" }, working: false, helpers: 0 },
    { agentId: "kuro", working: false, helpers: 0 },
  ],
  rooms: [{ chatId: "room_1", title: "Harness research", members: ["nouva", "nix"], at: NOW - 120_000, working: false, untagged: "nouva" }],
  groups: [
    { platform: "telegram", chatId: "-100", name: "Nouverse Office", agents: ["nouva", "nestor"], sessions: [{ agentId: "nouva", sessionId: "ses_g1", gatewayId: "telegram:nouva" }], at: NOW - 30_000, last: { from: "person", name: "Sam", text: "thanks" }, working: false, people: 2 },
    { platform: "discord", chatId: "881", name: "#general", agents: ["nix"], sessions: [], at: NOW - 900_000, working: false, people: 1 },
    { platform: "discord", chatId: "882", name: "#bookmarks", agents: ["nix"], sessions: [], at: NOW - 40 * 86_400_000, working: false, people: 1 },
  ],
};
const list = { "/status": { status: 200, body: status }, "/chat-list": { status: 200, body: LIST } };

const aside = (host: HTMLElement) => host.querySelector('aside[aria-label="Chats"]') as HTMLElement | null;
/** The names of the list's rows, in order. */
const rowNames = (host: HTMLElement) => [...(aside(host)?.querySelectorAll("a, button[aria-expanded]") ?? [])].map((row) => row.querySelector(".truncate.font-display")?.textContent?.trim()).filter(Boolean);
const byText = (root: ParentNode, text: string) => [...root.querySelectorAll("button, a")].find((el) => el.textContent?.trim().startsWith(text)) as HTMLElement | undefined;
/** The tags beside a header's name, each as its words and the app colour it wears ("" for none). */
const headerTags = (host: HTMLElement) =>
  [...(host.querySelector("header h2")?.parentElement?.querySelectorAll("span.rounded-full") ?? [])].map((tag) => [tag.textContent, (tag as HTMLElement).style.getPropertyValue("--tag")]);

describe("the list beside the chat", () => {
  test("the orchestrator first and tagged, then the newest, then the agents nobody has talked to yet", async () => {
    answer(list);
    let names: unknown[] = [];
    let text = "";
    await renderPage("/chat", async (host) => {
      await eventually(() => rowNames(host).includes("Kuro"), 3_000, "the list");
      names = rowNames(host);
      text = aside(host)!.textContent ?? "";
    });
    expect(names).toEqual(["Nouva", "Nestor", "Harness research", "Nix", "Kuro"]);
    expect(text).toContain("Orchestrator");
    expect(text).toContain("Working · 3 helpers");
    expect(text.indexOf("Not talked to yet")).toBeLessThan(text.indexOf("Say hi to Kuro"));
  });

  test("the pinned after the orchestrator in their order, whatever each last did, with their last line and unread mark; the thin line, then the rest", async () => {
    // Nestor and the room moved after Nix, and nobody has talked to Kuro.
    answer({ ...list, "/status": { status: 200, body: { ...status, pins: { ids: ["nix", "kuro"], limit: 11 } } } });
    dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { "agent:nouva": NOW }, groups: 0 }));
    const seen: Record<string, unknown> = {};
    await renderPage("/chat", async (host) => {
      await eventually(() => rowNames(host).includes("Kuro"), 3_000, "the list");
      seen.names = rowNames(host);
      const line = aside(host)!.querySelector("[data-under-pinned]")!;
      seen.above = [...line.parentElement!.children].slice(0, [...line.parentElement!.children].indexOf(line)).map((row) => row.querySelector(".truncate.font-display")?.textContent?.trim());
      seen.notTalkedTo = aside(host)!.textContent?.includes("Not talked to yet");
      const row = (name: string) => [...aside(host)!.querySelectorAll("a")].find((a) => a.querySelector(".truncate.font-display")?.textContent?.trim() === name)!;
      seen.nix = [row("Nix").textContent?.includes("PR is green"), row("Nix").querySelector('[aria-label="New reply"]') !== null];
      seen.kuro = [row("Kuro").textContent?.includes("Say hi to Kuro"), row("Kuro").querySelector('[aria-label="New reply"]') !== null];
    });
    expect(seen).toEqual({ names: ["Nouva", "Nix", "Kuro", "Nestor", "Harness research"], above: ["Nouva", "Nix", "Kuro"], notTalkedTo: false, nix: [true, true], kuro: [true, false] });
  });

  test("a pin moved while the list is open moves its row, and one let go of falls back among the others", async () => {
    const pinned = (ids: string[]) => ({ ...list, "/status": { status: 200, body: { ...status, pins: { ids, limit: 11 } } } });
    answer(pinned(["nix", "kuro"]));
    const orders: unknown[] = [];
    await renderPage("/chat", async (host, app) => {
      await eventually(() => rowNames(host).includes("Kuro"), 3_000, "the list");
      for (const ids of [["kuro", "nix"], ["kuro"], []]) {
        const before = rowNames(host).join();
        answer(pinned(ids));
        await app.queryClient.invalidateQueries({ queryKey: ["status"] });
        await eventually(() => rowNames(host).join() !== before, 3_000, `the order for ${ids.join() || "none"}`);
        orders.push(rowNames(host));
      }
    });
    expect(orders).toEqual([
      ["Nouva", "Kuro", "Nix", "Nestor", "Harness research"],
      ["Nouva", "Kuro", "Nestor", "Harness research", "Nix"],
      ["Nouva", "Nestor", "Harness research", "Nix", "Kuro"],
    ]);
  });

  test("an agent's row carries on its newest conversation; one nobody talked to starts a new chat with it", async () => {
    answer(list);
    let hrefs: Record<string, string> = {};
    await renderPage("/chat", async (host) => {
      await eventually(() => rowNames(host).includes("Kuro"), 3_000, "the list");
      const link = (name: string) => [...aside(host)!.querySelectorAll("a")].find((a) => a.textContent?.includes(name))!.getAttribute("href") ?? "";
      hrefs = { nix: link("PR is green"), kuro: link("Say hi to Kuro"), room: link("Harness research") };
    });
    expect(hrefs.nix).toBe("/dashboard/chat/ses_nix");
    expect(hrefs.kuro).toContain("/dashboard/chat?agent=");
    expect(hrefs.kuro).toContain("kuro");
    expect(hrefs.room).toBe("/dashboard/chat/room/room_1");
  });

  test("Groups: one row each and the rooms made here, newest first, a chip per app and the dashboard's, the quiet ones folded", async () => {
    answer(list);
    const seen: Record<string, unknown> = {};
    await renderPage("/chat", async (host) => {
      await eventually(() => byText(aside(host)!, "Groups") !== undefined, 3_000, "the switch");
      byText(aside(host)!, "Groups")!.click();
      await eventually(() => aside(host)!.textContent?.includes("Nouverse Office") === true, 2_000, "Groups");
      seen.rows = rowNames(host);
      seen.switch = byText(aside(host)!, "Groups")!.textContent;
      seen.chips = [...aside(host)!.querySelectorAll('[role="group"] button')].map((chip) => chip.textContent);
      byText(aside(host)!, "1 quiet group")!.click();
      await eventually(() => rowNames(host).includes("#bookmarks"), 2_000, "the quiet group");
      seen.opened = rowNames(host);
      byText(aside(host)!, "Discord")!.click();
      await eventually(() => !rowNames(host).includes("Nouverse Office"), 2_000, "Discord only");
      seen.discord = rowNames(host);
      byText(aside(host)!, "Dashboard")!.click();
      await eventually(() => rowNames(host).includes("Harness research") && !rowNames(host).includes("#general"), 2_000, "the dashboard's rooms");
      seen.dashboard = rowNames(host);
      const room = [...aside(host)!.querySelectorAll("a")].find((a) => a.textContent?.includes("Harness research"))!;
      seen.href = room.getAttribute("href");
      // A room's row has no tag in Chats, and none here: the chip is the filter.
      seen.roomLine = [...room.querySelector(".truncate.font-display")!.parentElement!.children].map((part) => part.textContent?.trim()).filter(Boolean);
    });
    expect(seen.rows).toEqual(["Nouverse Office", "Harness research", "#general", "1 quiet group"]);
    expect(seen.chips).toEqual(["All4", "Discord2", "Telegram1", "Dashboard1"]);
    // The switch counts what All does.
    expect(seen.switch).toBe("Groups4");
    expect(seen.opened).toEqual(["Nouverse Office", "Harness research", "#general", "1 quiet group", "#bookmarks"]);
    expect(seen.discord).toEqual(["#general", "1 quiet group", "#bookmarks"]);
    expect(seen.dashboard).toEqual(["Harness research"]);
    expect(seen.href).toBe("/dashboard/chat/room/room_1");
    expect((seen.roomLine as string[]).length).toBe(2);
  });

  // A small mark on a group's face said which app it lived on, and read as noise where the word is plain.
  test("a group's row says its app in words after its name, as the orchestrator's says Orchestrator, with no mark on its face", async () => {
    answer(list);
    const seen: Record<string, unknown> = {};
    await renderPage("/chat", async (host) => {
      await eventually(() => byText(aside(host)!, "Groups") !== undefined, 3_000, "the switch");
      byText(aside(host)!, "Groups")!.click();
      await eventually(() => aside(host)!.textContent?.includes("Nouverse Office") === true, 2_000, "Groups");
      const row = (name: string) => [...aside(host)!.querySelectorAll("a")].find((a) => a.textContent?.includes(name))!;
      const nameLine = (name: string) => row(name).querySelector(".truncate.font-display")!.parentElement!;
      seen.office = [...nameLine("Nouverse Office").children].map((part) => part.textContent?.trim()).filter(Boolean);
      seen.general = [...nameLine("#general").children].map((part) => part.textContent?.trim()).filter(Boolean);
      seen.marks = aside(host)!.querySelectorAll('[role="img"][aria-label="Telegram"], [role="img"][aria-label="Discord"]').length;
      const tag = (name: string) => nameLine(name).children[1] as HTMLElement;
      seen.tagClass = (tag("Nouverse Office").getAttribute("class") ?? "").split(/\s+/);
      seen.tints = [tag("Nouverse Office"), tag("#general")].map((one) => one.style.getPropertyValue("--tag"));
      byText(aside(host)!, "Chats")!.click();
      await eventually(() => rowNames(host).includes("Nouva"), 2_000, "Chats");
      const nouva = [...aside(host)!.querySelectorAll("a")].find((a) => a.textContent?.includes("Orchestrator"))!;
      const orchestrator = nouva.querySelector(".truncate.font-display")!.parentElement!.children[1] as HTMLElement;
      seen.orchestratorTag = (orchestrator.getAttribute("class") ?? "").split(/\s+/);
      seen.orchestratorTint = orchestrator.style.getPropertyValue("--tag");
    });
    // The name, the app, then when.
    expect((seen.office as string[]).slice(0, 2)).toEqual(["Nouverse Office", "Telegram"]);
    expect((seen.general as string[]).slice(0, 2)).toEqual(["#general", "Discord"]);
    expect(seen.marks).toBe(0);
    // As small as Orchestrator's pill, kept whole: a long name gives way before it.
    const shape = ["shrink-0", "whitespace-nowrap", "rounded-full", "text-[10px]", "font-bold", "leading-none"];
    expect(seen.tagClass).toEqual(expect.arrayContaining(shape));
    expect(seen.orchestratorTag).toEqual(expect.arrayContaining(shape));
    // Each app in its own colour, which Orchestrator's lilac is not: three apps' groups read as one app in one lilac.
    expect(seen.tints).toEqual([platformTint("telegram"), platformTint("discord")]);
    expect(seen.tagClass).toContain("text-[color:var(--tag)]");
    expect(seen.orchestratorTag).toEqual(expect.arrayContaining(["bg-secondary/10", "text-secondary"]));
    expect(seen.orchestratorTint).toBe("");
  });

  test("a group pinned to Chats in this browser is in Chats, by when it moved", async () => {
    answer(list);
    dom.localStorage.setItem("nouride-chat-pinned-groups", JSON.stringify(["telegram:-100"]));
    let names: unknown[] = [];
    let tint = "";
    try {
      await renderPage("/chat", async (host) => {
        await eventually(() => rowNames(host).includes("Nouverse Office"), 3_000, "the pinned group");
        names = rowNames(host);
        const row = [...aside(host)!.querySelectorAll("a")].find((a) => a.textContent?.includes("Nouverse Office"))!;
        tint = (row.querySelector(".truncate.font-display")!.parentElement!.children[1] as HTMLElement).style.getPropertyValue("--tag");
      });
    } finally {
      dom.localStorage.removeItem("nouride-chat-pinned-groups");
    }
    expect(names).toEqual(["Nouva", "Nouverse Office", "Nestor", "Harness research", "Nix", "Kuro"]);
    // In Chats as in Groups: its app's colour on its tag.
    expect(tint).toBe(platformTint("telegram")!);
  });
});

describe("the conversation pane", () => {
  // The box's phone check reads a page's `<section>`s as its cards and wants 24 px under the last one; the pane is the
  // whole height down to the box to write in, so as a section every conversation failed it with no room at all.
  test("is a region, not a card: no section in the page around it", async () => {
    answer(list);
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector('[role="region"][aria-label="Conversation"]') !== null, 3_000, "the pane");
      // Around the pane: a section inside it (a work note, a day of History) is a card of its own.
      seen.sections = [...host.querySelectorAll("main section")].filter((one) => one.contains(host.querySelector('[aria-label="Conversation"]'))).length;
    });
    expect(seen.sections).toBe(0);
  });
});

describe("a conversation from a chat app", () => {
  test("a private chat on Telegram: its app in words in the header, no mark on the cat, and a note where the box would be", async () => {
    const transcript = { session: { id: "ses_dm", agentId: "nouva", chatId: "555", gatewayId: "telegram:nouva", updatedAt: NOW, writable: false }, earlier: [], turns: [], events: [], messages: [] };
    answer({ ...list, "/sessions/ses_dm/turns": { status: 200, body: transcript }, "/sessions/ses_dm/notes": { status: 404, body: { error: "no notes" } } });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_dm", async (host) => {
      await eventually(() => host.querySelector('[role="note"]') !== null, 3_000, "the note");
      seen.note = host.querySelector('[role="note"]')!.textContent;
      seen.box = host.querySelector("textarea") !== null;
      seen.header = host.querySelector("header h2")?.closest("header")?.textContent;
      seen.mark = host.querySelector('header [role="img"][aria-label="Telegram"]') !== null;
      seen.tags = headerTags(host);
    });
    expect(seen.box).toBe(false);
    expect(seen.note).toContain("Read-only here. This chat lives on Telegram");
    expect(seen.header).toContain("Telegram chat");
    expect(seen.header).toContain("Read-only");
    expect(seen.mark).toBe(false);
    // The app in its colour; Read-only neutral beside it.
    expect(seen.tags).toEqual([["Telegram chat", platformTint("telegram")], ["Read-only", ""]]);
  });

  test("its pills go as the header's words do: with no room for them they are put away, said under the name, and the name stays", async () => {
    // Beside a page the chat is 400 px wide in a wide window. Sized by the window, the pills stayed, kept their width
    // and took the agent's name out of the header. happy-dom applies no stylesheet: what is read is the rule each goes by.
    const transcript = { session: { id: "ses_dm", agentId: "nouva", chatId: "555", gatewayId: "telegram:nouva", updatedAt: NOW, writable: false }, earlier: [], turns: [], events: [], messages: [] };
    answer({ ...list, "/sessions/ses_dm/turns": { status: 200, body: transcript }, "/sessions/ses_dm/notes": { status: 404, body: { error: "no notes" } } });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_dm", async (host) => {
      await eventually(() => host.querySelector("[data-header-tags]") !== null, 3_000, "the pills");
      const classes = (selector: string) => (host.querySelector(selector)?.className ?? "").split(" ");
      seen.tags = classes("[data-header-tags]").includes("bar-icons:hidden");
      seen.said = classes("[data-header-said]").includes("bar-icons:inline");
      seen.name = host.querySelector("header [data-fit-whole]")?.textContent;
    });
    expect(seen).toEqual({ tags: true, said: true, name: "Nouva" });
  });

  // Live on the box, a channel with more than a screen of history opened at its oldest line: the transcript's element
  // was drawn only once its words came, after the sticky scroll had looked for it at mount and found nothing to follow.
  test("a group's transcript is in the element the view follows from the first paint, while its words are on their way", async () => {
    answer({ ...list, "/sessions/ses_g1/turns": { status: 200, body: {}, hold: true } });
    let waiting: { stream: boolean; loading: boolean } | undefined;
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await eventually(() => host.querySelector("header h2") !== null, 3_000, "the group's header");
      const stream = host.querySelector("[data-stream]");
      waiting = { stream: stream !== null, loading: (stream?.children.length ?? 0) > 0 };
    });
    expect(waiting).toEqual({ stream: true, loading: true });
  });

  test("a group: read-only, nothing to write in, and Pin to Chats keeps it in this browser", async () => {
    answer(list);
    const seen: Record<string, unknown> = {};
    try {
      await renderPage("/chat/group/telegram/-100", async (host) => {
        await eventually(() => host.querySelector('[role="note"]') !== null, 3_000, "the note");
        seen.note = host.querySelector('[role="note"]')!.textContent;
        seen.box = host.querySelector("textarea") !== null;
        seen.header = host.querySelector("header h2")?.closest("header")?.textContent;
        seen.tags = headerTags(host);
        (host.querySelector('button[aria-label="Pin to Chats"]') as HTMLElement).click();
        await eventually(() => host.querySelector('button[aria-label="Unpin from Chats"]') !== null, 2_000, "pinned");
        seen.kept = dom.localStorage.getItem("nouride-chat-pinned-groups");
      });
    } finally {
      dom.localStorage.removeItem("nouride-chat-pinned-groups");
    }
    expect(seen.box).toBe(false);
    expect(seen.note).toContain("This group lives on Telegram: write there, and the agents answer there.");
    expect(seen.header).toContain("Telegram group");
    expect(seen.tags).toEqual([["Telegram group", platformTint("telegram")], ["Read-only", ""]]);
    expect(seen.header).toContain("Agents here: Nouva, Nestor");
    expect(seen.kept).toBe(JSON.stringify(["telegram:-100"]));
  });

  // Every person in a chat app's conversation was drawn as the reader's own right-hand bubble, with no name: in a group
  // of three, all three read as "you".
  const turn = (id: string, prompt: string, startedAt: number, senderName?: string) => ({
    id, agentId: "nouva", chatId: "-100", sessionId: "ses_g1", prompt, reply: "Deployed to the box.", status: "done", toolCalls: 0, startedAt, endedAt: startedAt + 5_000, steps: [], ...(senderName ? { senderName } : {}),
  });
  /** Each person's line in the conversation, as `name: words`; and how many lines read as the reader's own. */
  const people = (host: HTMLElement) => [...host.querySelectorAll("[data-person]")].map((row) => `${row.getAttribute("data-person")}: ${row.querySelector(".rounded-tl-xs")?.textContent ?? ""}`);
  const own = (host: HTMLElement) => host.querySelectorAll(".rounded-tr-xs").length;

  test("a private chat on Telegram: what the person asked is on the left under their name, not the reader's own", async () => {
    const transcript = { session: { id: "ses_dm", agentId: "nouva", chatId: "555", gatewayId: "telegram:nouva", updatedAt: NOW, writable: false }, earlier: [], turns: [turn("t1", "is the disk full?", NOW - 60_000, "Gading")], events: [], messages: [] };
    answer({ ...list, "/sessions/ses_dm/turns": { status: 200, body: transcript }, "/sessions/ses_dm/notes": { status: 404, body: { error: "no notes" } } });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_dm", async (host) => {
      await eventually(() => host.querySelector("[data-person]") !== null, 3_000, "the person");
      seen.people = people(host);
      seen.own = own(host);
    });
    expect(seen.people).toEqual(["Gading: is the disk full?"]);
    expect(seen.own).toBe(0);
  });

  // The group's kept lines, and a turn from before the oldest of them: its question is drawn by the turn itself.
  const GROUP = {
    session: { id: "ses_g1", agentId: "nouva", chatId: "-100", gatewayId: "telegram:nouva", updatedAt: NOW, writable: false },
    earlier: [],
    turns: [turn("t0", "who is on call?", NOW - 600_000, "Sam"), turn("t1", "@nouva gimana deploy ke box?", NOW - 119_000, "Gading")],
    events: [],
    messages: [
      { id: "m1", gatewayId: "telegram:nouva", chatId: "-100", senderId: "814", senderName: "Gading", text: "@nouva gimana deploy ke box?", at: NOW - 120_000 },
      { id: "m2", gatewayId: "telegram:nouva", chatId: "-100", senderId: "902", senderName: "Rani", text: "thanks everyone", at: NOW - 30_000 },
    ],
  };
  const GROUP_PEOPLE = ["Sam: who is on call?", "Gading: @nouva gimana deploy ke box?", "Rani: thanks everyone"];

  test("a group: each person on the left under their name, a line nobody answered too, and an answered line once", async () => {
    answer({ ...list, "/sessions/ses_g1/turns": { status: 200, body: GROUP } });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await eventually(() => host.querySelectorAll("[data-person]").length >= 3, 3_000, "the people");
      seen.people = people(host);
      seen.own = own(host);
      seen.answers = host.textContent?.split("Deployed to the box.").length;
    });
    expect(seen.people).toEqual(GROUP_PEOPLE);
    expect(seen.own).toBe(0);
    expect(seen.answers).toBe(3);
  });

  // Live on the box, a Discord channel drew a tag as its markup, `<@` and a long number: it said nothing of who was meant.
  test("a tag in a group reads as the agent it tags, in a person's line and in an agent's answer", async () => {
    const tagged = { ...LIST, groups: LIST.groups.map((one) => (one.chatId === "-100" ? { ...one, tags: { "<@1001>": "nestor" } } : one)) };
    const said = {
      ...GROUP,
      turns: [{ ...turn("t1", "<@1001> are you there?", NOW - 119_000, "Gading"), reply: "<@1001> answer Gading please" }],
      messages: [{ id: "m1", gatewayId: "telegram:nouva", chatId: "-100", senderId: "814", senderName: "Gading", text: "<@1001> are you there?", at: NOW - 120_000 }],
    };
    answer({ ...list, "/chat-list": { status: 200, body: tagged }, "/sessions/ses_g1/turns": { status: 200, body: said } });
    let text = "";
    const tags: Record<string, string[]> = {};
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await eventually(() => (host.textContent ?? "").includes("answer Gading please"), 3_000, "the answer");
      text = host.querySelector("[data-stream]")?.textContent ?? "";
      // In the agent's colour, in the person's line and in the answer alike.
      tags.person = [...host.querySelectorAll("[data-person] [data-agent-tag]")].map((tag) => `${tag.textContent}=${tag.getAttribute("data-agent-tag")}`);
      tags.answer = [...host.querySelectorAll("[data-agent] [data-agent-tag]")].map((tag) => `${tag.textContent}=${tag.getAttribute("data-agent-tag")}`);
    });
    expect(tags.person).toEqual(["@Nestor=nestor"]);
    expect(tags.answer).toEqual(["@Nestor=nestor"]);
    expect(text).toContain("@Nestor are you there?");
    expect(text).toContain("@Nestor answer Gading please");
    expect(text).not.toContain("<@1001>");
  });

  test("a group with no kept lines, an agent at work: whoever asked is on the left under their name while it runs", async () => {
    const working = { ...LIST, groups: LIST.groups.map((one) => (one.chatId === "-100" ? { ...one, working: true } : one)) };
    const running = { ...turn("t2", "is the box up?", NOW - 2_000, "Rani"), status: "running", reply: "", endedAt: undefined, cursor: 1 };
    answer({
      ...list,
      "/chat-list": { status: 200, body: working },
      "/sessions/ses_g1/turns": { status: 200, body: { ...GROUP, turns: [], messages: [] } },
      "/sessions/ses_g1/live": { status: 200, body: { turn: running, jobs: [] } },
    });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await eventually(() => host.querySelector("[data-person]") !== null, 3_000, "the person");
      seen.people = people(host);
      seen.own = own(host);
    });
    expect(seen.people).toEqual(["Rani: is the box up?"]);
    expect(seen.own).toBe(0);
  });

  test("the same group opened as its agent's conversation reads the same", async () => {
    answer({ ...list, "/sessions/ses_g1/turns": { status: 200, body: GROUP }, "/sessions/ses_g1/notes": { status: 404, body: { error: "no notes" } } });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_g1", async (host) => {
      await eventually(() => host.querySelectorAll("[data-person]").length >= 3, 3_000, "the people");
      seen.people = people(host);
      seen.own = own(host);
    });
    expect(seen.people).toEqual(GROUP_PEOPLE);
    expect(seen.own).toBe(0);
  });
});

describe("a room's opening line", () => {
  // It read "cli started this room with nouva, nestor, nix." beside a small "AGENTS": a login, ids and a tag, where a
  // person reads names.
  test("says who started it, You for the one reading, with the agents' names, and carries no tag", async () => {
    const room = { gatewayId: "web:dashboard", chatId: "room_1", title: "Harness research", createdAt: NOW, members: ["nouva", "nestor", "nix"].map((agentId) => ({ agentId, addedAt: NOW })) };
    const started = { id: "ev1", gatewayId: "web:dashboard", chatId: "room_1", audience: "agents", kind: "joined", text: "tester started this room with nouva, nestor, nix.", actor: "tester", details: { members: ["nouva", "nestor", "nix"] }, at: NOW - 60_000 };
    const said = { id: "m1", gatewayId: "web:dashboard", chatId: "room_1", senderId: "tester", text: "@nix how is the build?", at: NOW - 30_000 };
    const transcript = { session: null, room, earlier: [], turns: [], events: [started], messages: [said] };
    answer({ ...list, "/rooms/room_1": { status: 200, body: { room } }, "/rooms/room_1/turns": { status: 200, body: transcript } });
    let line = "";
    await renderPage("/chat/room/room_1", async (host) => {
      await eventually(() => host.querySelector('[data-event-kind="joined"]') !== null, 3_000, "the opening line");
      line = host.querySelector('[data-event-kind="joined"]')!.textContent ?? "";
    });
    expect(line).toBe("You started this room with Nouva, Nestor and Nix.");
  });
});

describe("an agent's tag", () => {
  // A room's message to three agents read as one grey line, and the room's chips as plain white.
  test("in its colour in a person's bubble, an answer and the room's chips; an email, an unknown @ and code stay as written", async () => {
    const room = { gatewayId: "web:dashboard", chatId: "room_1", title: "Harness research", createdAt: NOW, members: ["nouva", "nix"].map((agentId) => ({ agentId, addedAt: NOW })) };
    const said = { id: "m1", gatewayId: "web:dashboard", chatId: "room_1", senderId: "tester", text: "@nouva @nix cek ini, mail a@nouva.com, @nobody", at: NOW - 30_000 };
    const answered = { id: "t1", agentId: "nix", chatId: "room_1", sessionId: "ses_nix_room", prompt: said.text, reply: "Siap, @nouva: lihat `@nix` dan a@nix.dev", status: "done", toolCalls: 0, startedAt: NOW - 29_000, endedAt: NOW - 25_000, durationMs: 4_000, steps: [] };
    const transcript = { session: null, room, earlier: [], turns: [answered], events: [], messages: [said] };
    answer({ ...list, "/rooms/room_1": { status: 200, body: { room } }, "/rooms/room_1/turns": { status: 200, body: transcript }, "/turns/t1": { status: 404, body: { error: "no record" } } });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/room/room_1", async (host) => {
      await eventually(() => host.querySelector("[data-agent] [data-agent-tag]") !== null, 3_000, "the answer's tag");
      const bubble = [...host.querySelectorAll(".rounded-tr-xs")].find((one) => one.textContent?.includes("cek ini"))!;
      seen.bubble = [...bubble.querySelectorAll("[data-agent-tag]")].map((tag) => `${tag.textContent}=${tag.getAttribute("data-agent-tag")}`);
      seen.bubbleStyle = (bubble.querySelector('[data-agent-tag="nouva"]') as HTMLElement).style.getPropertyValue("--tag");
      const reply = host.querySelector('[data-agent="nix"]')!;
      seen.answer = [...reply.querySelectorAll("[data-agent-tag]")].map((tag) => tag.textContent);
      seen.code = reply.querySelector("code")?.querySelector("[data-agent-tag]") ?? null;
      seen.chips = [...host.querySelectorAll('ul[aria-label="In this room"] [data-agent-tag]')].map((tag) => tag.getAttribute("data-agent-tag"));
    });
    expect(seen.bubble).toEqual(["@nouva=nouva", "@nix=nix"]);
    expect(seen.bubbleStyle).toContain("color-mix");
    expect(seen.answer).toEqual(["@nouva"]);
    expect(seen.code).toBeNull();
    expect(seen.chips).toEqual(["nouva", "nix"]);
  });
});

describe("a deleted agent's chats", () => {
  const gone = { ...LIST, gone: [{ agentId: "rex", sessionId: "ses_rex", at: NOW - 5_000, last: { from: "agent" as const, name: "rex", text: "The durian is in the blue box" } }] };
  const transcript = { session: { id: "ses_rex", agentId: "rex", chatId: "web-9", gatewayId: "web:dashboard", updatedAt: NOW, writable: true }, earlier: [], turns: [], events: [], messages: [] };
  const wire = { ...list, "/chat-list": { status: 200, body: gone }, "/sessions/ses_rex/turns": { status: 200, body: transcript }, "/sessions/ses_rex/notes": { status: 404, body: { error: "no notes" } } };

  test("are listed last under their own heading, by the agent's id, each opening its newest", async () => {
    answer(wire);
    let names: unknown[] = [];
    let text = "";
    let href = "";
    await renderPage("/chat", async (host) => {
      await eventually(() => rowNames(host).includes("rex"), 3_000, "the row");
      names = rowNames(host);
      text = aside(host)!.textContent ?? "";
      href = [...aside(host)!.querySelectorAll("a")].find((row) => row.textContent?.includes("Deleted"))?.getAttribute("href") ?? "";
    });
    expect(names).toEqual(["Nouva", "Nestor", "Harness research", "Nix", "Kuro", "rex"]);
    expect(text.indexOf("Deleted agents")).toBeGreaterThan(text.indexOf("Say hi to Kuro"));
    expect(text).toContain("The durian is in the blue box");
    expect(href).toEndWith("/chat/ses_rex");
  });

  test("the chat is read and not written to: the agent's id over it, a note where the box would be, no new chat with it; its History is still there", async () => {
    answer(wire);
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_rex", async (host) => {
      await eventually(() => host.querySelector('[data-nothing-written="deleted"]') !== null, 3_000, "the note");
      seen.note = host.querySelector('[data-nothing-written="deleted"]')!.textContent;
      seen.box = host.querySelector("textarea") !== null;
      seen.name = host.querySelector("header h2")?.textContent;
      seen.header = host.querySelector("header h2")?.closest("header")?.textContent;
      seen.newChat = host.querySelector('header a[aria-label^="New chat with"]') !== null;
      seen.history = host.querySelector(`header button[aria-label="rex's conversations"]`) !== null;
      seen.current = aside(host)?.querySelector('a[aria-current="page"]')?.textContent ?? "";
    });
    expect(seen.box).toBe(false);
    expect(seen.note).toBe("Read-only. rex was deleted: this chat is kept to read, and nothing more can be written in it.");
    // Not the first agent of the list, which this chat was never with.
    expect(seen.name).toBe("rex");
    expect(seen.header).toContain("Deleted");
    expect(seen.header).toContain("Read-only");
    expect(seen.newChat).toBe(false);
    expect(seen.history).toBe(true);
  });

  test("an agent that is there keeps its box, and has no such note", async () => {
    const mine = { session: { id: "ses_1", agentId: "nouva", chatId: "web-1", gatewayId: "web:dashboard", updatedAt: NOW, writable: true }, earlier: [], turns: [], events: [], messages: [] };
    answer({ ...wire, "/sessions/ses_1/turns": { status: 200, body: mine } });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector("textarea") !== null, 3_000, "the box");
      seen.note = host.querySelector('[data-nothing-written="deleted"]') !== null;
      seen.newChat = host.querySelector('header a[aria-label^="New chat with"]') !== null;
    });
    expect(seen.note).toBe(false);
    expect(seen.newChat).toBe(true);
  });
});

describe("an agent's History", () => {
  test("lists only that agent's conversations: its own here and on chat apps, never a room's or a group's", async () => {
    const mine = (id: string, chatId: string, gatewayId = "web:dashboard", title = id) => ({ id, agentId: "nouva", chatId, gatewayId, updatedAt: NOW - 1_000, title });
    const sessions = [mine("ses_1", "web-1", "web:dashboard", "is the disk full?"), mine("ses_dm", "555", "telegram:nouva", "a private chat"), mine("ses_r", "room_1", "web:dashboard", "in the room"), mine("ses_g1", "-100", "telegram:nouva", "in the group")];
    answer({ ...list, "/sessions?agent=nouva": { status: 200, body: { sessions, total: 4 } } });
    let rows: string[] = [];
    let dmNameLine: string[] = [];
    let dmTint = "";
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector(`button[aria-label="Nouva's conversations"]`) !== null, 3_000, "History");
      (host.querySelector(`button[aria-label="Nouva's conversations"]`) as HTMLElement).click();
      const panel = () => dom.document.body.querySelector(`[data-drawer][aria-label="Nouva's conversations"]`);
      await eventually(() => (panel()?.textContent ?? "").includes("a private chat"), 3_000, "the History");
      const links = [...panel()!.querySelectorAll("a[href*='/chat/ses']")];
      rows = links.map((row) => row.textContent ?? "");
      const dm = links.find((row) => row.textContent?.includes("a private chat"))!;
      dmNameLine = [...dm.querySelector(".truncate.font-display")!.parentElement!.children].map((part) => part.textContent?.trim() ?? "").filter(Boolean);
      dmTint = (dm.querySelector(".truncate.font-display")!.parentElement!.children[1] as unknown as HTMLElement).style.getPropertyValue("--tag");
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("is the disk full?");
    expect(rows[1]).toContain("a private chat");
    expect(rows[1]).toContain("A private chat on Telegram");
    // The app's name alone after the title: "Telegram · read-only" took the room a phone needed for the title.
    expect(dmNameLine.slice(0, 2)).toEqual(["a private chat", "Telegram"]);
    expect(rows[1]).not.toContain("read-only");
    expect(dmTint).toBe(platformTint("telegram")!);
  });
});

describe("an agent's History, the conversation open now picked", () => {
  test("puts the list away, as picking another does", async () => {
    const sessions = [{ id: "ses_1", agentId: "nouva", chatId: "web-1", gatewayId: "web:dashboard", updatedAt: NOW - 1_000, title: "is the disk full?" }];
    answer({ ...list, "/sessions?agent=nouva": { status: 200, body: { sessions, total: 1 } } });
    const seen = { open: false, after: true };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector(`button[aria-label="Nouva's conversations"]`) !== null, 3_000, "History");
      (host.querySelector(`button[aria-label="Nouva's conversations"]`) as HTMLElement).click();
      const panel = () => dom.document.body.querySelector(`[data-drawer][aria-label="Nouva's conversations"]`);
      await eventually(() => (panel()?.textContent ?? "").includes("is the disk full?"), 3_000, "the History");
      seen.open = panel()!.hasAttribute("data-open");
      (panel()!.querySelector('a[aria-current="page"]') as unknown as HTMLElement).click();
      await eventually(() => !panel()?.hasAttribute("data-open"), 2_000, "the list put away");
      seen.after = panel()?.hasAttribute("data-open") ?? false;
    });
    expect(seen).toEqual({ open: true, after: false });
  });
});

describe("New room, from the list's +", () => {
  // The agents were a column of ticks with a headline each, read whole to pick two. They are chips now, picked from a
  // dropdown, so the dialog holds only the ones picked; the room is made with them, in the order they were picked.
  test("the agents picked are chips inside the dialog, and the room is made with them", async () => {
    const room = { gatewayId: "web:dashboard", chatId: "room_9", title: "", createdAt: NOW, members: [] };
    answer({ ...list, "/rooms/room_9": { status: 200, body: { room } }, "/rooms/room_9/turns": { status: 200, body: { session: null, room, earlier: [], turns: [], events: [], messages: [] } } });
    const record = recordPosts({ "/rooms": { status: 200, body: { room } } });
    const seen: Record<string, unknown> = {};
    try {
      await renderPage("/chat", async (host) => {
        await eventually(() => host.querySelector('button[aria-label="Start a chat or a room"]') !== null, 3_000, "the +");
        (host.querySelector('button[aria-label="Start a chat or a room"]') as HTMLElement).click();
        await eventually(() => byText(host.ownerDocument.body, "New room") !== undefined, 2_000, "the menu");
        byText(host.ownerDocument.body, "New room")!.click();
        const dialog = () => dom.document.body.querySelector('[role="dialog"][aria-label="New room"]') as HTMLElement | null;
        await eventually(() => dialog()?.querySelector('[data-agent-multi="Agents in this room"]') != null, 2_000, "the dialog");
        const chips = () => [...dialog()!.querySelectorAll("[data-agent-chip]")].map((chip) => chip.getAttribute("data-agent-chip"));
        seen.before = chips();
        const add = dropdown(dialog()!, "Add an agent");
        seen.offered = await add.open();
        await add.pick("Nix");
        await eventually(() => chips().length === 1, 2_000, "the first chip");
        await dropdown(dialog()!, "Add an agent").pick("Nouva (orchestrator)");
        await eventually(() => chips().length === 2, 2_000, "the second chip");
        seen.after = chips();
        seen.offeredNext = await dropdown(dialog()!, "Add an agent").open();
        press(dialog()!, "Create room · 2 agents");
        await eventually(() => record.posts.length > 0, 2_000, "the room made");
      });
    } finally {
      record.restore();
    }
    expect(seen.before).toEqual([]);
    expect(seen.offered).toEqual(["Nouva (orchestrator)", "Nestor", "Nix", "Kuro"]);
    expect(seen.after).toEqual(["nix", "nouva"]);
    // Only the agents not picked yet are offered, so a press always adds one.
    expect(seen.offeredNext).toEqual(["Nestor", "Kuro"]);
    expect(record.posts).toEqual([{ path: "/rooms", body: { agentIds: ["nix", "nouva"] } }]);
  });
});
