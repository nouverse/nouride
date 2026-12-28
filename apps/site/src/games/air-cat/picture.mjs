// @ts-check
/**
 * The game in a still picture: a run as it stands, on a canvas of any size, and a moment of a flight to show it by.
 *
 * @typedef {{ run: import('./rules.mjs').Run, dark: number, part: import('../shared/view.mjs').Part, far?: number }} Shown  What is to be seen: a run, how dark it is, the part of the sky that is in the picture whole, and how much smaller the mainframe is for being further off.
 */

import { stillView } from '../shared/view.mjs';
import { dart } from './foes.mjs';
import { GROUND } from './level.mjs';
import { WHEELS, newRun } from './rules.mjs';
import { createScene } from './scene.mjs';
import { launch } from './weapons.mjs';

/**
 * @param {HTMLCanvasElement} canvas  Any: it takes the picture's size.
 * @param {import('../shared/view.mjs').Size} size
 * @param {import('./scene.mjs').Pictures} pictures
 * @param {Shown} shown
 */
export function drawRun(canvas, size, pictures, { run, dark, part, far }) {
  const scene = createScene(stillView(canvas, size, part), pictures, true, far);
  scene.fit();
  scene.draw(run, 0, 0, 0, dark);
}

/** Where over the town the picture of a run is taken: with houses all along it, nothing but sky behind the name and the score, and no antenna cut from its mast by an edge. */
const PLACE = 135760;
/** And where a moment of a flight is: with a sun no cloud lies on, and houses that show more than a line of their roof at the picture's foot, or an antenna alone. */
const OVER = 86870;

/** After it ended: back on the ground under its parachute, or in front of the mainframe it put right. @param {import('./rules.mjs').Run} run @param {number} dark @returns {Shown} */
export function ended(run, dark) {
  const { boss } = run;
  const alone = { ...run, distance: PLACE, foes: [], darts: [], shots: [], crates: [], blast: null };
  if (run.mode !== 'won' || !boss) return { run: { ...alone, boss: null, cat: { ...run.cat, y: GROUND - WHEELS } }, dark, part: { left: run.cat.x - 80, top: GROUND - 140, wide: 160, tall: 140 } };
  const cat = { ...run.cat, x: 150, y: GROUND - 58 };
  return { run: { ...alone, boss: { ...boss, x: cat.x + 92, y: GROUND - 88 }, cat }, dark, far: 0.72, part: { left: cat.x - 56, top: GROUND - 166, wide: 224, tall: 166 } };
}

/** Letters on their way to bugs, a window and a server that threw something: what the game is about, in one look. @param {boolean} dark @returns {Shown} */
export function moment(dark) {
  const run = newRun();
  run.mode = 'flying';
  run.distance = OVER;
  run.weapon = 'letter';
  run.cat = { x: 150, y: 205, vx: 60, vy: -120 };
  const at = { x: 186, y: 200 };
  run.shots = [...launch('letter', { x: at.x + 40, y: at.y - 6 }, 0), ...launch('letter', { x: at.x + 118, y: at.y - 6 }, 0)].map((shot, i) => ({ ...shot, y: shot.y + ((i % 3) - 1) * (i < 3 ? 14 : 34) }));
  /** @type {Array<[import('./level.mjs').Kind, number, number, number]>} */
  const foes = [['bug', 2.3, 98, 1], ['bug', 1.86, 122, 2], ['popup', 2.32, 290, 3], ['server', 4, 200, 4]];
  run.foes = foes.map(([kind, age, y, id]) => ({ kind, at: 0, y, middle: y, hold: 452, age, x: 0, hp: 1, thrown: 0, hurt: 9, id }));
  run.darts = [dart('plug', 236, 106, 0, 0)];
  return { run, dark: dark ? 1 : 0, part: { left: 25, top: 56, wide: 544, tall: 340 } };
}
