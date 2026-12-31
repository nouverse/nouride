// @ts-check
/**
 * The old mainframe at the end of the level, in a storm of its own. It has three ways to be a nuisance and takes them in
 * turn, always the same, each shown before it comes: a cable that lashes along a marked lane, a fan of sparks with room
 * between them, and a swarm of bugs. From half of its strength on it is quicker about all of it, marks two lanes and
 * throws a third fan.
 *
 * @typedef {import('./rules.mjs').Run} Run
 * @typedef {'comes' | 'lash' | 'fan' | 'swarm'} Act
 * @typedef {{ hp: number, age: number, x: number, y: number, act: Act, since: number, turn: number, lanes: number[], calm: boolean }} Boss  `since`: how far it is with what it does, in seconds of its own. `calm`: it is put right.
 */

import { dart } from './foes.mjs';

/** Where it stands, and the part of it that counts, about its middle. */
export const BOSS = { hp: 360, x: 505, y: 196, w: 128, h: 176 };
/** The lanes its cables lash along. */
export const LANES = [78, 160, 242, 324];
/** A lash: shown for so long, there until then, and so far to either side of its lane. No height between two lanes is out of its reach, and with two of them marked there is still time to get past both with a held key. */
export const LASH = { from: 1.15, to: 1.65, wide: 27 };
/** Its sparks: how fast they fly, and how far a fan turns toward the cat. Two of them are so far apart in turning, and no farther than `gap` where the cat is: far back they would leave it all the room there is. */
const SPARKS = { fast: 200, turns: 0.4, apart: 0.24, gap: 85 };
/** So many bugs in a swarm, one after the other for so long. */
const SWARM = { many: 8, long: 1.2 };
/** How long it takes to come, and from how far. */
const COMES = 3.4;
const FAR = 640;
/** So much quicker once it is half through. */
const QUICKER = 1.3;

/** @param {Boss} boss */
export const isHurried = ({ hp }) => hp <= BOSS.hp / 2;

/** @returns {Boss} */
export const newBoss = () => ({ hp: BOSS.hp, age: 0, x: BOSS.x + FAR, y: BOSS.y, act: 'comes', since: 0, turn: 0, lanes: [], calm: false });

/** The lanes nearest to the cat: one, and later two. @param {Run} run @param {Boss} boss */
function mark({ cat }, boss) {
  boss.lanes = [...LANES].sort((a, b) => Math.abs(a - cat.y) - Math.abs(b - cat.y)).slice(0, isHurried(boss) ? 2 : 1);
}

/** Sparks in a fan toward the cat, every other fan through the gaps of the one before. @param {number} nth */
const fan = (nth) => (/** @type {Run} */ run, /** @type {Boss} */ { x, y }) => {
  const many = nth % 2 ? 5 : 6;
  const [far, high] = [x - 44 - run.cat.x, y - 26 - run.cat.y];
  const to = Math.PI + Math.max(-SPARKS.turns, Math.min(SPARKS.turns, Math.atan2(high, far)));
  const apart = Math.min(SPARKS.apart, SPARKS.gap / Math.hypot(far, high));
  for (let i = 0; i < many; i++) {
    const turn = to + (i - (many - 1) / 2) * apart;
    run.darts.push(dart('spark', x - 44, y - 26, SPARKS.fast * Math.cos(turn), SPARKS.fast * Math.sin(turn)));
  }
  run.happened.push({ what: 'dart', x: x - 44, y: y - 26, count: many });
};

/** One bug of a swarm, out from behind it. They are worth nothing: it could let them out for ever. @param {Run} run @param {Boss} boss */
function letOut(run, { y }) {
  run.foes.push({ kind: 'bug', id: run.born++, at: run.time, y, middle: y, sway: 104, speed: 165, age: 0.9, x: 505, hp: 1, thrown: 0, hurt: 9, free: true });
}

/** What it does, how long that takes, and what of it at which moment. @type {Readonly<Record<Act, { long: number, does: ReadonlyArray<[number, (run: Run, boss: Boss) => unknown]> }>>} */
const ACTS = {
  comes: { long: COMES + 0.4, does: [] },
  lash: { long: 2.5, does: [[0, mark], [LASH.from, (run, boss) => run.happened.push({ what: 'lash', x: boss.x, y: boss.lanes[0] ?? 0, count: boss.lanes.length })]] },
  fan: { long: 3, does: [[0.7, fan(0)], [1.5, fan(1)], [2.3, (run, boss) => isHurried(boss) && fan(2)(run, boss)]] },
  swarm: { long: 3.2, does: Array.from({ length: SWARM.many }, (_, i) => [0.6 + (i * SWARM.long) / (SWARM.many - 1), letOut]) },
};
/** @type {readonly Act[]} */
const TURNS = ['lash', 'fan', 'lash', 'swarm', 'fan'];

/** @param {Run} run @param {Boss} boss @param {number} seconds */
export function stepBoss(run, boss, seconds) {
  boss.age += seconds;
  boss.x = BOSS.x + FAR * (1 - Math.min(1, boss.age / COMES)) ** 2;
  boss.y = BOSS.y + 44 * Math.sin(Math.max(0, boss.age - COMES) * 1.05);
  if (boss.calm) return;
  const before = boss.since;
  boss.since += seconds * (isHurried(boss) ? QUICKER : 1);
  if (run.mode !== 'flying') {
    // The cat is out of it, and nothing new begins. A lane that was only marked is free again; a cable that is out goes in.
    if (before < LASH.from) boss.lanes = [];
    return;
  }
  const { long, does } = ACTS[boss.act];
  for (const [when, what] of does) if (when >= before && when < boss.since) what(run, boss);
  if (boss.since < long) return;
  boss.act = /** @type {Act} */ (TURNS[boss.turn++ % TURNS.length]);
  boss.since = 0;
  boss.lanes = [];
}

/** Whether a cable is out now. @param {Boss} boss */
export const lashes = ({ act, since, calm }) => !calm && act === 'lash' && since >= LASH.from && since < LASH.to;
