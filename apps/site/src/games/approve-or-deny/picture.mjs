// @ts-check
/**
 * The game in a still picture: a shift as it ended, on a canvas of any size, and a moment of one to show it by.
 *
 * The card lies on the page while it is played, and no page is on a picture: here it is painted.
 *
 * @typedef {import('./rules.mjs').Run} Run
 * @typedef {import('./deck.mjs').Says} Says
 * @typedef {{ x: number, y: number, w: number, h: number, turn: number }} Sheet  A piece of paper: its middle, how large it is, and how far it is turned.
 * @typedef {{ run: Run, dark: number, part: import('../shared/view.mjs').Part, still: import('./scene.mjs').Still, paper?: (pen: CanvasRenderingContext2D, k: number) => void }} Shown  What is to be seen: a shift, how dark it is, the part of the office that is in the picture whole, where everything stands, and the card before it.
 */

import { canvasBrush } from '../shared/town.mjs';
import { stillView } from '../shared/view.mjs';
import { CAT } from './cat.mjs';
import { newRun } from './rules.mjs';
import { createScene } from './scene.mjs';

const FACE = 'Fredoka, Manrope, sans-serif';
/** The card's own colours, the same by day and by night (`components/games/Card.astro`). */
const INK = { paper: '#fffdfa', under: '#ece5f7', oops: '#fff2ee', edge: '#f0a08a', words: '#221e2e', who: '#5e48b0', soft: '#bdb6cc', red: '#ad001f', deny: '#f08a8a', approve: '#7fcdb4', yes: '#096550', time: '#eee8f4' };

/**
 * @param {HTMLCanvasElement} canvas  Any: it takes the picture's size.
 * @param {import('../shared/view.mjs').Size} size
 * @param {import('./scene.mjs').Pictures} pictures
 * @param {Shown} shown
 */
export function drawRun(canvas, size, pictures, { run, dark, part, still, paper }) {
  const on = stillView(canvas, size, part);
  // Where a part of a picture is the game's, the rest is for words.
  const scene = createScene(on, pictures, true, { ...still, words: size.box !== undefined });
  scene.fit();
  scene.draw(run, Infinity, 0, dark, 0);
  paper?.(on.pen, on.view.k);
}

/** A piece of paper, with a shadow under it, and what is on it from its middle. @param {CanvasRenderingContext2D} pen @param {number} k  Pixels to a unit. @param {Sheet} sheet @param {string} colour @param {string} edge @param {(brush: import('../shared/town.mjs').Brush) => void} [fill] */
function lay(pen, k, { x, y, w, h, turn }, colour, edge, fill) {
  const brush = canvasBrush(pen);
  pen.save();
  pen.translate(x, y);
  pen.rotate((turn * Math.PI) / 180);
  Object.assign(pen, { shadowColor: 'rgba(40, 30, 60, 0.24)', shadowBlur: 14 * k, shadowOffsetY: 5 * k });
  brush.dip(edge);
  brush.box(-w / 2, -h / 2, w, h, 13);
  Object.assign(pen, { shadowColor: 'transparent', shadowBlur: 0, shadowOffsetY: 0 });
  if (colour !== edge) {
    brush.dip(colour);
    brush.box(-w / 2 + 1.4, -h / 2 + 1.4, w - 2.8, h - 2.8, 11.8);
  }
  fill?.(brush);
  pen.restore();
}

