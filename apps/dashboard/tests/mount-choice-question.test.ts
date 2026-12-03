/**
 * A question an agent asked with choices (`ask_choice`), as the chat draws it (`ChoiceQuestion`): through the whole app,
 * on a conversation the daemon hands with `ChatTurn.question`.
 *
 * The dashboard's connection keeps nothing it sends, so the question was in no conversation there: the chat showed only
 * what the agent said after it ("Waiting for your choice."), and nothing to pick. What each test holds: the question and
 * a button for each choice in place of those words; a press sends the choice as the person's message, once, and a failed
 * send gives the choices back; on a turn that is not the newest, the choices are there to read and not to press.
 */

import { describe, expect, test } from "bun:test";
import type { ChatTurn } from "@nouride/wire";
import { answer, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const transcript = WIRE["/sessions/ses_1/turns"] as { turns: ChatTurn[] } & Record<string, unknown>;
const QUESTION = { text: "Which way to open **Spotify**?", choices: ["The desktop app", "The web player", "Ask me later"] };
const asking = (over: Partial<ChatTurn> = {}): ChatTurn => ({ ...transcript.turns[0]!, id: "turn_q", prompt: "buka spotify", reply: "Waiting for your choice.", question: QUESTION, ...over });
/** The conversation at rest, nothing running: a turn at work holds the choices, as it holds the box. */
const conversation = (turns: ChatTurn[], running?: ChatTurn) =>
  answer({ "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns } }, "/sessions/ses_1/live": { status: 200, body: { jobs: [], turn: running ?? null } } });
const choices = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>("[data-question] button[data-choice]")];

describe("a question with choices, in the chat", () => {
  test("the question and a button for each choice, in place of what the agent said after it", async () => {
    conversation([asking()]);
    const seen = { labels: [] as string[], bold: "", filler: true, enabled: false };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => choices(host).length === 3, 3_000, "the choices");
      seen.labels = choices(host).map((button) => button.textContent ?? "");
      seen.bold = host.querySelector("[data-question] strong")?.textContent ?? "";
      seen.filler = host.textContent?.includes("Waiting for your choice.") === true;
      seen.enabled = choices(host).every((button) => !button.disabled);
    });
    expect(seen.labels).toEqual(QUESTION.choices);
    expect(seen.bold).toBe("Spotify");
    expect(seen.filler).toBe(false);
    expect(seen.enabled).toBe(true);
  });

  test("a press sends the choice's words as the person's message, once", async () => {
    conversation([asking()]);
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva" } } });
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => choices(host).length === 3 && !choices(host)[1]!.disabled, 3_000, "the choices");
        // Two presses in one instant, as a double tap: the second comes before the send shows as under way.
        choices(host)[1]!.click();
        choices(host)[0]!.click();
        await eventually(() => posted.posts.some((post) => post.path === "/chat/send"), 3_000, "sent");
        // Sent and not answered yet: a second press would send a second answer.
        await eventually(() => choices(host).every((button) => button.disabled), 2_000, "the choices held once pressed");
        choices(host)[0]!.click();
      });
      const sent = posted.posts.filter((post) => post.path === "/chat/send").map((post) => (post.body as { text: string }).text);
      expect(sent).toEqual(["The web player"]);
    } finally {
      posted.restore();
    }
  });

  test("a send that failed gives the choices back, to press again", async () => {
    conversation([asking()]);
    const posted = recordPosts({ "/chat/send": { status: 500, body: { error: "the daemon is restarting" } } });
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => choices(host).length === 3 && !choices(host)[1]!.disabled, 3_000, "the choices");
        choices(host)[1]!.click();
        await eventually(() => posted.posts.some((post) => post.path === "/chat/send"), 3_000, "sent");
        await eventually(() => choices(host).every((button) => !button.disabled), 3_000, "the choices back after the failed send");
      });
    } finally {
      posted.restore();
    }
  });

  test("on a turn that is not the newest, the choices are there to read, not to press", async () => {
    const later: ChatTurn = { ...transcript.turns[0]!, id: "turn_after", prompt: "The web player", reply: "Opening the web player." };
    conversation([asking(), later]);
    const seen = { count: 0, disabled: false };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => choices(host).length === 3 && host.textContent?.includes("Opening the web player.") === true, 3_000, "both turns");
      seen.count = choices(host).length;
      seen.disabled = choices(host).every((button) => button.disabled);
    });
    expect(seen.count).toBe(3);
    expect(seen.disabled).toBe(true);
  });

  test("while a turn runs, the choices wait with the box", async () => {
    const live = WIRE["/sessions/ses_1/live"] as { turn: ChatTurn };
    conversation([asking()], live.turn);
    const seen = { disabled: false };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => choices(host).length === 3, 3_000, "the choices");
      seen.disabled = choices(host).every((button) => button.disabled);
    });
    expect(seen.disabled).toBe(true);
  });
});
