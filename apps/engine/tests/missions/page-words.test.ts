/**
 * The rules a mission's turn reads on its page, word for word: what is sent to a model is behaviour, and each of these
 * sentences is there because a mission did the other thing.
 */

import { describe, expect, test } from "bun:test";
import { missionsHarness } from "./harness.ts";

describe("how a mission reaches its person, as its page says it", () => {
  test("a question goes through `ask`, never `send`", async () => {
    const h = await missionsHarness();
    const page = h.turn(await h.start())!.text;
    expect(page).toContain(
      '- Need the person? `mission` action "ask", one question, never `send`: what they answer in another chat does not come back to this mission.',
    );
    expect(page).toContain(" It reaches them at once and the mission waits for the answer.");
  });

  test("a question's first line is the question: a card and a notice show that line alone", async () => {
    const h = await missionsHarness();
    const page = h.turn(await h.start())!.text;
    expect(page).toContain("Its first line is the question itself, clear on its own: a notice and a list show no more of it. What they need to know to answer goes under it, after an empty line.");
  });
});

describe("how a mission ends, as its page says it", () => {
  test("its checklist is marked before it says it is done, which ends its turn at once, and stays on its page", async () => {
    const h = await missionsHarness();
    const page = h.turn(await h.start())!.text;
    expect(page).toContain('- When the goal is met, mark every step of the checklist done, or skipped with why, and leave it there: the person reads it beside the result. Then call `mission` with action "done": the result as `summary`,');
  });
});

describe("how a mission writes its report, as its page says it", () => {
  test("what came of it first, a table for a list, and a picture handed back and named where it belongs", async () => {
    const h = await missionsHarness();
    const page = h.turn(await h.start())!.text;
    expect(page).toContain("- The report is read on the mission's page. Lead with what came of it; a list of things with their state is a table;");
    expect(page).toContain("draw it with the `diagrams` skill where you carry it, hand the picture back among the files, and name it in the report where it belongs, `![what it shows](its file name)`: the page draws it there.");
    expect(page).toContain("One or two pictures, and the report still reads without them.");
  });
});
