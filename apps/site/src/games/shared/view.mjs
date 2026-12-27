// @ts-check
/**
 * What a scene is drawn on: how much of a game's world a canvas shows, and how sharply. The smallest shows a whole view
 * of `wide` by `tall`; one of another shape shows more of the world, and never less.
 *
 * @typedef {{ wide: number, tall: number }} Least  In the game's units.
 * @typedef {{ width: number, height: number, zoom?: number }} Size  Of a still picture, in pixels. `zoom`: how near it is, for one that leaves room for words; 1 as the game has it. From farther off, what it showed is in its middle.
 * @typedef {object} View
 * @property {CanvasRenderingContext2D} pen
 * @property {{ left: number, w: number, h: number, k: number, scale: number }} view  Where in the world its left edge is, how much it shows, in units; the canvas's own pixels to a unit; and the page's.
 * @property {() => void} fit      The canvas has another size.
 * @property {() => boolean} blur  Draws less sharply: this device is not keeping up. Says whether there was anything left to give.
 */

/** Sharper than this costs a phone more than it shows. */
const SHARPEST = 2;

/** @param {HTMLCanvasElement} canvas */
const penOf = (canvas) => /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));

/** The canvas on the page, as large as its box is. @param {HTMLCanvasElement} canvas @param {Least} least @returns {View} */
export function createView(canvas, { wide, tall }) {
  let sharp = Math.min(SHARPEST, window.devicePixelRatio || 1);
  const view = { left: 0, w: 0, h: 0, k: 1, scale: 1 };

  const fit = () => {
    const { clientWidth, clientHeight } = canvas;
    const scale = Math.min(clientWidth / wide, clientHeight / tall);
    canvas.width = Math.round(clientWidth * sharp);
    canvas.height = Math.round(clientHeight * sharp);
    const k = scale * sharp;
    Object.assign(view, { w: canvas.width / k, h: canvas.height / k, k, scale });
  };

  return {
    pen: penOf(canvas),
    view,
    fit,
    blur() {
      if (sharp <= 1) return false;
      sharp = Math.max(1, sharp - 0.5);
      return true;
    },
  };
}

/** A picture of so many pixels, on a canvas that is on no page. @param {HTMLCanvasElement} canvas @param {Size} size @param {Least & { left?: number }} least  `left`: where in the world it begins. @returns {View} */
export function stillView(canvas, { width, height, zoom = 1 }, { wide, tall, left = 0 }) {
  Object.assign(canvas, { width, height });
  const near = Math.min(width / wide, height / tall);
  const k = near * zoom;
  return { pen: penOf(canvas), view: { left: left - (width / k - width / near) / 2, w: width / k, h: height / k, k, scale: k }, fit() {}, blur: () => false };
}
