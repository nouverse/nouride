// @ts-check
/**
 * The companion with a mouse: it rides after the pointer over the page.
 *
 * The page is measured (`ground.mjs`), what the cat wants is asked (`mind.mjs`), and its picture is moved here. It lives
 * in the page's own coordinates, so a parked cat scrolls with what it is parked by. Frames are drawn only while it
 * rides: parked, a slow look at the clock is all, and at home nothing runs until the pointer or the page moves.
 *
 * @typedef {import('./spot.mjs').Box} Box
 * @typedef {import('./spot.mjs').Point} Point
 */

import { createGround } from './ground.mjs';
import { FILLS, MIDDLE, createDust, createLook, hopOf } from './look.mjs';
import { DOZE_AFTER, atHome, beside, hasArrived, isOut, isRiding, leanOf, ride, think } from './mind.mjs';
import { roleOf } from './roles.mjs';
import { freeSpot, middleOf, overlaps } from './spot.mjs';

/** A chapter's picture is a place to be while this much of it is in the window. */
const IN_VIEW = 0.6;
/** From a chapter's large picture to its own small size, in milliseconds. */
const SHRINK = 460;
/** The hero's cat greets this long before it goes after anybody. */
const GREETING = 1500;
/** Slower than this, in pixels a second, a hand is following a line of text: the cat keeps out of it. */
const READING = 260;
/** The page has stopped scrolling, in milliseconds since it moved. */
const SETTLED = 220;
/** How often a parked cat looks up. */
const LOOK_UP = 130;
/** The picture it sleeps in where a chapter's large one was, and how long before it is needed it is fetched. */
const DOZING = 'asleep-large';
const FETCH_AHEAD = 4000;

