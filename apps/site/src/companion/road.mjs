// @ts-check
/**
 * The cat on its road: it rides along the window's foot as the page scrolls, and how far along it is, is how far down
 * the page you are. This is how it comes along with every reader, whatever they scroll with.
 *
 * Scrolling is its throttle. When the page stands it steps aside from what is written there if a step does it, and
 * stays where the page put it if not: it is small, it is never away, and the next bit of scrolling moves it on. After a
 * long rest it falls asleep. Standing, it can be clicked, unless it hides something to press, which keeps its click;
 * and to a reader with a mouse it says so on a sign (`signs.mjs`). What the click does is `calls.mjs`'s business.
 */

import { heroIsBy, onTheRoad, readSoFar } from './foot.mjs';
import { createGround } from './ground.mjs';
import { createLook } from './look.mjs';
import { roleOf } from './roles.mjs';
import { SIGN_FOR, maySign, signed } from './signs.mjs';
import { freeAlong, overlaps } from './spot.mjs';

const SETTLED = 200;
/** How far it steps aside at most, in widths of its own: farther, and it would no longer say how far down the page you are. */
const STEPS = 2;
/** Something to press keeps its click when so much of it is under the cat: for a mouse, which hits what is left of it, half. For a finger, anything. */
const MOSTLY = 0.5;
/** One part of a chapter after the other slides in, less than this apart, in milliseconds. */
const ARRIVED = 120;
const SLEEP_AFTER = 12_000;
/** The sign comes up once the cat stands. */
const SIGN_AFTER = 420;
/** How quickly it catches up with where it should be: most of the way in a fifth of a second. */
const CATCH_UP = 11;

/** How much of a box is under another, from 0 to 1. @param {import('./spot.mjs').Box} box @param {import('./spot.mjs').Box} over */
const covered = (box, over) =>
  (Math.max(0, Math.min(box.x + box.w, over.x + over.w) - Math.max(box.x, over.x)) * Math.max(0, Math.min(box.y + box.h, over.y + over.h) - Math.max(box.y, over.y))) / Math.max(1, box.w * box.h);

