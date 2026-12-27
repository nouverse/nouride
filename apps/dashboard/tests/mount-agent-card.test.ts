/**
 * An agent's card in a chat, rendered against a stand-in for the daemon: opened by a press on the agent's cat, on its
 * name over a message, or on its tag in someone's words; closed by Escape, by a press outside it, or by the same
 * press again; under what was pressed from a tablet's width up and a sheet on a phone; saying what the agent is doing
 * now, and again when that changes while the card is open.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { cardWords } from "@/commons/components/agents/AgentCard";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const ok = (body: unknown) => ({ status: 200, body });
const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const TURNS = WIRE["/sessions/ses_1/turns"] as { turns: Record<string, unknown>[] } & Record<string, unknown>;
const MIN = 60_000;
const doing = (over: Record<string, unknown> = {}) => ({ activity: "idle", working: [], jobs: 0, missions: 0, missionsWaiting: 0, waiting: 0, unavailable: null, workingSince: null, lastWorkedAt: null, ...over });
const agent = (id: string, displayName: string, over: Record<string, unknown> = {}) => ({ ...STATUS.agents[0]!, id, displayName, headline: null, activity: doing(), ...over });
const NOX_AT_WORK = () => doing({ activity: "working", working: [{ gatewayId: "telegram:nox", chatId: "9" }], workingSince: Date.now() - 2 * MIN });

/** A chat with Nouva, the orchestrator, in which the person named Nox and Nouva's answer names it too. */
function chat(nox: Record<string, unknown> = NOX_AT_WORK(), agents?: Record<string, unknown>[]) {
  const both = [agent("nouva", "Nouva", { headline: "Runs the box", activity: doing({ lastWorkedAt: Date.now() - 3 * MIN }) }), agent("nox", "Nox", { headline: "Checks what ships", activity: nox })];
  return {
    "/status": ok({ ...STATUS, orchestrator: "nouva", agents: agents ?? both }),
    "/sessions/ses_1/live": ok({ turn: null, jobs: [] }),
    "/sessions/ses_1/turns": ok({ ...TURNS, turns: [{ ...TURNS.turns[0]!, prompt: "ask @nox whether the disk is full", reply: "No. 40% used, says @nox." }] }),
    "/turns/turn_1": { status: 404, body: { error: "no record" } },
  };
}

const at = (host: HTMLElement) => {
  const body = host.ownerDocument.body;
  const card = () => body.querySelector<HTMLElement>("[data-agent-card]");
  return {
    ready: () => eventually(() => (host.querySelector('[data-agent="nouva"]')?.textContent ?? "").includes("40% used") && host.querySelector('[data-agent-tag="nox"]') !== null, 4_000, "the conversation"),
    openers: (agentId: string) => [...host.querySelectorAll<HTMLButtonElement>(`button[data-agent-card-open="${agentId}"]`)],
    card,
    /** The card as a person reads it: whose, in what, and each of its parts. */
    read: () => {
      const one = card();
      if (!one) return null;
      const dialog = one.closest('[role="dialog"]');
      return {
        agent: one.dataset.agentCard,
        dialog: dialog?.getAttribute("aria-label") ?? null,
        chip: one.querySelector("[data-orchestrator-chip]")?.textContent?.trim() ?? null,
        tag: one.querySelector(".font-mono")?.textContent,
        headline: one.querySelector("p")?.textContent,
        state: [...one.querySelectorAll<HTMLElement>("[data-agent-card-state] [data-agent-state]")].map((pill) => [pill.dataset.agentState, pill.textContent]),
        words: one.querySelector("[data-agent-card-state] > span:last-child")?.textContent,
        links: [...one.querySelectorAll("a")].map((link) => [link.textContent?.trim(), link.getAttribute("href")]),
        buttons: one.querySelectorAll("button").length,
      };
    },
    shown: (agentId: string) => eventually(() => card()?.dataset.agentCard === agentId, 3_000, `${agentId}'s card`),
    gone: () => eventually(() => card() === null, 3_000, "the card closed"),
  };
};

