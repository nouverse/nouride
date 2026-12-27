/**
 * An agent at work with something waiting for you, on every page that says its state: the pill says the work, the mark
 * beside it says what waits and goes there, and a paused mission is neither. One question open once hid all the work an
 * agent did, and two missions somebody had paused did the same for days.
 */

import { describe, expect, test } from "bun:test";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const BASE = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const doing = (over: Record<string, unknown> = {}) => ({ activity: "idle", working: [], jobs: 0, missions: 0, missionsWaiting: 0, missionsPaused: 0, waiting: 0, unavailable: null, ...over });
const AT_WORK = { activity: "working", working: [{ gatewayId: "telegram:nix", chatId: "7" }] };
const agent = (id: string, displayName: string, over: Record<string, unknown>, state = "running") => ({ ...BASE.agents[0]!, id, displayName, state, activity: doing(over) });
const box = (...agents: Record<string, unknown>[]) => ok({ ...BASE, orchestrator: "nouva", pins: { ids: [], limit: 11 }, agents });
const mission = (id: string, agentId: string) => ({ ...(WIRE["/missions"] as { missions: Record<string, unknown>[] }).missions[0]!, id, agentId, status: "waiting", waitKind: "input", seen: "needs_you", startedAt: 1, changeable: true, answers: [{ question: "Keep it?", asked: "wait" }] });

const row = (host: HTMLElement, id: string) => host.querySelector<HTMLElement>(`[data-agent-row="${id}"]`)!;
const marks = (root: ParentNode) => [...root.querySelectorAll<HTMLAnchorElement>("a[data-needs-you]")].map((link) => [link.textContent, link.getAttribute("href")]);

