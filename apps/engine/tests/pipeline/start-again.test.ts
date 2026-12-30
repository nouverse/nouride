/**
 * Which jobs a restart cut off are started again: a helper or an ask, a first try, whose work stopped within the
 * last quarter of an hour. A background command never is: a process run twice is what the rule guards against. What a
 * job started again is told is asserted where it runs (`background-asks.test.ts`, `background-helpers.test.ts`); these
 * are the words on their own.
 */

import { describe, expect, test } from "bun:test";
import { CHECK_BEFORE_AGAIN, startedAgainNote } from "@/modules/jobs/again-text.ts";
import { INBOX_FRESH_MS } from "@/modules/pipeline/inbox.store.ts";
import { mayStartAgain } from "@/modules/pipeline/start-again.ts";

const NOW = 1_800_000_000_000;
const cut = { kind: "ask" as const, status: "interrupted" as const };

describe("which jobs a restart cut off are started again", () => {
  test("an ask and a helper, cut off within the window", () => {
    expect(mayStartAgain(cut, NOW - 60_000, NOW)).toBe(true);
    expect(mayStartAgain({ ...cut, kind: "helper" }, NOW - INBOX_FRESH_MS, NOW)).toBe(true);
  });

  test("never a background command", () => {
    expect(mayStartAgain({ ...cut, kind: "command" }, NOW - 1_000, NOW)).toBe(false);
  });

  test("never one that is itself a second try: once only", () => {
    expect(mayStartAgain({ ...cut, again: "job_first" }, NOW - 1_000, NOW)).toBe(false);
  });

  test("not one whose work stopped longer ago than the window", () => {
    expect(mayStartAgain(cut, NOW - INBOX_FRESH_MS - 1, NOW)).toBe(false);
  });

  test("not one that ended any other way", () => {
    for (const status of ["running", "succeeded", "failed", "killed"] as const) expect(mayStartAgain({ ...cut, status }, NOW - 1_000, NOW)).toBe(false);
  });
});

describe("what it is told", () => {
  test("which job was cut off and how long in, that it is the one try, to check what is done before anything, and its log", () => {
    const note = startedAgainNote({ job: "job_1", log: "10:00:01 → exec {\"command\":\"deploy\"}\n", ranMs: 125_000 });
    expect(note).toStartWith("[A restart of Nouride cut this work off 2m 5s after it began (job_1). It is started again now, once: cut off again, it is not started a third time.]");
    expect(note).toContain(CHECK_BEFORE_AGAIN);
    expect(CHECK_BEFORE_AGAIN).toContain("must not happen twice");
    expect(note).toContain('What was done before the restart, its log to where it stopped:\n```\n10:00:01 → exec {"command":"deploy"}\n```');
  });

  test("a log that holds a fence of its own stays inside its block", () => {
    expect(startedAgainNote({ job: "job_1", log: "wrote:\n```\ndone\n```", ranMs: 0 })).toContain("to where it stopped:\n````\nwrote:\n```\ndone\n```\n````");
  });

  test("with an empty log, that it wrote nothing — not an empty block to read as nothing done", () => {
    expect(startedAgainNote({ job: "job_1", log: "  \n", ranMs: 0 })).toContain("It wrote nothing to its log before the restart.");
  });
});