/** Words in as few lines as there is room for, and those about as long as each other. @param {CanvasRenderingContext2D} pen @param {string} text @param {number} most @returns {string[]} */
function linesOf(pen, text, most) {
  /** @param {number} wide */
  const broken = (wide) => {
    /** @type {string[]} */
    const lines = [];
    for (const word of text.split(' ')) {
      const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
      if (lines.length && pen.measureText(longer).width <= wide) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    return lines;
  };
  let lines = broken(most);
  for (let wide = most; wide > most / 2; wide -= 4) {
    const tighter = broken(wide);
    if (tighter.length > lines.length) break;
    lines = tighter;
  }
  return lines;
}

/** What came of a mistake, written on its paper: what was answered to what, and under it the rest. @param {Sheet} sheet @param {string} who @param {string} what @returns {Shown['paper']} */
const slipOn = (sheet, who, what) => (pen, k) =>
  lay(pen, k, sheet, INK.oops, INK.edge, () => {
    const [wide, high] = [sheet.w - 26, sheet.h - 22];
    pen.textAlign = 'center';
    pen.textBaseline = 'alphabetic';
    /** @param {string} text @param {number} letters */
    const set = (text, letters) => {
      pen.font = `500 ${letters}px ${FACE}`;
      return { letters, lines: linesOf(pen, text, wide), row: letters * 1.2 };
    };
    const over = set(who, 15);
    // As large as there is room for under that.
    let main = set(what, 23);
    for (let letters = 22; letters >= 15 && over.lines.length * over.row + 7 + main.lines.length * main.row > high; letters--) main = set(what, letters);
    let y = -(over.lines.length * over.row + 7 + main.lines.length * main.row) / 2;
    for (const [{ letters, lines, row }, colour, gap] of /** @type {const} */ ([[over, INK.red, 7], [main, INK.words, 0]])) {
      pen.font = `500 ${letters}px ${FACE}`;
      pen.fillStyle = colour;
      for (const line of lines) pen.fillText(line, 0, (y += row) - row * 0.24);
      y += gap;
    }
  });

/** Where along the town the picture of a shift looks out, and how high its window begins: with nothing but sky behind the name and the score, and no antenna cut from its mast by an edge. */
const PLACE = { sill: 28, along: 9990 };

/** After it ended: the cat, its servers, and what came of the last mistake; or, where there was none, the cat with all of them. @param {Run} run @param {number} dark @param {Says} says @returns {Shown} */
export function ended(run, dark, says) {
  const slip = run.mistake;
  if (!slip) return { run, dark, part: { left: -190, top: -170, wide: 380, tall: 170 }, still: { ...PLACE, cat: { x: -62, y: -CAT.waits }, shelf: { x: 78, y: -54 } } };
  const card = /** @type {import('./deck.mjs').Ask} */ (run.deck[slip.card]);
  const how = slip.answer === null ? 'late' : slip.answer ? 'approved' : 'denied';
  const came = slip.answer === null ? (says.late[slip.card % says.late.length] ?? '') : card.oops;
  return {
    run, dark,
    part: { left: -190, top: -170, wide: 380, tall: 170 },
    // Clear of the trophy, which it can have for all that.
    still: { ...PLACE, cat: { x: -132, y: -CAT.waits }, shelf: { x: -132, y: -116 } },
    paper: slipOn({ x: 68, y: -80, w: 240, h: 148, turn: 1.6 }, `${says.did[how]}: ${card.ask}`, came),
  };
}

/** And where that moment does: nothing is behind the name of the game there, and no cloud lies on the sun. */
const OUT = { sill: 32, along: 10540, light: { x: 70, y: -204 } };
/** The answers under the card: a button each, with its mark. */
const TICK = /** @type {const} */ ([[-7, 0], [-2, 5.5], [8, -6]]);
const CROSS = /** @type {const} */ ([[[-6, -6], [6, 6]], [[6, -6], [-6, 6]]]);

/** A card on its way to a yes, with a server burning already: what the game is about, in one look and in no language. @param {boolean} dark @returns {Shown} */
export function moment(dark) {
  const run = newRun([{ level: 1, ok: true, reads: 0, tells: 0 }], new Set(), 1);
  const asked = { x: 0, y: -47, w: 206, h: 124, turn: 0 };
  return {
    run: { ...run, mode: 'goes', answer: true, servers: 2 },
    dark: dark ? 1 : 0,
    part: { left: -182, top: -228, wide: 300, tall: 280 },
    still: { ...OUT, cat: { x: 0, y: asked.y - asked.h / 2 - CAT.waits }, shelf: { x: 134, y: -146 } },
    paper(pen, k) {
      lay(pen, k, asked, INK.under, INK.under);
      lay(pen, k, { ...asked, x: 15, y: asked.y - 1, turn: 4.5 }, INK.paper, INK.paper, (brush) => {
        /** @param {string} colour @param {number} y @param {number} w @param {number} h */
        const bar = (colour, y, w, h) => {
          brush.dip(colour);
          brush.box(-asked.w / 2 + 15, y, w, h, h / 2);
        };
        bar(INK.time, -48, asked.w - 30, 6);
        bar(INK.approve, -48, 112, 6);
        bar(INK.who, -34, 54, 6);
        bar(INK.words, -20, 158, 12);
        bar(INK.words, -2, 104, 12);
        bar(INK.soft, 21, 132, 7);
        bar(INK.soft, 34, 76, 7);
      });
      for (const [colour, x] of /** @type {const} */ ([[INK.deny, -53], [INK.approve, 53]])) lay(pen, k, { x, y: 32, w: 96, h: 28, turn: 0 }, colour, colour);
      pen.save();
      Object.assign(pen, { strokeStyle: INK.words, lineWidth: 3.4, lineCap: 'round', lineJoin: 'round' });
      for (const [x, lines] of /** @type {const} */ ([[-53, CROSS], [53, [TICK]]])) {
        for (const line of lines) {
          pen.beginPath();
          for (const [dx, dy] of line) pen.lineTo(x + dx, 32 + dy);
          pen.stroke();
        }
      }
      pen.restore();
    },
  };
}
