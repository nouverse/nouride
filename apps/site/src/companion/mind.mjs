// @ts-check
/**
 * What the cat wants once it was clicked and is out with the pointer, apart from any page: when it follows, where it
 * stops, when it sleeps. `drive.mjs` measures the page, asks here, and moves the picture.
 *
 * What it can be doing: `following` the pointer; `parking`, on its way to a free spot; `parked` there, where it holds
 * still for a hand that comes to click it; `asleep` there; `waking`, startled; `gone`, out of the window, no free spot
 * beside the pointer; `returning` to where it was clicked, because the reader said so. Nothing else sends it back.
 *
 * @typedef {import('./spot.mjs').Box} Box
 * @typedef {import('./spot.mjs').Point} Point
 * @typedef {{ x: number, y: number, vx: number, vy: number }} Body  Its middle, and how fast that moves, in pixels a second.
 * @typedef {'following' | 'parking' | 'parked' | 'asleep' | 'waking' | 'gone' | 'returning'} Doing
 * @typedef {{ doing: Doing, since: number, spot: Box | null }} Mind
 *
 * @typedef {object} World
 * @property {number} now
 * @property {Point} pointer         Where the pointer is on the page.
 * @property {number} moved          When it last moved at more than a reader's pace, or clicked, or the page scrolled under it.
 * @property {boolean} settled       The page is not scrolling.
 * @property {Box} cat               The cat's box, wherever it is.
 * @property {boolean} seen          It is in the window.
 * @property {boolean} crowded       Something is written or drawn where it stands.
 * @property {boolean} arrived       It has stopped where it was going.
 * @property {() => Box | null} spot A free spot beside the pointer, looked for when asked.
 */

import { GAP, distanceTo, middleOf } from './spot.mjs';

/** It sets off once the pointer is this far from it, in pixels. Nearer, it is beside it already. */
export const LEASH = 210;
/** The pointer has stopped, in milliseconds since it moved. */
export const STILL = 320;
/** Parked this long, it falls asleep. */
export const SLEEP_AFTER = 16_000;
/** How long it is startled for when woken. */
export const WAKE_FOR = 620;

/** Clicked: after the pointer it goes. @param {number} now @returns {Mind} */
export const called = (now) => ({ doing: 'following', since: now, spot: null });

/** Sent back by the reader. @param {number} now @returns {Mind} */
export const sentBack = (now) => ({ doing: 'returning', since: now, spot: null });

/** Too many clicks at once: a start, where it stands to have one. @param {Mind} mind @param {number} now @returns {Mind} */
export const startled = (mind, now) => (mind.doing === 'parked' || mind.doing === 'asleep' ? { ...mind, doing: 'waking', since: now } : mind);

/** Whether it is on its way somewhere, and needs a frame drawn. @param {Mind} mind */
export const isRiding = ({ doing }) => doing === 'following' || doing === 'parking' || doing === 'gone' || doing === 'returning';

/**
 * What it does next, from what it does now and how the page stands. The same mind comes back where nothing changes.
 *
 * @param {Mind} mind @param {World} world @returns {Mind}
 */
export function think(mind, world) {
  const { now, pointer, cat } = world;
  /** @param {Doing} doing @param {Box | null} [spot] @returns {Mind} */
  const next = (doing, spot = null) => ({ doing, since: now, spot });
  const still = now - world.moved >= STILL;
  /** To a free spot, or out of the window where there is none. */
  const park = () => {
    const spot = world.spot();
    return spot ? next('parking', spot) : next('gone');
  };

  switch (mind.doing) {
    case 'following':
      return still ? park() : mind;

    case 'parking':
      if (mind.spot && !still && distanceTo(pointer, mind.spot) > LEASH) return next('following');
      if (mind.spot && still && distanceTo(pointer, mind.spot) < GAP) return park();
      return world.arrived ? next('parked', mind.spot) : mind;

    case 'parked':
      // Scrolled away from: beside the pointer again once the page stands.
      if (!world.seen) return world.settled ? park() : mind;
      if (!still && distanceTo(pointer, cat) > LEASH) return next('following');
      if (world.crowded) return park();
      return now - Math.max(mind.since, world.moved) >= SLEEP_AFTER ? next('asleep', mind.spot) : mind;

    case 'asleep':
      if (!world.seen) return world.settled ? park() : mind;
      return !still || world.crowded ? next('waking', mind.spot) : mind;

    case 'waking':
      return now - mind.since >= WAKE_FOR ? next('parked', mind.spot) : mind;

    case 'gone':
      return !still && world.moved > mind.since ? next('following') : mind;

    case 'returning':
      return mind;
  }
}

/** Where its middle goes while it follows: beside the pointer, on the side it is on, unless the window ends there. @param {Point} pointer @param {Box} cat @param {Box} view @returns {Point} */
export function beside(pointer, cat, view) {
  const out = GAP + cat.w / 2;
  let side = middleOf(cat).x <= pointer.x ? -1 : 1;
  if (pointer.x + side * (out + cat.w / 2) < view.x || pointer.x + side * (out + cat.w / 2) > view.x + view.w) side = -side;
  const lowest = view.y + view.h - cat.h / 2;
  return { x: pointer.x + side * out, y: Math.min(lowest, Math.max(view.y + cat.h / 2, pointer.y)) };
}

/** The fastest it rides, and how hard it pulls away and brakes. */
const TOP = 1500;
const PULL = 30;
const BRAKE = 9.5;

/**
 * One step on its way: pulled toward where it is going, held back by its own speed, so it leans into a start and rolls
 * to a stop. Steps longer than a slow frame are cut up, or a tab that slept would throw it across the page.
 *
 * @param {Body} body @param {Point} to @param {number} seconds @returns {Body}
 */
export function ride(body, to, seconds) {
  let { x, y, vx, vy } = body;
  for (let left = Math.min(seconds, 0.1); left > 0; left -= 1 / 120) {
    const dt = Math.min(left, 1 / 120);
    vx += ((to.x - x) * PULL - vx * BRAKE) * dt;
    vy += ((to.y - y) * PULL - vy * BRAKE) * dt;
    const speed = Math.hypot(vx, vy);
    if (speed > TOP) {
      vx *= TOP / speed;
      vy *= TOP / speed;
    }
    x += vx * dt;
    y += vy * dt;
  }
  return { x, y, vx, vy };
}

/** @param {Body} body @param {Point} to */
export const hasArrived = (body, to) => Math.hypot(to.x - body.x, to.y - body.y) < 2.5 && Math.hypot(body.vx, body.vy) < 18;

/** How far its nose is up or down, in degrees: with the road it is on, and back when it brakes. @param {Body} body @param {number} pull  How its speed along x changes, in pixels a second a second. */
export function leanOf(body, pull) {
  const climb = (Math.atan2(body.vy, Math.abs(body.vx) + 160) * 180) / Math.PI;
  const ahead = Math.sign(body.vx) || 1;
  return Math.max(-24, Math.min(24, climb * 0.55 - Math.max(-7, Math.min(7, (pull * ahead) / 420))));
}
