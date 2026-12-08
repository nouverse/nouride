/**
 * Home's cards keep a long unbroken string inside them. Seen at a desktop's width: a mission waiting for an answer
 * printed its whole goal as the card's title, and a path in it ran past the card's right edge and under the card
 * beside it. A grid's column is as wide as its widest word unless its cards may be narrower, and a title that cannot
 * break pushes it. Work draws that card now; Home's three cards say a mission's name, an agent's and a page's count. A DOM here has no layout to measure, so the classes
 * that hold it are what is read; the real browser check is in the release's evidence.
 */

import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { BoxWarnings } from "@/modules/home/components/BoxStatus";
import type { HealthPayload } from "@nouride/wire";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const GOAL =
  "Nouride v0.8.39, group B (phone fixes): items 13, 14, 15, the tables part of item 16 of apps/dashboard/src/commons/components/approvals/WaitingLink.tsx, and the Home waiting-card overflow bug (WaitingLink title unclamped, long path runs past the card) are built, each as its own conventional commit with tests and sabotage evidence, pushed to releases/v0.8.39. Full instructions are in the brief at the mission folder's BRIEF.md.";
/** Its name: a few words, with one that cannot break. */
const TITLE = "The fixes for apps/dashboard/src/commons/WaitingLink.tsx";
const LONG_NAME = "an-agent-whose-id-is-far-longer-than-a-phone-is-wide-at-all";
const ME = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
const HOME = {
  "/automations/waiting": ok({ waiting: [] }),
  "/status": ok({
    status: "ready",
    gateways: [],
    providers: [],
    uptimeMs: 1000,
    orchestrator: "nix",
    agents: [{ id: "nix", displayName: LONG_NAME, enabled: true, state: "running", provider: "p", model: "m", tools: [], approvals: "careful" }],
  }),
  "/approvals": ok({ pending: [] }),
  "/missions": ok({ missions: [{ id: "m1", agentId: "nix", title: TITLE, goal: GOAL, status: "waiting", seen: "needs_you", waitKind: "input", checklist: null }] }),
  "/knowledge": ok({ collections: [] }),
  "/advisories": ok({ advisories: [{ message: "A secret is handed to every command: /srv/nouride/.nouride/agents/nix/secrets/a-very-long-file-name.json", agents: [], hint: null }] }),
  "/auth/me": ok({ ...ME, user: { ...ME.user, displayName: "Somebodywithaverylongnamethatneverbreaksanywhere" } }),
};

/** The element with this text, its class list. */
const classOf = (host: HTMLElement, selector: string, text: string) =>
  [...host.querySelectorAll<HTMLElement>(selector)].find((element) => element.textContent?.includes(text))?.getAttribute("class") ?? "";

describe("a mission waiting for an answer, on Work", () => {
  test("its name, not the goal, broken anywhere and cut at two lines, the goal in its title", async () => {
    answer(HOME);
    await renderPage("/work", async (host) => {
      await eventually(() => host.textContent?.includes("Waiting for your answer") === true, 3_000, "Work");
      const card = host.querySelector<HTMLAnchorElement>('a[href="/dashboard/missions/m1"]')!;
      const title = card.querySelector("p")!;
      expect(title.textContent).toBe(TITLE);
      expect(title.getAttribute("title")).toBe(GOAL);
      expect(title.className.split(" ")).toEqual(expect.arrayContaining(["[overflow-wrap:anywhere]", "line-clamp-2"]));
      // In the page's own type at reading weight: in the display face, large, a few cards were a screen of bold.
      expect(title.className.split(" ")).toEqual(expect.arrayContaining(["text-[15px]", "font-medium"]));
      expect(title.className).not.toContain("font-display");
      expect(title.className).not.toContain("text-lg");
      // The card itself may be narrower than its longest word, or the grid's column grows to hold it.
      expect(card.className.split(" ")).toContain("min-w-0");
    });
  });
});

