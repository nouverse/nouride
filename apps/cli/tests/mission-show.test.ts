/**
 * `nouride mission show`: a mission's files, each by its path and what became of it. They are objects on the wire
 * (path, sent, held back), and were printed as "[object Object]". A draft, there and in the list: not started, with
 * how it is, where it read "needs you (accept)", "turn 1 of at most 250".
 */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { mission as missionCommand } from "../src/commands/mission.ts";

const MISSION = {
  id: "msn_1", title: "A note", agentId: "nova", status: "done", goal: "Write a note", checks: [], tokensUsed: 0, workedMs: 0,
  limits: { tokens: 1_000_000, hours: 1, turns: 10 }, turns: 1, report: "Done.", lastCheck: null, answers: [], told: [], workdir: "/w/msn_1",
  files: [{ path: "note.md", send: true }, { path: "made.png", send: false }, { path: ".env", send: false, held: true }],
};

const shown = (mission: unknown, detail: Record<string, unknown> = {}): Promise<string> => printed(["show", "msn_1"], { mission, sessionId: "s", plan: null, parked: [], ...detail });

async function printed(args: string[], answer: unknown): Promise<string> {
  const client = { get: async <T>() => answer as T } as unknown as Client;
  const said: string[] = [];
  const log = spyOn(console, "log").mockImplementation((line?: unknown) => void said.push(String(line)));
  try {
    await missionCommand(client, args);
  } finally {
    log.mockRestore();
  }
  return said.join("\n").replace(/\x1b\[[0-9;]*m/g, "");
}

test("a mission's files are listed by path, with what became of each", async () => {
  const out = await shown(MISSION);
  expect(out).not.toContain("[object Object]");
  expect(out).toContain("Files:\n    note.md (sent to its chat)\n    made.png\n    .env (held back: its name says it may hold credentials)");
  expect(await shown({ ...MISSION, files: [] })).not.toContain("Files:");
});

test("one that has ended says how it is opened again, while it can be", async () => {
  expect(await shown(MISSION, { reopens: true })).toContain("To open it again with what is still missing: nouride mission continue msn_1 <what is missing>");
  expect(await shown(MISSION)).not.toContain("open it again");
});

const DRAFT = { ...MISSION, id: "msn_2", title: "Four lines about tea", status: "waiting", seen: "needs_you", waitKind: "accept", reason: "a draft, not started", startedAt: null, endedAt: null, turnsUsed: 0, report: null, files: [] };
const AT_WORK = { ...MISSION, id: "msn_3", title: "A count", status: "running", seen: "working", waitKind: null, startedAt: 1, endedAt: null, turnsUsed: 2 };
const ASKS = { ...AT_WORK, id: "msn_4", title: "A question", status: "waiting", seen: "needs_you", waitKind: "input", reason: "which colour?" };
/** One that did the work and waits for a yes to its result: no draft, though it waits for the same word. */
const RESULT = { ...ASKS, id: "msn_5", title: "A result", waitKind: "accept", reason: "your yes" };
const ENDED = { ...MISSION, id: "msn_6", title: "A note", seen: "done", waitKind: null, startedAt: 1, endedAt: 2, turnsUsed: 1 };

test("a draft is said to be one, with its limits and how it is started, and nothing is said to wait", async () => {
  const out = await shown(DRAFT);
  expect(out).toContain("Four lines about tea · msn_2 · nova · draft, not started\n");
  expect(out).toContain("\n  It asks whether to go on after 1h of work, 10 turns or 1.0M tokens, whichever comes first.\n");
  expect(out).toContain("\n  To start it: nouride mission accept msn_2; to drop it: nouride mission stop msn_2");
  for (const wrong of ["needs you", "Waiting for", "turn 1 of", "0k of"]) expect(out, wrong).not.toContain(wrong);
  // An agent on a coding CLI is held to no turn limit.
  expect(await shown({ ...DRAFT, shown: { turns: false, tokens: "known" } })).toContain("after 1h of work or 1.0M tokens, whichever");
  // One whose result waits for a yes is none.
  expect(await shown(RESULT)).toContain("A result · msn_5 · nova · needs you (accept)");
});

test("the list has what needs you, what runs, the drafts, then what ended", async () => {
  const out = await printed([], { missions: [DRAFT, ASKS, RESULT, AT_WORK, ENDED] });
  expect(out.split("\n").filter((line) => /^\S/.test(line)).slice(0, 5)).toEqual(["✋ A question", "✋ A result", "● A count", "○ Four lines about tea", "✓ A note"]);
  expect(out).toContain("    msn_2 · nova · draft, not started\n");
  expect(out).toContain("    msn_4 · nova · needs you (input) · turn 2/10\n");
  // Drafts alone: nothing runs.
  expect(await printed([], { missions: [DRAFT] })).toStartWith("nothing running\n○ Four lines about tea\n");
});
