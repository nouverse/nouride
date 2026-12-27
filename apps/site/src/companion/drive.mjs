// @ts-check
/**
 * The cat out with the pointer: it was clicked, and rides after the hand over the page until the reader sends it back.
 *
 * The page is measured (`ground.mjs`), what the cat wants is asked (`mind.mjs`), and its picture is moved here. It lives
 * in the page's own coordinates, so a parked cat scrolls with what it is parked by. Frames are drawn only while it
 * rides: parked, a slow look at the clock is all.
 *
 * A click on bare ground is a thing to do: it throws something there (`throws.mjs`). One on the cat makes it hop, and
 * many at once are a start.
 *
 * @typedef {import('./spot.mjs').Box} Box
 * @typedef {import('./spot.mjs').Point} Point
 *
 * @typedef {object} Call
 * @property {Box} from         The cat's picture where it was clicked, in the window.
 * @property {Point} at         The pointer that clicked it, in the window.
 * @property {(size: { w: number, h: number }) => Box} home  Where that picture stands now, in the window: it goes back there.
 * @property {string} [chapter] What it carries on a page without chapters.
 * @property {Element | null} [bar]  What stands fast at the window's top, over the page.
 * @property {() => void} ended  It is back.
 */

import { createGround } from './ground.mjs';
import { MIDDLE, createDust, createLook } from './look.mjs';
import { beside, called, hasArrived, isRiding, leanOf, ride, sentBack, startled, think } from './mind.mjs';
import { roleOf } from './roles.mjs';
import { freeSpot, middleOf, overlaps } from './spot.mjs';
import { createThrows, isBareGround } from './throws.mjs';

/** From its size where it was clicked to its own, in milliseconds. */
const GROWS = 460;
/** Slower than this, in pixels a second, a hand is following a line of text: the cat keeps out of it. */
const READING = 260;
/** The page has stopped scrolling, in milliseconds since it moved. */
const SETTLED = 220;
/** How often a parked cat looks up. */
const LOOK_UP = 130;
/** The way back takes no longer than this, however the page moves under it. */
const BACK_BY = 1600;
/** So many clicks within so long, in milliseconds, startle it. */
const MANY = 6;
const AT_ONCE = 1500;

