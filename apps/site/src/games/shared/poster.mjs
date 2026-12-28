// @ts-check
/**
 * What a game's first picture is made of, as SVG, written while the site is built and shown until somebody plays. The
 * town's own painter draws it (`town.mjs`), at the place and the size the canvas has it, so a game starts in the picture
 * that was there. Which parts of the town, and what stands before them, is each game's (`poster.mjs` in its folder).
 *
 * Its colours are names (`--play-hills`) that `posterStyle` gives both values: the page is light or dark by an attribute
 * the reader can change, and the picture goes with it.
 *
 * @typedef {import('./town.mjs').Colour} Colour
 * @typedef {import('./town.mjs').Paint} Paint
 * @typedef {import('./town.mjs').Strip} Strip
 * @typedef {{ left: number, top: number, wide: number, tall: number }} View  What the smallest stage shows, in the game's units.
 */

import { DAY, HILLS, NIGHT, SKY, svgBrush } from './town.mjs';

const colours = /** @type {Colour[]} */ (Object.keys(DAY));
/** Every colour by its name. */
export const NAMED = /** @type {Paint} */ (Object.fromEntries(colours.map((name) => [name, `var(--play-${name})`])));

/** @param {Strip} strip @param {number} longest @param {boolean} night */
const linesOf = ({ paint }, longest, night) => {
  const { brush, lines } = svgBrush(longest);
  paint(brush, NAMED, night);
  return lines;
};
/** A strip that is shorter than the widest stage comes again. @param {readonly string[]} lines @param {Strip} strip @param {number} longest */
const again = (lines, { length }, longest) => `${lines.join('')}${length < longest ? `<g transform="translate(${length})">${lines.join('')}</g>` : ''}`;

/** A strip as far as the widest stage shows it. @param {Strip} strip @param {number} longest */
export const painted = (strip, longest) => again(linesOf(strip, longest, false), strip, longest);

/** The stars alone: they come first in the hills' strip by night, and nothing else of it is another by night but its colours. @param {number} longest */
export const stars = (longest) => `<g class="play-stars">${again(linesOf(HILLS, longest, true).slice(0, -linesOf(HILLS, longest, false).length), HILLS, longest)}</g>`;

/** A layer that stands as the canvas does: the view whole, more where there is room, held to one side and one end. @param {View} view @param {'xMinYMin' | 'xMinYMax' | 'xMidYMin' | 'xMidYMax' | 'xMaxYMin' | 'xMaxYMax'} held @param {string} inside @param {string} [lower]  By how much, in CSS, where the game's world does not begin at the stage's edge. */
export const layer = ({ left, top, wide, tall }, held, inside, lower) =>
  `<svg viewBox="${left} ${top} ${wide} ${tall}" preserveAspectRatio="${held} meet"${lower ? ` style="top:${lower};overflow:visible"` : ''} aria-hidden="true">${inside}</svg>`;

/** The sky, and the sun or the moon in it. @param {{ x: number, y: number, r: number }} light */
export const sky = (light) =>
  `<linearGradient id="play-sky" gradientUnits="userSpaceOnUse" x1="0" y1="${-SKY}" x2="0" y2="0"><stop stop-color="var(--play-high)"/><stop offset="1" stop-color="var(--play-low)"/></linearGradient>` +
  `<rect x="-2000" y="-2000" width="4000" height="2001" fill="url(#play-sky)"/><circle cx="${light.x}" cy="${light.y}" r="${light.r}" fill="var(--play-light)"/>`;

/** @param {Paint} paint */
const values = (paint) => colours.map((name) => `--play-${name}:${paint[name]}`).join(';');

export const posterStyle = `.game{${values(DAY)}}:root[data-theme='dark'] .game{${values(NIGHT)}}`;
