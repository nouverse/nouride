// @ts-check
/**
 * The cat that asks: its poses, and where it stands. All of them stand on the point under its chin, so its head stays
 * where it is when the picture changes (`apps/site/scripts/cut-mascot-game.ts`).
 *
 * @typedef {'asks' | 'glad' | 'sad'} Strip
 */

/** The strips of poses, each in rows of four. What it asks with is said on the card (`deck.mjs`). */
export const POSES = /** @type {const} */ ({
  asks: ['wave', 'laptop', 'point', 'box', 'search', 'plane', 'calendar', 'wrench'],
  glad: ['thumbs', 'shield', 'trophy'],
  sad: ['error', 'late'],
});
export const ACROSS = 4;
/** A pose in pixels. */
export const CELL = { w: 392, h: 290 };
const UNITS = 0.39;
/**
 * And in the office's units: how large, where in it the point under the chin is, and how high that is over whatever it
 * looks over, the desk or a card. Under it there are the hoodie and the edge it was cut along, which nobody is to see.
 */
export const CAT = { w: CELL.w * UNITS, h: CELL.h * UNITS, chin: { x: 179.5 * UNITS, y: 207 * UNITS }, waits: 24 };
/** Its ears do not go out of a stage's upper edge. */
const EARS = 84;
/** So much of its face is seen over a card at the least, or it goes to stand beside it, where there is room for its head. */
const FACE = 58;
const HEAD = 74;

/**
 * Where it stands for a card that covers some of the stage: over its edge, or at the desk to the left of it.
 *
 * @param {{ left: number, top: number, width: number }} card  In pixels.
 * @param {import('../shared/view.mjs').View['view']} view
 */
export function standsBy({ left, top, width }, { left: from, top: ceiling, scale }) {
  const over = top / scale;
  if (over < FACE && left / scale > 2 * HEAD) return { x: from + left / scale / 2, y: -CAT.waits };
  return { x: from + (left + width / 2) / scale, y: ceiling + Math.max(EARS, over - CAT.waits) };
}