describe("an agent's card in a chat", () => {
  test("opens from the agent's name, its cat and its tag; says who it is and what it does now; one button, to its page", async () => {
    answer(chat());
    await renderPage("/chat/ses_1", async (host) => {
      const page = at(host);
      await page.ready();
      // Nothing of a card is drawn until something is pressed.
      expect([page.card(), host.ownerDocument.body.querySelector('[role="dialog"][aria-label="Nouva"]')]).toEqual([null, null]);
      // Over its answer: the cat, named for whoever cannot see it, then the name.
      const [cat, name] = page.openers("nouva");
      expect([cat!.getAttribute("aria-label"), cat!.querySelector("canvas") !== null, name!.textContent, name!.getAttribute("aria-haspopup")]).toEqual(["About Nouva", true, "Nouva", "dialog"]);
      name!.click();
      await page.shown("nouva");
      expect(page.read()).toEqual({
        agent: "nouva",
        dialog: "Nouva",
        chip: "Orchestrator",
        tag: "@nouva",
        headline: "Runs the box",
        state: [["idle", "Idle"]],
        words: "Last worked 3 min ago",
        links: [["Open Nouva's page", "/dashboard/agents/nouva"]],
        buttons: 0,
      });
      expect(page.card()!.textContent).toContain("Nouva");
      // At this width it is a panel under what was pressed, not a phone's sheet.
      expect(page.card()!.closest('[role="dialog"]')!.querySelector("[data-sheet-grab]")).toBeNull();
      expect(name!.getAttribute("aria-expanded")).toBe("true");
      // The same press again closes it.
      name!.click();
      await page.gone();
      expect(name!.getAttribute("aria-expanded")).toBe("false");
      // The cat opens the same card.
      cat!.click();
      await page.shown("nouva");
      expect(page.read()?.dialog).toBe("Nouva");
      cat!.click();
      await page.gone();
      // A tag: in the person's words and in the answer, each the tagged agent's card. Nox is at work elsewhere.
      const tags = page.openers("nox");
      expect(tags.map((tag) => [tag.textContent, tag.dataset.agentTag])).toEqual([["@nox", "nox"], ["@nox", "nox"]]);
      tags[0]!.click();
      await page.shown("nox");
      expect(page.read()).toMatchObject({ agent: "nox", dialog: "Nox", chip: null, tag: "@nox", headline: "Checks what ships", state: [["working", "Working"]], words: "In Telegram, 2 min", links: [["Open Nox's page", "/dashboard/agents/nox"]] });
    });
  });

  test("under what was pressed it takes the focus once it is placed, never while it is still hidden; closed, the focus is back on what was pressed", async () => {
    answer(chat());
    // What asks for the focus inside a card, with whether the card was hidden at that moment: a browser gives no focus
    // to what is hidden, and a stand-in for one does, so the moment is what is read.
    const proto = dom.window.HTMLElement.prototype as unknown as { focus: (this: HTMLElement, ...rest: unknown[]) => void };
    const real = proto.focus;
    const asked: [string, string][] = [];
    proto.focus = function (this: HTMLElement, ...rest: unknown[]) {
      const dialog = this.closest<HTMLElement>('[role="dialog"]');
      if (dialog?.querySelector("[data-agent-card]")) asked.push([(this.textContent ?? "").trim(), dialog.style.visibility]);
      return real.apply(this, rest);
    };
    try {
      await renderPage("/chat/ses_1", async (host) => {
        const page = at(host);
        await page.ready();
        const name = page.openers("nouva")[1]!;
        name.click();
        await page.shown("nouva");
        await eventually(() => asked.length > 0, 2_000, "the card asked for the focus");
        expect(asked).toEqual([["Open Nouva's page", ""]]);
        expect(host.ownerDocument.activeElement?.textContent?.trim()).toBe("Open Nouva's page");
        host.ownerDocument.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
        await page.gone();
        await eventually(() => host.ownerDocument.activeElement === name, 2_000, "the focus back on the name");
      });
    } finally {
      proto.focus = real;
    }
  });

  test("closes by Escape and by a press outside it, and a press on another agent shows that one in its place", async () => {
    answer(chat());
    await renderPage("/chat/ses_1", async (host) => {
      const page = at(host);
      await page.ready();
      const body = host.ownerDocument.body;
      const name = page.openers("nouva")[1]!;
      name.click();
      await page.shown("nouva");
      host.ownerDocument.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
      await page.gone();
      name.click();
      await page.shown("nouva");
      // A press inside it is not a press outside.
      page.card()!.dispatchEvent(new dom.Event("pointerdown", { bubbles: true }) as unknown as Event);
      expect(page.card()?.dataset.agentCard).toBe("nouva");
      body.dispatchEvent(new dom.Event("pointerdown", { bubbles: true }) as unknown as Event);
      await page.gone();
      // Another agent pressed while one is open: the press is outside the first, and opens the second.
      name.click();
      await page.shown("nouva");
      const tag = page.openers("nox")[0]!;
      tag.dispatchEvent(new dom.Event("pointerdown", { bubbles: true }) as unknown as Event);
      tag.click();
      await page.shown("nox");
      await eventually(() => body.querySelectorAll("[data-agent-card]").length === 1, 3_000, "one card");
    });
  });

  test("says what the agent is doing now: read again while it is open", async () => {
    answer(chat());
    await renderPage("/chat/ses_1", async (host) => {
      const page = at(host);
      await page.ready();
      page.openers("nox")[0]!.click();
      await page.shown("nox");
      expect([page.read()?.state, page.read()?.words]).toEqual([[["working", "Working"]], "In Telegram, 2 min"]);
      // Its turn ends while the card is open.
      answer(chat(doing({ lastWorkedAt: Date.now() })));
      await eventually(() => page.read()?.words === "Last worked just now", 9_000, "the card, read again");
      expect(page.read()?.state).toEqual([["idle", "Idle"]]);
    });
  }, 20_000);

  test("on a phone it is a sheet from the foot, named by its head and closed by it", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(chat());
    await renderPage("/chat/ses_1", async (host) => {
      const page = at(host);
      await page.ready();
      page.openers("nouva")[1]!.click();
      await page.shown("nouva");
      const dialog = page.card()!.closest<HTMLElement>('[role="dialog"]')!;
      // A sheet has a line to grab and a close in its head; the card under a name has neither.
      expect([dialog.getAttribute("aria-label"), dialog.querySelector("[data-sheet-grab]") !== null]).toEqual(["Nouva", true]);
      const close = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close Nouva"]')!;
      expect(page.read()).toMatchObject({ agent: "nouva", chip: "Orchestrator", words: "Last worked 3 min ago", links: [["Open Nouva's page", "/dashboard/agents/nouva"]] });
      close.click();
      await page.gone();
    });
  });

  test("an agent the box no longer has opens nothing: its name stays as it was written", async () => {
    // The conversation is Nouva's, and Nouva is gone: only Nox is left.
    answer(chat(doing(), [agent("nox", "Nox")]));
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => (host.querySelector('[data-agent="nouva"]')?.textContent ?? "").includes("40% used") && host.querySelector('[data-agent-tag="nox"]') !== null, 4_000, "the conversation");
      expect(host.querySelectorAll('[data-agent-card-open="nouva"]')).toHaveLength(0);
      expect(host.querySelector('[data-agent="nouva"]')!.textContent).toContain("nouva");
      // Nox is still an agent: its tag still opens its card.
      expect(host.querySelectorAll('button[data-agent-card-open="nox"]').length).toBe(2);
    });
  });
});

