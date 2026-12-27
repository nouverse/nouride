/**
 * How a mission's page stands still, and what stands in its one box. The box of what it does now is as tall whatever is
 * run, a press on a tab leaves the page where it is read, and a mission that is not at work says why in that same place,
 * with the step it was on marked as left there and not as worked on.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, buttons, press, renderPage, useMountHarness, WIRE, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { waitSaid } from "@/modules/missions/lib/stands";
import type { MissionView, NotesPlan } from "@nouride/wire";

useMountHarness();

const PAGE = "/missions/msn_1";
const T = 1_760_000_000_000;
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
const step = (text: string, state: string) => ({ text, state });
const plan = { task: "t", updatedAt: T, steps: [step("Build it", "done"), step("Prove it", "active"), step("Report", "pending")] } as unknown as NotesPlan;
const record = (mission: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ [PAGE]: { status: 200, body: { ...shown, plan, mission: { ...shown.mission, ...mission }, ...more } } });
const tab = (host: HTMLElement, name: string) => [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((one) => one.textContent?.startsWith(name))!;
const reading = (host: HTMLElement) => host.querySelector('[role="tab"][aria-selected="true"]')?.textContent;

describe("the one box of how it stands", () => {
  const STATES = {
    working: { over: {}, box: null, cat: "laptop", step: "working on it" },
    paused: { over: { status: "waiting", seen: "needs_you", waitKind: "paused", pausedBy: "Rina" }, box: "waits", cat: "waiting", step: "paused here" },
    limit: { over: { status: "waiting", seen: "needs_you", waitKind: "limit", reason: "its limit of 8 hours" }, box: "waits", cat: "waiting", step: "working on it" },
    failed: { over: { status: "failed", seen: "ended", endedAt: T, reason: "gave up: no way to refund it" }, box: "ended", cat: "pushing", step: "ended here" },
    stopped: { over: { status: "stopped", seen: "ended", endedAt: T, reason: "stopped by Rina" }, box: "ended", cat: "pushing", step: "ended here" },
    done: { over: { status: "done", seen: "done", endedAt: T }, box: null, cat: null, step: "working on it" },
  } as const;

  test("in the place of what it does now, over its checklist, with its own cat; the step it was on says what became of it", async () => {
    const seen: Record<string, unknown> = {};
    for (const [state, { over }] of Object.entries(STATES)) {
      answer(record(over));
      await renderPage(PAGE, async (host) => {
        await eventually(() => host.querySelector("[data-checklist]") !== null, 3_000, state);
        const box = host.querySelector<HTMLElement>("#mission-progress [data-stands]");
        const one = box ?? host.querySelector("[data-now]");
        const list = host.querySelector("[data-checklist]")!;
        seen[state] = {
          box: box?.dataset.stands ?? null,
          cat: /(laptop|waiting|pushing)/.exec(one?.querySelector("img")?.getAttribute("src") ?? "")?.[1] ?? null,
          step: list.querySelectorAll("li")[1]?.querySelector(".sr-only")?.textContent?.replace(": ", ""),
          over: one === null || (one.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        };
      });
    }
    expect(seen).toEqual(Object.fromEntries(Object.entries(STATES).map(([state, { box, cat, step: mark }]) => [state, { box, cat, step: mark, over: true }])));
  });

  test("a pause says who, since when, and the step Resume goes on from; with nothing left to number, no number", () => {
    const paused = { ...shown.mission, seen: "needs_you", status: "waiting", waitKind: "paused", pausedBy: "Rina", updatedAt: T } as unknown as MissionView;
    const said = (steps: ReturnType<typeof step>[]) => waitSaid(paused, { steps } as unknown as NotesPlan, T + 12 * 60_000);
    expect(said([step("a", "done"), step("b", "active")]).label).toBe("Paused by Rina · 12 min ago");
    expect(said([step("a", "pending"), step("b", "active")]).said).toEndWith("Resume goes on from step\u00a02.");
    expect(said([step("a", "done"), step("b", "pending")]).said).toEndWith("Resume goes on from step\u00a02.");
    expect(said([step("a", "done")]).said).toEndWith("Resume goes on from where it was.");
    expect(waitSaid(paused, null, T).said).toEndWith("Resume goes on from where it was.");
  });

  test("what it does now is one line of one height, whatever is run, the whole of it a hover away", async () => {
    // Laid out by no one here, so the classes that hold the height are what is read.
    answer(record({ status: "queued", queuedFor: `waits for ${"a very long name ".repeat(12)}` }));
    const seen = { box: "", lines: [] as string[], title: 0 };
    await renderPage(PAGE, async (host) => {
      await eventually(() => host.querySelector("[data-now]") !== null, 3_000, "the box");
      const box = host.querySelector("[data-now]")!;
      seen.box = box.className;
      seen.lines = [...box.querySelectorAll("p")].map((line) => line.className);
      seen.title = box.querySelector("p[title]")!.getAttribute("title")!.length;
    });
    expect(seen.box.split(" ")).toContain("h-[68px]");
    expect(seen.lines).toHaveLength(2);
    for (const line of seen.lines) expect(line.split(" ")).toContain("truncate");
    expect(seen.title).toBeGreaterThan(200);
  });
});

test("what it is seen as wraps on a page narrower than its words, rather than run past its edge", async () => {
  answer(record({ status: "running", seen: "working", answers: [{ question: "Which?", at: T, asked: "meanwhile" }] }));
  let badge = "";
  await renderPage(PAGE, async (host) => {
    const at = () => [...host.querySelectorAll<HTMLElement>("header span")].find((one) => one.textContent === "Working · asked a question" && one.className.includes("border"));
    await eventually(() => at() !== undefined, 3_000, "its badge");
    badge = at()!.className;
  });
  expect(badge.split(" ")).not.toContain("whitespace-nowrap");
  expect(badge.split(" ")).not.toContain("shrink-0");
});

describe("a draft", () => {
  const me = WIRE["/auth/me"] as { user: Record<string, unknown> };
  const READER = { "/auth/me": { status: 200, body: { ...me, role: "viewer", user: { ...me.user, role: "viewer" } } } };

  test("its form takes the place of what it changes, and Cancel puts that back", async () => {
    answer(record({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null, checks: ["true"] }, { brief: "Read this first." }));
    const seen: unknown[] = [];
    await renderPage(PAGE, async (host) => {
      const now = () => [host.querySelector('[data-stands="draft"] img')?.getAttribute("src")?.includes("scooter"), host.querySelector("[data-done-when]") !== null, host.querySelector("[data-limits]") !== null, host.querySelector("main section form") !== null, buttons(host).includes("Change the draft")];
      await eventually(() => host.querySelector("[data-limits]") !== null, 3_000, "its cards");
      seen.push(now());
      press(host, "Change the draft");
      await eventually(() => host.querySelector("main section form") !== null, 2_000, "the form");
      seen.push(now());
      [...host.querySelectorAll<HTMLElement>("main section form button")].find((one) => one.textContent?.trim() === "Cancel")!.click();
      await eventually(() => host.querySelector("main section form") === null, 2_000, "its cards again");
      seen.push(now());
    });
    // The last is the button itself: not there while what it opens is.
    expect(seen).toEqual([[true, true, true, false, true], [true, false, false, true, false], [true, true, true, false, true]]);
  });

  test("is changed from its own box over the brief, under what the box says, however long the brief is and with none", async () => {
    const seen: Record<string, unknown> = {};
    const long = Array.from({ length: 120 }, (_, n) => `${n + 1}. One more thing to read before it starts.`).join("\n");
    for (const [name, brief] of Object.entries({ long, none: null })) {
      answer(record({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null }, { brief, behind: "Nouva is on another" }));
      await renderPage(PAGE, async (host) => {
        await eventually(() => host.querySelector("[data-limits]") !== null, 3_000, "its cards");
        const card = [...host.querySelectorAll("main section")].find((one) => one.querySelector("h2")?.textContent === "Brief")!;
        const offered = [...host.querySelectorAll("button")].filter((one) => one.textContent?.trim() === "Change the draft");
        seen[name] = {
          inTheBox: offered.map((one) => one.closest('[data-stands="draft"]') !== null),
          underItsLines: offered.map((one) => (host.querySelector("[data-behind]")!.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
          overTheBrief: offered.map((one) => (one.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
          brief: card.querySelector("p")?.textContent,
          // A card with nothing to hold is its header alone: no line under it, and no empty body.
          body: [card.children.length > 1, card.firstElementChild!.className.includes("border-b")],
        };
      });
    }
    const box = { inTheBox: [true], underItsLines: [true], overTheBrief: [true] };
    expect(seen).toEqual({ long: { ...box, brief: expect.any(String), body: [true, true] }, none: { ...box, brief: "It has none: its goal is all it starts from.", body: [false, false] } });
  });

  test("the focus goes to the form that took the button's place, not to a field of it, and back to the button", async () => {
    answer(record({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null }, { brief: "Read this first." }));
    const on: (string | undefined)[] = [];
    const now = () => on.push(document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim());
    await renderPage(PAGE, async (host) => {
      await eventually(() => host.querySelector("[data-limits]") !== null, 3_000, "its cards");
      // As it comes on the page it takes the focus from nothing.
      on.push(String(document.activeElement === document.body));
      press(host, "Change the draft");
      await eventually(() => host.querySelector("main section form") !== null, 2_000, "the form");
      now();
      [...host.querySelectorAll<HTMLElement>("main section form button")].find((one) => one.textContent?.trim() === "Cancel")!.click();
      await eventually(() => host.querySelector("main section form") === null, 2_000, "its cards again");
      now();
    });
    expect(on).toEqual(["true", "Change the draft", "Change the draft"]);
  });

  test("is not changed by one who may only read", async () => {
    answer({ ...record({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null }), ...READER });
    const held: boolean[] = [];
    await renderPage(PAGE, async (host) => {
      await eventually(() => host.querySelector("[data-limits]") !== null, 3_000, "its cards");
      held.push(...[...host.querySelectorAll("button")].filter((one) => one.textContent?.trim() === "Change the draft").map((one) => one.disabled));
    });
    expect(held).toEqual([true]);
  });
});

describe("a press on a tab", () => {
  const undo: (() => void)[] = [];
  afterEach(() => {
    for (const back of undo.splice(0)) back();
  });
  /** A page laid out by hand, since happy-dom lays out nothing: the row's own place is 300px down what scrolls. */
  const laidOut = (host: HTMLElement) => {
    const scroller = host.querySelector("main")!.parentElement as HTMLElement;
    scroller.style.overflowY = "auto";
    const holder = host.querySelector<HTMLElement>("[data-tabs]")!;
    const mark = holder.firstElementChild as HTMLElement;
    mark.getBoundingClientRect = () => ({ top: 300 - scroller.scrollTop }) as DOMRect;
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 700 });
    return { scroller, holder };
  };
  const go = async (host: HTMLElement, app: MountedApp, name: string, value: string) => {
    tab(host, name).click();
    await eventually(() => app.search().tab === value && reading(host)?.startsWith(name) === true, 2_000, name);
  };

  test("with the row stopped at the top, the part pressed begins right under it; before that, the page does not move", async () => {
    answer(record({}));
    const seen: unknown[] = [];
    await renderPage(PAGE, async (host, app) => {
      await eventually(() => host.querySelector("[data-checklist]") !== null, 3_000, "the page");
      const { scroller, holder } = laidOut(host);
      scroller.scrollTop = 900;
      await go(host, app, "Details", "details");
      seen.push([scroller.scrollTop, holder.style.minHeight]);
      scroller.scrollTop = 120;
      await go(host, app, "Follow-up", "follow-up");
      seen.push([scroller.scrollTop, holder.style.minHeight]);
    });
    expect(seen).toEqual([[300, "700px"], [120, ""]]);
  });

  test("a phone's header that comes back over the row does not cover what was opened", async () => {
    answer(record({}));
    let at = -1;
    const root = document.documentElement;
    undo.push(() => void root.style.removeProperty("--head"));
    await renderPage(PAGE, async (host, app) => {
      await eventually(() => host.querySelector("[data-checklist]") !== null, 3_000, "the page");
      const { scroller } = laidOut(host);
      root.style.setProperty("--head", "0px");
      scroller.scrollTop = 900;
      await go(host, app, "Details", "details");
      root.style.setProperty("--head", "56px");
      window.dispatchEvent(new Event("nouride:head"));
      at = scroller.scrollTop;
    });
    expect(at).toBe(244);
  });
});
