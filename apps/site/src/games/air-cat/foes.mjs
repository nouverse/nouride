// @ts-check
/**
 * What spoils an agent's day, and how it moves: bugs, drones full of spam, windows nobody asked for, and servers that
 * lost their temper. Where one of them is follows from how long it has been there and from nothing else, so its way can
 * be learnt; and before it throws something it shows it.
 *
 * @typedef {import('./level.mjs').Kind} Kind
 * @typedef {import('./level.mjs').Foe & { id: number, age: number, x: number, middle: number, hp: number, thrown: number, hurt: number }} Flying  One that is there. `age`: seconds since it crossed the edge of the field, before that less than nought. `middle`: the height it flies about. `hurt`: seconds since it was hit.
 * @typedef {{ kind: 'spark' | 'plug', x: number, y: number, vx: number, vy: number, pull: number, r: number, age: number }} Dart  Something thrown at the cat. `pull`: how fast it falls faster.
 *
 * @typedef {object} Nature
 * @property {number} hp
 * @property {number} points
 * @property {number} w  The part of it that counts, about its middle: smaller than it is drawn.
 * @property {number} h
 * @property {(foe: { hold?: number, speed?: number, sway?: number, middle: number }, age: number) => [number, number]} way  Where it is.
 * @property {{ first: number, every: number, many: number, dart: (foe: Flying, cat: { x: number, y: number }) => Dart }} [throws]
 */

import { FIELD } from './level.mjs';

/** Where somebody is as the time comes: just out of the smallest stage. */
const EDGE = FIELD.w + 50;
/** From there to the place where it stays, in seconds. */
const COMES = 1.5;
/** So long before it throws, it shows it. */
export const WARNS = 0.6;

/** Straight through, up and down on the way. @type {Nature['way']} */
const through = ({ middle, speed = 150, sway = 0 }, age) => [EDGE - speed * age, middle + sway * Math.sin(age * 2.6)];

/** Comes, stays for a while and leaves: `out` says which way, up or down. @param {number} long @param {number} out @returns {Nature['way']} */
const stays = (long, out) => ({ middle, hold = 480 }, age) => {
  const far = EDGE - hold;
  // It brakes evenly, from the speed it came with.
  const x = age < 0 ? EDGE - ((2 * far) / COMES) * age : age < COMES ? hold + far * (1 - age / COMES) ** 2 : hold;
  const leaves = Math.max(0, age - long);
  return [x, middle + 10 * Math.sin(age * 2.1) + out * 150 * leaves * leaves];
};

/** @param {'spark' | 'plug'} kind @param {number} x @param {number} y @param {number} vx @param {number} vy @returns {Dart} */
export const dart = (kind, x, y, vx, vy) => ({ kind, x, y, vx, vy, pull: kind === 'plug' ? 300 : 0, r: kind === 'plug' ? 13 : 9, age: 0 });

/** How fast a spark flies. */
const SPARK = 175;
/** How hard a server throws: near, far, between. */
const LOBS = [150, 240, 195];

/** @type {Readonly<Record<Kind, Nature>>} */
export const FOES = {
  bug: { hp: 1, points: 10, w: 34, h: 28, way: through },
  popup: { hp: 4, points: 20, w: 68, h: 58, way: through },
  drone: {
    hp: 5,
    points: 30,
    w: 56,
    h: 44,
    way: stays(8.2, -1),
    throws: {
      first: 2.2,
      every: 1.9,
      many: 3,
      dart({ x, y }, cat) {
        const [fromX, fromY] = [x - 20, y + 18];
        const far = Math.hypot(cat.x - fromX, cat.y - fromY) || 1;
        return dart('spark', fromX, fromY, ((cat.x - fromX) / far) * SPARK, ((cat.y - fromY) / far) * SPARK);
      },
    },
  },
  server: {
    hp: 18,
    points: 80,
    w: 72,
    h: 78,
    way: stays(13, 1),
    throws: { first: 2, every: 1.7, many: 6, dart: ({ x, y, thrown }) => dart('plug', x - 12, y - 44, -(/** @type {number} */ (LOBS[thrown % LOBS.length])), -215) },
  },
};

/** How near it is to throwing something, from 0 to 1. @param {Flying} foe */
export function warning({ kind, age, thrown }) {
  const { throws } = FOES[kind];
  if (!throws || thrown >= throws.many) return 0;
  const left = throws.first + thrown * throws.every - age;
  return left > WARNS ? 0 : 1 - Math.max(0, left) / WARNS;
}