/** @param {HTMLElement} root  The element of `landing/Companion.astro`. */
export function drive(root) {
  const page = /** @type {HTMLElement} */ (root.parentElement);
  const mate = /** @type {HTMLElement} */ (root.querySelector('.mate'));
  const tilt = /** @type {HTMLElement} */ (root.querySelector('.mate-lean'));
  const ground = createGround(page, root);
  const look = createLook(root);
  const dust = createDust(root);

  let on = false;
  let mind = atHome();
  let size = { w: 0, h: 0 };
  let body = { x: 0, y: 0, vx: 0, vy: 0 };
  let facing = 1;
  /** Drawn as large as `from` when it sets off, and its own size after `SHRINK`; `way` is how far home was when it turned for it. */
  let grown = { from: 1, since: -SHRINK, way: 0 };
  const hand = { x: 0, y: 0, known: false, at: 0, from: { x: 0, y: 0 }, strayed: 0, mark: { x: 0, y: 0, at: 0 } };
  const at = { frame: 0, slow: 0, settling: 0, last: 0, scrolled: -SETTLED, greeted: 0, dusted: 0, ridden: 0 };
  /** The page may have changed under the cat: looked at once, when it next stands. */
  let changed = false;

  const catBox = () => ({ x: body.x - size.w / 2, y: body.y - size.h * MIDDLE, w: size.w, h: size.h });

  /** The hero's cat is arriving, waving, or was sent off by a click; or the chapter's cat is at work beside the pointer. @param {import('./ground.mjs').Place | null} place @param {Point | null} pointer @param {DOMRect} from @param {number} now */
  const isKept = (place, pointer, from, now) => {
    if (!place) return false;
    if (place.el.matches('[data-hero-ride]')) return !place.el.classList.contains('is-here') || now - at.greeted < GREETING;
    const role = place.el.closest('[data-role]')?.getAttribute('data-role');
    return place.el.dataset.place === 'works' && !!pointer && ground.chapterAt(pointer.y, from) === role;
  };

  /** Where it is going, by what it does. @param {Point | null} pointer @param {Box} view @param {Box | null} home @returns {Point} */
  const goal = (pointer, view, home) => {
    if (mind.doing === 'following' && pointer) return beside(pointer, catBox(), view);
    if (mind.doing === 'homing' && home) return middleOf(home);
    if (mind.doing === 'gone') return { x: body.x < view.x + view.w / 2 ? view.x - size.w : view.x + view.w + size.w, y: body.y };
    return mind.spot ? { x: mind.spot.x + size.w / 2, y: mind.spot.y + size.h * MIDDLE } : body;
  };

  /** From outside the window, on the side nearest to where it goes. @param {Point} to @param {Box} view */
  const comeIn = (to, view) => {
    const left = to.x < view.x + view.w / 2;
    body = { x: left ? view.x - size.w : view.x + view.w + size.w, y: to.y, vx: left ? 700 : -700, vy: 0 };
  };

  /** @param {number} now */
  const tick = (now) => {
    at.frame = 0;
    clearTimeout(at.slow);
    if (!on) return;
    const from = ground.corner();
    const view = ground.view(from);
    const place = ground.placeIn(from, view, IN_VIEW);
    const home = place?.box ?? null;
    const pointer = hand.known ? { x: hand.x - from.left, y: hand.y - from.top } : null;
    const cat = catBox();
    const seen = overlaps(cat, view);

    const dozes = place?.el.dataset.place === 'dozes';
    const moved = Math.max(hand.at, at.scrolled);

    const before = mind;
    const looks = changed && !isRiding(mind);
    if (looks) changed = false;
    mind = think(mind, {
      now,
      pointer,
      moved,
      strayed: hand.strayed,
      settled: now - at.scrolled > SETTLED,
      place: home,
      kept: isKept(place, pointer, from, now),
      dozes: dozes && look.has(DOZING),
      cat,
      seen,
      crowded: looks && ground.takenIn(from).some((box) => overlaps(cat, box)),
      arrived: hasArrived(body, goal(pointer, view, home)),
      spot: () => pointer && freeSpot({ pointer, size, taken: ground.takenIn(from), view, from: middleOf(cat) }),
    });
    const to = goal(pointer, view, home);
    const role = roleOf(ground.chapterAt(to.y, from));
    if (mind !== before) turn(before, now, { to, view, place, seen, role, pointer });

    if (isRiding(mind)) {
      // Left behind by a long scroll it comes in from the side, and does not race across all that was scrolled past.
      if (!seen && mind.doing !== 'gone' && Math.abs(to.y - body.y) > view.h * 0.7) comeIn(to, view);
      step(to, at.last ? (now - at.last) / 1000 : 1 / 60, now);
      look.show(role.ride, facing);
    }
    at.last = isRiding(mind) ? now : 0;
    draw(now, home);
    if (isRiding(mind) || now - grown.since < SHRINK) at.frame = requestAnimationFrame(tick);
    else if (isOut(mind)) at.slow = window.setTimeout(lookUp, LOOK_UP);
    else if (dozes) {
      // At home nothing runs but this: it falls asleep there, in a picture fetched a little before.
      const left = DOZE_AFTER - (now - moved);
      if (left <= FETCH_AHEAD) look.fetch([DOZING]);
      at.slow = window.setTimeout(lookUp, left > FETCH_AHEAD ? left - FETCH_AHEAD : Math.max(LOOK_UP, left));
    }
  };
  /** One frame, however often it is asked for. */
  const lookUp = () => {
    if (on && !at.frame) at.frame = requestAnimationFrame(tick);
  };

  /** One step of the way: where it is, which way it looks, its lean, its wheels, its dust. @param {Point} to @param {number} seconds @param {number} now */
  const step = (to, seconds, now) => {
    const was = body;
    body = ride(body, to, seconds);
    if (Math.abs(body.vx) > 70) facing = Math.sign(body.vx);
    const speed = Math.hypot(body.vx, body.vy);
    at.ridden += speed * Math.min(seconds, 0.1);
    look.roll(at.ridden);
    tilt.style.transform = `rotate(${(leanOf(body, (body.vx - was.vx) / Math.max(seconds, 1 / 240)) * facing).toFixed(1)}deg)`;
    if (speed > 420 && now - at.dusted > 70) {
      at.dusted = now;
      dust(body.x - facing * size.w * 0.32, body.y + size.h * 0.4, facing);
    }
  };

  /** The picture where the cat is, at the size it is just now. @param {number} now @param {Box | null} home */
  const draw = (now, home) => {
    let scale = 1;
    const shrunk = (now - grown.since) / SHRINK;
    if (mind.doing === 'dozing' && home) {
      body = { ...middleOf(home), vx: 0, vy: 0 };
      scale = home.h / (size.h * FILLS);
    } else if (shrunk < 1) scale = 1 + (grown.from - 1) * (1 - Math.max(0, shrunk)) ** 3;
    else if (mind.doing === 'homing' && home) {
      // It grows over the last of the way, and is as large as the chapter's picture when it gets there.
      const to = middleOf(home);
      const left = Math.min(1, Math.hypot(to.x - body.x, to.y - body.y) / Math.max(1, Math.min(grown.way, 420)));
      scale = 1 + (home.h / (size.h * FILLS) - 1) * (1 - left) ** 2;
    }
    mate.style.transform = `translate3d(${(body.x - size.w / 2).toFixed(1)}px, ${(body.y - size.h * MIDDLE).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
  };

  /**
   * From one thing to the next, and what that looks like.
   *
   * @param {typeof mind} before @param {number} now
   * @param {{ to: Point, view: Box, place: import('./ground.mjs').Place | null, seen: boolean, role: import('./roles.mjs').Role, pointer: Point | null }} there
   */
  const turn = (before, now, { to, view, place, seen, role, pointer }) => {
    if (!isOut(before)) {
      at.last = 0;
      // Out of the chapter's picture, as large as it was there; where the chapter has none, in from the side.
      if (place) {
        const home = place.box;
        body = { ...middleOf(home), vx: 0, vy: 0 };
        grown = { from: home.h / (size.h * FILLS), since: now, way: 0 };
      } else comeIn(to, view);
    } else if (mind.doing === 'parking' && !seen) comeIn(to, view);
    if (mind.doing === 'homing') grown = { from: 1, since: now - SHRINK, way: Math.hypot(to.x - body.x, to.y - body.y) };

    if (!isRiding(mind)) {
      tilt.style.transform = 'none';
      body = { ...body, vx: 0, vy: 0 };
    }
    if (mind.doing === 'parked') {
      // Turned to whom it came along with, where its picture has two sides.
      look.show(role.rest, pointer && pointer.x < body.x ? -1 : 1);
    } else if (mind.doing === 'asleep') look.show('asleep', 1);
    else if (mind.doing === 'dozing') look.show(DOZING, 1);
    else if (mind.doing === 'waking') {
      look.show('startled', 1);
      look.hop(18);
    }
    root.classList.toggle('is-out', isOut(mind));
    // Woken in its picture: up with a hop, waving again.
    if (before.doing === 'dozing' && place) hopOf(place.el, 14);
    root.classList.toggle('is-asleep', mind.doing === 'asleep' || mind.doing === 'dozing');
    ground.empty(isOut(mind));
  };

  /** @param {PointerEvent} event */
  const onMove = (event) => {
    if (event.pointerType !== 'mouse') return;
    const now = performance.now();
    const { clientX: x, clientY: y } = event;
    // Lain still for a while, the hand starts from here again.
    if (!hand.known || now - hand.mark.at > 700) {
      hand.from = hand.known ? { x: hand.x, y: hand.y } : { x, y };
      hand.mark = { x, y, at: now };
    }
    Object.assign(hand, { x, y, known: true, strayed: Math.hypot(x - hand.from.x, y - hand.from.y) });
    if (now - hand.mark.at > 60) {
      if (Math.hypot(x - hand.mark.x, y - hand.mark.y) / (now - hand.mark.at) > READING / 1000) hand.at = now;
      hand.mark = { x, y, at: now };
    }
    lookUp();
  };
  const onScroll = () => {
    at.scrolled = performance.now();
    lookUp();
    // At home nothing runs, and whether this chapter has a picture of the cat is known once the page stands.
    clearTimeout(at.settling);
    at.settling = window.setTimeout(lookUp, SETTLED + 30);
  };
  /** The words run anew in another width, and a chapter's parts are still sliding in when the page already stands. */
  const onChange = () => {
    changed = true;
    lookUp();
  };
  /** @param {MouseEvent} event */
  const onClick = (event) => {
    if (!isOut(mind)) return;
    // Copied: a small hop, pleased. And whatever was pressed may have opened something where it stands.
    if (event.target instanceof Element && event.target.closest('[data-copy]') && mind.doing === 'parked') look.hop(26);
    window.setTimeout(onChange, 350);
  };
  /** @param {AnimationEvent} event */
  const onHere = (event) => {
    if (event.animationName === 'hero-in') at.greeted = performance.now();
  };

  return {
    start() {
      if (on) return;
      on = true;
      size = { w: mate.offsetWidth, h: mate.offsetHeight };
      at.greeted = performance.now() - GREETING / 2;
      look.fetch(['ride', 'ride-left', 'hello']);
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      window.addEventListener('resize', onChange);
      document.addEventListener('click', onClick);
      page.addEventListener('animationend', onHere);
      page.addEventListener('transitionend', onChange);
      onScroll();
    },
    /** The page as it was drawn: every chapter's picture in its place, and no other cat. */
    stop() {
      on = false;
      cancelAnimationFrame(at.frame);
      at.frame = 0;
      clearTimeout(at.slow);
      clearTimeout(at.settling);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('resize', onChange);
      document.removeEventListener('click', onClick);
      page.removeEventListener('animationend', onHere);
      page.removeEventListener('transitionend', onChange);
      mind = atHome();
      root.classList.remove('is-out', 'is-asleep');
      ground.empty(false);
    },
  };
}