describe("the words beside the card's pill", () => {
  const NOW = 1_800_000_000_000;
  const of = (activity: Record<string, unknown>, state = "running") => cardWords({ state, activity: doing(activity) as never }, NOW);
  const chatAt = (gatewayId: string, chatId = "1") => ({ gatewayId, chatId });

  test("at work: where, and for how long since its oldest turn began", () => {
    expect(of({ activity: "working", working: [chatAt("telegram:nouva")], workingSince: NOW - 2 * MIN })).toBe("In Telegram, 2 min");
    expect(of({ activity: "working", working: [chatAt("web:dashboard")], workingSince: NOW - 20_000 })).toBe("In the dashboard, less than a minute");
    // An app a person connected talks to it in a conversation of the app's, which is no page of the dashboard's.
    expect(of({ activity: "working", working: [chatAt("web:app", "mcp-1")], workingSince: NOW - MIN })).toBe("In a connected app, 1 min");
    expect(of({ activity: "working", working: [chatAt("telegram:nouva"), chatAt("discord:nouva")], workingSince: NOW - 3 * 60 * MIN })).toBe("In 2 chats, 3 h");
    // A mission's turn is the mission, not a chat; a job with no turn has no start to count from.
    expect(of({ activity: "working", working: [chatAt("web:mission", "msn_1")], missions: 1, workingSince: NOW - 5 * MIN })).toBe("On 1 mission, 5 min");
    expect(of({ activity: "working", jobs: 2 })).toBe("2 background jobs");
    expect(of({ activity: "working", working: [chatAt("whatsapp:box")], jobs: 1, missions: 2, workingSince: NOW - MIN })).toBe("In WhatsApp, 1 background job, on 2 missions, 1 min");
  });

  test("not at work: when it last worked, what waits on a person, why it cannot work, what asleep means", () => {
    expect(of({ lastWorkedAt: NOW - 3 * MIN })).toBe("Last worked 3 min ago");
    expect(of({ lastWorkedAt: NOW - 2 * 24 * 60 * MIN })).toBe("Last worked 2 days ago");
    // Never worked, or a daemon that does not say: no time is made up.
    expect(of({})).toBe("Awake, nothing running");
    expect(of({ activity: "waiting", waiting: 2 })).toBe("2 approvals waiting on a person");
    expect(of({ unavailable: "its model's provider has no credential", lastWorkedAt: NOW - MIN })).toBe("Its model's provider has no credential");
    expect(of({ activity: "asleep", lastWorkedAt: NOW - MIN }, "paused")).toBe("Takes no work from anywhere until someone wakes it");
    // Before its activity is read: its pack's state alone.
    expect(cardWords({ state: "running" }, NOW)).toBe("Awake, nothing running");
  });
});
