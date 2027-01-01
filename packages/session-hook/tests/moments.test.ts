/** What is written down, asked and sent as a session goes on (`src/program/moments.ts`), with Nouride and the app played. */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LONGEST_SAVE, type Moment, OVER, type SessionSent } from "../src/apps.ts";
import { Moments } from "../src/program/moments.ts";
import type { Answer } from "../src/program/nouride.ts";
import { Records } from "../src/program/record.ts";

const MINUTE = 60_000;
const saved: Answer = { status: 200, said: {} };
const over: Answer = { status: 410, said: { nouride: OVER } };

let folder: string;
let now: number;
let asked: { what: string; seconds: number; body?: SessionSent }[];
let later: string[][];
let takenOut: number;
let answers: (body?: SessionSent) => Answer | null;

beforeEach(() => {
  folder = join(mkdtempSync(join(tmpdir(), "nouride-hook-moments-")), "nouride");
  mkdirSync(folder);
  now = Date.now();
  [asked, later, takenOut] = [[], [], 0];
  answers = () => saved;
});
afterEach(() => rmSync(join(folder, ".."), { recursive: true, force: true }));

const moments = () =>
  new Moments({
    folder,
    ask: (what, seconds, body) => {
      asked.push({ what, seconds, ...(body ? { body } : {}) });
      return answers(body);
    },
    later: (sessions) => void later.push(sessions),
    takeOut: () => void (takenOut += 1),
    now: () => now,
  });
/** One process for each event, as an app has it. */
const on = (moment: Moment, told: object) => moments().came(moment, { session_id: "one", ...told });
const said = (session = "one") => new Records(join(folder, "sessions"), () => now).said(session).map(({ role, text }) => [role, text]);
const exchange = (question = "Why is it red?", answer = "The clock was wrong.", session = "one") => {
  on("prompt", { session_id: session, prompt: question });
  now += 20_000;
  on("reply", { session_id: session, last_assistant_message: answer });
};
/** The session's file as if nothing had been said in it for so long. */
const quiet = (session: string, ms: number) => utimesSync(join(folder, "sessions", `${session}.jsonl`), (now - ms) / 1000, (now - ms) / 1000);

describe("what is said", () => {
  test("is written down with its secrets out of it, and nothing is asked or sent meanwhile", () => {
    const token = `ghp_${"a1B2c3D4e5F6".repeat(3)}`;
    on("prompt", { prompt: `  Use ${token} to clone it  ` });
    on("reply", { last_assistant_message: `Cloned with ${token}.` });
    expect(said()).toEqual([["user", "Use [redacted:api-key] to clone it"], ["assistant", "Cloned with [redacted:api-key]."]]);
    expect(readFileSync(join(folder, "sessions", "one.jsonl"), "utf8")).not.toContain("a1B2c3");
    expect([asked, later]).toEqual([[], []]);
  });

  test("loses a secret that the cut of a long text would have gone through", () => {
    const token = `ghp_${"a1B2c3D4e5F6".repeat(3)}`;
    for (let before = LONGEST_SAVE / 2 - 60; before < LONGEST_SAVE / 2 + 60; before += 7) on("prompt", { prompt: `${"x ".repeat(before / 2)}${token}${" y".repeat(LONGEST_SAVE)}` });
    const kept = said().map(([, text]) => text!);
    expect(kept.length).toBeGreaterThan(10);
    for (const text of kept) {
      expect(text.length).toBeLessThanOrEqual(LONGEST_SAVE + 40);
      expect(text).not.toMatch(/a1B2|c3D4|e5F6/);
    }
  });

  test("is left alone where it is a helper's, empty, or no text at all", () => {
    on("prompt", { prompt: "look for it", agent_id: "helper-1", agent_type: "Explore" });
    on("reply", { last_assistant_message: "found it", agent_id: "helper-1" });
    for (const nothing of ["", "  \n", null, undefined, 7, ["a"]]) on("reply", { last_assistant_message: nothing });
    on("prompt", { session_id: undefined, prompt: "hello" });
    on("prompt", { session_id: 12, prompt: "hello" });
    expect(existsSync(join(folder, "sessions"))).toBe(false);
  });
});

