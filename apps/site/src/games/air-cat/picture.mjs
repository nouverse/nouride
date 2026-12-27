// @ts-check
/**
 * The game in a still picture: a run as it stands, on a canvas of any size, and a moment of a flight to show it by.
 *
 * @typedef {{ run: import('./rules.mjs').Run, dark: number, part: import('../shared/view.mjs').Part }} Shown  What is to be seen: a run, how dark it is, and the part of the sky that is in the picture whole.
 */

import { stillView } from '../shared/view.mjs';
import { dart } from './foes.mjs';
import { newRun } from './rules.mjs';
import { createScene } from './scene.mjs';
import { launch } from './weapons.mjs';

/**
 * @param {HTMLCanvasElement} canvas  Any: it takes the picture's size.
 * @param {import('../shared/view.mjs').Size} size
 * @param {import('./scene.mjs').Pictures} pictures
 * @param {Shown} shown
 */
export function drawRun(canvas, size, pictures, { run, dark, part }) {
  const scene = createScene(stillView(canvas, size, part), pictures, true);
  scene.fit();
  scene.draw(run, 0, 0, 0, dark);
}

/** Letters on their way to bugs, a window and a server that threw something: what the game is about, in one look. @param {boolean} dark @returns {Shown} */
export function moment(dark) {
  const run = newRun();
  run.mode = 'flying';
  run.distance = 640;
  run.weapon = 'letter';
  run.cat = { x: 150, y: 205, vx: 60, vy: -120 };
  const at = { x: 186, y: 200 };
  run.shots = [...launch('letter', { x: at.x + 40, y: at.y - 6 }, 0), ...launch('letter', { x: at.x + 118, y: at.y - 6 }, 0)].map((shot, i) => ({ ...shot, y: shot.y + ((i % 3) - 1) * (i < 3 ? 14 : 34) }));
  /** @type {Array<[import('./level.mjs').Kind, number, number, number]>} */
  const foes = [['bug', 2.3, 98, 1], ['bug', 1.86, 122, 2], ['popup', 2.32, 290, 3], ['server', 4, 200, 4]];
  run.foes = foes.map(([kind, age, y, id]) => ({ kind, at: 0, y, middle: y, hold: 452, age, x: 0, hp: 1, thrown: 0, hurt: 9, id }));
  run.darts = [dart('plug', 236, 106, 0, 0)];
  return { run, dark: dark ? 1 : 0, part: { left: 64, top: 56, wide: 448, tall: 280 } };
}