/** @param {HTMLElement} root  The element of `components/Mate.astro`. @param {{ signs: boolean, back: boolean }} how  Whether it holds up its sign, and whether it only now came back here and stands on its road already. */
export function road(root, { signs, back }) {
  const page = /** @type {HTMLElement} */ (root.parentElement);
  const mate = /** @type {HTMLElement} */ (root.querySelector('.mate'));
  const sign = /** @type {HTMLElement} */ (root.querySelector('.cat-sign'));
  const ground = createGround(page, root);
  const look = createLook(root);

  let on = false;
  let x = 0;
  let to = 0;
  let facing = 1;
  let ridden = 0;
  let scrolled = 0;
  const at = { frame: 0, settling: 0, sleep: 0, sign: 0, last: 0 };
  let role = roleOf('hero');

  /** @param {number} now */
  const tick = (now) => {
    at.frame = 0;
    if (!on) return;
    const seconds = at.last ? Math.min(0.05, (now - at.last) / 1000) : 1 / 60;
    at.last = now;
    const step = (to - x) * (1 - Math.exp(-CATCH_UP * seconds));
    x += step;
    ridden += Math.abs(step) * 3;
    look.roll(ridden);
    mate.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    if (Math.abs(to - x) > 0.4) at.frame = requestAnimationFrame(tick);
    else at.last = 0;
  };
  const move = () => {
    if (!at.frame) at.frame = requestAnimationFrame(tick);
  };
  const lower = () => {
    clearTimeout(at.sign);
    root.classList.remove('is-signing');
  };
  /** The sign goes up where it stands, for as long as it takes to read. */
  const raise = () => {
    at.sign = window.setTimeout(() => {
      root.classList.add('is-signing');
      signed(performance.now());
      at.sign = window.setTimeout(lower, SIGN_FOR);
    }, SIGN_AFTER);
  };

  /** The page stands, or what was still sliding in on it has arrived: is there room for it where it is? */
  const settle = () => {
    at.settling = 0;
    const from = ground.corner();
    const view = ground.view(from);
    const rode = root.classList.contains('is-riding');
    root.classList.remove('is-riding');
    const [width, high] = [mate.offsetWidth, mate.offsetHeight];
    /** What of the page is on the line, as high over the window's edge as is asked. @param {import('./spot.mjs').Box[]} boxes @param {number} tall */
    const online = (boxes, tall) => boxes.filter((box) => overlaps(box, { x: view.x, y: view.y + view.h - tall, w: view.w, h: tall }));
    /** A place a step away that is free of them. @param {import('./spot.mjs').Box[]} boxes @param {number} tall */
    const place = (boxes, tall) => freeAlong({ at: to, width, taken: online(boxes, tall), from: Math.max(0, to - width * STEPS), to: Math.min(view.w, to + width * (STEPS + 1)) });
    const taken = ground.takenIn(from);
    const words = ground.takenIn(from, true);
    const pressed = ground.pressedIn(from);
    // With its sign over it, where there is room for both.
    const says = rode && signs && root.classList.contains('is-out') && maySign(performance.now()) ? (place(taken, high + sign.offsetHeight) ?? place(words, high + sign.offsetHeight)) : null;
    const stands = says ?? place(taken, high) ?? place(words, high) ?? place(pressed, high) ?? to;
    // Asked again and standing well, it is left in peace, asleep or not.
    if (!rode && stands === to) return;
    root.classList.toggle('is-standing', !online(pressed, high).some((box) => covered(box, { x: stands, y: view.y + view.h - high, w: width, h: high }) > (signs ? MOSTLY : 0)));
    root.classList.remove('is-asleep');
    clearTimeout(at.sleep);
    lower();
    if (Math.abs(stands - to) > 6) facing = Math.sign(stands - to);
    to = stands;
    look.show(role.ride, facing);
    window.setTimeout(() => {
      if (!root.classList.contains('is-riding')) look.show(role.rest, facing);
    }, 260);
    move();
    if (says !== null) raise();
    at.sleep = window.setTimeout(() => {
      look.show('asleep', 1);
      root.classList.add('is-asleep');
    }, SLEEP_AFTER);
  };

  /** Where the page puts it and what it carries there: as the page is scrolled, and when the window is another. */
  const along = () => {
    const from = ground.corner();
    const view = ground.view(from);
    root.style.setProperty('--p', readSoFar().toFixed(4));
    root.classList.toggle('is-out', heroIsBy());
    clearTimeout(at.settling);
    clearTimeout(at.sleep);
    lower();
    at.settling = window.setTimeout(settle, SETTLED);
    to = onTheRoad({ w: mate.offsetWidth, h: 0 }).x;
    role = roleOf(ground.chapterAt(view.y + view.h * 0.6, from));
    look.show(role.ride, facing);
    root.classList.add('is-riding');
    root.classList.remove('is-standing', 'is-asleep');
    move();
  };
  const onScroll = () => {
    const y = window.scrollY;
    if (y !== scrolled) facing = y < scrolled ? -1 : 1;
    ridden += Math.abs(y - scrolled) * 0.7;
    scrolled = y;
    along();
  };
  /**
   * A chapter's parts slide in one after the other, for longer than the page takes to stand. None of them puts off a
   * look that is due, or it would stand on words until the last one is there.
   */
  const onArrived = () => {
    at.settling ||= window.setTimeout(settle, ARRIVED);
  };

  return {
    start() {
      if (on) return;
      on = true;
      scrolled = window.scrollY;
      root.classList.add('is-road');
      if (back) root.classList.add('is-back');
      look.fetch(['ride', 'ride-left']);
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', along);
      page.addEventListener('transitionend', onArrived);
      along();
      // It comes up where the page is, and does not race there from the edge.
      x = to;
      mate.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
      // Back from the reader it stands there already, and does not come up a second time.
      void mate.offsetWidth;
      root.classList.remove('is-back');
    },
    /** A small hop where it stands: all there is to a tap. */
    hop: () => look.hop(20),
    stop() {
      on = false;
      cancelAnimationFrame(at.frame);
      at.frame = 0;
      clearTimeout(at.settling);
      clearTimeout(at.sleep);
      lower();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', along);
      page.removeEventListener('transitionend', onArrived);
      root.classList.remove('is-road', 'is-out', 'is-riding', 'is-standing', 'is-asleep');
    },
  };
}
