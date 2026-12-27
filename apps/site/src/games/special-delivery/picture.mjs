// @ts-check
/** The game in a still picture: a run as it stands, on a canvas of any size, and a moment of a ride to show it by. */

import { stillView } from '../shared/view.mjs';
import { KINDS } from './level.mjs';
import { NIGHTFALL } from './road.mjs';
import { newRun } from './rules.mjs';
import { createScene } from './scene.mjs';

/** What a picture shows at least: nearer than the stage does, with a little road behind the cat. */
const NEAR = { wide: 430, tall: 300, left: -26 };

/**
 * @param {HTMLCanvasElement} canvas  Any: it takes the picture's size.
 * @param {import('../shared/view.mjs').Size} size
 * @param {import('./scene.mjs').Pictures} pictures
 * @param {import('./rules.mjs').Run} run
 * @param {number} night  How far into the day the ride began.
 */
export function drawRun(canvas, size, pictures, run, night) {
  const on = stillView(canvas, size, NEAR);
  const scene = createScene(on, pictures, true);
  scene.fit();
  scene.draw(run, 0, 0, 0, night);
}

/** Over a cut cable, with messages in the air and a mailbox to come: what the game is about, in one look. @param {boolean} dark @returns {[import('./rules.mjs').Run, number]}  The run, and how far into the day it began. */
export function moment(dark) {
  const run = newRun(1);
  run.mode = 'riding';
  run.distance = 1290;
  run.cat = { y: 82, vy: 120 };
  run.things = /** @type {Array<[import('./level.mjs').Kind, number, number]>} */ ([['cable', 58, 0], ['envelope', 138, 120], ['bubble', 196, 90], ['envelope', 236, 30], ['mailbox', 312, 0]]).map(([kind, x, y]) => ({ kind, x: run.distance + x - KINDS[kind].w / 2, y }));
  return [run, dark ? NIGHTFALL : 0];
}
