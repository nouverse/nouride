// @ts-check
/**
 * The town behind a game, on its canvas: the sky by day, at dusk and by night, and the strips of scenery going by.
 *
 * A strip (`town.mjs`) is drawn once by day and once by night, into pictures a little longer than a screen, and those
 * are slid past, the far ones slower. So a frame is a dozen pictures and a few lines, which a phone has time for.
 *
 * @typedef {import('./town.mjs').Paint} Paint
 * @typedef {import('./town.mjs').Strip} Strip
 * @typedef {CanvasRenderingContext2D} Pen
 * @typedef {{ left: number, top: number, w: number, h: number }} Box
 */

import { DAY, DUSK, NIGHT, SKY, canvasBrush } from './town.mjs';
import { sheet } from './view.mjs';

/** The town is always on the move, and needs no more than so many pixels to a unit. */
const SHARPEST = 2;
/** What a strip may draw under the ground's line. */
const UNDER = 16;

/** By day, by night, or on the way from one to the other: the second laid over the first. @param {Pen} pen @param {number} dark @param {(paint: Paint, night: boolean) => void} draw */
function both(pen, dark, draw) {
  if (dark < 1) draw(DAY, false);
  if (dark <= 0) return;
  pen.globalAlpha = dark;
  draw(NIGHT, true);
  pen.globalAlpha = 1;
}

/** The sky, and the sun or the moon in it where somebody says where. @param {Pen} pen @returns {(dark: number, box: Box, light?: { x: number, y: number, r: number }) => void} */
export function createSky(pen) {
  const { dot } = canvasBrush(pen);
  /** @param {Paint} paint */
  const skyOf = (paint) => {
    const sky = pen.createLinearGradient(0, -SKY, 0, 0);
    sky.addColorStop(0, paint.high);
    sky.addColorStop(1, paint.low);
    return sky;
  };
  const skies = { day: skyOf(DAY), night: skyOf(NIGHT), dusk: skyOf({ ...DAY, high: `${DUSK}00`, low: DUSK }) };

  return (dark, { left, top, w, h }, light) => {
    both(pen, dark, (paint, night) => {
      pen.fillStyle = night ? skies.night : skies.day;
      pen.fillRect(left, top, w, h);
      if (!light) return;
      pen.fillStyle = paint.light;
      dot(light.x, light.y, light.r);
    });
    if (dark <= 0 || dark >= 1) return;
    pen.globalAlpha = 3.2 * dark * (1 - dark);
    pen.fillStyle = skies.dusk;
    pen.fillRect(left, top, w, h);
    pen.globalAlpha = 1;
  };
}

/** @param {Pen} pen @param {readonly Strip[]} strips  The farthest first. */
export function createBackdrop(pen, strips) {
  /** @type {Array<Strip & { day: HTMLCanvasElement, night: HTMLCanvasElement }>} */
  let sheets = [];

  /** A strip drawn ahead, by day or by night. @param {Strip} strip @param {boolean} night @param {number} k  Pixels to a unit. */
  const sheetOf = ({ length, tall, paint }, night, k) => {
    const own = sheet(length * k, (tall + UNDER) * k);
    own.scale(k, k);
    own.translate(0, tall);
    // What stands across an end is drawn at both, or the strip would show where it comes again.
    for (const shift of [0, -length, length]) {
      own.save();
      own.translate(shift, 0);
      paint(canvasBrush(own), night ? NIGHT : DAY, night);
      own.restore();
    }
    return own.canvas;
  };

  return {
    sky: createSky(pen),
    /** By day, by night, or both. @param {number} dark @param {(paint: Paint, night: boolean) => void} draw */
    both: (dark, draw) => both(pen, dark, draw),

    /** Draws the strips again, for a canvas of another size. @param {number} k  Its pixels to a unit. */
    fit(k) {
      const sharp = Math.min(SHARPEST, k);
      sheets = strips.map((strip) => ({ ...strip, day: sheetOf(strip, false, sharp), night: sheetOf(strip, true, sharp) }));
    },

    /** What goes by, as far as somebody is by now. @param {number} dark @param {number} distance @param {{ left: number, w: number }} box */
    pass(dark, distance, { left, w }) {
      pen.save();
      // Each is drawn at its own size: there is nothing to smooth in it, and as wide as the stage it would cost a frame.
      pen.imageSmoothingQuality = 'low';
      for (const { day, night, length, pace, tall } of sheets) {
        const from = left - ((((distance * pace) % length) + length) % length);
        both(pen, dark, (_, isNight) => {
          for (let x = from; x < left + w; x += length) pen.drawImage(isNight ? night : day, x, -tall, length, tall + UNDER);
        });
      }
      pen.restore();
    },
  };
}
