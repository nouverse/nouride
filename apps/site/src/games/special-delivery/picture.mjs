// @ts-check
/**
 * The game in a still picture: a run as it stands, on a canvas of any size, and a moment of a ride to show it by.
 *
 * @typedef {{ run: import('./rules.mjs').Run, night: number, part: import('../shared/view.mjs').Part }} Shown  What is to be seen: a run, how far into the day it began, and the part of the road that is in the picture whole.
 */

import { stillView } from '../shared/view.mjs';
import { KINDS } from './level.mjs';
import { CAT, NIGHTFALL } from './road.mjs';
import { newRun } from './rules.mjs';
import { createScene } from './scene.mjs';

/**
 * @param {HTMLCanvasElement} canvas  Any: it takes the picture's size.
 * @param {import('../shared/view.mjs').Size} size
 * @param {import('./scene.mjs').Pictures} pictures
 * @param {Shown} shown
 */
export function drawRun(canvas, size, pictures, { run, night, part }) {
  const scene = createScene(stillView(canvas, size, part), pictures, true);
  scene.fit();
  scene.draw(run, 0, 0, 0, night);
}

/** Where along the road the picture of a run is taken: with nothing but sky behind the name and the score, and no antenna cut from its mast by an edge. */
const PLACE = 4420;
/** What it ran into stands at its scooter's side, and ends this far from the cat's middle: off its face. */
const BESIDE = 38;
/** The cloud hangs lower than it does over the road: up there is the score. */
const LOWER = 50;

/**
 * After it ended: the cat on the ground beside its scooter, and what it ran into. Nothing else that was around it: a
 * message would hang over its face, or behind the score.
 *
 * @param {import('./rules.mjs').Run} run @param {number} night @returns {Shown}
 */
export function ended(run, night) {
  const { hit } = run;
  const things = hit ? [{ kind: hit, x: PLACE - BESIDE - KINDS[hit].w, y: hit === 'noSignal' ? LOWER : 0 }] : [];
  // It is as late as it was, wherever the picture is taken.
  return { run: { ...run, distance: PLACE, cat: { y: 0, vy: 0 }, things }, night: night + run.distance - PLACE, part: { left: CAT - 149, top: -127, wide: 282, tall: 127 } };
}

/** Over a cut cable, with messages in the air and a mailbox to come: what the game is about, in one look. @param {boolean} dark @returns {Shown} */
export function moment(dark) {
  const run = newRun(1);
  run.mode = 'riding';
  run.distance = 1290;
  run.cat = { y: 82, vy: 120 };
  run.things = /** @type {Array<[import('./level.mjs').Kind, number, number]>} */ ([['cable', 58, 0], ['envelope', 138, 120], ['bubble', 196, 90], ['envelope', 236, 30], ['mailbox', 312, 0]]).map(([kind, x, y]) => ({ kind, x: run.distance + x - KINDS[kind].w / 2, y }));
  return { run, night: dark ? NIGHTFALL : 0, part: { left: -26, top: -238, wide: 480, tall: 300 } };
}
