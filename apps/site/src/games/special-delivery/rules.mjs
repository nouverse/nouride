// @ts-check
/**
 * The game's rules, apart from any screen: a cat on its scooter, a road that comes at it, and what counts.
 *
 * Everything is in the road's own units, the cat being a hundred of them tall, and time goes in steps of one size. So a
 * run is the same on a phone and on a desk, at sixty frames a second or twice that: same road, same jumps, same score.
 * The road is laid from a number (`seed`), so a run can be run again.
 *
 * @typedef {import('./level.mjs').Thing} Thing
 * @typedef {'ready' | 'riding' | 'tumbled'} Mode
 * @typedef {{ what: 'jump' | 'land' | 'message' | 'delivery' | 'tumble', x: number, y: number, count: number }} Happening  What a step did, for the screen and the speaker.
 *
 * @typedef {object} Run
 * @property {Mode} mode
 * @property {number} seed        Where the dice stand.
 * @property {number} time        Seconds ridden.
 * @property {number} distance    How far along the road the cat is.
 * @property {number} speed       Units a second.
 * @property {{ y: number, vy: number }} cat  How high its wheels are, and how fast that changes.
 * @property {number} asked       Seconds left in which an early press still counts.
 * @property {boolean} held       The jump is held: it goes higher.
 * @property {boolean} down       Down is held: it falls faster.
 * @property {Thing[]} things
 * @property {{ next: number, box: number, laid: number, last: string }} course  How far the road is laid, where the next mailbox stands, how many pieces were laid, and the last one's name.
 * @property {number} carried     Messages picked up and not delivered yet.
 * @property {number} delivered
 * @property {number} points      What the messages made. The metres come on top.
 * @property {import('./level.mjs').Kind | null} hit  What ended it.
 * @property {number | null} fell  Where: it rolls on a little, and that is not ridden.
 * @property {Happening[]} happened  Since somebody last read and emptied it.
 */

import { KINDS, layRoad } from './level.mjs';

/** One step, in seconds. */
export const STEP = 1 / 120;

/** Up at this speed, down at this pull: 128 high and 0.64 seconds long when held. */
export const JUMP = 800;
export const GRAVITY = 2500;
/** Let go, it goes up at no more than this: the shortest tap still clears a cable. */
const TAPPED = 500;
const DOWN = 2.6;
/** The time in the air of a held jump, in seconds: what the road's pieces are measured in. */
export const AIR = (2 * JUMP) / GRAVITY;
/** A press this long before the wheels touch the road still jumps, in seconds. */
const EARLY = 0.13;

/** How fast it sets off, and how much faster it gets, most of it in the first minute or two. */
export const SLOWEST = 340;
export const FASTEST = 640;
/** @param {number} time */
export const speedAt = (time) => SLOWEST + (FASTEST - SLOWEST) * (1 - Math.exp(-time / 60));
/** What the road is laid by. @param {number} speed */
export const paceOf = (speed) => ({ jump: speed * AIR, pace: Math.min(1, Math.max(0, (speed - SLOWEST) / (FASTEST - SLOWEST))) });

/** The part of the cat a cable or a cone can hit, about its middle and from its wheels: smaller than it is drawn, so a near miss is a miss. */
export const BODY = { x: -25, w: 52, y: 8, h: 64 };
/** What it can catch with: all of it, and a little more. */
const REACH = { x: -42, w: 88, y: -6, h: 112 };

/** Units to a metre, and what a message is worth picked up, and again delivered. */
const METRE = 40;
export const EACH = 10;

/** @param {number} seed @returns {Run} */
export function newRun(seed) {
  /** @type {Run} */
  const run = {
    mode: 'ready',
    seed: seed >>> 0,
    time: 0,
    distance: 0,
    speed: SLOWEST,
    cat: { y: 0, vy: 0 },
    asked: 0,
    held: false,
    down: false,
    things: [],
    course: { next: 760, box: 2600, laid: 0, last: '' },
    carried: 0,
    delivered: 0,
    points: 0,
    hit: null,
    fell: null,
    happened: [],
  };
  layRoad(run, paceOf(run.speed));
  return run;
}

/** @param {Run} run */
export const metres = (run) => Math.floor((run.fell ?? run.distance) / METRE);
/** @param {Run} run */
export const scoreOf = (run) => metres(run) + run.points;

