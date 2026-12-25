/**
 * A mission's page beside the chat that hears of it: Open on its card brings it there, under a bar with its name and
 * whose it is, and what is written in the chat then says it is open. It is the whole page, but nothing on it leaves the
 * chat: no way back to the list, a tab that is no address, a deletion that puts the pane away, and Ask that leads to the
 * box of the chat it stands beside. On a phone it is the whole screen, with that chat over it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MissionCard } from "@nouride/wire";
import { boxIn, sendIn } from "./floating-chat-harness.ts";
import { answer, dom, type MountedApp, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1440, height: 900 });
  dom.localStorage.clear();
});

const T = 1_760_000_000_000;
const PAGE = "/missions/msn_1";
const BESIDE = "/chat/ses_1?pane=mission:msn_1";
const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
const talk = WIRE["/sessions/ses_1/turns"] as { session: Record<string, unknown> };
const TITLE = String(shown.mission.title);
const CARD: MissionCard = { mark: "working", title: TITLE, state: "Working" };
const TOLD = { id: "e1", gatewayId: "web:dashboard", chatId: "web-1", kind: "note", audience: "ui", text: "It started.", at: T + 1_000, agentId: "nouva", details: { mission: "msn_1", card: CARD } };
/** The chat with the mission's card in it, and the mission asked about in a chat of its own. */
const both = (mission: Record<string, unknown> = {}, session: Record<string, unknown> = {}) => ({
  "/sessions/ses_1/turns": ok({ ...talk, session: { ...talk.session, ...session }, events: [TOLD] }),
  "/sessions/ses_1/live": ok({ turn: null, jobs: [] }),
  [PAGE]: ok({ ...shown, asks: { chatId: "about-msn_1-usr_1" }, mission: { ...shown.mission, ...mission } }),
});

const page = () => dom.document.body as unknown as HTMLElement;
const one = <E extends HTMLElement = HTMLElement>(selector: string, host: ParentNode = page()) => host.querySelector<E>(selector);
const words = (selector: string) => one(selector)?.textContent ?? "";
const pane = () => one('[data-pane-kind="mission"]');
const conversation = () => one('[role="region"][aria-label="Conversation"]');
const askButton = () => one<HTMLButtonElement>("[data-mission-body] [data-ask-agent]");
const focused = () => dom.document.activeElement as unknown as HTMLElement;
const opened = () => eventually(() => one("[data-mission-body] h1") !== null, 4_000, "the mission's page in the pane");

/** The chat with the mission's page open beside it (or over it, on a phone). */
const beside = (during: (host: HTMLElement, app: MountedApp) => Promise<void>) =>
  renderPage(BESIDE, async (host, app) => {
    await opened();
    await during(host, app);
  });

