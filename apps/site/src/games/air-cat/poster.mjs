// @ts-check
/** The game's first picture, written while the site is built: the sky over the town before anybody takes off (`shared/poster.mjs`). */

import { NAMED, layer, painted, sky, stars } from '../shared/poster.mjs';
import { HILLS, TOWN, svgBrush } from '../shared/town.mjs';
import { GROUND } from './level.mjs';
import { START, WHEELS } from './rules.mjs';
import { CLOUDS, DASHES, FAR, LIGHT, LONGEST, TALL, TOP, WIDE } from './sky.mjs';

const view = { left: 0, top: 0, wide: WIDE, tall: TALL };
/** As far as the widest stage shows it, in the town's units. */
const END = Math.ceil(LONGEST / FAR);

/** The ground, on a stage that shows some of it. */
function ground() {
  const { brush, lines } = svgBrush(END);
  brush.dip(NAMED.ground);
  brush.box(0, 0, END, 400);
  brush.dip(NAMED.edge);
  brush.box(0, 0, END, 4);
  brush.dip(NAMED.mark);
  for (let x = DASHES.first; x < END; x += DASHES.apart) brush.box(x, 34, 56, 6, 3);
  return lines.join('');
}
/** The town lies under the field, and is smaller. @param {string} inside */
const below = (inside) => `<g transform="translate(0 ${GROUND}) scale(${FAR})">${inside}</g>`;

export const poster = [
  layer(view, 'xMidYMin', below(sky({ ...LIGHT, x: WIDE / FAR - LIGHT.x })), TOP),
  layer(view, 'xMinYMin', below(`${stars(END)}${[HILLS, TOWN, CLOUDS].map((strip) => painted(strip, END)).join('')}${ground()}`), TOP),
].join('');

/** The cat that waits: how wide its picture is, and in it the middle between its wheels. */
const CAT = { w: 69.2, x: 40.9, y: 71.2 };

export const waits = {
  at: `left: calc(50cqw + ${(START.x - WIDE / 2 - CAT.x).toFixed(1)} * var(--u)); top: calc(${TOP} + ${(START.y + WHEELS - CAT.y).toFixed(1)} * var(--u)); width: calc(${CAT.w} * var(--u))`,
  // Its ears are there.
  over: `calc(100cqh - ${TOP} - ${START.y - 48} * var(--u))`,
  under: true,
};
