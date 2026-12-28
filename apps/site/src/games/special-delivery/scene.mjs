// @ts-check
/**
 * The game on a canvas: the town going by (`shared/backdrop.mjs`), the road, what is on it, and the cat.
 *
 * Units are the rules' own: the road is the line at nought, up is negative as a canvas has it.
 *
 * @typedef {import('./rules.mjs').Run} Run
 * @typedef {import('../shared/view.mjs').View} View
 * @typedef {Record<'ride' | 'air' | 'tumble' | 'things', HTMLImageElement | ImageBitmap>} Pictures
 * @typedef {{ x: number, y: number, vx: number, vy: number, left: number, life: number, text?: string }} Bit  A puff of dust or a number floating up.
 */

import { createBackdrop } from '../shared/backdrop.mjs';
import { HILLS, TOWN, canvasBrush } from '../shared/town.mjs';
import { KINDS } from './level.mjs';
import { CAT, FRAME, LIGHT, MARKS, POLES } from './road.mjs';
import { JUMP, darkness } from './rules.mjs';

/** The frames of the riding strip, side by side. */
const FRAMES = 6;
/** The sheet of things: how many across, a cell in pixels, and pixels to a unit. */
const ACROSS = 3;
const CELL = { w: 248, h: 216 };
const KIND_ORDER = Object.keys(KINDS);

/**
 * @param {View} on  Its `top` says how far over the road the canvas begins.
 * @param {Pictures} pictures
 * @param {boolean} calm  No shaking: the reader asked for less motion.
 */
