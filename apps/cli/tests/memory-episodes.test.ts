/** `nouride memory episodes`: the list it prints, and whether that is all of them. */

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { memoryCommand } from "../src/commands/memory.ts";

let chat: string | undefined;
beforeEach(() => {
  // Inside an agent's turn the command refuses: what runs this test may be one.
  chat = process.env.NOURIDE_CHAT_ID;
  delete process.env.NOURIDE_CHAT_ID;
});
afterEach(() => {
  if (chat !== undefined) process.env.NOURIDE_CHAT_ID = chat;
});

const episode = (id: string, day: string) => ({ id, day, agents: ["nova"], participants: ["mira"], tags: ["trip"], summary: `About ${id}.` });

test("says that there are older ones where the daemon left some out, and nothing of them where it did not", async () => {
  const episodes = [episode("b", "2026-09-25"), episode("a", "2026-09-24")];
  for (const cut of [true, false]) {
    const said: string[] = [];
    const log = spyOn(console, "log").mockImplementation((line?: unknown) => void said.push(String(line).replace(/\x1b\[[0-9;]*m/g, "")));
    try {
      await memoryCommand({ get: async () => ({ episodes, cut }) } as never, ["episodes", "--limit", "2"]);
    } finally {
      log.mockRestore();
    }
    const listed = ["2026-09-24", "  nova with mira #trip About a. ⟨a⟩", "2026-09-25", "  nova with mira #trip About b. ⟨b⟩"];
    expect(said).toEqual([...listed, ...(cut ? ["! the newest 2: there are older ones (--until or another filter, or --limit up to 500)"] : [])]);
  }
});
