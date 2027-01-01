/**
 * Where a mission's limits are changed from: one button at the end of its tabs' row, there on each of its tabs, an icon
 * where the page is narrow and named all the same. And the words in the box of a mission at a limit, which open the same
 * fields: on a phone no button has those words on it. What the fields do is `mount-mission-change-limits.test.ts`'s.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const undo: (() => void)[] = [];
afterEach(() => {
  for (const back of undo.splice(0)) back();
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const PAGE = "/missions/msn_1";
const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
const detail = (mission: Record<string, unknown> = {}) => ok({ ...shown, mission: { ...shown.mission, ...mission } });
const AT_LIMIT = { status: "waiting", waitKind: "limit", seen: "needs_you", reason: "its token limit (357.6M tokens)" };
const me = WIRE["/auth/me"] as { user: Record<string, unknown> };
const VIEWER = { "/auth/me": ok({ ...me, role: "viewer", user: { ...me.user, role: "viewer" } }) };

const ways = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>("[data-limits-change]")];
const words = (host: HTMLElement) => host.querySelector<HTMLButtonElement>("[data-limits-words]");
const bar = (host: HTMLElement) => host.querySelector<HTMLElement>('[role="tablist"]')!;
const fields = () => dom.document.querySelectorAll('[role="dialog"][aria-label="The limits of this mission"] input').length;

/** The page as wide as `px`, whatever its window is: happy-dom lays nothing out. */
function pageWide(px: number): void {
  const proto = (dom as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement.prototype;
  Object.defineProperty(proto, "getBoundingClientRect", {
    configurable: true,
    value(this: HTMLElement) {
      const width = this.className.toString().includes("@container/mission") ? px : 0;
      return { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: width, width, height: 0, toJSON: () => ({}) };
    },
  });
  undo.push(() => Reflect.deleteProperty(proto, "getBoundingClientRect"));
}

describe("the button that changes a mission's limits", () => {
  test("stands at the end of the tabs' row on each of its tabs, and nowhere else", async () => {
    const seen: Record<string, unknown> = {};
    for (const tab of ["progress", "follow-up", "details"]) {
      answer({ [PAGE]: detail() });
      await renderPage(`${PAGE}?tab=${tab}`, async (host) => {
        await eventually(() => host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-tab") === tab && ways(host).length > 0, 3_000, tab);
        const row = bar(host).closest<HTMLElement>("[data-sticky-bar]")!;
        const [one] = ways(host);
        seen[tab] = { how: ways(host).length, afterTheBar: one!.previousElementSibling === bar(host), inTheRow: one!.parentElement === row, oneRow: row.className.split(" ").includes("flex-nowrap"), atItsEnd: one!.className.split(" ").includes("ml-auto") };
      });
    }
    const there = { how: 1, afterTheBar: true, inTheRow: true, oneRow: true, atItsEnd: true };
    expect(seen).toEqual({ progress: there, "follow-up": there, details: there });
  });

  test("is as tall as the bar beside it, and draws its words by the page's own width: named and titled with none of them", async () => {
    answer({ [PAGE]: detail() });
    let seen: Record<string, unknown> = {};
    await renderPage(PAGE, async (host) => {
      await eventually(() => ways(host).length > 0, 3_000, "the button");
      const [one] = ways(host);
      const has = (...names: string[]) => names.every((name) => one!.className.split(" ").includes(name));
      seen = {
        name: one!.getAttribute("aria-label"),
        title: one!.title,
        words: one!.querySelector("span")!.className,
        // 40 px, and 46 to a finger, both ways: what the bar's own height comes to (`one-tab-bar.test.ts`).
        square: has("h-10", "min-w-10", "by-finger:h-11.5", "by-finger:min-w-11.5"),
      };
    });
    expect(seen).toEqual({ name: "Change limits", title: "Change limits", words: "hidden @2xl/mission:inline", square: true });
  });

  test("on a page too narrow for both, the bar is what gives, and shares what is left between its tabs", async () => {
    const shares: Record<number, boolean> = {};
    let one: string[] = [];
    for (const px of [328, 358, 920]) {
      pageWide(px);
      answer({ [PAGE]: detail() });
      await renderPage(PAGE, async (host) => {
        await eventually(() => ways(host).length > 0, 3_000, "the button");
        shares[px] = [...bar(host).querySelectorAll('[role="tab"]')].every((one) => one.className.split(" ").includes("flex-1"));
        if (shares[px]) one = bar(host).className.split(" ");
      });
    }
    expect(shares).toEqual({ 328: true, 358: false, 920: false });
    // One row in a wide window's narrow pane too, and where that is still too much it scrolls with no scrollbar in it.
    expect(one).toEqual(expect.arrayContaining(["w-full", "sm:flex-nowrap", "sm:[scrollbar-width:none]"]));
    expect(one).not.toContain("sm:flex-wrap");
  });

  test("is not there for a mission that is over, nor for one who may only read it", async () => {
    const seen: Record<string, number> = {};
    const over = { done: { status: "done", seen: "done", endedAt: 1 }, failed: { status: "failed", seen: "ended", endedAt: 1 }, stopped: { status: "stopped", seen: "ended", endedAt: 1 } };
    const cases: Record<string, Parameters<typeof answer>[0]> = {
      ...Object.fromEntries(Object.entries(over).map(([name, mission]) => [name, { [PAGE]: detail(mission) }])),
      "another's": { [PAGE]: detail({ changeable: false }) },
      viewer: { [PAGE]: detail(), ...VIEWER },
      mine: { [PAGE]: detail() },
    };
    for (const [name, answers] of Object.entries(cases)) {
      answer(answers);
      await renderPage(PAGE, async (host) => {
        await eventually(() => bar(host) !== null && host.querySelector("[data-checklist]") !== null, 3_000, name);
        seen[name] = ways(host).length;
      });
    }
    expect(seen).toEqual({ done: 0, failed: 0, stopped: 0, "another's": 0, viewer: 0, mine: 1 });
  });
});

describe("a mission at a limit", () => {
  test("has the words that open its limits in the box that says why it waits, on a wide window and on a phone", async () => {
    const seen: Record<string, unknown> = {};
    for (const [name, width] of [["wide", 1280], ["phone", 390]] as const) {
      dom.happyDOM.setViewport({ width, height: 844 });
      answer({ [PAGE]: detail(AT_LIMIT) });
      await renderPage(PAGE, async (host) => {
        await eventually(() => words(host) !== null, 3_000, "the words");
        const before = fields();
        words(host)!.click();
        await eventually(() => fields() > 0, 3_000, "its fields");
        seen[name] = { inTheBox: words(host)!.closest('[data-stands="waits"]') !== null, before, after: fields() > 0, said: words(host)!.closest("[data-stands]")!.textContent!.includes("Change limits gives it a number of your own.") };
      });
    }
    const opens = { inTheBox: true, before: 0, after: true, said: true };
    expect(seen).toEqual({ wide: opens, phone: opens });
  });

  test("says nothing of it to one who could not change them, nor where it waits for something else", async () => {
    const seen: Record<string, string> = {};
    for (const [name, answers] of Object.entries({ viewer: { [PAGE]: detail(AT_LIMIT), ...VIEWER }, paused: { [PAGE]: detail({ status: "waiting", waitKind: "paused", seen: "needs_you", pausedBy: "Rina" }) } })) {
      answer(answers);
      await renderPage(PAGE, async (host) => {
        await eventually(() => host.querySelector('[data-stands="waits"]') !== null, 3_000, name);
        seen[name] = host.querySelector('[data-stands="waits"]')!.textContent!;
      });
    }
    expect(seen.viewer).toContain("It reached its token limit");
    expect(seen.viewer).not.toContain("a number of your own");
    expect(seen.paused).not.toContain("a number of your own");
  });
});
