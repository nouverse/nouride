// @ts-check
/**
 * What a scene is drawn on: how much of a game's world a canvas shows, and how sharply. The smallest shows a whole view
 * of `wide` by `tall`; one of another shape shows more of the world, and never less.
 *
 * @typedef {{ wide: number, tall: number }} Least  In the game's units.
 * @typedef {Least & { left: number, top: number }} Part  Of a game's world: how large, and where it begins.
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 * @typedef {{ width: number, height: number, box?: Box, light?: { x: number, y: number } }} Size  Of a still picture, in pixels. For one that has words on it, `box` says where the part that is to be seen stands, and `light` where the sun or the moon does: beside them.
 * @typedef {object} View
 * @property {CanvasRenderingContext2D} pen
 * @property {{ left: number, top: number, w: number, h: number, k: number, scale: number, light?: { x: number, y: number } }} view  Where in the world its upper left corner is, which a game says for its own stage; how much it shows, in units; the canvas's own pixels to a unit; and the page's. `light`: where the sun or the moon is on a picture with words, and not where the game has it. The ground is plain there.
 * @property {() => void} fit      The canvas has another size.
 * @property {() => boolean} blur  Draws less sharply: this device is not keeping up. Says whether there was anything left to give.
 */

/** Sharper than this costs a phone more than it shows. */
const SHARPEST = 2;

/** @param {HTMLCanvasElement} canvas */
const penOf = (canvas) => /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));

/** Something drawn ahead, on a canvas that is on no page: its pen. What was drawn is `pen.canvas`. @param {number} width @param {number} height */
export const sheet = (width, height) => /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: Math.ceil(width), height: Math.ceil(height) }).getContext('2d'));

/** The canvas on the page, as large as its box is. @param {HTMLCanvasElement} canvas @param {Least} least @returns {View} */
export function createView(canvas, { wide, tall }) {
  const pen = penOf(canvas);
  let sharp = Math.min(SHARPEST, window.devicePixelRatio || 1);
  const view = { left: 0, top: 0, w: 0, h: 0, k: 1, scale: 1 };

  const fit = () => {
    const { clientWidth, clientHeight } = canvas;
    const scale = Math.min(clientWidth / wide, clientHeight / tall);
    canvas.width = Math.round(clientWidth * sharp);
    canvas.height = Math.round(clientHeight * sharp);
    // Which a canvas forgets with every new size. Drawn at less than half its own, a picture is taken from a smaller copy of it, or its outlines break up.
    pen.imageSmoothingQuality = 'medium';
    const k = scale * sharp;
    Object.assign(view, { w: canvas.width / k, h: canvas.height / k, k, scale });
  };

  return {
    pen,
    view,
    fit,
    blur() {
      if (sharp <= 1) return false;
      sharp = Math.max(1, sharp - 0.5);
      return true;
    },
  };
}

/** A picture of so many pixels, on a canvas that is on no page: a part of the world whole, as large as its box holds it and in the middle of that, and more of the world around it. @param {HTMLCanvasElement} canvas @param {Size} size @param {Part} part @returns {View} */
export function stillView(canvas, { width, height, box = { x: 0, y: 0, w: width, h: height }, light }, { wide, tall, left, top }) {
  Object.assign(canvas, { width, height });
  const k = Math.min(box.w / wide, box.h / tall);
  const [x, y] = [left - (box.x + (box.w - wide * k) / 2) / k, top - (box.y + (box.h - tall * k) / 2) / k];
  const view = { left: x, top: y, w: width / k, h: height / k, k, scale: k, ...(light && { light: { x: x + light.x / k, y: y + light.y / k } }) };
  return { pen: penOf(canvas), view, fit() {}, blur: () => false };
}
