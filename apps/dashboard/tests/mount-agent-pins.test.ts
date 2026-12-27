/**
 * The Agents page's pins, rendered against a stand-in for the daemon: the orchestrator first and locked there, the
 * pinned in their order with a grip each, the others A to Z; a pin, an unpin and a drag each sending the whole list
 * of pinned agents, drawn where it lands before the daemon answers, on this page and in Chats; the full state; and
 * that whoever is signed in has pins of their own to change.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { onClass } from "./borrowed-globals.ts";
import { answer, dom, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const BASE = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const doing = (over: Record<string, unknown> = {}) => ({ activity: "idle", working: [], jobs: 0, missions: 0, missionsWaiting: 0, waiting: 0, unavailable: null, ...over });

/** Seven agents by the name a person reads, and what each is doing. */
const TEAM: Record<string, { name: string; activity: Record<string, unknown>; state?: string }> = {
  nouva: { name: "Nouva", activity: doing({ activity: "working", working: [{ gatewayId: "telegram:nouva", chatId: "1" }] }) },
  zed: { name: "Zed", activity: doing({ activity: "waiting", waiting: 1 }) },
  milo: { name: "Milo", activity: doing() },
  abe: { name: "Abe", activity: doing({ unavailable: "No key set" }) },
  kuro: { name: "Kuro", activity: doing({ activity: "asleep" }), state: "paused" },
  nix: { name: "Nix", activity: doing() },
  wren: { name: "Wren", activity: doing() },
};

/** `/status` as the daemon answers an account that pinned `pins`: the orchestrator, the pinned, the others A to Z. */
function box(pins: string[], team: typeof TEAM = TEAM): Record<string, unknown> {
  const others = Object.keys(team).filter((id) => id !== "nouva" && !pins.includes(id)).sort((a, b) => team[a]!.name.localeCompare(team[b]!.name));
  const agents = ["nouva", ...pins, ...others].map((id) => ({ ...BASE.agents[0]!, id, displayName: team[id]!.name, model: "m1", state: team[id]!.state ?? "running", activity: team[id]!.activity }));
  return { ...BASE, orchestrator: "nouva", pins: { ids: pins, limit: 11 }, agents };
}

/** Every POST from here on, kept unanswered until the test lets it go: what the page draws while the daemon has not said. */
function holdPosts() {
  const spy = globalThis.fetch;
  const held: { path: string; body: unknown; release: (status?: number, body?: unknown) => void }[] = [];
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (init?.method !== "POST") return (spy as typeof fetch)(input as RequestInfo, init);
    const path = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost").pathname.replace(/^\/api\/control/, "");
    return new Promise<Response>((resolve) => {
      held.push({
        path,
        body: JSON.parse(String(init.body ?? "null")),
        release: (status = 200, body: unknown = { ok: true }) => resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })),
      });
    });
  }) as typeof fetch;
  return { held, restore: () => void (globalThis.fetch = spy) };
}

const page = (host: HTMLElement) => {
  const rowsIn = (part: "pinned" | "others") => [...host.querySelectorAll<HTMLElement>(`[data-agents-${part}] [data-agent-row]`)].map((row) => row.dataset.agentRow);
  return {
    ready: (rows: number) => eventually(() => host.querySelectorAll("[data-agent-row]").length === rows, 3_000, `${rows} rows`),
    pinned: () => rowsIn("pinned"),
    others: () => rowsIn("others"),
    heading: (part: "pinned" | "others") => host.querySelector(`[data-agents-${part}] h2`)?.textContent?.replace(/\s+/g, " ").trim(),
    pin: (id: string) => host.querySelector<HTMLButtonElement>(`[data-pin="${id}"]`)!,
    grip: (id: string) => host.querySelector<HTMLButtonElement>(`[data-grip="${id}"]`)!,
    /** The office's cats, in their seats' order, by name. */
    cats: () => [...host.querySelectorAll<HTMLButtonElement>("[data-office] button[aria-pressed]")].map((cat) => cat.getAttribute("aria-label")?.split(",")[0]),
    pins: () => [...host.querySelectorAll<HTMLButtonElement>("[data-pin]")].map((button) => [button.dataset.pin, button.getAttribute("aria-pressed"), button.getAttribute("aria-label"), button.disabled]),
  };
};

