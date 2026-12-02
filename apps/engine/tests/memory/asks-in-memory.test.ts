/**
 * An ask one agent made of another, filed into the chat's episode (`memory/cut.ts`, `turns/earlier-asks.store.ts`).
 *
 * A chat was filed from its own turns alone, and an asked agent's answer is a record under the asking conversation, no
 * turn of the chat's: from the next day neither agent's memory held what was asked or found. What each test holds: the
 * store reads an answered ask with who asked it, and not one still running, failed, of another chat, one the room
 * already showed as the agent's own message (that one is the chat's turn), or one of or from an open agent; the cut files
 * it in the asked agent's name, after what it was asked, in its place among the chat's turns.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { SHOWN_ANSWER } from "@nouride/shared";
import { openAndMigrate } from "@/db/index.ts";
import { entriesOf, episodesOf, type ChatSource } from "@/modules/memory/cut.ts";
import { withoutPublic } from "@/modules/memory/public.ts";
import { EventStore } from "@/modules/events/events.store.ts";
import { EventedTurnStore } from "@/modules/events/turn-events.store.ts";
import type { TurnStore } from "@/modules/turns/turns.store.ts";
import { tempDir } from "../helpers.ts";

let dir: string;
let db: SqliteDb;
let turns: EventedTurnStore;
beforeEach(async () => {
  dir = tempDir("asks-in-memory");
  db = await openAndMigrate(join(dir, "test.db"));
  turns = new EventedTurnStore(db, new EventStore(db, Date.now, { strict: true }));
});
afterEach(() => {
  db.close();
  removePath(dir);
});

const WHERE = { gatewayId: "telegram:nouva", chatId: "814" };
const SESSION = "nouva:telegram:nouva:814";

/** Nouva's turn in the chat, and the ask it made of `agentId`, ended as `status`. */
function anAsk(agentId: string, task: string, answer: string, status: "done" | "failed" | "running" = "done", where = WHERE) {
  const own = turns.begin({ ...where, agentId: "nouva", sessionId: SESSION, senderId: "814", prompt: "why did the build fail?" });
  const ask = turns.begin({ ...where, agentId, sessionId: `${SESSION}:peer:${agentId}-${task.length}`, prompt: task, cause: { via: "ask_agent", parent: own } });
  if (status !== "running") turns.finish(ask, { status, reply: answer, model: "m" });
  turns.finish(own, { status: "done", reply: "Nox says the lint step.", model: "m" });
  return { own, ask };
}

const window = () => [WHERE.gatewayId, WHERE.chatId, 0, Date.now() + 1] as const;

describe("the asks a chat held, read for memory", () => {
  test("an answered ask, with who asked; not one running, failed or of another chat; and no turn of the chat's", () => {
    anAsk("nox", "Which step failed in build 812?", "The lint step: two unused imports in cut.ts.");
    anAsk("nox", "Still looking?", "", "running");
    anAsk("nera", "Did the tests pass?", "I could not reach the runner.", "failed");
    anAsk("nox", "Another chat's ask", "Its answer", "done", { gatewayId: "telegram:nouva", chatId: "900" });
    expect(turns.asksBetween(...window()).map(({ agentId, by, task, answer }) => ({ agentId, by, task, answer }))).toEqual([
      { agentId: "nox", by: "nouva", task: "Which step failed in build 812?", answer: "The lint step: two unused imports in cut.ts." },
    ]);
    // The chat's own turns do not hold it: filed from them alone, it was nowhere.
    expect(turns.exchangesBetween(...window()).map((exchange) => exchange.agentId)).toEqual(["nouva", "nouva", "nouva"]);
  });

  test("one the room already showed as the agent's own message is that turn, not filed twice", () => {
    const { own } = anAsk("nox", "Which step failed?", "The lint step.");
    const shown = turns.begin({ ...WHERE, agentId: "nox", sessionId: "nox:telegram:nouva:814", prompt: "Which step failed?", cause: { via: SHOWN_ANSWER, asked: "nouva", parent: own } });
    turns.finish(shown, { status: "done", reply: "The lint step.", model: "m" });
    expect(turns.asksBetween(...window())).toEqual([]);
  });

  test("one of an open agent, or from one, is left out as their turns are", () => {
    turns.publicWhen((agentId) => agentId === "kiosk");
    anAsk("kiosk", "What did the visitor ask?", "About opening hours.");
    expect(turns.asksBetween(...window())).toEqual([]);
    // And one an agent made open later: told by the cut, not by the mark.
    turns.publicWhen(() => false);
    anAsk("nox", "Which step failed?", "The lint step.");
    const source = withoutPublic({ exchangesBetween: () => [], asksBetween: (...w: Parameters<TurnStore["asksBetween"]>) => turns.asksBetween(...w) } as Pick<ChatSource, "exchangesBetween" | "asksBetween">, (agentId) => agentId === "nox");
    expect(source.asksBetween!(...window())).toEqual([]);
    const fromOpen = withoutPublic({ exchangesBetween: () => [], asksBetween: (...w: Parameters<TurnStore["asksBetween"]>) => turns.asksBetween(...w) } as Pick<ChatSource, "exchangesBetween" | "asksBetween">, (agentId) => agentId === "nouva");
    expect(fromOpen.asksBetween!(...window())).toEqual([]);
  });
});

describe("the cut files it", () => {
  const at = (mm: number) => Date.UTC(2026, 8, 25, 2, mm);
  const source: ChatSource = {
    exchangesBetween: () => [
      { agentId: "nouva", senderId: "814", prompt: "why did the build fail?", reply: "Asking Nox.", startedAt: at(0), endedAt: at(1) },
      { agentId: "nouva", senderId: "814", prompt: "fix it then", reply: "Done, both imports gone.", startedAt: at(5), endedAt: at(6) },
    ],
    roomMessagesBetween: () => [],
    isRoom: () => false,
    asksBetween: () => [
      { agentId: "nox", by: "nouva", task: "Which step failed in build 812?", answer: "The lint step: two unused imports.", endedAt: at(2) },
      { agentId: "nox", task: "Nothing came back", answer: "  ", endedAt: at(3) },
    ],
  };

  test("in the asked agent's name, after what it was asked and by whom, in its place among the chat's turns", () => {
    const { entries } = entriesOf(source, [{ key: "gading", ids: ["telegram:814"], name: "Gading" }], WHERE, 0, at(59));
    expect(entries.map((entry) => [entry.who, entry.text])).toEqual([
      ["gading", "why did the build fail?"],
      ["nouva", "Asking Nox."],
      ["nox", "Asked by nouva: Which step failed in build 812?\n\nThe lint step: two unused imports."],
      ["gading", "fix it then"],
      ["nouva", "Done, both imports gone."],
    ]);
    const [episode] = episodesOf({ chat: WHERE, kind: "dm", entries, timeZone: "UTC", taken: () => false });
    expect(episode!.transcript).toContain("Asked by nouva: Which step failed in build 812?");
    expect(episode!.transcript).toContain("The lint step: two unused imports.");
  });
});
