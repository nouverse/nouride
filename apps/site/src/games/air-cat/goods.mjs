// @ts-check
/**
 * What comes down in a crate, and what it is on board: how much of it there is room for, and how long it lasts.
 *
 * It is the same in any level. A level says which crate comes when, and what is sent up to its mainframe (`level.mjs`).
 *
 * @typedef {import('./level.mjs').Goods} Goods
 * @typedef {import('./rules.mjs').Run} Run
 */

import { SUPPLY } from './level.mjs';

/** How many there are to begin with, and how many there is room for: hearts can be collected. */
export const HEARTS = { first: 3, most: 9 };
export const BOMBS = { first: 2, most: 3 };
/** What a crate brings to throw is thrown for so long, in seconds, and then it is parcels again. For the last of it that is shown. */
export const LASTS = { long: 15, ends: 3 };

/** A crate is caught. Of what is thrown already there is a whole load again, and no more than one. @param {Run} run @param {Goods} holds */
export function take(run, holds) {
  if (holds === 'heart') run.hearts = Math.min(HEARTS.most, run.hearts + 1);
  else if (holds === 'bomb') run.bombs = Math.min(BOMBS.most, run.bombs + 1);
  else Object.assign(run, { weapon: holds, left: LASTS.long });
}

/** What is thrown gets less. Says whether that was the last of it. @param {Run} run @param {number} seconds */
export function wear(run, seconds) {
  if (run.weapon === 'parcel') return false;
  run.left -= seconds;
  if (run.left > 0) return false;
  Object.assign(run, { weapon: 'parcel', left: 0 });
  return true;
}

/**
 * What is sent up to a cat that has only parcels left for the mainframe: one crate, and when that went by, another.
 * Always the same ones in the same order, so that a score is worth the same to everybody.
 *
 * @param {Run} run
 * @param {number} seconds
 * @param {number} ahead  So long before it crosses the edge of the field it is on its way.
 * @param {number} behind  Past this one it is out of the cat's reach.
 */
export function sendUp(run, seconds, ahead, behind) {
  const coming = run.crates.some(({ holds, x }) => holds !== 'heart' && holds !== 'bomb' && x > behind);
  run.without = run.weapon === 'parcel' && !coming ? run.without + seconds : 0;
  if (run.without < SUPPLY.after - ahead) return undefined;
  const { holds, heights } = SUPPLY;
  const nth = run.sent++;
  run.without = 0;
  return { holds: /** @type {Goods} */ (holds[nth % holds.length]), y: /** @type {number} */ (heights[nth % heights.length]) };
}
