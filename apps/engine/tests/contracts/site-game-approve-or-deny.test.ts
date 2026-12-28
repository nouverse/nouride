/**
 * Approve or Deny: the agents ask, and whoever plays decides (`games/approve-or-deny`).
 *
 * Its rules are plain modules that know no screen, so whole shifts are played here without one:
 *
 * - a shift is twenty cards of three levels, about half of each to approve, and nothing about their order tells which;
 * - what was not seen yet comes first, over as many shifts as there are cards for;
 * - a wrong answer and none in time each burn one of three servers, and the third ends the shift;
 * - every level leaves less time, and a card that is longer to read is no harder than a short one.
 *
 * What the cards say is held by `site-game-approve-or-deny-cards.test.ts`.
 */

import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { MAY_TAKE, SITE } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);
const GAME = join(SITE, "src/games/approve-or-deny");

interface Card {
  level: 1 | 2 | 3;
  ok: boolean;
  reads: number;
  tells: number;
}
interface Run {
  mode: "comes" | "asks" | "goes" | "tells" | "lost" | "won";
  since: number;
  long: number;
  seen: Set<number>;
  line: number[];
  at: number;
  servers: number;
  settled: number;
  points: number;
  answer: boolean | null;
  mistake: { card: number; answer: boolean | null } | null;
  dark: number;
  happened: string[];
}
interface Rules {
  STEP: number;
  SERVERS: number;
  WORTH: { right: number; quick: number; server: number };
  newRun: (deck: readonly Card[], seen: Set<number>, seed: number) => Run;
  press: (run: Run, ok: boolean) => void;
  step: (run: Run) => void;
  cardOf: (run: Run) => Card;
  leftOf: (run: Run) => number;
  hurries: (run: Run) => boolean;
  isOver: (run: Run) => boolean;
  farOf: (run: Run) => number;
}
interface Levels {
  LEVELS: ReadonlyArray<{ level: number; cards: number; think: number }>;
  timeFor: (card: Card) => number;
  toldFor: (letters: number) => number;
}

const rules = (await import(join(GAME, "rules.mjs"))) as Rules;
const { LEVELS, timeFor, toldFor } = (await import(join(GAME, "level.mjs"))) as Levels;
const { newRun, press, step, cardOf, leftOf, STEP } = rules;

/** A deck that says nothing: so many cards of each level and answer, each a little longer than the one before. */
const deckOf = (each: number): Card[] =>
  ([1, 2, 3] as const).flatMap((level) => [true, false].flatMap((ok) => Array.from({ length: each }, (_, i) => ({ level, ok, reads: 40 + i, tells: 30 + i }))));
const DECK = deckOf(19);
const shift = (seed = 1, seen = new Set<number>(), deck = DECK) => newRun(deck, seen, seed);

/** Plays on until something is so, and says how many seconds that took. */
function playTo(run: Run, done: (run: Run) => boolean, most = 60): number {
  let steps = 0;
  while (!done(run) && steps * STEP < most) {
    step(run);
    steps++;
  }
  return steps * STEP;
}
const asks = (run: Run) => run.mode === "asks" || rules.isOver(run);
/** One card answered as it should be, or not, or not at all; and on to where the next one is asked. */
function answer(run: Run, how: "right" | "wrong" | "late"): void {
  playTo(run, asks);
  if (how === "late") playTo(run, ({ mode }) => mode !== "asks");
  else press(run, cardOf(run).ok === (how === "right"));
  playTo(run, (now) => now.mode !== "goes" && now.mode !== "tells");
}
/** A whole shift, card by card: what is not said is answered right. */
function played(run: Run, ...how: Array<"right" | "wrong" | "late">): Run {
  for (let i = 0; i < 20 && !rules.isOver(run); i++) answer(run, how[i] ?? "right");
  playTo(run, rules.isOver);
  return run;
}

