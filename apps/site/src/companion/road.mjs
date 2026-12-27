// @ts-check
/**
 * The companion with a finger: it rides along the window's foot as the page scrolls, and how far along it is, is how
 * far down the page you are.
 *
 * Scrolling is its throttle. When the page stands it steps aside from what is written there, or ducks under the edge
 * where there is no room beside it, and after a long rest it falls asleep. While a chapter's own picture of the cat is
 * in view, that is the cat, and this one is away.
 */

import { heroIsBy } from './choice.mjs';
import { createGround } from './ground.mjs';
import { createLook } from './look.mjs';
import { roleOf } from './roles.mjs';
import { freeAlong, overlaps } from './spot.mjs';

/** A chapter's picture is the cat while this much of it is in the window. */
const IN_VIEW = 0.35;
const SETTLED = 200;
/** One part of a chapter after the other slides in, less than this apart, in milliseconds. */
const ARRIVED = 120;
const SLEEP_AFTER = 12_000;
/** How quickly it catches up with where it should be: most of the way in a fifth of a second. */
const CATCH_UP = 11;

/** @param {HTMLElement} root  The element of `landing/Companion.astro`. */
export function road(root) {
  const page = /** @type {HTMLElement} */ (root.parentElement);
  const mate = /** @type {HTMLElement} */ (root.querySelector('.mate'));
  const ground = createGround(page, root);
  const look = createLook(root);

  let on = false;
  let x = 0;
  let to = 0;
  let facing = 1;
  let ridden = 0;
  let scrolled = 0;
  const at = { frame: 0, settling: 0, sleep: 0, last: 0 };
  let role = roleOf('hero');

  /** How far along the foot it may ride: not under the switch, which stands in the right corner. */
  const room = () => Math.max(0, document.documentElement.clientWidth - mate.offsetWidth - 64);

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

  /** The page stands, or what was still sliding in on it has arrived: is there room for it where it is? */
  const settle = () => {
    at.settling = 0;
    const from = ground.corner();
    const view = ground.view(from);
    const rode = root.classList.contains('is-riding');
    root.classList.remove('is-riding');
    const foot = { x: view.x, y: view.y + view.h - mate.offsetHeight, w: view.w, h: mate.offsetHeight };
    const taken = ground.takenIn(from).filter((box) => overlaps(box, foot));
    const free = freeAlong({ at: to, width: mate.offsetWidth, taken, from: 0, to: room() + mate.offsetWidth });
    // Asked again and standing well, it is left in peace, asleep or not.
    if (!rode && free === (root.classList.contains('is-down') ? null : to)) return;
    root.classList.toggle('is-down', free === null);
    root.classList.remove('is-asleep');
    clearTimeout(at.sleep);
    if (free !== null) {
      if (Math.abs(free - to) > 6) facing = Math.sign(free - to);
      to = free;
      look.show(role.ride, facing);
      window.setTimeout(() => {
        if (!root.classList.contains('is-riding')) look.show(role.rest, facing);
      }, 260);
      move();
    }
    at.sleep = window.setTimeout(() => {
      look.show('asleep', 1);
      root.classList.add('is-asleep');
    }, SLEEP_AFTER);
  };

  /** Where the page puts it and what it carries there: as the page is scrolled, and when the window is another. */
  const along = () => {
    const from = ground.corner();
    const view = ground.view(from);
    const whole = document.documentElement.scrollHeight - window.innerHeight;
    const through = whole > 0 ? Math.min(1, Math.max(0, window.scrollY / whole)) : 0;
    root.style.setProperty('--p', through.toFixed(4));
    root.classList.toggle('is-out', heroIsBy() && !ground.placeIn(from, view, IN_VIEW));
    clearTimeout(at.settling);
    clearTimeout(at.sleep);
    at.settling = window.setTimeout(settle, SETTLED);
    to = through * room();
    role = roleOf(ground.chapterAt(view.y + view.h * 0.6, from));
    look.show(role.ride, facing);
    root.classList.add('is-riding');
    root.classList.remove('is-down', 'is-asleep');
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
      look.fetch(['ride', 'ride-left']);
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', along);
      page.addEventListener('transitionend', onArrived);
      along();
      // It comes up where the page is, and does not race there from the edge.
      x = to;
    },
    stop() {
      on = false;
      cancelAnimationFrame(at.frame);
      at.frame = 0;
      clearTimeout(at.settling);
      clearTimeout(at.sleep);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', along);
      page.removeEventListener('transitionend', onArrived);
      root.classList.remove('is-road', 'is-out', 'is-riding', 'is-down', 'is-asleep');
    },
  };
}
