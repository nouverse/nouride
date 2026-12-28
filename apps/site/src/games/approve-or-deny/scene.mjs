// @ts-check
/**
 * The game on a canvas: the office, the town behind its window, the servers on their shelf, and the cat that asks. What
 * it asks is not here: that is a card on the page, over the canvas, and the cat looks over its edge.
 *
 * Units are the office's own (`office.mjs`).
 *
 * @typedef {import('./rules.mjs').Run} Run
 * @typedef {import('./deck.mjs').Ask} Ask
 * @typedef {import('../shared/view.mjs').View} View
 * @typedef {Record<import('./cat.mjs').Strip, HTMLImageElement | ImageBitmap>} Pictures
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ cat: Point, shelf: Point, sill: number, along: number, light?: Point, words?: boolean }} Still  Where things are in a still picture: the point under the cat's chin, the middle of the shelf, how high the window begins, how far along the town it looks out, and where the sun is or the moon. `words`: something is written on it.
 */

import { createBackdrop } from '../shared/backdrop.mjs';
import { DAY, HILLS, NIGHT, TOWN, canvasBrush } from '../shared/town.mjs';
import { sheet } from '../shared/view.mjs';
import { ACROSS, CAT, CELL, POSES, standsBy } from './cat.mjs';
import { BARS, FAR, LIGHT, SERVER, SHELF, SILL, paintDesk, paintServer, paintShelf, paintWall } from './office.mjs';
import { SERVERS, cardOf } from './rules.mjs';

/** A flame and its core: where each line begins, and the curves it goes on in. */
const FLAMES = [
  { colour: '#f08a6c', from: [24, 0], curves: [[27, 9, 37, 11, 37, 23], [37, 31, 31, 36, 24, 36], [17, 36, 11, 31, 11, 23], [11, 17, 15, 15, 16, 10], [19, 12, 20, 14, 20, 17], [23, 13, 25, 8, 24, 0]] },
  { colour: '#ffd98a', from: [25, 15], curves: [[27, 20, 31, 21, 31, 27], [31, 32, 28, 34, 24, 34], [20, 34, 17, 31, 17, 27], [17, 23, 20, 22, 21, 19], [22, 20, 23, 21, 23, 23], [24, 21, 25, 19, 25, 15]] },
];
/** The middle of their foot, how large they are drawn, and how far under a server's top that foot is. */
const FLAME = { x: 24, y: 36, size: 0.66, under: 12 };
/** On a page that is dark from the start the night is there already: the office gets darker by so much of this. */
const GLOOM = '#0b0913';
/** The sun is so much larger on a picture with words on it: where a corner cuts it there, it cuts more than a sliver off. */
const SUN = 2.1;
/** How high the cat hops, which is less than there is of it behind whatever it looks over; and how fast each of these is over. */
const HOP = 6.5;
const OVER = { hop: 3.4, fright: 2.6, burns: 3.2 };
/** What an answer was worth floats up beside the cat for so long. */
const FLOATS = 0.9;

/** Of each pose its strip, and where in that it is. */
const PLACES = Object.fromEntries(
  Object.entries(POSES).flatMap(([strip, names]) => names.map((name, i) => [name, { strip: /** @type {import('./cat.mjs').Strip} */ (strip), x: (i % ACROSS) * CELL.w, y: Math.floor(i / ACROSS) * CELL.h }])),
);

/** What the cat does now. @param {Run} run */
function poseOf(run) {
  if (run.mode === 'won') return 'trophy';
  const card = /** @type {Ask} */ (cardOf(run));
  if (run.mode === 'comes' || run.mode === 'asks') return card.pose;
  if (run.answer === null) return 'late';
  if (run.answer !== card.ok) return 'error';
  return run.answer ? 'thumbs' : 'shield';
}

/**
 * @param {View} on
 * @param {Pictures} pictures
 * @param {boolean} calm  Nothing hops and nothing flickers: the reader asked for less motion, or it is a still picture.
 * @param {Still} [still]
 */
