/**
 * A conversation's bar gives its buttons' room to the agent's name and state, by what it holds (`use-bar-fit.ts`). One
 * width decided it for every bar: at 768 to 828 px and at 1136 to 1280 px a ring, an artifact and a long model lay over
 * "Waiting for you", and More ran past the bar's edge.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { barLayout } from "./bar-layout.ts";
import { eventually } from "./wait.ts";

useMountHarness();
let layout: ReturnType<typeof barLayout> | undefined;
afterEach(() => {
  layout?.restore();
  layout = undefined;
});

const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
/** Its agent doing that elsewhere, and nothing at work in the conversation itself. */
const inState = (activity: Record<string, unknown>) => ({
  "/status": { status: 200, body: { ...STATUS, agents: STATUS.agents.map((agent) => ({ ...agent, activity: { working: [], jobs: 0, waiting: 0, ...activity } })) } },
  "/sessions/ses_1/turns": { status: 200, body: { session: { id: "ses_1", agentId: "nouva", chatId: "web-1", gatewayId: "web:dashboard", updatedAt: Date.now(), writable: true }, earlier: [], turns: [], events: [], messages: [] } },
  "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } },
});
const IDLE = inState({ activity: "idle" });
const WAITING = inState({ activity: "waiting", waiting: 2 });

const bar = (host: HTMLElement) => host.querySelector('a[data-agent-link="name"]')?.closest("header") as HTMLElement | null;
const pill = (host: HTMLElement) => bar(host)?.querySelector("[data-agent-state]") as HTMLElement | null;

/** The form the bar takes with this room for its words in each of the three. */
async function form(room: Parameters<typeof barLayout>[0], pages: Parameters<typeof answer>[0], act?: (host: HTMLElement) => Promise<void>) {
  answer(pages);
  layout = barLayout(room);
  let fit: string | undefined;
  await renderPage("/chat/ses_1", async (host) => {
    await eventually(() => pill(host) !== null, 4_000, "the bar");
    await act?.(host);
    fit = bar(host)!.dataset.fit;
  });
  layout.restore();
  return fit;
}

describe("a conversation's bar", () => {
  test("keeps its buttons' words while the name and the state are whole beside them, whatever the bar's width", async () => {
    expect(await form({ words: 100, icons: 200, packed: 300 }, IDLE)).toBe("words");
  });

  test("the same room, and a longer state: the words go first, then History and a new chat", async () => {
    // "Waiting for you" is 121.5 px here, "Idle" 32.4.
    expect(await form({ words: 100, icons: 200, packed: 300 }, WAITING)).toBe("icons");
    expect(await form({ words: 60, icons: 100, packed: 300 }, WAITING)).toBe("packed");
  });

  test("a third of a pixel short is short: a browser draws an ellipsis for it", async () => {
    expect(await form({ words: 121.2, icons: 121.5, packed: 300 }, WAITING)).toBe("icons");
  });

  test("the words beside the pill take only what it leaves, so it gives none of its own for them", async () => {
    let beside: string[] = [];
    await form({ words: 300, icons: 300, packed: 300 }, WAITING, async (host) => {
      beside = (pill(host)!.nextElementSibling as HTMLElement).className.split(" ");
    });
    expect(beside).toEqual(expect.arrayContaining(["min-w-0", "grow", "basis-0", "truncate"]));
  });

  test("measures again as what is in it changes", async () => {
    const fit = await form({ words: 100, icons: 200, packed: 300 }, IDLE, async (host) => {
      expect(bar(host)!.dataset.fit).toBe("words");
      // A longer word in the pill, as a turn that begins puts one there.
      pill(host)!.querySelector("[data-fit-whole]")!.textContent = "Waiting for you";
      await eventually(() => bar(host)!.dataset.fit === "icons", 2_000, "the words put away");
    });
    expect(fit).toBe("icons");
  });

  test("too narrow for the state even so: it is cut short in its own place, and says all of it on a pointer's rest", async () => {
    const seen = { shrinks: false, cut: false, title: "" };
    const fit = await form({ words: 10, icons: 20, packed: 60 }, WAITING, async (host) => {
      const at = pill(host)!;
      seen.shrinks = at.className.split(" ").includes("shrink") && !at.className.split(" ").includes("shrink-0");
      seen.cut = at.querySelector("[data-fit-whole]")!.className.includes("truncate");
      seen.title = at.title;
    });
    expect(fit).toBe("packed");
    expect(seen).toEqual({ shrinks: true, cut: true, title: "Waiting for you: 2 approvals waiting on a person" });
  });

  test("what a packed bar puts away in More is hidden in it, and on a phone the ring is", async () => {
    answer(IDLE);
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => pill(host) !== null, 4_000, "the bar");
      const hidden = [...bar(host)!.querySelectorAll("button, a")].filter((one) => one.className.split(" ").includes("bar-packed:hidden")).map((one) => one.getAttribute("aria-label"));
      expect(hidden).toEqual(["Nouva's conversations", "New chat with Nouva"]);
    });
  });
});