/** @param {HTMLElement} root  The element of `components/Mate.astro`. @param {Call} call */
export function drive(root, call) {
  const page = /** @type {HTMLElement} */ (root.parentElement);
  const mate = /** @type {HTMLElement} */ (root.querySelector('.mate'));
  const tilt = /** @type {HTMLElement} */ (root.querySelector('.mate-lean'));
  const ground = createGround(page, root, call.bar);
  const look = createLook(root);
  const dust = createDust(root);
  const throws = createThrows(root);

  let on = false;
  let mind = called(0);
  let size = { w: 0, h: 0 };
  let body = { x: 0, y: 0, vx: 0, vy: 0 };
  let facing = 1;
  /** How large it was when it set off, in parts of its own size; `way` is how far home was when it turned for it. */
  let grown = { from: 1, since: 0, way: 0 };
  /** `at` is when the hand last went somewhere, `mark` where it was a moment ago. */
  const hand = { x: 0, y: 0, at: 0, mark: { x: 0, y: 0, at: 0 } };
  const at = { frame: 0, slow: 0, settling: 0, last: 0, scrolled: -SETTLED, dusted: 0, ridden: 0 };
  /** @type {number[]} */
  let clicks = [];
  /** The page may have changed under the cat: looked at once, when it next stands. */
  let changed = false;

  const catBox = () => ({ x: body.x - size.w / 2, y: body.y - size.h * MIDDLE, w: size.w, h: size.h });
  /** The middle of a picture of the cat, on the page. @param {Box} box  In the window. @param {DOMRect} from @returns {Point} */
  const middleOn = (box, from) => ({ x: box.x - from.left + box.w / 2, y: box.y - from.top + box.h * MIDDLE });

  /** Where it is going, by what it does. @param {Point} pointer @param {Box} view @param {DOMRect} from @returns {Point} */
  const goal = (pointer, view, from) => {
    if (mind.doing === 'following') return beside(pointer, catBox(), view);
    if (mind.doing === 'returning') return middleOn(call.home(call.from), from);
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
    const pointer = { x: hand.x - from.left, y: hand.y - from.top };
    const cat = catBox();
    const seen = overlaps(cat, view);

    /** @param {Box[]} taken */
    const spotAmong = (taken) => freeSpot({ pointer, size, taken, view, from: middleOf(cat) });
    const before = mind;
    const looks = changed && !isRiding(mind);
    if (looks) changed = false;
    mind = think(mind, {
      now,
      pointer,
      moved: Math.max(hand.at, at.scrolled),
      settled: now - at.scrolled > SETTLED,
      cat,
      seen,
      crowded: looks && ground.takenIn(from, true).some((box) => overlaps(cat, box)),
      arrived: hasArrived(body, goal(pointer, view, from)),
      // On bare ground, or else before a picture.
      spot: () => spotAmong(ground.takenIn(from)) ?? spotAmong(ground.takenIn(from, true)),
    });
    const to = goal(pointer, view, from);
    const role = roleOf(ground.chapterAt(to.y, from) ?? call.chapter);
    if (mind !== before) turn(now, { to, view, seen, role, pointer });

    if (isRiding(mind)) {
      // Left behind by a long scroll it comes in from the side, and does not race across all that was scrolled past.
      if (!seen && mind.doing !== 'gone' && Math.abs(to.y - body.y) > view.h * 0.7) comeIn(to, view);
      step(to, at.last ? (now - at.last) / 1000 : 1 / 60, now);
      look.show(role.ride, facing);
    }
    at.last = isRiding(mind) ? now : 0;
    draw(now, to);
    if (mind.doing === 'returning' && (hasArrived(body, to) || now - mind.since > BACK_BY)) call.ended();
    else if (isRiding(mind) || now - grown.since < GROWS) at.frame = requestAnimationFrame(tick);
    else at.slow = window.setTimeout(lookUp, LOOK_UP);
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

  /** The picture where the cat is, at the size it is just now. @param {number} now @param {Point} to */
  const draw = (now, to) => {
    const there = call.from.h / size.h;
    let scale = 1 + (grown.from - 1) * (1 - Math.min(1, (now - grown.since) / GROWS)) ** 3;
    if (mind.doing === 'returning') {
      // Over the last of the way it takes the size it has there.
      const left = Math.min(1, Math.hypot(to.x - body.x, to.y - body.y) / Math.max(1, Math.min(grown.way, 420)));
      scale = 1 + (there - 1) * (1 - left) ** 2;
    }
    mate.style.transform = `translate3d(${(body.x - size.w / 2).toFixed(1)}px, ${(body.y - size.h * MIDDLE).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
  };

  /**
   * From one thing to the next, and what that looks like.
   *
   * @param {number} now
   * @param {{ to: Point, view: Box, seen: boolean, role: import('./roles.mjs').Role, pointer: Point }} there
   */
  const turn = (now, { to, view, seen, role, pointer }) => {
    if (mind.doing === 'parking' && !seen) comeIn(to, view);
    if (!isRiding(mind)) {
      tilt.style.transform = 'none';
      body = { ...body, vx: 0, vy: 0 };
    }
    // Turned to whom it came along with, where its picture has two sides.
    if (mind.doing === 'parked') look.show(role.rest, pointer.x < body.x ? -1 : 1);
    else if (mind.doing === 'asleep') look.show('asleep', 1);
    else if (mind.doing === 'waking') {
      look.show('startled', 1);
      look.hop(18);
    }
    root.classList.toggle('is-asleep', mind.doing === 'asleep');
    root.classList.toggle('is-standing', !isRiding(mind));
  };

  /** Something for the spot the reader clicked, by the chapter it is in. */
  const throwAt = () => {
    const from = ground.corner();
    const to = { x: hand.x - from.left, y: hand.y - from.top };
    const role = roleOf(ground.chapterAt(to.y, from) ?? call.chapter);
    if (!isRiding(mind)) {
      facing = to.x < body.x ? -1 : 1;
      look.show(roleOf(ground.chapterAt(body.y, from) ?? call.chapter).rest, facing);
      look.hop(14);
    }
    throws.throw(role.throws, { x: body.x, y: body.y - size.h * 0.2 }, to);
  };

  /** @param {PointerEvent} event */
  const onMove = (event) => {
    if (event.pointerType !== 'mouse') return;
    const now = performance.now();
    const { clientX: x, clientY: y } = event;
    Object.assign(hand, { x, y });
    const since = now - hand.mark.at;
    if (since > 60) {
      // Lain still for a while, the hand starts from here again.
      if (since < 700 && Math.hypot(x - hand.mark.x, y - hand.mark.y) / since > READING / 1000) hand.at = now;
      hand.mark = { x, y, at: now };
    }
    lookUp();
  };
  const onScroll = () => {
    at.scrolled = performance.now();
    lookUp();
    // What stands fast on the page is somewhere else under it once it was scrolled.
    clearTimeout(at.settling);
    at.settling = window.setTimeout(onChange, SETTLED + 30);
  };
  /** The words run anew in another width, and a chapter's parts are still sliding in when the page already stands. */
  const onChange = () => {
    changed = true;
    lookUp();
  };
  /** @param {MouseEvent} event */
  const onClick = (event) => {
    if (mind.doing === 'returning' || !(event.target instanceof Element)) return;
    const now = performance.now();
    const onIt = root.contains(event.target);
    if (onIt || isBareGround(event)) {
      Object.assign(hand, { x: event.clientX, y: event.clientY });
      clicks = [...clicks.filter((then) => now - then < AT_ONCE), now];
      if (clicks.length >= MANY || mind.doing === 'asleep') {
        // Startled, or woken by the click: either way it has a start, and nothing in its paws.
        clicks = [];
        const before = mind;
        mind = startled(mind, now);
        const from = ground.corner();
        if (mind !== before) turn(now, { to: body, view: ground.view(from), seen: true, role: roleOf(call.chapter), pointer: body });
      } else if (mind.doing !== 'waking') {
        if (onIt) look.hop(26);
        else throwAt();
      }
      hand.at = now;
      lookUp();
    } else if (event.target.closest('[data-copy]') && !isRiding(mind)) look.hop(26);
    // Whatever was pressed may have opened something where it stands.
    window.setTimeout(onChange, 350);
  };
  const onCheer = () => look.hop(26);

  return {
    start() {
      if (on) return;
      on = true;
      const now = performance.now();
      size = { w: mate.offsetWidth, h: mate.offsetHeight };
      body = { ...middleOn(call.from, ground.corner()), vx: 0, vy: 0 };
      grown = { from: call.from.h / size.h, since: now, way: 0 };
      Object.assign(hand, call.at, { at: now, mark: { ...call.at, at: now } });
      mind = called(now);
      look.fetch(['ride', 'ride-left', 'startled']);
      look.hop(22);
      // Where it was, before anything is asked of the page: not a frame of it is missing.
      draw(now, body);
      root.classList.add('is-out');
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      document.addEventListener('click', onClick);
      document.addEventListener('nouride:cheer', onCheer);
      page.addEventListener('transitionend', onChange);
      lookUp();
    },
    /** Sent back by the reader: it rides to where it was clicked, and says when it is there. */
    back() {
      if (!on) return call.ended();
      const from = ground.corner();
      const now = performance.now();
      const to = middleOn(call.home(call.from), from);
      mind = sentBack(now);
      grown = { from: 1, since: now - GROWS, way: Math.hypot(to.x - body.x, to.y - body.y) };
      turn(now, { to, view: ground.view(from), seen: true, role: roleOf(call.chapter), pointer: to });
      lookUp();
    },
    /** The page as it was: nothing of it moves, and nothing of the cat is on it. */
    stop() {
      on = false;
      cancelAnimationFrame(at.frame);
      at.frame = 0;
      clearTimeout(at.slow);
      clearTimeout(at.settling);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      document.removeEventListener('click', onClick);
      document.removeEventListener('nouride:cheer', onCheer);
      page.removeEventListener('transitionend', onChange);
      throws.sweep();
      tilt.style.transform = '';
      root.classList.remove('is-out', 'is-asleep', 'is-standing');
    },
  };
}
