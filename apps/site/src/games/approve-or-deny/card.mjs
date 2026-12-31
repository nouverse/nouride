// @ts-check
/**
 * The card in somebody's hand: pulled to a side, let go there for an answer or short of it for none, and flung off with
 * the answer it got. What it says is not known here, and nor is the page: this is where it is, in the page's pixels.
 *
 * @typedef {import('./rules.mjs').Run} Run
 * @typedef {{ x: number, turn: number, seen: number, leans: number, held: boolean }} Lies
 */

/** Let go so far from its place, in pixels, a card is answered. */
export const FAR = 64;
/** Or nearer to it, but on its way out at so many pixels a second. As fast the other way, somebody took it back. */
const FLICK = { way: 22, pace: 380 };
/** That pace is the hand's over so long before it let go, in seconds. */
const LATELY = 0.1;
/** An answered card is flung so far, and gone from sight over this last part of its way. */
const FLUNG = 460;
const FADES = 0.4;
/** Pixels to a degree of its turn. */
const TURNS = 22;
/** How fast it goes back to its place by itself, and in how many seconds the next one is there. */
const BACK = 15;
const COMES = 0.2;
/** What came of a mistake lies there a little askew, in degrees. */
const ASKEW = -1.4;

/** @param {number} value */
const within = (value) => Math.max(0, Math.min(1, value));

/** @param {boolean} calm  The reader asked for less motion: it comes and goes where it is. */
export function createCard(calm) {
  let x = 0;
  /** Where the one before was when it got its answer. */
  let flung = 0;
  /** Whose hand it is in, the place that hand would have it at rest from, and where it was lately. @type {{ id: number, from: number, ways: Array<{ at: number, now: number }> } | null} */
  let hand = null;

  /** How fast the hand is, in pixels a second. */
  const pace = () => {
    const [first, last] = [hand?.ways[0], hand?.ways.at(-1)];
    return first && last && last.now > first.now ? (last.at - first.at) / (last.now - first.now) : 0;
  };
  /** To which side it is held, far enough for an answer: -1, 1, or 0 for neither. */
  const side = () => (hand && Math.abs(x) >= FAR ? Math.sign(x) : 0);

  return {
    side,
    /** @param {number} id */
    isHeldBy: (id) => hand?.id === id,
    /** The first hand on it has it. @param {number} id @param {number} at @param {number} now  In seconds. */
    take(id, at, now) {
      hand ??= { id, from: at - x, ways: [{ at, now }] };
    },
    /** @param {number} at @param {number} now */
    pull(at, now) {
      if (!hand) return;
      x = at - hand.from;
      hand.ways = [...hand.ways.filter((way) => now - way.now < LATELY), { at, now }];
    },
    /** Let go: the side it is answered to, or 0. */
    drop() {
      const fast = pace();
      const to = Math.abs(fast) <= FLICK.pace ? side() : Math.sign(fast) === Math.sign(x) && Math.abs(x) >= FLICK.way ? Math.sign(x) : 0;
      hand = null;
      return to;
    },
    /** Taken out of the hand: no answer. */
    letGo() {
      hand = null;
    },
    /** It has its answer, and the next one is in nobody's hand yet. */
    fling() {
      flung = x;
      x = 0;
      hand = null;
    },
    /** Back to its place, unless somebody holds it. @param {number} seconds */
    rest(seconds) {
      if (!hand) x = calm || Math.abs(x) < 0.5 ? 0 : x * Math.exp(-BACK * seconds);
    },

    /** Where it is now, as the run stands. @param {Run} run @returns {Lies} */
    lies({ mode, since, long, answer }) {
      if (mode === 'won') return { x: 0, turn: 0, seen: 0, leans: 0, held: false };
      if (mode === 'tells' || mode === 'lost') return { x: 0, turn: ASKEW, seen: mode === 'lost' ? 1 : within(since / COMES), leans: 0, held: false };
      if (mode === 'goes' && answer !== null) {
        const [to, part] = [answer ? 1 : -1, within(since / long)];
        const at = calm ? flung : flung + (to * FLUNG - flung) * part * (0.35 + 0.65 * part);
        return { x: at, turn: at / TURNS, seen: calm ? 1 - part : within((1 - part) / FADES), leans: to, held: false };
      }
      return { x, turn: x / TURNS, seen: mode === 'comes' ? within(1 + (since - long) / COMES) : 1, leans: Math.max(-1, Math.min(1, x / FAR)), held: hand !== null };
    },
  };
}
