// @ts-check
/**
 * The level: who comes, when, and how high. Nothing in it is thrown by dice, so it is the same each time and can be
 * learnt, and it comes in steps: each brings one thing that was not there before, alone at first.
 *
 * Units are the game's own. The field is all that counts, and every stage shows the whole of it: a larger one shows more
 * sky around it, where whoever leaves is seen off and nothing that is thrown hits anybody. `y` goes down from the top of
 * the field.
 *
 * @typedef {'bug' | 'drone' | 'popup' | 'server'} Kind
 * @typedef {'letter' | 'pigeon' | 'stamp' | 'bomb' | 'heart'} Goods  What a crate can hold.
 * @typedef {object} Arrival  Somebody who comes at a time.
 * @property {number} at     Seconds into the level, as it crosses the edge of the field.
 * @property {number} y
 * @property {number} [speed]  Units a second, for whoever flies through.
 * @property {number} [sway]   How far up and down on the way.
 * @property {number} [hold]   How far from the left it stays, for whoever stays.
 * @property {number} [line]   Which line it flies in: all of one put right are worth more.
 *
 * @typedef {Arrival & { kind: Kind }} Foe
 * @typedef {Arrival & { kind: 'crate', holds: Goods }} Crate
 * @typedef {{ name: string, from: number, comes: ReadonlyArray<Foe | Crate> }} Step
 */

export const FIELD = { w: 600, h: 400 };
/** The town lies under it, and this is its ground. */
export const GROUND = 460;

/** Four windows would close the field from top to bottom: a wall is three of them. */
export const ROWS = [62, 154, 246, 338];

/** Bugs, one behind the other. @param {number} at @param {number} y @param {{ many?: number, sway?: number, speed?: number }} [how] @returns {Foe[]} */
const bugs = (at, y, { many = 5, sway = 34, speed = 150 } = {}) => Array.from({ length: many }, (_, i) => ({ kind: 'bug', at: at + (i * 54) / speed, y, sway, speed, line: at + y / 1000 }));
/** Windows from top to bottom, with one missing. @param {number} at @param {number} open  Which row it leaves open. @returns {Foe[]} */
const wall = (at, open) => ROWS.filter((_, row) => row !== open).map((y) => ({ kind: 'popup', at, y, speed: 118 }));
/** @param {number} at @param {number} y @param {number} [hold] @returns {Foe[]} */
const drone = (at, y, hold = 480) => [{ kind: 'drone', at, y, hold }];
/** @param {number} at @param {number} y @param {number} [hold] @returns {Foe[]} */
const server = (at, y, hold = 500) => [{ kind: 'server', at, y, hold }];
/** @param {number} at @param {number} y @param {Goods} holds @returns {Crate[]} */
const crate = (at, y, holds) => [{ kind: 'crate', at, y, holds }];

/** @type {readonly Step[]} */
export const STEPS = [
  { name: 'bugs', from: 0, comes: [...bugs(2.4, 190), ...bugs(6, 110), ...bugs(8.6, 280), ...crate(11, 70, 'letter')] },
  { name: 'spam', from: 14, comes: [...drone(14.5, 190), ...bugs(19, 100, { many: 6 }), ...drone(21, 110), ...drone(21.6, 285), ...bugs(26.5, 120, { many: 6, sway: 84 }), ...bugs(27, 270, { many: 6, sway: -84 }), ...crate(29, 90, 'pigeon')] },
  { name: 'pop-ups', from: 32, comes: [...wall(33, 2), ...wall(36.4, 0), ...bugs(38, 80), ...wall(39.8, 3), ...drone(42, 110), ...drone(42.6, 290), ...wall(45, 1), ...wall(47.2, 2), ...crate(48.8, 60, 'bomb')] },
  { name: 'servers', from: 50, comes: [...server(51, 130), ...bugs(54.5, 300, { many: 6 }), ...drone(57, 90, 450), ...crate(58, 70, 'heart'), ...server(60, 262), ...drone(61, 110, 450), ...crate(65.5, 80, 'stamp'), ...bugs(67, 110, { sway: 60 }), ...bugs(68, 270, { sway: -60 })] },
  { name: 'all of it', from: 71, comes: [...wall(72, 1), ...drone(73, 154), ...wall(75, 2), ...bugs(76.5, 110, { many: 7, speed: 185 }), ...bugs(77.5, 280, { many: 7, speed: 185 }), ...server(81, 112), ...server(82, 292, 520), ...bugs(84, 200, { many: 7, sway: 90, speed: 170 }), ...crate(86, 60, 'letter'), ...wall(89, 0), ...drone(89.6, 300), ...wall(91.2, 3), ...bugs(92.4, 100, { speed: 185 }), ...wall(93.4, 1), ...drone(95.5, 80, 440), ...drone(96, 200), ...drone(96.5, 310, 440), ...bugs(97.5, 200, { many: 7, sway: 100, speed: 185 })] },
  { name: 'before the storm', from: 100, comes: [...crate(100.5, 60, 'stamp'), ...crate(103, 110, 'heart')] },
];

/** When the old mainframe comes, and the town below stands still. */
export const STORM = 108;
/** What is sent up to a cat that has nothing but parcels for it: what is in those crates by turns, how high they come, and so many seconds after the last of something better they cross the edge of the field. Pigeons are weaker than parcels there.
 * @type {{ after: number, holds: readonly Goods[], heights: readonly number[] }} */
export const SUPPLY = { after: 8, holds: ['letter', 'stamp'], heights: [60, 100, 30] };

/** Everybody, in the order they come. */
export const LEVEL = STEPS.flatMap(({ comes }) => comes).sort((a, b) => a.at - b.at);