export function createScene({ pen, view }, pictures, calm) {
  const brush = canvasBrush(pen);
  // On a picture that has words on it the wires would run through them.
  const town = createBackdrop(pen, view.light ? [HILLS, TOWN] : [HILLS, TOWN, POLES]);
  /** @type {Bit[]} */
  let bits = [];
  let shake = 0;
  let squash = 0;
  const { dot } = brush;

  /** @param {number} dark @param {number} distance */
  const drawBack = (dark, distance) => {
    const { left, top } = view;
    const right = left + view.w;
    const stage = { left, top, w: view.w, h: 1 - top };
    town.sky(dark, stage, { ...LIGHT, x: right - LIGHT.x, ...view.light });
    town.pass(dark, distance, stage);
    town.both(dark, (paint) => {
      pen.fillStyle = paint.ground;
      pen.fillRect(left, 0, view.w, view.h + top + 2);
      pen.fillStyle = paint.edge;
      pen.fillRect(left, 0, view.w, 3);
      if (view.light) return;
      pen.fillStyle = paint.mark;
      for (let x = left - ((((distance + left - MARKS.first) % MARKS.apart) + MARKS.apart) % MARKS.apart); x < right; x += MARKS.apart) brush.box(x, 28, 56, 6, 3);
    });
  };

  /** @param {Run} run @param {number} distance @param {number} now @param {boolean} before  Those behind the cat, or those in front. */
  const drawThings = (run, distance, now, before) => {
    for (const thing of run.things) {
      const kind = KINDS[thing.kind];
      if ((kind.does === 'takes') !== before || (thing.gone && kind.does === 'gives')) continue;
      const x = CAT + thing.x - distance;
      if (x > view.left + view.w || x + kind.w < view.left) continue;
      const cell = KIND_ORDER.indexOf(thing.kind);
      // Messages bob; a bug rocks from leg to leg. What is in the way otherwise stands still.
      const lift = kind.does === 'gives' ? Math.sin(now * 4.2 + thing.x * 0.05) * 4 : thing.kind === 'bug' ? Math.abs(Math.sin(now * 13)) * 3 : 0;
      pen.drawImage(
        pictures.things,
        (cell % ACROSS) * CELL.w + CELL.w / 2 - kind.w, Math.floor(cell / ACROSS) * CELL.h + CELL.h - kind.h * 2, kind.w * 2, kind.h * 2,
        x, -thing.y - kind.h - lift, kind.w, kind.h,
      );
    }
  };

  /** @param {Run} run @param {number} distance @param {number} high @param {number} dark @param {number} now */
  const drawCat = (run, distance, high, dark, now) => {
    pen.fillStyle = '#221e2e';
    pen.globalAlpha = 0.16 * (1 - Math.min(0.7, high / 190));
    dot(CAT, 3, 37 * (1 - Math.min(0.45, high / 300)), 5);
    pen.globalAlpha = 1;
    if (dark > 0.05 && run.mode !== 'tumbled') {
      const beam = pen.createLinearGradient(CAT + 30, 0, CAT + 270, 0);
      beam.addColorStop(0, `rgba(255, 226, 160, ${0.42 * dark})`);
      beam.addColorStop(1, 'rgba(255, 226, 160, 0)');
      pen.fillStyle = beam;
      pen.beginPath();
      pen.moveTo(CAT + 27, -high - 47);
      pen.lineTo(CAT + 270, -high - 92);
      pen.lineTo(CAT + 270, -high + 6);
      pen.fill();
    }
    pen.save();
    pen.translate(CAT, -high);
    if (run.mode === 'tumbled') {
      if (high > 0) pen.rotate(-0.25 - high / 260);
      pen.scale(1 + squash * 0.12, 1 - squash * 0.14);
      pen.drawImage(pictures.tumble, -78, -124, 156, (156 * pictures.tumble.height) / pictures.tumble.width);
    } else if (high > 1) {
      pen.rotate(Math.max(-0.16, Math.min(0.13, (-run.cat.vy / JUMP) * 0.16)));
      pen.drawImage(pictures.air, -42, -116, (116 * pictures.air.width) / pictures.air.height, 116);
    } else {
      const frame = Math.floor(distance / 34) % FRAMES;
      pen.scale(1 + squash * 0.09, 1 - squash * 0.12);
      pen.drawImage(pictures.ride, (frame * pictures.ride.width) / FRAMES, 0, pictures.ride.width / FRAMES, pictures.ride.height, -FRAME.w / 2, -FRAME.foot + Math.sin(now * 21) * 0.7, FRAME.w, FRAME.h);
    }
    pen.restore();
  };

  /** @param {number} dark @param {number} distance */
  const drawBits = (dark, distance) => {
    for (const bit of bits) {
      const left = bit.left / bit.life;
      if (bit.text) {
        pen.globalAlpha = Math.min(1, left * 2);
        pen.fillStyle = dark > 0.5 ? '#c5f0e0' : '#096550';
        pen.font = '500 24px Fredoka, Manrope, sans-serif';
        pen.textAlign = 'center';
        pen.fillText(bit.text, CAT + bit.x - distance, -bit.y);
      } else {
        pen.globalAlpha = left * 0.5;
        pen.fillStyle = dark > 0.5 ? '#8a83a3' : '#b9ab99';
        dot(CAT + bit.x - distance, -bit.y, 4 + (1 - left) * 9);
      }
    }
    pen.globalAlpha = 1;
  };

  return {
    /** The canvas has another size, or shows it more sharply. */
    fit: () => town.fit(view.k),

    /** What just happened, as it is seen. @param {readonly import('./rules.mjs').Happening[]} happened */
    show(happened) {
      for (const { what, x, y, count } of happened) {
        /** @param {number} many */
        const puff = (many) => {
          for (let i = 0; i < many; i++) bits.push({ x: x - 26 + i * 13, y: 5, vx: -60 + i * 26, vy: 34 + (i % 2) * 26, left: 0.42, life: 0.42 });
        };
        if (what === 'land') {
          squash = 1;
          puff(4);
        }
        if (what === 'jump') puff(2);
        if (what === 'message') bits.push({ x, y: y + 34, vx: 0, vy: 62, left: 0.7, life: 0.7, text: '+10' });
        if (what === 'delivery') bits.push({ x, y: y + 22, vx: 0, vy: 40, left: 1.1, life: 1.1, text: `+${count * 10}` });
        if (what === 'tumble') {
          shake = calm ? 0 : 1;
          puff(5);
        }
      }
    },

    /** One frame. @param {Run} run @param {number} ahead  Seconds since the last whole step. @param {number} seconds  Since the last frame. @param {number} now @param {number} night  How far into the day the ride began. */
    draw(run, ahead, seconds, now, night) {
      const distance = run.distance + (run.mode === 'ready' ? 0 : run.speed * ahead);
      const high = run.cat.y > 0 ? Math.max(0, run.cat.y + run.cat.vy * ahead) : 0;
      const dark = darkness(distance + night);
      squash = Math.max(0, squash - seconds * 7);
      shake = Math.max(0, shake - seconds * 2.6);
      bits = bits.filter((bit) => (bit.left -= seconds) > 0);
      for (const bit of bits) {
        bit.x += bit.vx * seconds;
        bit.y += bit.vy * seconds;
      }
      const jolt = shake * shake * 7;
      pen.setTransform(view.k, 0, 0, view.k, (Math.sin(now * 71) * jolt - view.left) * view.k, (Math.cos(now * 83) * jolt - view.top) * view.k);
      drawBack(dark, distance);
      drawThings(run, distance, now, true);
      drawCat(run, distance, high, dark, now);
      drawThings(run, distance, now, false);
      drawBits(dark, distance);
    },
  };
}
