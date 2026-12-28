// @ts-check
/**
 * What is on the game's road, and how it is laid ahead of the cat.
 *
 * The road is made of short pieces, each of them something a player can get through: a test plays every one, at every
 * speed it can come at. A piece is measured in the length of a jump at the speed of the moment, so it stays the same
 * piece when the road gets faster.
 *
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 * @typedef {{ w: number, h: number, does: 'stops', hit: Box, walks?: number }} Stops  In the way: `hit` is the part of it that counts, `walks` how fast it comes.
 * @typedef {{ w: number, h: number, does: 'gives' | 'takes' }} Helps  A message to catch, or the mailbox it goes into.
 * @typedef {'cable' | 'cone' | 'barrier' | 'server' | 'bug' | 'noSignal' | 'envelope' | 'bubble' | 'mailbox'} Kind
 * @typedef {{ kind: Kind, x: number, y: number, gone?: boolean }} Thing  Its left edge along the road, and its foot above it.
 * @typedef {{ name: string, from: number, often: number, lay: (jump: number) => Thing[] }} Piece  `from`: the pace, 0 to 1, it starts to come at.
 * @typedef {import('./rules.mjs').Run} Run
 */

/**
 * Everything on the road, as large as it is drawn: half of its picture in `mascot/special-delivery/things.webp`, in that order.
 *
 * @type {Readonly<Record<Kind, Stops | Helps>>}
 */
export const KINDS = {
  cable: { w: 58, h: 88, does: 'stops', hit: { x: 10, y: 0, w: 22, h: 68 } },
  cone: { w: 62, h: 70, does: 'stops', hit: { x: 15, y: 0, w: 32, h: 58 } },
  barrier: { w: 97, h: 62, does: 'stops', hit: { x: 10, y: 0, w: 77, h: 52 } },
  server: { w: 57, h: 100, does: 'stops', hit: { x: 5, y: 0, w: 38, h: 66 } },
  bug: { w: 84, h: 56, does: 'stops', hit: { x: 14, y: 0, w: 58, h: 42 }, walks: 60 },
  noSignal: { w: 103, h: 68, does: 'stops', hit: { x: 12, y: 10, w: 79, h: 48 } },
  envelope: { w: 60, h: 42, does: 'gives' },
  bubble: { w: 59, h: 52, does: 'gives' },
  mailbox: { w: 90, h: 104, does: 'takes' },
};

/** How high the cloud with no signal hangs: over a cat that stays on the road, in the way of one that jumps. */
const CLOUD = 122;
/** How far ahead the road is laid: past the right edge of the widest screen it is shown on. */
const AHEAD = 1700;
/** From one mailbox to the next, at least, and how much more it may be. */
const BOXES = 2400;
const BOXES_MORE = 1000;

/** A thing by its middle. @param {Kind} kind @param {number} middle @param {number} [y] @returns {Thing} */
const put = (kind, middle, y = 0) => ({ kind, x: middle - KINDS[kind].w / 2, y });
/** @param {number} i @returns {Kind} */
const message = (i) => (i % 2 ? 'bubble' : 'envelope');
/** Messages along the way a jump goes, over a point. @param {number} jump @param {number} middle */
const arc = (jump, middle) => [-0.24, -0.08, 0.08, 0.24].map((part, i) => put(message(i), middle + part * jump, 50 + 78 * (1 - (part / 0.3) ** 2)));
/** Messages low over the road, one after another. @param {number} from @param {number} count */
const row = (from, count) => Array.from({ length: count }, (_, i) => put(message(i), from + i * 74, 24));

/** @type {readonly Piece[]} */
export const PIECES = [
  { name: 'row', from: 0, often: 2, lay: () => row(0, 4) },
  { name: 'hill', from: 0, often: 1, lay: (jump) => arc(jump, 0) },
  { name: 'cone', from: 0, often: 2, lay: () => [put('cone', 0)] },
  { name: 'cable', from: 0, often: 2, lay: () => [put('cable', 0)] },
  { name: 'barrier', from: 0.12, often: 2, lay: () => [put('barrier', 0)] },
  { name: 'over', from: 0, often: 3, lay: (jump) => [put('cable', 0), ...arc(jump, 0)] },
  { name: 'under', from: 0.06, often: 2, lay: () => [put('noSignal', 74, CLOUD), ...row(0, 3)] },
  { name: 'bug', from: 0.1, often: 2, lay: () => [put('bug', 0)] },
  { name: 'pair', from: 0.14, often: 2, lay: () => [put('cone', 0), put('cone', 52)] },
  { name: 'server', from: 0.2, often: 2, lay: () => [put('server', 0)] },
  { name: 'twice', from: 0.26, often: 2, lay: (jump) => [put('cone', 0), put('cable', jump * 1.6)] },
  { name: 'duck', from: 0.34, often: 2, lay: (jump) => [put('noSignal', 0, CLOUD), put('barrier', 52 + jump * 1.05)] },
  { name: 'crossing', from: 0.42, often: 2, lay: (jump) => [put('barrier', 0), ...arc(jump, 0), put('server', jump * 1.75)] },
  { name: 'bugs', from: 0.5, often: 1, lay: (jump) => [put('bug', 0), put('bug', jump * 1.7)] },
  { name: 'thrice', from: 0.6, often: 1, lay: (jump) => [put('cone', 0), put('cone', jump * 1.55), put('cable', jump * 3.1)] },
];
/** The first pieces, always these: something to catch, something to jump, both at once. */
const OPENING = ['row', 'cone', 'hill', 'cable', 'over'];

/** Dice that come out the same for the same run. @param {{ seed: number }} run */
export function roll(run) {
  run.seed = (run.seed + 0x6d2b79f5) >>> 0;
  let t = run.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}

/** The next piece: one that comes at this pace, and not the one just laid. @param {Run} run @param {number} pace @returns {Piece} */
function pick(run, pace) {
  const opening = PIECES.find((piece) => piece.name === OPENING[run.course.laid]);
  if (opening) return opening;
  const open = PIECES.filter((piece) => pace >= piece.from && piece.name !== run.course.last);
  let left = roll(run) * open.reduce((sum, piece) => sum + piece.often, 0);
  return open.find((piece) => (left -= piece.often) < 0) ?? /** @type {Piece} */ (open[0]);
}

/**
 * Lays the road as far ahead as it is seen.
 *
 * @param {Run} run
 * @param {{ jump: number, pace: number }} now  How far a held jump goes at the speed of the moment, and how fast that is, from 0 to 1.
 */
export function layRoad(run, { jump, pace }) {
  const { course, things } = run;
  while (course.next < run.distance + AHEAD) {
    const piece = pick(run, pace);
    let end = course.next;
    for (const thing of piece.lay(jump)) {
      things.push({ ...thing, x: course.next + thing.x });
      end = Math.max(end, course.next + thing.x + KINDS[thing.kind].w);
    }
    course.laid++;
    course.last = piece.name;
    // Time to land, to look and to jump again: two and a half jumps' worth to begin with, less as it gets faster.
    const rest = jump * (1.85 - 0.6 * pace + 0.85 * roll(run));
    if (end > course.box) {
      things.push(put('mailbox', end + rest / 2));
      course.box = end + BOXES + BOXES_MORE * roll(run);
    }
    course.next = end + rest;
  }
}
