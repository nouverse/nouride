/**
 * The one pill an agent's state is drawn with, found in each place that says a state: the bar over a chat, the page's
 * chat, an agent's own page, and as its dot on Home's chips. The Agents rows, tabs and the office's legend are read
 * where the Agents page is mounted (`office-pages.test.ts`, `mount-agent-pins.test.ts`), the floating chat's bar
 * where it is (`mount-floating-chat.test.ts`).
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const doing = (over: Record<string, unknown>) => ({ activity: "idle", working: [], jobs: 0, missions: 0, missionsWaiting: 0, waiting: 0, unavailable: null, ...over });
/** `/status` with its agent doing this. */
const as = (activity: Record<string, unknown>) => ok({ ...STATUS, agents: STATUS.agents.map((agent) => ({ ...agent, activity: doing(activity) })) });
const pills = (root: ParentNode | null) => [...(root?.querySelectorAll<HTMLElement>("[data-agent-state]") ?? [])].map((pill) => [pill.dataset.agentState, pill.textContent]);

describe("the status pill, wherever an agent's state is said", () => {
  test("the bar over a chat: the pill, and beside it the words that say more", async () => {
    const seen: unknown[] = [];
    const bar = async (answers: Parameters<typeof answer>[0]) => {
      answer(answers);
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => host.querySelector("header [data-chat-status]") !== null, 4_000, "the bar");
        const status = host.querySelector<HTMLElement>("header [data-chat-status]")!;
        seen.push([pills(status), status.querySelector(":scope > span.truncate")?.textContent ?? null]);
      });
    };
    // Nothing running in this conversation: what `/status` says of its agent.
    const atRest = { "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) };
    for (const activity of [{}, { unavailable: "No key set" }, { activity: "working", missions: 1 }, { activity: "waiting", waiting: 2 }]) await bar({ ...atRest, "/status": as(activity) });
    // A turn at work here, as the daemon's own fixture has it: Working, whatever `/status` last said of the agent.
    await bar({ "/status": as({}) });
    expect(seen).toEqual([
      [[["idle", "Idle"]], null],
      [[["unavailable", "Unavailable"]], "No key set"],
      [[["working", "Working"]], "On 1 mission"],
      [[["waiting", "Waiting for you"]], "2 approvals waiting on a person"],
      [[["working", "Working"]], null],
    ]);
  });

  test("the bar over a chat follows work that is over somewhere else, with nothing pressed", async () => {
    // Work in another chat, or in one that was deleted under it: this chat's own events say nothing of either.
    const elsewhere = { gatewayId: "telegram:nouva", chatId: "7" };
    const now = (activity: Record<string, unknown>) => answer({ "/sessions/ses_1/live": ok({ turn: null, jobs: [] }), "/status": as(activity) });
    now({ activity: "working", working: [elsewhere] });
    // A read on a timer, its seconds as hundredths: the page is not waited for as long as a person would.
    const real = globalThis.setInterval;
    globalThis.setInterval = ((run: () => void, ms: number, ...more: unknown[]) => real(run, ms / 100, ...(more as []))) as typeof setInterval;
    const seen: unknown[] = [];
    try {
      await renderPage("/chat/ses_1", async (host) => {
        const bar = () => pills(host.querySelector("header [data-chat-status]"));
        await eventually(() => bar().length === 1, 4_000, "the bar");
        seen.push(bar());
        now({});
        await eventually(() => bar()[0]?.[0] === "idle", 2_000, "the bar at rest").catch(() => null);
        seen.push(bar());
      });
    } finally {
      globalThis.setInterval = real;
    }
    expect(seen).toEqual([[["working", "Working"]], [["idle", "Idle"]]]);
  });

  test("an agent's own page, beside its name", async () => {
    answer({ "/status": as({ activity: "asleep" }) });
    await renderPage("/agents/nouva", async (host) => {
      await eventually(() => host.querySelector("h1") !== null && host.querySelector("h1")!.parentElement!.querySelector("[data-agent-state]") !== null, 4_000, "the page's head");
      expect(pills(host.querySelector("h1")!.parentElement)).toEqual([["asleep", "Asleep"]]);
    });
  });

  test("Home's chips: the pill's dot, its word read aloud", async () => {
    answer({ "/status": as({ activity: "waiting", waiting: 1 }) });
    await renderPage("/", async (host) => {
      await eventually(() => host.querySelector('a[href="/dashboard/agents/nouva"] [data-agent-state]') !== null, 4_000, "the chip");
      const dot = host.querySelector<HTMLElement>('a[href="/dashboard/agents/nouva"] [data-agent-state]')!;
      expect([dot.dataset.agentState, dot.querySelector(".sr-only")?.textContent, dot.title]).toEqual(["waiting", "Waiting for you", "Waiting for you: 1 approval waiting on a person"]);
    });
  });

  test("the page's chat, floating over an artifact: the same pill a size down", async () => {
    answer({ "/status": as({}), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
    await renderPage("/artifacts/nouva/artifacts/pempek/index.html?from=ses_1", async () => {
      const panel = () => dom.document.querySelector("[data-page-chat]") as unknown as HTMLElement | null;
      await eventually(() => panel()?.querySelector("[data-chat-status] [data-agent-state]") != null, 4_000, "the page's chat");
      expect(pills(panel()!.querySelector("[data-chat-status]"))).toEqual([["idle", "Idle"]]);
      expect(panel()!.querySelector("[data-agent-state]")!.className).toContain("h-5");
    });
  });
});
