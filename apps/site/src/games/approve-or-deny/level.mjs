// @ts-check
/**
 * A shift: how many cards of each level are asked in it, how long there is for each, and which of a deck they are.
 *
 * What a card says is not known here. It is known by its place in the deck, which answer is right, and how much of it
 * there is to read: the same shift is as hard in one language as in the other.
 *
 * @typedef {1 | 2 | 3} Level
 * @typedef {{ level: Level, ok: boolean, reads: number, tells: number }} Card  `ok`: to approve it is right. `reads`: the letters somebody reads before they can tell, and `tells` those of what comes of a mistake.
 */

/** The levels one after the other: so many cards of each, and the seconds there are to think about one that was read. @type {ReadonlyArray<{ level: Level, cards: number, think: number }>} */
export const LEVELS = [
  { level: 1, cards: 6, think: 4.6 },
  { level: 2, cards: 7, think: 3.4 },
  { level: 3, cards: 7, think: 2.6 },
];
/** The letters somebody reads in a second who is in no hurry. */
const READS = 16;
/** Longer than it takes to read it, what came of a mistake stays for so many seconds. */
const LINGERS = 1.3;

/** The seconds there are for a card: a long one is no harder than a short one. @param {Card} card */
export const timeFor = ({ level, reads }) => LEVELS[level - 1].think + reads / READS;
/** The seconds for which it is said what came of a mistake. @param {number} letters */
export const toldFor = (letters) => LINGERS + letters / READS;

/** The same in another order. @param {readonly number[]} all @param {() => number} toss  From 0 to 1. */
function mixed(all, toss) {
  const line = [...all];
  for (let i = line.length - 1; i > 0; i--) {
    const other = Math.floor(toss() * (i + 1));
    [line[i], line[other]] = [/** @type {number} */ (line[other]), /** @type {number} */ (line[i])];
  }
  return line;
}

/**
 * The cards of a shift, as places in the deck. About half of each level are to approve, and nothing about their order
 * tells which.
 *
 * What was not seen yet comes first, over as many shifts as there are cards for; after that, what was seen longest ago.
 *
 * @param {readonly Card[]} deck
 * @param {ReadonlySet<number>} seen  In the order they were seen.
 * @param {() => number} toss
 */
export function draw(deck, seen, toss) {
  return LEVELS.flatMap(({ level, cards }) => {
    const [yes, no] = [true, false].map((ok) => {
      const all = deck.flatMap((card, place) => (card.level === level && card.ok === ok ? [place] : []));
      const fresh = mixed(all.filter((place) => !seen.has(place)), toss);
      return { fresh: fresh.length, line: [...fresh, ...[...seen].filter((place) => all.includes(place))] };
    });
    const [half, rest] = [Math.floor(cards / 2), Math.ceil(cards / 2)];
    // The odd one is of whichever has more left that nobody saw: or one half would come again while the other still had new ones.
    const more = yes.fresh === no.fresh ? toss() < 0.5 : yes.fresh > no.fresh;
    return mixed([...yes.line.slice(0, more ? rest : half), ...no.line.slice(0, more ? half : rest)], toss);
  });
}
