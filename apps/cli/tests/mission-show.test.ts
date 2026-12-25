/**
 * `nouride mission show`: a mission's files, each by its path and what became of it. They are objects on the wire
 * (path, sent, held back), and were printed as "[object Object]".
 */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { mission as missionCommand } from "../src/commands/mission.ts";

const MISSION = {
  id: "msn_1", title: "A note", agentId: "nova", status: "done", goal: "Write a note", checks: [], tokensUsed: 0, workedMs: 0,
  limits: { tokens: 1_000_000, hours: 1, turns: 10 }, turns: 1, report: "Done.", lastCheck: null, answers: [], told: [], workdir: "/w/msn_1",
  files: [{ path: "note.md", send: true }, { path: "made.png", send: false }, { path: ".env", send: false, held: true }],
};

async function shown(mission: unknown, detail: Record<string, unknown> = {}): Promise<string> {
  const client = { get: async <T>() => ({ mission, sessionId: "s", plan: null, parked: [], ...detail }) as T } as unknown as Client;
  const said: string[] = [];
  const log = spyOn(console, "log").mockImplementation((line?: unknown) => void said.push(String(line)));
  try {
    await missionCommand(client, ["show", "msn_1"]);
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
