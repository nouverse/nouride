// @ts-check
/**
 * What the companion wants, apart from any page: when it sets off after the pointer, where it stops, when it goes home,
 * when it sleeps. `drive.mjs` measures the page, asks here, and moves the picture.
 *
 * There is one cat. A chapter with a large picture of it has its *place*: at home there, the cat is that picture and no
 * other is drawn. Out, it is the small one on its scooter, and every place is empty until it is back. So it is never
 * seen twice, and a page nobody moves a pointer over is the page as it was drawn.
 *
 * What it can be doing: `home`, it is a chapter's picture; `dozing`, asleep there; `following` the pointer; `parking`,
 * on its way to a free spot; `parked` there; `homing`, on its way to a place; `asleep` where it parked; `waking`,
 * startled; `gone`, out of the window, no free spot beside the pointer.
 *
 * @typedef {import('./spot.mjs').Box} Box
 * @typedef {import('./spot.mjs').Point} Point
 * @typedef {{ x: number, y: number, vx: number, vy: number }} Body  Its middle, and how fast that moves, in pixels a second.
 * @typedef {'home' | 'dozing' | 'following' | 'parking' | 'parked' | 'homing' | 'asleep' | 'waking' | 'gone'} Doing
 * @typedef {{ doing: Doing, since: number, spot: Box | null }} Mind
 *
 * @typedef {object} World
 * @property {number} now
 * @property {Point | null} pointer  Where the pointer is on the page, or null before it was seen.
 * @property {number} moved          When it last moved at more than a reader's pace, or the page scrolled under it.
 * @property {number} strayed        How far the hand has taken it since it last lay still, in pixels.
 * @property {boolean} settled       The page is not scrolling.
 * @property {Box | null} place      The chapter's picture in view, where there is one.
 * @property {boolean} kept          The cat has a part in that chapter while the pointer is in it, and stays.
 * @property {boolean} dozes         It is a picture the cat falls asleep in: it has nothing else to do there.
 * @property {Box} cat               The small cat's box, wherever it is.
 * @property {boolean} seen          The small cat is in the window.
 * @property {boolean} crowded       Something was drawn where it stands since it stopped there.
 * @property {boolean} arrived       It has stopped where it was going.
 * @property {() => Box | null} spot A free spot beside the pointer, looked for when asked.
 */

import { GAP, distanceTo, middleOf } from './spot.mjs';

/** It sets off once the pointer is this far from it, in pixels. Nearer, it is beside it already. */
export const LEASH = 210;
/** From its place it sets off only after the hand went this far: a hand that rests is not still to the pixel. */
export const STIR = 150;
/** The pointer has stopped, in milliseconds since it moved. */
export const STILL = 320;
/** Parked this long with its chapter's place in view, it goes home. */
export const HOME_AFTER = 2400;
/** Parked this long, it falls asleep. */
export const SLEEP_AFTER = 16_000;
/** And in a chapter's picture, after this long. */
export const DOZE_AFTER = 20_000;
/** How long it is startled for when woken. */
export const WAKE_FOR = 620;

/** @returns {Mind} */
export const atHome = () => ({ doing: 'home', since: 0, spot: null });

/** Whether the companion is drawn: whenever it is not a chapter's own picture. @param {Mind} mind */
export const isOut = (mind) => mind.doing !== 'home';

/** Whether it is on its way somewhere, and needs a frame drawn. @param {Mind} mind */
export const isRiding = (mind) => mind.doing === 'following' || mind.doing === 'parking' || mind.doing === 'homing' || mind.doing === 'gone';

/**
 * What it does next, from what it does now and how the page stands. The same mind comes back where nothing changes.
 *
 * @param {Mind} mind @param {World} world @returns {Mind}
 */
export function think(mind, world) {
  const { now, pointer, place, cat } = world;
  /** @param {Doing} doing @param {Box | null} [spot] @returns {Mind} */
  const next = (doing, spot = null) => ({ doing, since: now, spot });
  const still = now - world.moved >= STILL;
  const far = pointer ? distanceTo(pointer, cat) > LEASH : false;
  /** To a free spot, or out of the window where there is none. */
  const park = () => {
    const spot = world.spot();
    return spot ? next('parking', spot) : next('gone');
  };
  /** Its place was scrolled away, or it was: beside the pointer again once the page stands, or home where that is in view. */
  const catchUp = () => (place ? next('home') : world.settled && pointer ? park() : mind);

  switch (mind.doing) {
    case 'home':
      if (!place) return world.settled && pointer ? park() : mind;
      if (world.kept) return mind;
      if (pointer && world.strayed >= STIR && !still && distanceTo(pointer, place) > LEASH) return next('following');
      return world.dozes && now - world.moved >= DOZE_AFTER ? next('dozing') : mind;

    case 'dozing':
      return !place || now - world.moved < STILL ? next('home') : mind;

    case 'following':
      return still ? park() : mind;

    case 'parking':
      if (pointer && mind.spot && !still && distanceTo(pointer, mind.spot) > LEASH) return next('following');
      if (pointer && mind.spot && still && distanceTo(pointer, mind.spot) < GAP) return park();
      return world.arrived ? next('parked', mind.spot) : mind;

    case 'parked':
      if (!world.seen) return catchUp();
      if (pointer && !still && far) return next('following');
      // The pointer comes to where it stands, or words do: it makes room.
      if (world.crowded || (pointer && distanceTo(pointer, cat) < GAP * 0.6)) return park();
      if (place && now - mind.since >= HOME_AFTER) return next('homing');
      return now - Math.max(mind.since, world.moved) >= SLEEP_AFTER ? next('asleep', mind.spot) : mind;

    case 'asleep':
      if (!world.seen) return catchUp();
      return now - world.moved < STILL || world.crowded ? next('waking', mind.spot) : mind;

    case 'waking':
      return now - mind.since >= WAKE_FOR ? next('parked', mind.spot) : mind;

    case 'homing':
      if (!place) return pointer && world.settled ? park() : mind;
      if (pointer && !still && world.strayed >= STIR && distanceTo(pointer, place) > LEASH) return next('following');
      return world.arrived ? next('home') : mind;

    case 'gone':
      if (place && still) return next('homing');
      return pointer && !still && world.moved > mind.since ? next('following') : mind;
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