/** The jump asked for: it sets off with the first one. @param {Run} run */
export function press(run) {
  if (run.mode === 'tumbled') return;
  if (run.mode === 'ready') run.mode = 'riding';
  run.asked = EARLY;
  run.held = true;
}
/** Let go: a jump still going up is cut short. @param {Run} run */
export function release(run) {
  run.held = false;
  if (run.cat.vy > TAPPED) run.cat.vy = TAPPED;
}

/** @param {{ x: number, y: number, w: number, h: number }} a @param {{ x: number, y: number, w: number, h: number }} b */
const touch = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** @param {{ x: number, y: number, w: number, h: number }} box @param {number} x @param {number} y */
const at = (box, x, y) => ({ x: box.x + x, y: box.y + y, w: box.w, h: box.h });

/** @param {Run} run */
function moveCat(run) {
  const { cat } = run;
  if (run.asked > 0 && cat.y === 0 && run.mode === 'riding') {
    cat.vy = run.held ? JUMP : TAPPED + (JUMP - TAPPED) * 0.55;
    run.asked = 0;
    run.happened.push({ what: 'jump', x: run.distance, y: 0, count: 0 });
  } else run.asked = Math.max(0, run.asked - STEP);
  if (cat.y === 0 && cat.vy <= 0) return;
  cat.vy -= GRAVITY * (run.down ? DOWN : 1) * STEP;
  cat.y = Math.max(0, cat.y + cat.vy * STEP);
  if (cat.y > 0) return;
  cat.vy = 0;
  run.happened.push({ what: 'land', x: run.distance, y: 0, count: 0 });
}

/** What the cat meets on the way: caught, delivered, or run into. @param {Run} run */
function meet(run) {
  const body = at(BODY, run.distance, run.cat.y);
  const reach = at(REACH, run.distance, run.cat.y);
  for (const thing of run.things) {
    if (thing.gone || thing.x > run.distance + 200) continue;
    const kind = KINDS[thing.kind];
    if (kind.does === 'gives' && touch(reach, { x: thing.x, y: thing.y, w: kind.w, h: kind.h })) {
      thing.gone = true;
      run.carried++;
      run.points += EACH;
      run.happened.push({ what: 'message', x: thing.x + kind.w / 2, y: thing.y + kind.h / 2, count: run.carried });
    } else if (kind.does === 'takes' && !thing.gone && run.distance > thing.x + kind.w / 2) {
      thing.gone = true;
      if (!run.carried) continue;
      run.happened.push({ what: 'delivery', x: thing.x + kind.w / 2, y: kind.h, count: run.carried });
      run.points += run.carried * EACH;
      run.delivered += run.carried;
      run.carried = 0;
    } else if (kind.does === 'stops' && touch(body, at(kind.hit, thing.x, thing.y))) {
      run.mode = 'tumbled';
      run.hit = thing.kind;
      run.fell = run.distance;
      run.asked = 0;
      run.down = false;
      run.cat.vy = 420;
      run.cat.y = Math.max(run.cat.y, 0.01);
      run.happened.push({ what: 'tumble', x: run.distance, y: run.cat.y, count: 0 });
      return;
    }
  }
}

/** One step of the run. Before the first press nothing moves, and after a tumble the cat rolls to a stop. @param {Run} run */
export function step(run) {
  if (run.mode === 'ready') return;
  if (run.mode === 'riding') {
    run.time += STEP;
    run.speed = speedAt(run.time);
  } else run.speed *= Math.exp(-4.5 * STEP);
  run.distance += run.speed * STEP;
  moveCat(run);
  for (const thing of run.things) {
    const kind = KINDS[thing.kind];
    if (kind.does === 'stops' && kind.walks && run.mode === 'riding') thing.x -= kind.walks * STEP;
  }
  if (run.mode === 'riding') meet(run);
  if (run.things[0] && run.things[0].x < run.distance - 420) run.things.shift();
  if (run.mode === 'riding') layRoad(run, paceOf(run.speed));
}

/** How dark it is, from 0 by day to 1 at night: a day and a night go by in about half a minute. @param {number} distance */
export function darkness(distance) {
  const day = 14_000;
  const at = (distance % day) / day;
  /** @param {number} from @param {number} to */
  const ramp = (from, to) => Math.min(1, Math.max(0, (at - from) / (to - from)));
  const smooth = ramp(0.36, 0.48) * (1 - ramp(0.88, 1));
  return smooth * smooth * (3 - 2 * smooth);
}