describe("a shift", () => {
  test("is six easy cards and then seven and seven, and about half of each level are to approve", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const cards = shift(seed).line.map((place) => DECK[place]!);
      expect(cards.map(({ level }) => level).join("")).toBe("11111122222223333333");
      for (const { level, cards: count } of LEVELS) {
        const yes = cards.filter((card) => card.level === level && card.ok).length;
        expect([seed, level, [Math.floor(count / 2), Math.ceil(count / 2)].includes(yes)]).toEqual([seed, level, true]);
      }
    }
  });

  test("tells by its order nothing of what is right: at every place about half are to approve", () => {
    const shifts = 1500;
    const yes = Array.from({ length: 20 }, () => 0);
    for (let seed = 1; seed <= shifts; seed++) for (const [i, place] of shift(seed * 7919).line.entries()) yes[i]! += DECK[place]!.ok ? 1 : 0;
    for (const [i, count] of yes.entries()) expect([i, Math.abs(count / shifts - 0.5) < 0.06]).toEqual([i, true]);
  });

  test("is the same for the same number, and another for another", () => {
    expect(shift(5).line).toEqual(shift(5).line);
    expect(shift(5).line).not.toEqual(shift(6).line);
  });

  test("brings a card again only once there is no new one of its kind, over as many shifts as that takes, and then the one that was asked longest ago", () => {
    const seen = new Set<number>();
    /** What was asked, that which was asked last at the end: kept here, and not read from what the game keeps. */
    let before: number[] = [];
    let again = 0;
    for (let seed = 1; seed <= 14; seed++) {
      const run = shift(seed, seen);
      expect(new Set(run.line).size).toBe(20);
      for (const { level } of LEVELS) {
        for (const ok of [true, false]) {
          const isKind = (place: number) => DECK[place]!.level === level && DECK[place]!.ok === ok;
          const drawn = run.line.filter(isKind);
          const old = before.filter(isKind);
          const known = drawn.filter((place) => old.includes(place));
          again += known.length;
          // Those it takes of the ones that were seen are the ones at the head of that line, and it takes none while a new one stays out.
          expect([seed, level, ok, known.sort()]).toEqual([seed, level, ok, old.slice(0, known.length).sort()]);
          expect([seed, level, ok, known.length === 0 || drawn.length - known.length === 19 - old.length]).toEqual([seed, level, ok, true]);
        }
      }
      before = [...before.filter((place) => !run.line.includes(place)), ...played(run).line];
    }
    // Five shifts in a row bring nothing twice; by the fourteenth everything went round more than once.
    expect(again).toBeGreaterThan(100);
  });

  test("five shifts in a row are a hundred cards, and no two of them the same", () => {
    for (let start = 1; start <= 30; start++) {
      const seen = new Set<number>();
      const asked = Array.from({ length: 5 }, (_, i) => played(shift(start * 100 + i, seen)).line).flat();
      expect([start, asked.length, new Set(asked).size]).toEqual([start, 100, 100]);
    }
  });

  test("a card counts as seen when it is asked, and not when it is drawn: one that was cut short leaves its others new", () => {
    const seen = new Set<number>();
    const run = played(shift(3, seen), "wrong", "wrong", "wrong");
    expect(run.mode).toBe("lost");
    expect([...seen]).toEqual(run.line.slice(0, 3));
  });
});

describe("an answer", () => {
  test("that is right settles the card, approved or denied, and is worth more the sooner it comes", () => {
    for (const ok of [true, false]) {
      const run = shift(2);
      playTo(run, asks);
      while (cardOf(run).ok !== ok) answer(run, "right"), playTo(run, asks);
      const [settled, points] = [run.settled, run.points];
      run.happened.length = 0;
      press(run, ok);
      expect([run.settled - settled, run.points - points, run.servers]).toEqual([1, 20, 3]);
      expect(run.happened).toEqual([ok ? "approved" : "denied"]);
    }
    const slow = shift(2);
    playTo(slow, asks);
    playTo(slow, (run) => leftOf(run) < 0.02);
    press(slow, cardOf(slow).ok);
    expect([slow.settled, slow.points]).toEqual([1, 10]);
  });

  test("that is wrong burns a server, is worth nothing, and what came of it is told", () => {
    const run = shift(2);
    playTo(run, asks);
    const card = run.line[0]!;
    press(run, !cardOf(run).ok);
    expect([run.servers, run.settled, run.points, run.happened.at(-1)]).toEqual([2, 0, 0, "wrong"]);
    expect(run.mistake).toEqual({ card, answer: !DECK[card]!.ok });
    playTo(run, ({ mode }) => mode !== "goes");
    expect([run.mode, run.at]).toEqual(["tells", 0]);
    // For as long as it takes to read.
    expect(playTo(run, ({ mode }) => mode !== "tells")).toBeCloseTo(toldFor(DECK[card]!.tells), 1);
    expect([run.mode, run.at]).toEqual(["comes", 1]);
  });

  test("that does not come in time is a mistake as well, whichever would have been right", () => {
    for (const ok of [true, false]) {
      const run = shift(4);
      playTo(run, asks);
      while (cardOf(run).ok !== ok) answer(run, "right"), playTo(run, asks);
      playTo(run, ({ mode }) => mode !== "asks");
      expect([run.servers, run.answer, run.happened.at(-1)]).toEqual([2, null, "late"]);
      expect(run.mistake).toEqual({ card: run.line[run.at]!, answer: null });
      step(run);
      expect(run.mode).toBe("tells");
    }
  });

  test("counts once, and only for a card that is there: a second press is no answer to the next one", () => {
    const run = shift(2);
    press(run, true);
    press(run, false);
    expect([run.mode, run.servers, run.settled]).toEqual(["comes", 3, 0]);
    playTo(run, asks);
    const { ok } = cardOf(run);
    press(run, ok);
    press(run, !ok);
    press(run, ok);
    playTo(run, ({ mode }) => mode === "comes");
    press(run, true);
    press(run, false);
    expect([run.at, run.servers, run.settled, run.mode]).toEqual([1, 3, 1, "comes"]);
  });

  test("after a mistake is the way on, but not at once: that press was still meant for the card", () => {
    const run = shift(2);
    playTo(run, asks);
    press(run, !cardOf(run).ok);
    playTo(run, ({ mode }) => mode === "tells");
    press(run, true);
    expect(run.mode).toBe("tells");
    playTo(run, ({ since }) => since >= 0.5);
    press(run, true);
    expect([run.mode, run.at, run.servers]).toEqual(["comes", 1, 2]);
  });
});

