// @ts-check
/**
 * The game's first picture as SVG, written while the site is built and shown until somebody plays
 * (`components/play/Game.astro`). The town's own painter draws it (`town.mjs`), at the place and the size the canvas has
 * it, so the game starts in the picture that was there.
 *
 * Its colours are names (`--play-hills`) that `posterStyle` gives both values: the page is light or dark by an attribute
 * the reader can change, and the picture goes with it.
 *
 * @typedef {import('./town.mjs').Colour} Colour
 * @typedef {import('./town.mjs').Strip} Strip
 */

import { DAY, DEEP, HILLS, LIGHT, MARKS, NIGHT, POLES, SKY, TALL, TOWN, WIDE, svgBrush } from './town.mjs';

/** As much of a strip as the widest stage shows, in the road's units. */
const LONGEST = 960;

const colours = /** @type {Colour[]} */ (Object.keys(DAY));
const NAMED = /** @type {import('./town.mjs').Paint} */ (Object.fromEntries(colours.map((name) => [name, `var(--play-${name})`])));

/** @param {Strip} strip @param {boolean} [night] */
function painted({ length, paint }, night = false) {
  const { brush, lines } = svgBrush();
  paint(brush, NAMED, night);
  // What starts beyond the widest stage is seen by nobody. A strip that is shorter than it comes again.
  const whole = lines.filter((line) => Number(/ (?:cx|x)="(-?[\d.]+)"|d="M(-?[\d.]+)/.exec(line)?.slice(1).find(Boolean) ?? 0) < LONGEST).join('');
  return length < LONGEST ? `${whole}<g transform="translate(${length})">${whole}</g>` : whole;
}

/** The stars alone: they are the hills' strip by night, and nothing else of it is another by night but its colours. */
const stars = () => painted(HILLS, true).slice(0, -painted(HILLS).length);

/** The road's surface and its dashes. */
function road() {
  const { brush, lines } = svgBrush();
  brush.dip(NAMED.ground);
  brush.box(0, 0, LONGEST, DEEP + 2);
  brush.dip(NAMED.edge);
  brush.box(0, 0, LONGEST, 3);
  brush.dip(NAMED.mark);
  for (let x = MARKS.first; x < LONGEST; x += MARKS.apart) brush.box(x, 28, 56, 6, 3);
  return lines.join('');
}

/** A layer that stands as the canvas does: a whole road's width in view, more where there is room, from this side. @param {'xMin' | 'xMax'} side @param {string} inside */
const layer = (side, inside) => `<svg viewBox="0 ${DEEP - TALL} ${WIDE} ${TALL}" preserveAspectRatio="${side}YMax meet" aria-hidden="true">${inside}</svg>`;

export const poster = [
  layer(
    'xMax',
    `<linearGradient id="play-sky" gradientUnits="userSpaceOnUse" x1="0" y1="${-SKY}" x2="0" y2="0"><stop stop-color="var(--play-high)"/><stop offset="1" stop-color="var(--play-low)"/></linearGradient>` +
      `<rect x="-2000" y="-2000" width="4000" height="2001" fill="url(#play-sky)"/><circle cx="${WIDE - LIGHT.x}" cy="${LIGHT.y}" r="${LIGHT.r}" fill="var(--play-light)"/>`,
  ),
  layer('xMin', `<g class="play-stars">${stars()}</g>${painted(HILLS)}${painted(TOWN)}${painted(POLES)}${road()}`),
].join('');

/** @param {Record<Colour, string>} paint */
const values = (paint) => colours.map((name) => `--play-${name}:${paint[name]}`).join(';');

export const posterStyle = `.game{${values(DAY)}}:root[data-theme='dark'] .game{${values(NIGHT)}}`;