describe("the Agents page's pins", () => {
  test("the orchestrator leads, locked there; the pinned follow in their order, each with a grip; the others A to Z", async () => {
    answer({ "/status": ok(box(["zed", "milo"])) });
    await renderPage("/agents", async (host) => {
      const at = page(host);
      await at.ready(7);
      expect([at.heading("pinned"), at.pinned()]).toEqual(["Pinned 2 of 11", ["nouva", "zed", "milo"]]);
      expect([at.heading("others"), at.others()]).toEqual(["Others A to Z", ["abe", "kuro", "nix", "wren"]]);
      // The orchestrator is never pinned or unpinned, and never dragged: a crown stands where the grip would.
      const lead = host.querySelector<HTMLElement>('[data-agent-row="nouva"]')!;
      expect(lead.querySelector("[data-lead-lock]")?.getAttribute("title")).toBe("The orchestrator is always first");
      expect([lead.querySelector("[data-pin]"), lead.querySelector("[data-grip]"), lead.closest("[data-reorder-key]")]).toEqual([null, null, null]);
      expect([...host.querySelectorAll("[data-orchestrator-chip]")].map((chip) => chip.textContent)).toEqual(["Orchestrator"]);
      expect(at.pins()).toEqual([
        ["zed", "true", "Unpin Zed", false],
        ["milo", "true", "Unpin Milo", false],
        ["abe", "false", "Pin Abe", false],
        ["kuro", "false", "Pin Kuro", false],
        ["nix", "false", "Pin Nix", false],
        ["wren", "false", "Pin Wren", false],
      ]);
      expect([...host.querySelectorAll<HTMLButtonElement>("[data-grip]")].map((grip) => [grip.dataset.grip, grip.title, grip.disabled])).toEqual([["zed", "Drag to reorder", false], ["milo", "Drag to reorder", false]]);
      expect(host.querySelector("[data-pins-full]")).toBeNull();
    });
  });

  test("a pin puts the agent last among the pinned and an unpin takes it out: the whole list sent, drawn before the daemon answers", async () => {
    answer({ "/status": ok(box(["zed", "milo"])) });
    const posts = holdPosts();
    try {
      await renderPage("/agents", async (host) => {
        const at = page(host);
        await at.ready(7);
        at.pin("kuro").click();
        await eventually(() => posts.held.length === 1, 2_000, "the pin sent");
        expect([posts.held[0]!.path, posts.held[0]!.body]).toEqual(["/agents/pins", { pins: ["zed", "milo", "kuro"] }]);
        // Not answered yet, and Kuro is where it was put.
        expect([at.heading("pinned"), at.pinned(), at.others()]).toEqual(["Pinned 3 of 11", ["nouva", "zed", "milo", "kuro"], ["abe", "nix", "wren"]]);
        expect(at.pin("kuro").getAttribute("aria-label")).toBe("Unpin Kuro");
        // The office over the list seats in the same order at once: Kuro before Abe, whose name sorts first.
        expect(at.cats()).toEqual(["Nouva", "Zed", "Milo", "Kuro", "Abe", "Nix", "Wren"]);
        answer({ "/status": ok(box(["zed", "milo", "kuro"])) });
        posts.held[0]!.release(200, { ok: true, pins: ["zed", "milo", "kuro"] });
        await eventually(() => at.grip("kuro") !== null && !at.pin("zed").disabled, 2_000, "the daemon's list");
        at.pin("zed").click();
        await eventually(() => posts.held.length === 2, 2_000, "the unpin sent");
        expect(posts.held[1]!.body).toEqual({ pins: ["milo", "kuro"] });
        // Unpinned, it is among the others where its name puts it: drawn while the daemon has not answered, and not
        // drawn back by the reading of the list the first pin asked for.
        await eventually(() => at.others().includes("zed"), 2_000, "drawn as unpinned");
        expect([at.heading("pinned"), at.pinned(), at.others()]).toEqual(["Pinned 2 of 11", ["nouva", "milo", "kuro"], ["abe", "nix", "wren", "zed"]]);
        answer({ "/status": ok(box(["milo", "kuro"])) });
        posts.held[1]!.release(200, { ok: true, pins: ["milo", "kuro"] });
      });
    } finally {
      posts.restore();
    }
  });

  test("a pin the daemon refuses goes back where it was, with the words it gave", async () => {
    answer({ "/status": ok(box(["zed"])) });
    const posts = holdPosts();
    try {
      await renderPage("/agents", async (host) => {
        const at = page(host);
        await at.ready(7);
        at.pin("abe").click();
        await eventually(() => at.pinned().includes("abe"), 2_000, "drawn as pinned");
        posts.held[0]!.release(400, { error: "at most 11 agents are pinned", plain: "The pinned agents were not changed: this page is out of date. Reload it and try again." });
        await eventually(() => at.others().includes("abe"), 2_000, "back among the others");
        expect(at.pinned()).toEqual(["nouva", "zed"]);
        expect(host.querySelector('[role="alert"]')?.textContent).toContain("The pinned agents were not changed: this page is out of date. Reload it and try again.");
      });
    } finally {
      posts.restore();
    }
  });

  test("eleven pinned is as many as the office seats: said under the list, and nobody else is pinned until one is unpinned", async () => {
    const many: typeof TEAM = { nouva: TEAM.nouva!, ...Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`a${String(i).padStart(2, "0")}`, { name: `Agent ${String(i).padStart(2, "0")}`, activity: doing() }])) };
    const pinned = Object.keys(many).slice(1, 12);
    answer({ "/status": ok(box(pinned, many)) });
    await renderPage("/agents", async (host) => {
      const at = page(host);
      await at.ready(14);
      expect([at.heading("pinned"), at.pinned().length, at.others()]).toEqual(["Pinned 11 of 11", 12, ["a11", "a12"]]);
      expect(host.querySelector("[data-pins-full]")?.textContent).toBe("11 pinned, as many as the office seats beside Nouva. Unpin one to pin another.");
      expect([at.pin("a11").disabled, at.pin("a11").title, at.pin("a12").disabled]).toEqual([true, "11 are pinned already: unpin one first", true]);
      // The way out is said and open: every pinned one can be unpinned.
      expect(pinned.map((id) => at.pin(id).disabled)).toEqual(pinned.map(() => false));
    });
  });

  test("are whoever is signed in's own: an account that only looks pins, unpins and orders as an admin does", async () => {
    const me = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
    answer({ "/status": ok(box(["zed", "milo"])), "/auth/me": ok({ ...me, role: "viewer", user: { ...me.user, role: "viewer" } }) });
    const posts = holdPosts();
    try {
      await renderPage("/agents", async (host) => {
        const at = page(host);
        await at.ready(7);
        // Who is signed in has arrived: making an agent is an admin's, and is not offered.
        await eventually(() => [...host.querySelectorAll<HTMLButtonElement>("button")].some((button) => button.textContent?.trim() === "New Agent" && button.disabled), 2_000, "who is signed in");
        expect(at.pins().map(([, , , disabled]) => disabled)).toEqual([false, false, false, false, false, false]);
        expect([at.pin("abe").title, at.grip("zed").disabled, at.grip("zed").title]).toEqual(["Pin Abe", false, "Drag to reorder"]);
        at.pin("abe").click();
        await eventually(() => posts.held.length === 1, 2_000, "the pin sent");
        expect([posts.held[0]!.path, posts.held[0]!.body, at.pinned()]).toEqual(["/agents/pins", { pins: ["zed", "milo", "abe"] }, ["nouva", "zed", "milo", "abe"]]);
        answer({ "/status": ok(box(["zed", "milo", "abe"])) });
        posts.held[0]!.release(200, { ok: true, pins: ["zed", "milo", "abe"] });
      });
    } finally {
      posts.restore();
    }
  });

  test("a pin is followed in Chats at once, before the daemon has answered", async () => {
    answer({ "/status": ok(box(["zed"])) });
    const posts = holdPosts();
    try {
      await renderPage("/agents", async (host) => {
        const at = page(host);
        await at.ready(7);
        at.pin("milo").click();
        await eventually(() => posts.held.length === 1, 2_000, "the pin sent");
        host.querySelector<HTMLElement>('nav[aria-label="Menu"] a[href="/dashboard/chat"]')!.click();
        const line = () => host.querySelector('aside[aria-label="Chats"] [data-under-pinned]');
        await eventually(() => line() !== null, 3_000, "the list of chats");
        const kept: string[] = [];
        for (let row = line()!.previousElementSibling; row; row = row.previousElementSibling) kept.unshift(row.querySelector(".truncate.font-display")?.textContent?.trim() ?? "");
        expect(kept).toEqual(["Nouva", "Zed", "Milo"]);
        posts.held[0]!.release(200, { ok: true, pins: ["zed", "milo"] });
      });
    } finally {
      posts.restore();
    }
  });

  test("a tab or a search narrows the list in its order, each agent under one tab, and while it does nothing is dragged", async () => {
    answer({ "/status": ok(box(["wren", "milo"])) });
    await renderPage("/agents", async (host) => {
      const at = page(host);
      await at.ready(7);
      const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      // The pill's own words, each state under its own tab, and counts that add up to All.
      expect(tabs().map((tab) => tab.textContent)).toEqual(["All7", "Working1", "Waiting for you1", "Idle3", "Asleep1", "Unavailable1"]);
      const find = host.querySelector<HTMLInputElement>('input[aria-label="Find an agent"]')!;
      type(find, "n");
      // Found in this account's order: Wren, pinned, before Nix, whose name sorts first.
      await eventually(() => host.querySelectorAll("[data-agent-row]").length === 3, 2_000, "the search");
      expect([at.pinned(), at.others()]).toEqual([["nouva", "wren"], ["nix"]]);
      // A place among the rows shown is not a place among the pinned: the grip says how to get it back.
      expect([at.grip("wren").disabled, at.grip("wren").title]).toEqual([true, "Show every agent to change the order"]);
      // A pin is not a place: it is pressed all the same, and the count is of every pinned agent.
      expect([at.pin("nix").disabled, at.pin("wren").disabled, at.heading("pinned")]).toEqual([false, false, "Pinned 2 of 11"]);
      type(find, "");
      await at.ready(7);
      expect(at.grip("wren").disabled).toBe(false);
      tabs()[1]!.click();
      await eventually(() => host.querySelectorAll("[data-agent-row]").length === 1, 2_000, "the Working tab");
      expect([at.pinned(), at.others()]).toEqual([["nouva"], []]);
      tabs()[2]!.click();
      await eventually(() => host.querySelector('[data-agent-row="zed"]') !== null, 2_000, "the Waiting for you tab");
      expect([at.pinned(), at.others()]).toEqual([[], ["zed"]]);
      tabs()[3]!.click();
      await eventually(() => host.querySelectorAll("[data-agent-row]").length === 3, 2_000, "the Idle tab");
      expect([at.pinned(), at.others(), at.grip("wren").disabled]).toEqual([["wren", "milo"], ["nix"], true]);
    });
  });
});

