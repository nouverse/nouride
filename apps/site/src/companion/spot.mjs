// @ts-check
/**
 * Where the companion may stop: beside the pointer, on ground that holds nothing.
 *
 * The page hands over what is written, pressed or drawn as boxes, and this finds the nearest place among them that is
 * free. No free place is an answer too: the cat then rides out of the window instead of sitting on a sentence.
 *
 * @typedef {{ x: number, y: number, w: number, h: number }} Box  A rectangle by its top left corner.
 * @typedef {{ x: number, y: number }} Point
 */

/** The nearest the cat comes to the pointer, in pixels from its own edge: under the hand it would be in the way. */
export const GAP = 72;
/** Room kept round the cat, so it does not lean on a word. */
const ROOM = 10;
/** How far out it looks for a place, ring by ring, and in how many directions on each. */
const RINGS = [0, 30, 65, 105, 150, 205, 270, 345, 430, 520];
const DIRECTIONS = 24;

/** @param {Box} a @param {Box} b @param {number} [room] */
export const overlaps = (a, b, room = 0) => a.x < b.x + b.w + room && b.x < a.x + a.w + room && a.y < b.y + b.h + room && b.y < a.y + a.h + room;

/** How far a point is from a box: nothing inside it. @param {Point} point @param {Box} box */
export function distanceTo(point, box) {
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.w));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.h));
  return Math.hypot(dx, dy);
}

/** @param {Box} box @returns {Point} */
export const middleOf = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

/** @param {Box} inner @param {Box} outer */
const within = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

/**
 * The free box of `size` nearest the pointer, and among those as near, the one nearest where the cat is now.
 *
 * @param {{ pointer: Point, size: { w: number, h: number }, taken: readonly Box[], view: Box, from: Point }} asked
 * @returns {Box | null}
 */
export function freeSpot({ pointer, size, taken, view, from }) {
  /** @type {{ box: Box, cost: number } | null} */
  let best = null;
  for (const ring of RINGS) {
    // The first ring with a place wins unless the next one's is much nearer the cat; two rings on is only farther.
    if (best && ring > best.cost) break;
    for (let i = 0; i < DIRECTIONS; i++) {
      const angle = (i / DIRECTIONS) * Math.PI * 2;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      // The box's middle, so far out that its near side is `GAP` from the pointer, and `ring` more.
      const reach = Math.min(size.w / 2 / Math.max(1e-6, Math.abs(cos)), size.h / 2 / Math.max(1e-6, Math.abs(sin))) + GAP + ring;
      const box = { x: pointer.x + cos * reach - size.w / 2, y: pointer.y + sin * reach - size.h / 2, w: size.w, h: size.h };
      if (!within(box, view) || distanceTo(pointer, box) < GAP) continue;
      if (taken.some((other) => overlaps(box, other, ROOM))) continue;
      const middle = middleOf(box);
      const cost = ring + Math.hypot(middle.x - from.x, middle.y - from.y) * 0.25;
      if (!best || cost < best.cost) best = { box, cost };
    }
  }
  return best && best.box;
}

/**
 * The free place nearest to where it is along a line: the window's foot, where the cat rides on a phone.
 *
 * @param {{ at: number, width: number, taken: readonly Box[], from: number, to: number }} asked  `at` is its left edge now; `taken` holds only what reaches that line.
 * @returns {number | null}  Where its left edge goes, or null when what is written there leaves no room.
 */
export function freeAlong({ at, width, taken, from, to }) {
  const free = [at, from, to - width, ...taken.flatMap((box) => [box.x - ROOM - width, box.x + box.w + ROOM])]
    .filter((x) => x >= from - 0.01 && x + width <= to + 0.01)
    .filter((x) => taken.every((box) => x + width + ROOM <= box.x + 0.01 || box.x + box.w + ROOM <= x + 0.01));
  return free.length ? free.reduce((best, x) => (Math.abs(x - at) < Math.abs(best - at) ? x : best)) : null;
}
