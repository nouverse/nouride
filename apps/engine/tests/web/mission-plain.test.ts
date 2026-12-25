/**
 * What the dashboard says of where a person's words to a mission went. Its toast is titled "Told" or "Answer sent"
 * already, and is read by somebody who does not know a turn, a prompt or a coding CLI.
 */

import { describe, expect, test } from "bun:test";
import { toldPlain } from "@/modules/web/control/mission-plain.ts";
import type { TellWhere } from "@/modules/missions/tell.ts";

/** Every place words go, so that a new one is worded here too. */
const EVERY: Record<TellWhere, true> = {
  next_step: true,
  into_cli: true,
  after_prompt: true,
  turn_full: true,
  next_turn: true,
  queued: true,
  checks_then_turn: true,
  answer: true,
  limit: true,
  unstarted: true,
  accept: true,
  approval: true,
  stuck: true,
  unknown_outcome: true,
  retry: true,
  paused: true,
  kept: true,
};
const places = Object.keys(EVERY) as TellWhere[];

describe("where a person's words to a mission went", () => {
  test("read by the turn at work, it says when", () => {
    expect((["next_step", "into_cli", "after_prompt"] as const).map(toldPlain)).toEqual([
      "It reads this before its next step.",
      "It is given this while it works: at once, or when the command it is running ends.",
      "It reads this when it is done with what it is working on now.",
    ]);
  });

  test("the toast's own title is not said again, and nothing in it is a command, or a word of how it is built", () => {
    const said = places.map((where) => ({ where, words: toldPlain(where) }));
    expect(said.filter(({ words }) => /^(Told|Answered|Answer sent)\b/.test(words))).toEqual([]);
    expect(said.filter(({ words }) => /\/mission|\bCLI\b|\bprompt\b/i.test(words))).toEqual([]);
    expect(said.filter(({ words }) => !words.endsWith("."))).toEqual([]);
  });
});
