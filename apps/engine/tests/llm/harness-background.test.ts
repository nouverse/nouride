/**
 * What the harness says of a background job, in one line (`prompt/exec-policy.ts`).
 *
 * Three lines said it: that long work must be a background job, that starting one ends the turn, and `keep_working`.
 * Each ended on the same thing, that the daemon tells you when the job is over. Every rule of the three is in the one
 * line: a rule lost in the merge is a behaviour changed, and each was written after a turn went wrong without it.
 */

import { describe, expect, test } from "bun:test";
import { renderExecPolicy } from "@/modules/llm/prompt/exec-policy.ts";

const text = renderExecPolicy({ grantsHeld: 0 }, false, "balanced", false).join("\n");

describe("a background job, as the harness says it", () => {
  test("one line holds every rule: long work must be one, starting it ends the turn, and keep_working", () => {
    const line = text.split("\n").find((one) => one.includes("must use `background: true`"))!;
    for (const rule of [
      "a foreground command is killed at the turn deadline and its work is lost",
      "Nouride may move it to the background for you",
      "Starting a background job ends this turn: after it you get one short reply and no further tool calls",
      "make any other call you need before it or in the same message",
      "The daemon wakes you when the job finishes",
      "With other work that does not need its result, pass `keep_working: true` and do it while the job runs",
      "when what comes next needs the result, leave it off",
    ]) expect(line).toContain(rule);
  });

  test("the wake-up and keep_working are said once, not once a line", () => {
    expect(text.split("The daemon wakes you when the job finishes").length - 1).toBe(1);
    expect(text.split("keep_working").length - 1).toBe(1);
    expect(text.split("ends this turn").length - 1).toBe(1);
  });

  test("a server and a wait keep their own lines: neither is a job that ends", () => {
    expect(text).toContain("- A server you start so it can be used or shown");
    expect(text).toContain("- Waiting is background work too.");
  });
});
