/**
 * What scrolls goes back to its top when the place changes: another page, another tab of one, another step of the
 * setup. A page opened from a list scrolled down was drawn at that depth, its heading above the window, and in the
 * setup the card at the foot of the key form led to a step shown from its foot.
 */

import { describe, expect, test } from "bun:test";
import type { CliAccountsView } from "@nouride/wire";
import { answer, dom, press, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const scrollerOf = (host: HTMLElement) => host.querySelector("main")!.parentElement as HTMLElement;
const link = (host: HTMLElement, href: string) => [...host.querySelectorAll<HTMLAnchorElement>("a")].find((one) => one.getAttribute("href") === href)!;

const ok = (body: unknown) => ({ status: 200, body });
const claude: CliAccountsView = { id: "claude-code", name: "Claude Code", installed: true, install: "nouride agents install claude-code", asks: true, shared: false, canLogin: true, installs: true, accounts: [{ name: "default", signedIn: true, agents: [] }] } as CliAccountsView;

describe("the page's scroll, as the place changes", () => {
  test("another page is shown from its top", async () => {
    await renderPage("/skills", async (host, app) => {
      const scroller = scrollerOf(host);
      scroller.scrollTop = 640;
      link(host, "/dashboard/agents").click();
      await eventually(() => app.location() === "/agents" && scrollerOf(host).scrollTop === 0, 3_000, "the Agents page, from its top");
    });
  });

  test("another tab of a page too, and a row opened on the same tab stays where the person is", async () => {
    answer({ "/cli-accounts": ok({ clis: [claude] }), "/external-clis/claude-code/job": ok({ job: null }) });
    await renderPage("/models", async (host, app) => {
      const scroller = scrollerOf(host);
      scroller.scrollTop = 420;
      [...host.querySelectorAll<HTMLElement>('[role="tab"], a, button')].find((one) => one.textContent?.trim() === "Coding CLIs")!.click();
      await eventually(() => app.search().tab === "clis" && scrollerOf(host).scrollTop === 0, 3_000, "the Coding CLIs tab, from its top");
      // A row opened puts its name in the address: the same tab of the same page.
      await eventually(() => host.querySelector("[data-cli-row] > button") !== null, 3_000, "the list of CLIs");
      scrollerOf(host).scrollTop = 300;
      host.querySelector<HTMLElement>("[data-cli-row] > button")!.click();
      await eventually(() => typeof app.search().cli === "string", 3_000, "the row in the address");
      expect(scrollerOf(host).scrollTop).toBe(300);
    });
  });
});

describe("a page gone back to", () => {
  /** The scroller moved as a person moves it: to a depth, and saying so. */
  const scrollTo = (scroller: HTMLElement, depth: number) => {
    scroller.scrollTop = depth;
    scroller.dispatchEvent(new dom.Event("scroll") as unknown as Event);
  };

  test("is shown where it was left, Back and Forward alike; the same address opened new is shown from its top", async () => {
    await renderPage("/skills", async (host, app) => {
      scrollTo(scrollerOf(host), 640);
      link(host, "/dashboard/agents").click();
      await eventually(() => app.location() === "/agents" && scrollerOf(host).scrollTop === 0, 3_000, "the Agents page, from its top");
      scrollTo(scrollerOf(host), 180);

      app.back();
      await eventually(() => app.location() === "/skills" && scrollerOf(host).scrollTop === 640, 3_000, "Skills, where it was left");
      app.forward();
      await eventually(() => app.location() === "/agents" && scrollerOf(host).scrollTop === 180, 3_000, "Agents, where it was left");

      // The same address by a link is another visit, never seen: from its top, though Skills was left at a depth.
      link(host, "/dashboard/skills").click();
      await eventually(() => app.location() === "/skills" && scrollerOf(host).scrollTop === 0, 3_000, "Skills opened new, from its top");
      // And the visit before it still has its own depth.
      app.back();
      await eventually(() => app.location() === "/agents" && scrollerOf(host).scrollTop === 180, 3_000, "Agents again, where it was left");
    });
  });

  test("a depth the page is not yet long enough for is tried again as it grows, until it stands there or the person moves the page", async () => {
    // A scroller that stands no deeper than its page is long, as a browser's does: the page gone back to draws short first.
    let longest = 2_000;
    let depth = 0;
    // The frames asked for, run when the test says one has passed.
    const due = new Map<number, () => void>();
    let asked = 0;
    const globals = globalThis as unknown as { requestAnimationFrame: (run: () => void) => number; cancelAnimationFrame: (id: number) => void };
    const real = [globals.requestAnimationFrame, globals.cancelAnimationFrame] as const;
    globals.requestAnimationFrame = (run) => {
      asked += 1;
      due.set(asked, run);
      return asked;
    };
    globals.cancelAnimationFrame = (id) => void due.delete(id);
    const frame = () => {
      const runs = [...due.values()];
      due.clear();
      for (const run of runs) run();
    };
    try {
      await renderPage("/skills", async (host, app) => {
        const scroller = scrollerOf(host);
        Object.defineProperty(scroller, "scrollTop", { configurable: true, get: () => depth, set: (next: number) => void (depth = Math.min(next, longest)) });
        const leaveAt = async (left: number) => {
          scrollTo(scroller, left);
          link(host, "/dashboard/agents").click();
          await eventually(() => app.location() === "/agents" && depth === 0, 3_000, "the Agents page, from its top");
        };

        await leaveAt(640);
        longest = 200;
        app.back();
        await eventually(() => app.location() === "/skills" && depth === 200, 3_000, "Skills, as deep as it is long yet");
        // Its list arrives: the next frame stands it where it was left.
        longest = 2_000;
        frame();
        expect(depth).toBe(640);
        // And there it is let go of: the person scrolls on, and no later frame takes the page back.
        scrollTo(scroller, 100);
        frame();
        frame();
        expect(depth).toBe(100);

        // Gone back to short again, and the person takes the page before it has grown: it is theirs.
        await leaveAt(900);
        longest = 200;
        app.back();
        await eventually(() => app.location() === "/skills" && depth === 200, 3_000, "Skills, short again");
        dom.dispatchEvent(new dom.Event("wheel"));
        longest = 2_000;
        frame();
        expect(depth).toBe(200);

        // Left again while it was still being tried: the page gone on to is not taken to the depth of the one left.
        await leaveAt(900);
        longest = 200;
        app.back();
        await eventually(() => app.location() === "/skills" && depth === 200, 3_000, "Skills, short once more");
        link(host, "/dashboard/agents").click();
        await eventually(() => app.location() === "/agents" && depth === 0, 3_000, "Agents, opened new");
        longest = 2_000;
        frame();
        expect(depth).toBe(0);
      });
    } finally {
      [globals.requestAnimationFrame, globals.cancelAnimationFrame] = real;
    }
  });
});

describe("the setup's scroll, as its step changes", () => {

  test("the subscription step, and the agent step after it, are each shown from the top", async () => {
    answer({ "/setup/state": ok({ complete: false, hasAdmin: true, hasUser: true, hasProvider: false, hasAgent: false }), "/cli-accounts": ok({ clis: [claude] }), "/external-clis/claude-code/job": ok({ job: null }) });
    const tops: number[] = [];
    const real = dom.scrollTo;
    (dom as unknown as { scrollTo: (x: number, y: number) => void }).scrollTo = (_x, y) => void tops.push(y);
    try {
      await renderPage("/setup", async (host) => {
        await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card under the key form");
        // Drawn where the browser put it: nothing is scrolled on arrival.
        expect(tops).toEqual([]);
        host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
        await eventually(() => host.querySelector("[data-cli-step]") !== null, 3_000, "the subscription step");
        expect(tops).toEqual([0]);
        await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Continue" && !button.disabled), 3_000, "Continue");
        press(host, "Continue");
        await eventually(() => host.querySelector("[data-setup-cli-model]") !== null, 3_000, "the agent step");
        expect(tops).toEqual([0, 0]);
      });
    } finally {
      (dom as unknown as { scrollTo: typeof real }).scrollTo = real;
    }
  });
});