describe("a drag among the pinned", () => {
  let restore: () => void;

  // Rows a hundred pixels tall, one under the other, as a browser lays them out: the DOM here has no layout.
  beforeEach(() => {
    const proto = (dom.window as unknown as { HTMLElement: { prototype: HTMLElement } }).HTMLElement.prototype;
    const real = proto.getBoundingClientRect;
    restore = onClass(proto, {
      getBoundingClientRect() {
        if (this.dataset?.reorderKey === undefined || !this.parentElement) return real.call(this);
        const at = [...this.parentElement.children].indexOf(this);
        return { top: at * 100, bottom: at * 100 + 100, height: 100, left: 0, right: 300, width: 300, x: 0, y: at * 100 } as DOMRect;
      },
    });
  });
  afterEach(() => restore());

  test("by the grip's arrow keys and by the pointer, each sends the pinned in their new order; nothing goes above the orchestrator", async () => {
    answer({ "/status": ok(box(["zed", "milo", "kuro"])) });
    const posts = holdPosts();
    try {
      await renderPage("/agents", async (host) => {
        const at = page(host);
        await at.ready(7);
        const view = dom.window as unknown as { MouseEvent: typeof MouseEvent; KeyboardEvent: typeof KeyboardEvent };
        // The list that is dragged in holds the pinned alone: the orchestrator's row is outside it.
        expect([...host.querySelectorAll<HTMLElement>("[data-reorder-key]")].map((row) => row.dataset.reorderKey)).toEqual(["zed", "milo", "kuro"]);
        at.grip("zed").dispatchEvent(new view.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        await eventually(() => posts.held.length === 1, 2_000, "the move sent");
        expect([posts.held[0]!.path, posts.held[0]!.body]).toEqual(["/agents/pins", { pins: ["milo", "zed", "kuro"] }]);
        await eventually(() => at.pinned().join() === "nouva,milo,zed,kuro", 2_000, "the move drawn, before the daemon answers");
        // The first of them has nowhere to go up to: the orchestrator's place is not one of theirs.
        at.grip("milo").dispatchEvent(new view.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
        answer({ "/status": ok(box(["milo", "zed", "kuro"])) });
        posts.held[0]!.release(200, { ok: true, pins: ["milo", "zed", "kuro"] });
        await eventually(() => at.pinned().join() === "nouva,milo,zed,kuro" && !at.grip("kuro").disabled, 2_000, "the daemon's list");
        expect(posts.held).toHaveLength(1);
        // Held by its grip from the third row and let go over the first.
        const pointer = (kind: string, target: EventTarget, clientY: number) => target.dispatchEvent(new view.MouseEvent(kind, { clientY, button: 0, bubbles: true }));
        pointer("pointerdown", at.grip("kuro"), 250);
        await eventually(() => host.querySelector('[data-reorder-key="kuro"]')?.hasAttribute("data-held") === true, 2_000, "Kuro held");
        pointer("pointermove", dom.window as unknown as EventTarget, 20);
        await eventually(() => (host.querySelector<HTMLElement>('[data-reorder-key="kuro"]')?.style.transform ?? "") === "translateY(-230px)", 2_000, "Kuro following the pointer");
        pointer("pointerup", dom.window as unknown as EventTarget, 20);
        await eventually(() => posts.held.length === 2, 2_000, "the drag sent");
        expect(posts.held[1]!.body).toEqual({ pins: ["kuro", "milo", "zed"] });
        await eventually(() => at.pinned().join() === "nouva,kuro,milo,zed", 2_000, "the drag drawn, before the daemon answers");
        answer({ "/status": ok(box(["kuro", "milo", "zed"])) });
        posts.held[1]!.release(200, { ok: true, pins: ["kuro", "milo", "zed"] });
      });
    } finally {
      posts.restore();
    }
  });
});

describe("a long list of others", () => {
  /** The orchestrator and forty others, a0 to a39, none pinned. */
  const many = () => {
    const team: typeof TEAM = { nouva: TEAM.nouva! };
    for (let i = 0; i < 40; i++) team[`a${String(i).padStart(2, "0")}`] = { name: `Agent ${String(i).padStart(2, "0")}`, activity: doing() };
    return box([], team);
  };

  test("draws twenty, then fifteen more a press, then the last; a search or a tab draws everything it leaves", async () => {
    answer({ "/status": ok(many()) });
    await renderPage("/agents", async (host) => {
      const at = page(host);
      const more = () => host.querySelector<HTMLButtonElement>("[data-others-more]");
      await at.ready(21);
      expect(at.others().length).toBe(20);
      expect(more()?.textContent).toBe("Show 15 more (20 left)");
      more()!.click();
      await at.ready(36);
      expect(more()?.textContent).toBe("Show the last 5");
      more()!.click();
      await at.ready(41);
      expect(more()).toBeNull();
    });
  });

  test("a search finds an agent past the first twenty, with no button in the way", async () => {
    answer({ "/status": ok(many()) });
    await renderPage("/agents", async (host) => {
      const at = page(host);
      await at.ready(21);
      await type(host.querySelector<HTMLInputElement>('input[placeholder="Find an agent"]')!, "Agent 39");
      await eventually(() => at.others().length === 1, 3_000, "the one that matches");
      expect(at.others()).toEqual(["a39"]);
      // A search that leaves more than twenty draws them all: what it found is never behind the button.
      await type(host.querySelector<HTMLInputElement>('input[placeholder="Find an agent"]')!, "Agent");
      await eventually(() => at.others().length === 40, 3_000, "all forty that match");
      expect(host.querySelector("[data-others-more]")).toBeNull();
    });
  });

  test("a search finds an agent by what it is for, in another form of the word than its headline has", async () => {
    const listed = many() as { agents: Record<string, unknown>[] };
    listed.agents = listed.agents.map((agent) => ({ ...agent, headline: agent.id === "a31" ? "Financial Strategist & Markets Analyst" : "Assistant" }));
    answer({ "/status": ok(listed) });
    await renderPage("/agents", async (host) => {
      const at = page(host);
      await at.ready(21);
      type(host.querySelector<HTMLInputElement>('input[placeholder="Find an agent"]')!, "finance");
      await eventually(() => at.others().length === 1, 3_000, "the one whose work it is");
      expect([at.pinned(), at.others()]).toEqual([[], ["a31"]]);
    });
  });
});
