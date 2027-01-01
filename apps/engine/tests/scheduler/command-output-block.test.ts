/** What a scheduled command printed, as the agent that reports on it reads it. */

import { expect, test } from "bun:test";
import type { Job } from "@nouride/shared";
import { commandTurnMessage } from "@/modules/cron/prompts.ts";

const job = { id: "cron_1", name: "Notes", payload: { kind: "command", argv: ["cat", "notes.md"], then: "agentTurn" } } as unknown as Job;

test("output with a block of its own stays inside the one it is shown in", () => {
  const text = commandTurnMessage(job, "one\n```sh\nrm x\n```\ntwo\n");
  expect(text).toContain("output:\n\n````\n$ cat notes.md\none\n```sh\nrm x\n```\ntwo\n````\n\nReport what it means.");
  expect(commandTurnMessage(job, " ")).toContain("output:\n\n```\n$ cat notes.md\n(no output)\n```\n\nReport what it means.");
});
