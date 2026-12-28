// @ts-check
/**
 * What is written on the picture of a finished run, over what its game drew there. `share.mjs` has the words and where
 * they stand; here they are put on the canvas.
 */

import { ADDRESS } from './share.mjs';
import { DAY, NIGHT, canvasBrush } from './town.mjs';

const FACE = 'Fredoka, Manrope, sans-serif';
/** Ink on a light sky, and light on a dark one; and always ink on a pill (`styles/custom.css`). */
const INK = { day: '#221e2e', night: '#f7f3ff' };
const PILLS = { mark: ['#7fcdb4', '#f2c27b'], address: '#f08a6c' };
/** To either side of whatever is written. */
const MARGIN = 80;
const PILL = { tall: 72, letters: 38, pad: 32, apart: 18, under: 38 };
/** Bushes along the foot of a picture that is higher than what is said on it: something to see where an app has its buttons. */
const BUSHES = /** @type {const} */ ({ hills: [[150, 230], [560, 190], [960, 250]], wallC: [[-10, 170], [330, 130], [760, 160], [1100, 140]] });

/** The face the words are set in is there: a canvas does not wait for it. Where it does not come, another one stands in. */
export const facesReady = () => document.fonts.load(`500 80px ${FACE}`).catch(() => []);

/** A colour on its way from one to another, `#rrggbb` each. @param {string} from @param {string} to @param {number} part */
const between = (from, to, part) => `#${[1, 3, 5].map((at) => Math.round(parseInt(from.slice(at, at + 2), 16) * (1 - part) + parseInt(to.slice(at, at + 2), 16) * part).toString(16).padStart(2, '0')).join('')}`;

/**
 * @param {CanvasRenderingContext2D} pen
 * @param {import('./share.mjs').Size} size
 * @param {import('./share.mjs').Says} says
 * @param {number} dark  How dark it is there, from 0 by day to 1 at night.
 */
export function drawWords(pen, size, { name, score, marks, dare }, dark) {
  const { width, height, score: room } = size;
  const ink = dark > 0.5 ? INK.night : INK.day;
  const middle = width / 2;
  const brush = canvasBrush(pen);
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.globalAlpha = 1;
  pen.textAlign = 'center';
  pen.textBaseline = 'alphabetic';

  /** @param {import('./town.mjs').Colour} name */
  const colourOf = (name) => between(DAY[name], NIGHT[name], dark);
  if (size.sticker) {
    for (const name of /** @type {const} */ (['hills', 'wallC'])) {
      pen.fillStyle = colourOf(name);
      for (const [x, r] of BUSHES[name]) brush.dot(x, height + 30, r);
    }
  }

  /** As large as asked, or as there is room for. @param {string} text @param {number} most */
  const lettersFor = (text, most) => {
    pen.font = `500 ${most}px ${FACE}`;
    return Math.min(most, (most * (width - 2 * MARGIN)) / pen.measureText(text).width);
  };
  /** @param {string} text @param {number} x @param {number} foot @param {number} letters @param {string} [colour] */
  const write = (text, x, foot, letters, colour = ink) => {
    pen.font = `500 ${letters}px ${FACE}`;
    pen.fillStyle = colour;
    pen.fillText(text, x, foot);
  };
  /** Words on pills side by side, about the middle. @param {readonly string[]} texts @param {number} y @param {readonly string[]} colours */
  const pills = (texts, y, colours) => {
    pen.font = `500 ${PILL.letters}px ${FACE}`;
    const wides = texts.map((text) => pen.measureText(text).width + 2 * PILL.pad);
    const all = wides.reduce((sum, wide) => sum + wide, PILL.apart * (texts.length - 1));
    const scale = Math.min(1, (width - 2 * MARGIN) / all);
    let left = middle - (all * scale) / 2;
    for (const [i, text] of texts.entries()) {
      const [wide, tall] = [(wides[i] ?? 0) * scale, PILL.tall * scale];
      pen.fillStyle = colours[i % colours.length] ?? '';
      brush.box(left, y - tall / 2, wide, tall, tall / 2);
      write(text, left + wide / 2, y + PILL.letters * scale * 0.35, PILL.letters * scale, INK.day);
      left += wide + PILL.apart * scale;
    }
  };

  write(name, middle, size.name, lettersFor(name, size.letters));
  const figures = lettersFor(score, size.largest);
  pen.font = `500 ${figures}px ${FACE}`;
  const high = pen.measureText('0').actualBoundingBoxAscent;
  // The score and what was special about it stand together in the middle of their room.
  const foot = (room.from + room.to + high - (marks.length ? PILL.under + PILL.tall : 0)) / 2;
  write(score, middle, foot, figures);
  if (marks.length) pills(marks, foot + PILL.under + PILL.tall / 2, PILLS.mark);
  write(dare, middle, size.dare, lettersFor(dare, size.letters * 0.8));
  pills([ADDRESS], size.address, [PILLS.address]);
}