describe("an agent at work with something waiting for you", () => {
  const TEAM = [
    agent("nouva", "Nouva", AT_WORK),
    agent("nix", "Nix", { ...AT_WORK, missionsWaiting: 1 }),
    agent("nox", "Nox", { ...AT_WORK, waiting: 2 }),
    agent("nero", "Nero", { activity: "asleep", missionsWaiting: 2 }, "paused"),
    agent("nash", "Nash", { missionsPaused: 2 }),
    agent("nexa", "Nexa", { activity: "waiting", waiting: 1 }),
  ];
  const answers = { "/status": box(...TEAM), "/missions": ok({ missions: [mission("msn_x", "nix"), mission("msn_a", "nero"), mission("msn_b", "nero")] }) };

  test("its row keeps the pill of what it does, with a mark that goes to what waits; the tabs count it in both", async () => {
    answer(answers);
    await renderPage("/agents", async (host) => {
      await eventually(() => host.querySelectorAll("[data-agent-row]").length === 6 && marks(row(host, "nix"))[0]?.[1]?.endsWith("/msn_x") === true, 4_000, "the rows, and the missions read");
      const pill = (id: string) => row(host, id).querySelector<HTMLElement>("[data-agent-state]")!.dataset.agentState;
      expect(["nouva", "nix", "nox", "nero", "nash", "nexa"].map((id) => [id, pill(id), marks(row(host, id))])).toEqual([
        ["nouva", "working", []],
        ["nix", "working", [["1 needs you", "/dashboard/missions/msn_x"]]],
        ["nox", "working", [["2 need you", "/dashboard/work"]]],
        ["nero", "asleep", [["2 need you", "/dashboard/missions?agent=nero"]]],
        // Paused missions wait on nobody; and where the pill says it waits, no mark says it again.
        ["nash", "idle", []],
        ["nexa", "waiting", []],
      ]);
      // The line is a button, and a button holds no link: the mark is drawn over it.
      expect(host.querySelectorAll("button a")).toHaveLength(0);
      const tabs = [...host.querySelectorAll<HTMLElement>('[data-sticky-bar] [role="tab"], [data-sticky-bar] button')].map((tab) => tab.textContent?.replace(/\s+/g, " ").trim()).filter((words) => /^(All|Working|Waiting|Idle|Asleep|Unavailable)/.test(words ?? ""));
      expect(tabs).toEqual(["All6", "Working3", "Waiting for you4", "Idle1", "Asleep1", "Unavailable0"]);
      expect([...host.querySelectorAll("[data-office] button[aria-pressed]")].map((cat) => cat.getAttribute("aria-label"))).toEqual(["Nouva, working", "Nix, working, 1 needs you", "Nox, working, 2 need you", "Nero, asleep, 2 need you", "Nash, idle", "Nexa, waiting for you"]);
      // Opened: which things wait, whatever the pill says.
      row(host, "nexa").querySelector<HTMLButtonElement>("[data-agent-line]")!.click();
      await eventually(() => host.querySelector("[data-agent-actions] a[data-needs-you]") !== null, 2_000, "its part");
      expect(marks(host.querySelector("[data-agent-actions]")!)).toEqual([["1 approval waiting for you", "/dashboard/work"]]);
      // Opened: what is paused is said there, quietly, and leads to those missions.
      row(host, "nash").querySelector<HTMLButtonElement>("[data-agent-line]")!.click();
      await eventually(() => host.querySelector("[data-agent-paused]") !== null, 2_000, "its part");
      const paused = host.querySelector<HTMLAnchorElement>("[data-agent-paused]")!;
      expect([paused.textContent?.trim(), paused.getAttribute("href")]).toEqual(["2 missions paused", "/dashboard/missions?agent=nash"]);
    });
  });

  test("the bar over its chat: the work, and the mark beside it; a turn stopped at an approval is no work", async () => {
    const seen: unknown[] = [];
    const bar = async (over: Record<string, unknown>, live: unknown) => {
      answer({ "/status": box(agent("nouva", "Nouva", over)), "/missions": ok({ missions: [mission("msn_n", "nouva")] }), ...(live ? { "/sessions/ses_1/live": live as { status: number; body: unknown } } : {}) });
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => host.querySelector("header [data-chat-status] [data-agent-state]") !== null, 4_000, "the bar");
        const status = host.querySelector<HTMLElement>("header [data-chat-status]")!;
        seen.push([status.querySelector<HTMLElement>("[data-agent-state]")!.dataset.agentState, marks(status).map(([words]) => words)]);
      });
    };
    const atRest = ok({ turn: null, jobs: [] });
    await bar({ ...AT_WORK, missionsWaiting: 1 }, atRest);
    await bar({ missionsPaused: 1 }, atRest);
    // A turn of this very chat is running, as the daemon's own fixture has it.
    await bar({ ...AT_WORK, waiting: 1 }, null);
    await bar({ activity: "waiting", waiting: 1 }, null);
    expect(seen).toEqual([["working", ["1 needs you"]], ["idle", []], ["working", ["1 needs you"]], ["waiting", []]]);
  });

  test("its own page has the mark by the pill, and Home a second dot", async () => {
    answer(answers);
    await renderPage("/agents/nox", async (host) => {
      await eventually(() => host.querySelector("h1")?.parentElement?.querySelector("[data-agent-state]") != null, 4_000, "the page's head");
      expect(marks(host.querySelector("h1")!.parentElement!)).toEqual([["2 need you", "/dashboard/work"]]);
    });
    await renderPage("/", async (host) => {
      const dot = (id: string) => host.querySelector<HTMLElement>(`a[href="/dashboard/agents/${id}"] [data-agent-state]`);
      await eventually(() => dot("nix") !== null, 4_000, "the chips");
      expect(["nouva", "nix", "nash"].map((id) => [dot(id)!.dataset.agentState, dot(id)!.querySelector("[data-needs-dot]") !== null, dot(id)!.querySelector(".sr-only")!.textContent])).toEqual([["working", false, "Working"], ["working", true, "Working, 1 needs you"], ["idle", false, "Idle"]]);
    });
  });
});
