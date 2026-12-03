/**
 * A long conversation, as the Chats page draws it: a line where each day begins, named in the reader's own time zone
 * (`day-lines.ts`), over the first thing said that day and nowhere else.
 */

import { describe, expect, test } from "bun:test";
import type { ChatTurn } from "@nouride/wire";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const transcript = WIRE["/sessions/ses_1/turns"] as { turns: ChatTurn[] } & Record<string, unknown>;
const DAY = 86_400_000;

/** A turn of the conversation, `daysAgo` days back at the reader's local noon, the hour after that `hour`. */
function turnAt(id: string, daysAgo: number, hour: number, reply: string): ChatTurn {
  const day = new Date(Date.now() - daysAgo * DAY);
  day.setHours(hour, 0, 0, 0);
  return { ...transcript.turns[0]!, id, prompt: `question ${id}`, reply, startedAt: day.getTime(), endedAt: day.getTime() + 1_000 };
}

const lines = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-day-line]")].map((line) => line.dataset.dayLine);

describe("a line for each day inside a conversation", () => {
  test("over the first turn of each day: the oldest day by its date, then Yesterday, then Today, and none between turns of one day", async () => {
    const older = turnAt("t1", 5, 9, "five days ago, morning");
    const turns = [older, turnAt("t2", 5, 18, "five days ago, evening"), turnAt("t3", 1, 10, "yesterday"), turnAt("t4", 0, 8, "this morning"), turnAt("t5", 0, 9, "an hour later")];
    // Nothing at work: the shared fixture's turn at work is from another day.
    answer({ "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns, events: [], messages: [] } }, "/sessions/ses_1/live": { status: 200, body: { turn: null, jobs: [] } } });
    const seen = { lines: [] as (string | undefined)[], order: [] as string[] };
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.textContent?.includes("an hour later") === true, 3_000, "the conversation");
      seen.lines = lines(host);
      const text = host.textContent ?? "";
      const said = ["five days ago, morning", "five days ago, evening", "Yesterday", "yesterday", "Today", "this morning", "an hour later"];
      seen.order = [...said].sort((a, b) => text.indexOf(a) - text.indexOf(b));
    });
    const oldest = new Intl.DateTimeFormat([], { weekday: "long", day: "numeric", month: "long", ...(new Date(older.startedAt).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) }).format(older.startedAt);
    expect(seen.lines).toEqual([oldest, "Yesterday", "Today"]);
    expect(seen.order).toEqual(["five days ago, morning", "five days ago, evening", "Yesterday", "yesterday", "Today", "this morning", "an hour later"]);
  });
});