describe("a session is sent", () => {
  test("when it ends, by a process of its own", () => {
    exchange();
    on("end", { reason: "other" });
    expect([later, asked]).toEqual([[["one"]], []]);
  });

  test("each hour while it goes on", () => {
    exchange();
    now += 58 * MINUTE;
    exchange("And now?", "Green.");
    expect(later).toEqual([]);
    now += 2 * MINUTE;
    exchange("Why?", "The clock.");
    expect(later).toEqual([["one"]]);
    moments().send(["one"]);
    utimesSync(join(folder, "sessions", "one.sent.json"), now / 1000, now / 1000);
    now += 30 * MINUTE;
    exchange("Thanks", "Any time.");
    expect(later).toHaveLength(1);
    now += 31 * MINUTE;
    exchange("One more", "Yes.");
    expect(later).toHaveLength(2);
  });

  test("before the app sums it up, and at another start where its end was never told", () => {
    exchange("a", "b", "left");
    quiet("left", 11 * MINUTE);
    exchange("a", "b", "open");
    exchange();
    quiet("one", 11 * MINUTE);
    on("start", { source: "compact" });
    expect(later).toEqual([["left", "one"]]);
    on("start", { source: "resume" });
    expect(later).toEqual([["left", "one"], ["left"]]);
  });

  test("as its stretches, one after another, and each only once", () => {
    exchange();
    now += 5 * 60 * MINUTE;
    exchange("Tomorrow?", "Yes.");
    moments().send(["one"]);
    moments().send(["one"]);
    const bodies = asked.map(({ body }) => body!);
    expect(asked.map(({ what, seconds }) => [what, seconds])).toEqual([["save", 30], ["save", 30]]);
    expect(bodies.map(({ session, turns }) => [session, turns.map(({ text }) => text)])).toEqual([["one", ["Why is it red?", "The clock was wrong."]], ["one", ["Tomorrow?", "Yes."]]]);
    expect(new Set(bodies.map(({ stretch }) => stretch)).size).toBe(2);
  });

  test("whole again under the same name when more was said in it", () => {
    exchange();
    moments().send(["one"]);
    now += MINUTE;
    exchange("Sure?", "Quite.");
    moments().send(["one"]);
    expect(asked[1]!.body!.stretch).toBe(asked[0]!.body!.stretch);
    expect(asked[1]!.body!.turns).toHaveLength(4);
  });

  test("with what was said while it was on its way", () => {
    exchange();
    answers = () => {
      if (asked.length === 1) exchange("Wait", "What?");
      return saved;
    };
    moments().send(["one"]);
    expect(asked.map(({ body }) => body!.turns.length)).toEqual([2, 4]);
  });

  test("short enough for one save", () => {
    exchange("x ".repeat(LONGEST_SAVE), "y ".repeat(LONGEST_SAVE));
    exchange("z ".repeat(LONGEST_SAVE), "The end.");
    moments().send(["one"]);
    for (const { text } of asked[0]!.body!.turns.slice(0, 3)) expect(text.match(/\[… .*? …\]/g)).toEqual(["[… the middle is left out …]"]);
    expect(asked[0]!.body!.turns.reduce((sum, { text }) => sum + text.length, 0)).toBeLessThanOrEqual(LONGEST_SAVE);
    expect(asked[0]!.body!.turns.at(-1)!.text).toBe("The end.");
  });

  test("again later where it was not taken, and not where it never will be", () => {
    exchange();
    exchange("a", "b", "other");
    for (const no of [null, { status: 503, said: {} }, { status: 429, said: {} }, { status: 403, said: {} }, { status: 401, said: {} }, { status: 410, said: {} }, { status: 302, said: {} }]) {
      asked = [];
      answers = () => no;
      moments().send(["one", "other"]);
      // The rest is not tried either: what one was refused for, or that nothing answers, is so for the next.
      expect(asked).toHaveLength(1);
      expect(new Records(join(folder, "sessions")).waiting("one")).toHaveLength(1);
    }
    asked = [];
    answers = () => ({ status: 413, said: {} });
    moments().send(["one"]);
    answers = () => ({ status: 400, said: {} });
    moments().send(["other"]);
    moments().send(["one", "other"]);
    expect(asked.map(({ body }) => body!.session)).toEqual(["one", "other"]);
    expect(takenOut).toBe(0);
  });

  test("no more once Nouride says that this is over", () => {
    exchange();
    exchange("a", "b", "other");
    answers = () => over;
    moments().send(["one", "other"]);
    expect([asked.length, takenOut]).toEqual([1, 1]);
  });
});

describe("a session starts", () => {
  const context = { status: 200, said: { context: "What is remembered: the build is green." } };

  test("with what is remembered, in the words both apps read it in", () => {
    answers = () => context;
    for (const source of ["startup", "clear", "compact"]) expect(JSON.parse(on("start", { source }))).toEqual({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "What is remembered: the build is green." } });
    expect(asked[0]).toEqual({ what: "opening", seconds: 2 });
  });

  test("as it was where it goes on from before", () => {
    answers = () => context;
    for (const source of ["resume", "fork", undefined, "something new"]) expect(on("start", { source })).toBe("");
    expect(asked).toEqual([]);
  });

  test("as ever where Nouride is out of reach, and is not asked again for a while", () => {
    answers = () => null;
    expect(on("start", { source: "startup" })).toBe("");
    now += 4 * MINUTE;
    answers = () => context;
    expect(on("start", { source: "startup" })).toBe("");
    expect(asked).toHaveLength(1);
    now += 2 * MINUTE;
    expect(on("start", { source: "startup" })).toContain("the build is green");
    now += 1_000;
    expect(on("start", { source: "clear" })).toContain("the build is green");
  });

  test("as ever with an answer that is not Nouride's, or that says nothing", () => {
    for (const answer of [{ status: 200, said: {} }, { status: 200, said: { context: "" } }, { status: 200, said: { context: 7 } }, { status: 403, said: { context: "no" } }, { status: 410, said: { context: "gone" } }, { status: 502, said: {} }]) {
      answers = () => answer;
      expect(on("start", { source: "startup" })).toBe("");
    }
    expect([asked.length, takenOut]).toEqual([6, 0]);
  });

  test("and the hook is taken out where Nouride says that it is over", () => {
    answers = () => over;
    expect(on("start", { source: "startup" })).toBe("");
    expect(takenOut).toBe(1);
  });
});