export function createScene({ pen, view }, pictures, calm, still) {
  const brush = canvasBrush(pen);
  const town = createBackdrop(pen, [HILLS, TOWN]);
  const sill = still?.sill ?? SILL;
  /** The wall and the desk by day and by night, drawn ahead: the one is laid over the other while it gets dark. @type {Record<'wall' | 'desk', HTMLCanvasElement[]>} */
  let ahead = { wall: [], desk: [] };
  /** Where the cat is, and where it is on its way to. */
  const cat = { x: 0, y: -CAT.waits, ...still?.cat };
  let to = { x: cat.x, y: cat.y };
  /** Each goes from 1 to 0: a hop, a fright, and the flames of the last server that come up. */
  const goes = { hop: 0, fright: 0, burns: 0 };
  /** @type {Array<{ text: string, left: number }>} */
  let bits = [];
  /** What the player had when that was last looked at. */
  let points = 0;

  /** @param {number} from  Its upper edge. @param {number} high @param {(brush: import('../shared/town.mjs').Brush, paint: import('../shared/town.mjs').Paint) => void} paint */
  const drawn = (from, high, paint) =>
    [DAY, NIGHT].map((colours) => {
      const own = sheet(view.w * view.k, high * view.k);
      own.scale(view.k, view.k);
      own.translate(-view.left, -from);
      paint(canvasBrush(own), colours);
      return own.canvas;
    });
  /** @param {HTMLCanvasElement[]} looks @param {number} dark @param {number} from */
  const lay = (looks, dark, from) =>
    town.both(dark, (_, night) => {
      const look = looks[night ? 1 : 0];
      if (look) pen.drawImage(look, view.left, from, look.width / view.k, look.height / view.k);
    });

  /** @param {number} dark @param {number} gloom */
  const drawOffice = (dark, gloom) => {
    const { left, top, w } = view;
    town.sky(dark, { left, top, w, h: 1 - top }, { ...LIGHT, x: left + LIGHT.x, ...still?.light, ...(view.light && { ...view.light, r: LIGHT.r * SUN }) });
    pen.save();
    pen.translate(0, -sill);
    pen.scale(FAR, FAR);
    town.pass(dark, still?.along ?? 0, { left: left / FAR, w: w / FAR });
    pen.restore();
    lay(ahead.wall, dark, top);
    if (gloom <= 0) return;
    pen.globalAlpha = gloom;
    pen.fillStyle = GLOOM;
    pen.fillRect(left, top, w, -top);
    pen.globalAlpha = 1;
  };

  /** @param {number} x @param {number} y  The middle of its foot. @param {number} size  From nothing to 1. @param {number} flicker */
  const drawFlames = (x, y, size, flicker) => {
    if (size <= 0) return;
    pen.save();
    pen.translate(x, y);
    pen.scale(size * FLAME.size * (1 - 0.05 * flicker), size * FLAME.size * (1 + 0.08 * flicker));
    for (const { colour, from: [startX = 0, startY = 0], curves } of FLAMES) {
      pen.fillStyle = colour;
      pen.beginPath();
      pen.moveTo(startX - FLAME.x, startY - FLAME.y);
      for (const [ax = 0, ay = 0, bx = 0, by = 0, endX = 0, endY = 0] of curves) pen.bezierCurveTo(ax - FLAME.x, ay - FLAME.y, bx - FLAME.x, by - FLAME.y, endX - FLAME.x, endY - FLAME.y);
      pen.fill();
    }
    pen.restore();
  };

  /** @param {Run} run @param {number} now */
  const drawServers = (run, now) => {
    const shelf = still?.shelf ?? { x: view.left + view.w - SHELF.right, y: view.top + SHELF.under / view.scale + SERVER.flames + SERVER.h };
    paintShelf(brush, shelf.x, shelf.y);
    const lost = SERVERS - run.servers;
    for (let nth = 0; nth < SERVERS; nth++) {
      const x = shelf.x + (nth - 1) * SERVER.apart;
      const size = nth < lost - 1 ? 1 : 1 - goes.burns;
      if (nth < lost) drawFlames(x, shelf.y - SERVER.h + FLAME.under, size, calm ? 0 : Math.sin(now * 12 + nth * 2));
      paintServer(brush, x, shelf.y, nth >= lost);
    }
  };

  /** @param {Run} run @param {number} now */
  const drawCat = (run, now) => {
    const pose = PLACES[poseOf(run)];
    if (!pose) return;
    const lift = calm ? 0 : HOP * 4 * goes.hop * (1 - goes.hop) + Math.sin(now * 2.1);
    const jolt = calm ? 0 : Math.sin(now * 55) * 3 * goes.fright ** 2;
    pen.drawImage(pictures[pose.strip], pose.x, pose.y, CELL.w, CELL.h, cat.x - CAT.chin.x + jolt, cat.y - CAT.chin.y - lift, CAT.w, CAT.h);
  };

  /** @param {number} dark */
  const drawBits = (dark) => {
    pen.fillStyle = dark > 0.5 ? '#c5f0e0' : '#096550';
    pen.font = '500 21px Fredoka, Manrope, sans-serif';
    pen.textAlign = 'center';
    for (const { text, left } of bits) {
      pen.globalAlpha = Math.min(1, left * 2.5);
      pen.fillText(text, cat.x - CAT.w / 2 - 12, cat.y - 4 - (calm ? 0 : (1 - left) * 34));
    }
    pen.globalAlpha = 1;
  };

  return {
    /** The canvas has another size, or shows it more sharply. */
    fit() {
      town.fit(view.k * FAR);
      const { left, top, w } = view;
      const across = { left, right: left + w };
      ahead = {
        // The bars would run through the words.
        wall: drawn(top, -top, (own, paint) => paintWall(own, paint, { ...across, top, sill, bars: still?.words ? [] : BARS })),
        desk: drawn(0, top + view.h, (own, paint) => paintDesk(own, paint, { ...across, deep: top + view.h })),
      };
    },

    /** A card lies over some of the stage, and the cat goes to look over it. @param {{ left: number, top: number, width: number }} card */
    behind(card) {
      if (view.scale) to = standsBy(card, view);
    },

    /** What just happened, as it is seen. @param {readonly import('./rules.mjs').Happening[]} happened @param {Run} run */
    show(happened, run) {
      for (const what of happened) {
        if (what === 'comes' || what === 'won') goes.hop = Math.max(goes.hop, 0.8);
        if (what === 'approved' || what === 'denied') {
          goes.hop = 1;
          bits.push({ text: `+${run.points - points}`, left: 1 });
        }
        if (what === 'wrong' || what === 'late') Object.assign(goes, { fright: 1, burns: 1 });
      }
      points = run.points;
    },

    /** One frame. @param {Run} run @param {number} seconds  Since the last frame. @param {number} now @param {number} dark @param {number} gloom */
    draw(run, seconds, now, dark, gloom) {
      for (const what of /** @type {const} */ (['hop', 'fright', 'burns'])) goes[what] = Math.max(0, goes[what] - seconds * OVER[what]);
      bits = bits.filter((bit) => (bit.left -= seconds / FLOATS) > 0);
      const part = calm ? 1 : 1 - Math.exp(-9 * seconds);
      cat.x += (to.x - cat.x) * part;
      cat.y += (to.y - cat.y) * part;
      pen.setTransform(view.k, 0, 0, view.k, -view.left * view.k, -view.top * view.k);
      drawOffice(dark, gloom);
      drawServers(run, now);
      drawCat(run, now);
      lay(ahead.desk, dark, 0);
      drawBits(dark);
    },
  };
}
