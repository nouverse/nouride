// @ts-check
/**
 * The game on a canvas: the town going by, the road, what is on it, and the cat.
 *
 * The town (`town.mjs`) is drawn once by day and once by night, into pictures a little longer than a screen, and those
 * are slid past, the far ones slower. So a frame is a dozen pictures and a few lines, which a phone has time for.
 *
 * Units are the rules' own: the road is the line at nought, up is negative as a canvas has it.
 *
 * @typedef {import('./rules.mjs').Run} Run
 * @typedef {import('./town.mjs').Paint} Paint
 * @typedef {CanvasRenderingContext2D} Pen
 * @typedef {{ ride: HTMLImageElement, air: HTMLImageElement, tumble: HTMLImageElement, things: HTMLImageElement }} Pictures
 * @typedef {{ x: number, y: number, vx: number, vy: number, left: number, life: number, text?: string }} Bit  A puff of dust or a number floating up.
 */

import { KINDS } from './course.mjs';
import { JUMP, darkness } from './rules.mjs';
import { DAY, DEEP, DUSK, HILLS, LIGHT, MARKS, NIGHT, POLES, SKY, TALL, TOWN, WIDE, canvasBrush } from './town.mjs';

/** Where the cat rides, from the left edge. */
const CAT = 96;
/** Sharper than this costs a phone more than it shows; and the town, which is always on the move, needs no more than so many pixels to a unit. */
const SHARPEST = 2;
const TOWN_SHARPEST = 2;

/** The riding strip: its frames, and one's size in the road's units with the wheels on the line. */
const FRAMES = 6;
const FRAME = { w: 141, h: 117.6, foot: 113.7 };
/** The sheet of things: how many across, a cell in pixels, and pixels to a unit. */
const ACROSS = 3;
const CELL = { w: 248, h: 216 };
const KIND_ORDER = Object.keys(KINDS);

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Pictures} pictures
 * @param {boolean} calm  No shaking: the reader asked for less motion.
 */
export function createScene(canvas, pictures, calm) {
  const pen = /** @type {Pen} */ (canvas.getContext('2d', { alpha: false }));
  const brush = canvasBrush(pen);
  /** @type {Array<{ day: HTMLCanvasElement, night: HTMLCanvasElement, length: number, pace: number, tall: number }>} */
  let strips = [];
  let view = { w: 0, h: 0, k: 1 };
  let sharp = Math.min(SHARPEST, window.devicePixelRatio || 1);
  /** @type {Bit[]} */
  let bits = [];
  let shake = 0;
  let squash = 0;
  const { dot } = brush;

  /** A strip of the town drawn ahead, by day or by night. @param {import('./town.mjs').Strip} strip @param {boolean} night */
  const sheetOf = ({ length, tall, paint }, night) => {
    const k = Math.min(TOWN_SHARPEST, view.k);
    const sheet = document.createElement('canvas');
    sheet.width = Math.ceil(length * k);
    sheet.height = Math.ceil((tall + 16) * k);
    const own = /** @type {Pen} */ (sheet.getContext('2d'));
    own.scale(k, k);
    own.translate(0, tall);
    // What stands across an end is drawn at both, or the strip would show where it comes again.
    for (const shift of [0, -length, length]) {
      own.save();
      own.translate(shift, 0);
      paint(canvasBrush(own), night ? NIGHT : DAY, night);
      own.restore();
    }
    return sheet;
  };

  /** Fits the canvas to its box, and draws the town again for it. */
  const fit = () => {
    const { clientWidth, clientHeight } = canvas;
    const scale = Math.min(clientWidth / WIDE, clientHeight / TALL);
    canvas.width = Math.round(clientWidth * sharp);
    canvas.height = Math.round(clientHeight * sharp);
    view = { w: clientWidth / scale, h: clientHeight / scale, k: scale * sharp };
    strips = [HILLS, TOWN, POLES].map((strip) => ({ ...strip, day: sheetOf(strip, false), night: sheetOf(strip, true) }));
  };

  /** By day, by night, or on the way from one to the other: the second laid over the first. @param {number} dark @param {(paint: Paint, night: boolean) => void} draw */
  const both = (dark, draw) => {
    if (dark < 1) draw(DAY, false);
    if (dark <= 0) return;
    pen.globalAlpha = dark;
    draw(NIGHT, true);
    pen.globalAlpha = 1;
  };

  /** @param {Paint} paint */
  const skyOf = (paint) => {
    const sky = pen.createLinearGradient(0, -SKY, 0, 0);
    sky.addColorStop(0, paint.high);
    sky.addColorStop(1, paint.low);
    return sky;
  };
  const skies = { day: skyOf(DAY), night: skyOf(NIGHT), dusk: skyOf({ ...DAY, high: `${DUSK}00`, low: DUSK }) };

  /** @param {number} dark @param {number} distance */
  const drawBack = (dark, distance) => {
    both(dark, (paint, night) => {
      pen.fillStyle = night ? skies.night : skies.day;
      pen.fillRect(0, DEEP - view.h, view.w, view.h - DEEP + 1);
      pen.fillStyle = paint.light;
      dot(view.w - LIGHT.x, LIGHT.y, LIGHT.r);
    });
    if (dark > 0 && dark < 1) {
      pen.globalAlpha = 3.2 * dark * (1 - dark);
      pen.fillStyle = skies.dusk;
      pen.fillRect(0, DEEP - view.h, view.w, view.h - DEEP + 1);
      pen.globalAlpha = 1;
    }
    for (const { day, night, length, pace, tall } of strips) {
      const from = -((distance * pace) % length);
      both(dark, (_, isNight) => {
        for (let x = from; x < view.w; x += length) pen.drawImage(isNight ? night : day, x, -tall, length, tall + 16);
      });
    }
    both(dark, (paint) => {
      pen.fillStyle = paint.ground;
      pen.fillRect(0, 0, view.w, DEEP + 2);
      pen.fillStyle = paint.edge;
      pen.fillRect(0, 0, view.w, 3);
      pen.fillStyle = paint.mark;
      for (let x = MARKS.first - (distance % MARKS.apart); x < view.w; x += MARKS.apart) brush.box(x, 28, 56, 6, 3);
    });
  };

  /** @param {Run} run @param {number} distance @param {number} now @param {boolean} before  Those behind the cat, or those in front. */
  const drawThings = (run, distance, now, before) => {
    for (const thing of run.things) {
      const kind = KINDS[thing.kind];
      if ((kind.does === 'takes') !== before || (thing.gone && kind.does === 'gives')) continue;
      const x = CAT + thing.x - distance;
      if (x > view.w || x + kind.w < 0) continue;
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
    fit,

    /** Draws less sharply: this device is not keeping up. Says whether there was anything left to give. */
    blur() {
      if (sharp <= 1) return false;
      sharp = Math.max(1, sharp - 0.5);
      fit();
      return true;
    },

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
      pen.setTransform(view.k, 0, 0, view.k, Math.sin(now * 71) * jolt * view.k, canvas.height - DEEP * view.k + Math.cos(now * 83) * jolt * view.k);
      drawBack(dark, distance);
      drawThings(run, distance, now, true);
      drawCat(run, distance, high, dark, now);
      drawThings(run, distance, now, false);
      drawBits(dark, distance);
    },
  };
}
