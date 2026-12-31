// @ts-check
/**
 * The game's rules, apart from any screen: a shift of cards, each to approve or to deny in time, and three servers of
 * which every mistake burns one.
 *
 * Time goes in steps of one size, and a shift is drawn from a number (`seed`): the same number, the same cards in the
 * same order.
 *
 * @typedef {import('./level.mjs').Card} Card
 * @typedef {'comes' | 'asks' | 'goes' | 'tells' | 'lost' | 'won'} Mode  A card comes up, is asked, and goes off with its answer; after a mistake it is told what came of it; and the two ends.
 * @typedef {'comes' | 'hurry' | 'approved' | 'denied' | 'wrong' | 'late' | 'lost' | 'won'} Happening  What a step did, for the screen and the speaker.
 *
 * @typedef {object} Run
 * @property {Mode} mode
 * @property {number} since     Seconds in that mode, and
 * @property {number} long      how many it lasts.
 * @property {number} seed      Where the dice stand.
 * @property {readonly Card[]} deck
 * @property {Set<number>} seen The cards that were asked, in this shift and before it, in that order.
 * @property {number[]} line    The cards of this shift, by their places in the deck.
 * @property {number} at        Which of them it is.
 * @property {number} servers   Still up.
 * @property {number} settled   Answered right.
 * @property {number} points
 * @property {boolean | null} answer  The last one: approved, denied, or none in time.
 * @property {number} left      How much of the time was left with it, from 1 to 0.
 * @property {{ card: number, answer: boolean | null } | null} mistake  The last one.
 * @property {number} dark      How dark the office is, from 0 to 1.
 * @property {Happening[]} happened  Since somebody last read and emptied it.
 */

import { roll } from '../shared/dice.mjs';
import { draw, timeFor, toldFor } from './level.mjs';

/** One step, in seconds. */
export const STEP = 1 / 60;
export const SERVERS = 3;
/** What an answer is worth that is right, how much more at once, and at the end each server that is still up. */
export const WORTH = { right: 10, quick: 10, server: 20 };

/** A card comes up in so many seconds, and the first after a look around. No answer counts before it is there: a second press is meant for the card before. */
const COMES = { first: 0.95, next: 0.22 };
/** And goes off in these: a little longer where there is something to be glad of. */
const GOES = { right: 0.36, wrong: 0.26 };
/** What came of a mistake can be pressed away, but not by a press that was meant for the card. */
const HELD = 0.5;
/** The time is about to be over when less than this part of it is left. */
const HURRY = 0.35;
/** The office by the level that is played, and how much darker it gets in a second. */
const DARK = [0, 0.5, 1];
const DIMS = 0.3;

/** @param {Run} run @param {Mode} mode @param {number} [long] */
function turn(run, mode, long = Infinity) {
  Object.assign(run, { mode, long, since: 0 });
}

/** @param {Run} run @returns {Card} */
export const cardOf = (run) => /** @type {Card} */ (run.deck[/** @type {number} */ (run.line[run.at])]);

/** The card whose turn it is. @param {Run} run @param {number} long */
function come(run, long) {
  const place = /** @type {number} */ (run.line[run.at]);
  // Also one that was seen before is now the one seen last.
  run.seen.delete(place);
  run.seen.add(place);
  run.happened.push('comes');
  turn(run, 'comes', long);
}

/** @param {readonly Card[]} deck @param {Set<number>} seen  Kept by whoever plays more than one shift: it grows with what is asked. @param {number} seed @returns {Run} */
export function newRun(deck, seen, seed) {
  /** @type {Run} */
  const run = { mode: 'comes', since: 0, long: 0, seed: seed >>> 0, deck, seen, line: [], at: 0, servers: SERVERS, settled: 0, points: 0, answer: null, left: 1, mistake: null, dark: 0, happened: [] };
  run.line = draw(deck, seen, () => roll(run));
  come(run, COMES.first);
  return run;
}

/** How much of the time for a card is left, from 1 to 0. @param {Run} run */
export const leftOf = (run) => (run.mode === 'comes' ? 1 : run.mode === 'asks' ? Math.max(0, 1 - run.since / run.long) : run.left);
/** Whether that is about to end. @param {Run} run */
export const hurries = (run) => leftOf(run) < HURRY;
/** @param {Run} run */
export const isOver = (run) => run.mode === 'lost' || run.mode === 'won';

/** @param {Run} run @param {boolean | null} answer */
function settle(run, answer) {
  run.left = leftOf(run);
  run.answer = answer;
  if (answer === cardOf(run).ok) {
    run.settled++;
    run.points += WORTH.right + Math.round(WORTH.quick * run.left);
    run.happened.push(answer ? 'approved' : 'denied');
    turn(run, 'goes', GOES.right);
    return;
  }
  run.servers--;
  run.mistake = { card: /** @type {number} */ (run.line[run.at]), answer };
  run.happened.push(answer === null ? 'late' : 'wrong');
  // Nobody sent the one that was not answered anywhere.
  turn(run, 'goes', answer === null ? 0 : GOES.wrong);
}

/** What follows a card and all that came of it. @param {Run} run */
function next(run) {
  if (run.servers && run.at + 1 < run.line.length) {
    run.at++;
    come(run, COMES.next);
    return;
  }
  const end = run.servers ? 'won' : 'lost';
  run.points += WORTH.server * run.servers;
  run.happened.push(end);
  turn(run, end);
}

/** An answer: to approve, or to deny. After a mistake it is the way on, once that could be seen. @param {Run} run @param {boolean} ok */
export function press(run, ok) {
  if (run.mode === 'asks') settle(run, ok);
  else if (run.mode === 'tells' && run.since >= HELD) next(run);
}

/** @param {Run} run */
export function step(run) {
  const hurried = run.mode === 'asks' && hurries(run);
  run.since += STEP;
  const dark = /** @type {number} */ (DARK[cardOf(run).level - 1]);
  run.dark += Math.min(DIMS * STEP, Math.max(-DIMS * STEP, dark - run.dark));
  if (run.mode === 'asks' && !hurried && hurries(run)) run.happened.push('hurry');
  if (run.since < run.long) return;
  if (run.mode === 'comes') turn(run, 'asks', timeFor(cardOf(run)));
  else if (run.mode === 'asks') settle(run, null);
  else if (run.mode === 'goes' && run.answer !== cardOf(run).ok) turn(run, 'tells', toldFor(cardOf(run).tells));
  else next(run);
}

/** How much of the shift was gone through, in percent. @param {Run} run */
export const farOf = (run) => Math.round((100 * (run.at + 1)) / run.line.length);