describe("a mission's page beside its chat", () => {
  test("Open on its card brings it there, by its address, under its name and whose it is", async () => {
    answer(both());
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (host, app) => {
      await eventually(() => one("button[data-mission-open]", host) !== null, 4_000, "the card");
      seen.before = pane() === null;
      one("button[data-mission-open]", host)!.click();
      await opened();
      seen.address = [app.location(), app.search().pane];
      seen.id = pane()!.getAttribute("data-mission-pane");
      seen.bar = [words("[data-pane-title]"), words("[data-pane-line]")];
      seen.name = words("[data-mission-body] h1");
      seen.own = one("[data-pane-bar] a[data-mission-page]")!.getAttribute("href");
      // The list is not where it was opened from.
      seen.back = [...one("[data-mission-body]")!.querySelectorAll("a")].filter((link) => link.getAttribute("href") === "/dashboard/missions").length;
      seen.chat = conversation()!.textContent!.includes("is the disk full?");
    });
    expect(seen).toEqual({ before: true, address: ["/chat/ses_1", "mission:msn_1"], id: "msn_1", bar: [TITLE, "Mission · Nouva"], name: TITLE, own: "/dashboard/missions/msn_1", back: 0, chat: true });
  });

  test("what is written in the chat says it is open, and Close puts it away", async () => {
    answer(both());
    const posted = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "turn_9", agentId: "nouva", text: "and this?" }) });
    const sent = () => posted.posts.filter((post) => post.path === "/chat/send").map((post) => post.body);
    let left: unknown = "";
    try {
      await beside(async (_host, app) => {
        type(boxIn(conversation())!, "and this?");
        await eventually(() => sendIn(conversation())?.disabled === false, 2_000, "the send button");
        sendIn(conversation())!.click();
        await eventually(() => sent().length === 1, 3_000, "the message sent");
        one("[data-pane-bar] [data-close]")!.click();
        await eventually(() => pane() === null, 2_000, "the pane away");
        left = [app.location(), app.search().pane ?? null];
      });
    } finally {
      posted.restore();
    }
    expect(sent()).toEqual([{ text: "and this?", sessionId: "ses_1", open: { kind: "mission", id: "msn_1" } }]);
    expect(left).toEqual(["/chat/ses_1", null]);
  });

  test("its tabs are the pane's own: the address stays the chat's", async () => {
    answer(both());
    const seen: Record<string, unknown> = {};
    await beside(async (_host, app) => {
      const tab = [...one("[data-mission-body]")!.querySelectorAll<HTMLElement>('[role="tab"]')].find((each) => each.textContent === "Details")!;
      tab.click();
      await eventually(() => one("[data-mission-body] [data-details]") !== null, 2_000, "its details");
      seen.search = app.search();
    });
    expect(seen).toEqual({ search: { pane: "mission:msn_1" } });
  });

  test("deleted there, the pane goes and the chat stays", async () => {
    answer(both({ status: "done", seen: "done", endedAt: T + 60_000 }));
    const posted = recordPosts({ "/missions/msn_1/delete": ok({ ok: true }) });
    let left: unknown = "";
    try {
      await beside(async (_host, app) => {
        const named = (host: ParentNode, label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === label);
        named(one("[data-mission-body] [data-actions]")!, "Delete")!.click();
        await eventually(() => one("dialog[open]") !== null, 2_000, "the question");
        named(one("dialog[open]")!, "Delete it")!.click();
        await eventually(() => pane() === null, 3_000, "the pane away");
        left = [app.location(), app.search().pane ?? null];
      });
    } finally {
      posted.restore();
    }
    expect(left).toEqual(["/chat/ses_1", null]);
  });

  test("one that is not there says so, in the bar too, and leads nowhere", async () => {
    answer({ ...both(), [PAGE]: { status: 404, body: { error: "no such mission: msn_1" } } });
    const seen: Record<string, unknown> = {};
    await renderPage(BESIDE, async () => {
      await eventually(() => words("[data-mission-body]").includes("No such mission"), 4_000, "that it is not there");
      seen.bar = [words("[data-pane-title]"), words("[data-pane-line]")];
      seen.links = [...pane()!.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    });
    expect(seen).toEqual({ bar: ["Not here any more", ""], links: [] });
  });

  test("one that could not be read is not said to be gone", async () => {
    answer({ ...both(), [PAGE]: { status: 500, body: { error: "disk I/O error" } } });
    let title = "";
    await renderPage(BESIDE, async () => {
      await eventually(() => words("[data-pane-title]") === "Not opened", 4_000, "that it was not opened");
      title = words("[data-mission-body]");
    });
    expect(title).not.toContain("No such mission");
  });
});

describe("Ask, on a mission's page beside a chat", () => {
  test("leads to that chat's box where it is with the mission's own agent, with no second chat over it", async () => {
    answer(both());
    const seen: Record<string, unknown> = {};
    await beside(async () => {
      seen.panels = page().querySelectorAll('[data-drawer][aria-label="Chat with Nouva"], [data-sheet][aria-label="Chat with Nouva"]').length;
      askButton()!.click();
      await eventually(() => focused() === boxIn(conversation()), 2_000, "the focus in the chat's box");
      seen.panel = one("[data-ask-panel]") !== null;
    });
    expect(seen).toEqual({ panels: 0, panel: false });
  });

  test.each([
    ["with another agent", { agentId: "nix" }],
    ["only read here, a chat app's", { writable: false }],
  ])("opens a chat of its own beside one %s", async (_name, session) => {
    answer(both({}, session));
    let title = "";
    await beside(async () => {
      askButton()!.click();
      await eventually(() => one("[data-ask-panel]") !== null, 3_000, "the panel");
      title = words("[data-ask-panel] h2");
    });
    expect(title).toBe("Chat with Nouva");
  });

  test("on a phone the page is the whole screen, and Ask floats its chat over it", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(both());
    const seen: Record<string, unknown> = {};
    await beside(async () => {
      seen.pane = pane()!.getAttribute("data-pane");
      seen.back = one("[data-pane-bar] [data-to-chat]")!.getAttribute("aria-label");
      // The page there is the page itself: a link to it would lead away from the chat for nothing.
      seen.own = one("a[data-mission-page]") !== null;
      await eventually(() => one('[data-page-chat="minimized"]') !== null, 3_000, "the chat's field over it");
      askButton()!.click();
      await eventually(() => one('[data-page-chat="floating"]') !== null, 3_000, "the chat over it");
      seen.chat = one('[data-page-chat="floating"]')!.getAttribute("aria-label");
      seen.panel = one("[data-ask-panel]") !== null;
    });
    expect(seen).toEqual({ pane: "full", back: "Back to the chat", own: false, chat: "Chat with Nouva", panel: false });
  });

  test("and over another agent's chat on a phone it is a sheet of its own", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(both({}, { agentId: "nix" }));
    let label = "";
    await beside(async () => {
      askButton()!.click();
      await eventually(() => one("[data-sheet][data-open] [data-ask-panel]") !== null, 3_000, "the sheet");
      label = one("[data-sheet][data-open]")!.getAttribute("aria-label") ?? "";
    });
    expect(label).toBe("Chat with Nouva");
  });
});