describe("the time for a card", () => {
  test("is less at every level, more for one that is longer to read, and never too little to read it twice", () => {
    const card = (level: 1 | 2 | 3, reads: number): Card => ({ level, ok: true, reads, tells: 0 });
    for (const reads of [20, 60, 100]) {
      const [one, two, three] = ([1, 2, 3] as const).map((level) => timeFor(card(level, reads))) as [number, number, number];
      expect([reads, one > two, two > three]).toEqual([reads, true, true]);
      // As quickly as most people read to themselves: a good twenty letters a second.
      expect([reads, three > (2 * reads) / 40 + 1]).toEqual([reads, true]);
    }
    expect(timeFor(card(1, 80))).toBeGreaterThan(timeFor(card(1, 40)));
  });

  test("is what the player gets, to the step, and it is said once that it runs short", () => {
    const run = shift(9);
    playTo(run, asks);
    run.happened.length = 0;
    const long = timeFor(cardOf(run));
    let hurried = 0;
    const took = playTo(run, (now) => ((hurried ||= rules.hurries(now) ? now.since : 0), now.mode !== "asks"));
    expect(Math.abs(took - long)).toBeLessThan(2 * STEP);
    expect(run.happened).toEqual(["hurry", "late"]);
    expect(hurried / long).toBeCloseTo(0.65, 1);
  });

  test("stands before a card is there, and stays where it was when the answer came", () => {
    const run = shift(9);
    expect(leftOf(run)).toBe(1);
    playTo(run, asks);
    playTo(run, (now) => leftOf(now) < 0.5);
    press(run, cardOf(run).ok);
    const left = leftOf(run);
    step(run);
    expect([run.mode, leftOf(run)]).toEqual(["goes", left]);
  });
});

describe("the end of a shift", () => {
  test("is the third mistake, whatever it was, and nothing goes on after it", () => {
    const run = played(shift(8), "right", "wrong", "late", "right", "wrong");
    expect([run.mode, run.servers, run.settled, run.at]).toEqual(["lost", 0, 2, 4]);
    expect(run.happened.at(-1)).toBe("lost");
    const { points, settled } = run;
    for (const ok of [true, false]) press(run, ok);
    playTo(run, () => false, 5);
    expect([run.mode, run.at, run.points, run.settled]).toEqual(["lost", 4, points, settled]);
    expect(rules.farOf(run)).toBe(25);
  });

  test("is its last card otherwise, and every server that is still up is worth something", () => {
    const { right, quick, server } = rules.WORTH;
    const best = played(shift(8));
    expect([best.mode, best.servers, best.settled, best.points]).toEqual(["won", 3, 20, 20 * (right + quick) + 3 * server]);
    expect([best.mistake, rules.farOf(best)]).toEqual([null, 100]);
    const two = played(shift(8), "wrong", "late");
    expect([two.mode, two.servers, two.settled, two.points]).toEqual(["won", 1, 18, 18 * (right + quick) + server]);
  });

  test("is told as well when the last card is the mistake, and is lost with the last server on it", () => {
    const almost = Array.from({ length: 19 }, () => "right" as const);
    const run = shift(8);
    for (const how of almost) answer(run, how);
    answer(run, "wrong");
    expect([run.mode, run.servers, run.settled]).toEqual(["won", 2, 19]);
    expect(played(shift(8), "wrong", "wrong", ...almost.slice(2), "wrong").mode).toBe("lost");
  });

  test("comes to a player who does nothing within a minute, and to one who only ever approves soon after", () => {
    const idle = shift(8);
    expect(playTo(idle, rules.isOver, 90)).toBeLessThan(60);
    expect([idle.mode, idle.settled]).toEqual(["lost", 0]);
    for (const ok of [true, false]) {
      let far = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const run = shift(seed);
        while (!rules.isOver(run)) playTo(run, asks), press(run, ok), playTo(run, (now) => now.mode === "comes" || rules.isOver(now));
        expect([seed, run.mode]).toEqual([seed, "lost"]);
        far = Math.max(far, run.at + 1);
      }
      // Half of the first level is the other answer: nobody gets past the first cards of the second that way.
      expect(far).toBeLessThanOrEqual(8);
    }
  });
});

describe("the office", () => {
  test("is light through the first level, and darker with each after it", () => {
    const run = shift(8);
    const dark: number[][] = [[], [], []];
    playTo(run, (now) => {
      dark[cardOf(now).level - 1]!.push(now.dark);
      if (now.mode === "asks") press(now, cardOf(now).ok);
      return rules.isOver(now);
    }, 200);
    expect(Math.max(...dark[0]!)).toBe(0);
    expect([dark[1]!.at(-1)!, dark[2]!.at(-1)!]).toEqual([0.5, 1]);
    // It goes there little by little, so that nobody sees it jump.
    const all = dark.flat();
    expect(Math.max(...all.slice(1).map((now, i) => now - all[i]!))).toBeLessThan(0.01);
  });
});