describe("Home's three cards", () => {
  /** The same mission at work: it is the road's. */
  const ON_ROAD = { ...HOME, "/missions": ok({ missions: [{ id: "m1", agentId: "nix", title: TITLE, goal: GOAL, status: "running", seen: "working", waitKind: null, checklist: { done: 1, total: 3, active: "apps/dashboard/src/commons/components/approvals/WaitingLink.tsx" } }] }) };

  test("who asked is said whole and breaks anywhere: an agent's name longer than the card", async () => {
    answer(HOME);
    await renderPage("/", async (host) => {
      await eventually(() => host.querySelector("[data-asked]") !== null, 3_000, "Home");
      const asked = host.querySelector<HTMLElement>("[data-asked]")!;
      expect(asked.textContent).toBe(`${LONG_NAME} asked you something`);
      expect(asked.className.split(" ")).toContain("[overflow-wrap:anywhere]");
      // What waits on another page is a line of its own, broken the same way.
      const skills = host.querySelector<HTMLElement>('[data-elsewhere="skills"]')!;
      expect(skills.className.split(" ")).toContain("[overflow-wrap:anywhere]");
    });
  });

  test("the road's mission is its name, not the goal, broken anywhere and cut at two lines, and the step it is at breaks too", async () => {
    answer(ON_ROAD);
    await renderPage("/", async (host) => {
      await eventually(() => host.querySelector('[data-home-card="road"] [data-road-line]') !== null, 3_000, "Home");
      const road = host.querySelector<HTMLElement>('[data-home-card="road"]')!;
      const name = road.querySelector<HTMLAnchorElement>('a[href="/dashboard/missions/m1"]')!;
      expect(name.textContent).toBe(TITLE);
      expect(name.getAttribute("title")).toBe(GOAL);
      expect(name.className.split(" ")).toContain("line-clamp-2");
      expect(name.parentElement!.className.split(" ")).toContain("[overflow-wrap:anywhere]");
      const line = road.querySelector<HTMLElement>("[data-road-line]")!;
      expect(line.textContent).toContain("at apps/dashboard/src/commons/components/approvals/WaitingLink.tsx");
      expect(line.className.split(" ")).toContain("[overflow-wrap:anywhere]");
    });
  });

  test("the grid of cards lets each card be narrower than its longest word", async () => {
    answer(HOME);
    await renderPage("/", async (host) => {
      await eventually(() => host.querySelector('[data-home-card="waiting"]') !== null, 3_000, "Home");
      const cards = [...host.querySelectorAll<HTMLElement>("[data-home-card]")];
      const grid = cards[0]!.parentElement!;
      expect(grid.className.split(" ")).toEqual(expect.arrayContaining(["grid", "*:min-w-0"]));
      expect(cards.map((card) => card.className.split(" ").includes("min-w-0"))).toEqual([true, true, true]);
    });
  });
});

describe("the rest of Home", () => {

  test("an agent's chip breaks a name longer than the card onto another line, whole", async () => {
    answer(HOME);
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Your agents") === true, 3_000, "Home");
      const chip = host.querySelector<HTMLAnchorElement>('a[href="/dashboard/agents/nix"][title]')!;
      expect(chip.getAttribute("title")).toBe(LONG_NAME);
      expect(chip.className.split(" ")).toContain("min-w-0");
      expect(chip.parentElement!.className.split(" ")).toEqual(expect.arrayContaining(["min-w-0", "max-w-full"]));
      const name = classOf(host, `a[href="/dashboard/agents/nix"] span`, LONG_NAME).split(" ");
      expect(name).toEqual(expect.arrayContaining(["min-w-0", "[overflow-wrap:anywhere]"]));
      expect(name).not.toContain("truncate");
    });
  });

  test("the greeting and a setup note break a long word inside their card", async () => {
    answer(HOME);
    await renderPage("/", async (host) => {
      await eventually(() => host.textContent?.includes("Setup notes") === true, 3_000, "Home");
      [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Setup notes"))!.click();
      await eventually(() => host.textContent?.includes("a-very-long-file-name.json") === true, 3_000, "the note, opened");
      expect(classOf(host, "h1", "Somebodywithaverylongname").split(" ")).toContain("[overflow-wrap:anywhere]");
      expect(classOf(host, "p", "a-very-long-file-name.json").split(" ")).toContain("[overflow-wrap:anywhere]");
    });
  });

  test("the box's warnings break a long word inside their card", () => {
    const html = renderToString(createElement(BoxWarnings, { health: { issues: ["/srv/nouride/.nouride/agents/nix/a-very-long-file-name.json is not readable"] } as unknown as HealthPayload }));
    expect(html).toMatch(/<div class="[^"]*\[overflow-wrap:anywhere\][^"]*"><p[^>]*>Something to look at/);
  });
});
