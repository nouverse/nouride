/**
 * Asking an agent about its mission from the mission's page: a button with its name, first in the header in every
 * state. It opens the chat that floats over every page, on that mission's agent, a message begun in the box, as every
 * other Ask on the dashboard does; the page has no chat of its own.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { AT_REST, boxIn, card, sendIn, sheet } from "./floating-chat-harness.ts";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1440, height: 900 });
  dom.localStorage.clear();
});

const PAGE = "/missions/msn_1";
const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
const BEGUN = `About the mission "${String(shown.mission.title)}": …`;
const status = AT_REST["/status"].body as { agents: Record<string, unknown>[] };

/** The mission's page, on a box with Nouva and Nix, one of whom is as `agent` says. */
const record = (mission: Record<string, unknown> = {}, agent: Record<string, unknown> = {}) => ({
  ...AT_REST,
  "/status": ok({ ...status, agents: status.agents.map((one) => ({ ...one, ...(one.id === (mission.agentId ?? "nouva") ? agent : {}) })) }),
  [PAGE]: ok({ ...shown, mission: { ...shown.mission, ...mission } }),
});

const all = (selector: string) => [...(dom.document.querySelectorAll(selector) as unknown as Iterable<HTMLElement>)];
const actions = () => all("main [data-actions] button").map((button) => button.textContent ?? "");
const askButton = () => dom.document.querySelector("main [data-ask-agent]") as unknown as HTMLButtonElement | null;

/** The page with Ask pressed, and the panel it opened with the message in its box. */
async function asking(panel: () => HTMLElement | null = card): Promise<HTMLElement> {
  await eventually(() => askButton() !== null, 10_000, "Ask");
  askButton()!.click();
  await eventually(() => boxIn(panel())?.value === BEGUN, 10_000, "the message in the box");
  return panel()!;
}

const STATES: [string, Record<string, unknown>][] = [
  ["a draft", { status: "waiting", waitKind: "accept", startedAt: null, seen: "needs_you" }],
  ["at work", {}],
  ["paused", { status: "waiting", waitKind: "paused", seen: "needs_you" }],
  ["done", { status: "done", seen: "done", endedAt: 1_760_000_060_000 }],
  ["that failed", { status: "failed", seen: "ended", reason: "no way in", endedAt: 1_760_000_060_000 }],
];

describe("Ask, on a mission's page", () => {
  test.each(STATES)("one %s: it is first in the header and opens the floating chat, the one chat on the page", async (_name, mission) => {
    answer(record(mission));
    const seen: Record<string, unknown> = {};
    await renderPage(PAGE, async () => {
      const panel = await asking();
      seen.first = actions()[0];
      seen.with = panel.getAttribute("aria-label");
      seen.chats = all("textarea").filter((box) => (box as HTMLTextAreaElement).value === BEGUN).length;
    });
    expect(seen).toEqual({ first: "Ask Nouva about this mission", with: "Chat with Nouva", chats: 1 });
  });

  test("it is with the mission's own agent, whoever leads the household, and what is sent says which page it is from", async () => {
    answer(record({ agentId: "nix" }));
    const posted = recordPosts({ "/chat/send": ok({ sessionId: "ses_nix", chatId: "web-2", messageId: "msg_1", agentId: "nix", text: "How far is it?" }) });
    const seen: Record<string, unknown> = {};
    try {
      await renderPage(PAGE, async () => {
        const panel = await asking();
        seen.button = askButton()!.textContent;
        seen.with = panel.getAttribute("aria-label");
        seen.before = posted.posts.length;
        type(boxIn(panel)!, "How far is it?");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "the send button");
        sendIn(card())!.click();
        await eventually(() => posted.posts.length > 0, 2_000, "the question sent");
      });
    } finally {
      posted.restore();
    }
    // Nothing is sent by the press itself.
    expect(seen).toEqual({ button: "Ask Nix about this mission", with: "Chat with Nix", before: 0 });
    expect(posted.posts[0]!.body).toMatchObject({ text: "How far is it?", agent: "nix", page: { path: expect.stringContaining(PAGE), subject: String(shown.mission.title) } });
  });

  test("on a phone it is the floating chat's sheet", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(record());
    let label: string | null = "";
    await renderPage(PAGE, async () => {
      label = (await asking(sheet)).getAttribute("aria-label");
    });
    expect(label).toBe("Chat with Nouva");
  });

  test("one the reader only reads has Ask and nothing else", async () => {
    answer(record({ changeable: false, person: { key: "rina", name: "Rina" } }));
    let seen: string[] = [];
    await renderPage(PAGE, async () => {
      await asking();
      seen = actions();
    });
    expect(seen).toEqual(["Ask Nouva about this mission"]);
  });

  test.each([
    ["is switched off", { enabled: false }],
    ["answers everyone, and is told nothing of the household's work", { access: "open" }],
    ["is gone", { id: "somebody" }],
  ])("no Ask where its agent %s", async (_name, agent) => {
    answer(record({}, agent));
    let seen: string[] = [];
    await renderPage(PAGE, async () => {
      await eventually(() => actions().length > 0 && dom.document.querySelector('button[aria-label^="Chat with "]') !== null, 3_000, "the page, and who the agents are");
      seen = actions();
    });
    expect(seen.map((label) => label.split(" ")[0])).toEqual(["Tell", "Pause", "Stop"]);
  });
});
