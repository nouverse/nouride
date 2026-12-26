// @ts-check
/**
 * The companion's picture: which file is shown, which of its frames, and the cat's small moves (a hop, a puff of dust).
 * Where it is on the page is `drive.mjs`'s business with a mouse, and `road.mjs`'s with a finger.
 */

import { RIDE_FRAMES, fileOf } from './roles.mjs';

/** The part of its picture that is the cat, from top to bottom, and where its middle is: the size and the point a chapter's large picture is matched to. */
export const FILLS = 0.85;
export const MIDDLE = 0.54;

/** How far it rides, in pixels, for the riding strip to step one frame. */
const STEP = 30;

/** Down on its wheels, up, and a soft landing. @param {HTMLElement} el @param {number} high  In pixels. */
export const hopOf = (el, high) =>
  el.animate(
    [
      { transform: 'scale(1.05, 0.93)', easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' },
      { transform: `translateY(${-high}px) scale(0.97, 1.04)`, easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)' },
      { transform: 'scale(1.04, 0.95)' },
      { transform: 'none' },
    ],
    { duration: 460 },
  );

/** @param {HTMLElement} root  The element of `landing/Companion.astro`. */
export function createLook(root) {
  /** @type {Readonly<Record<string, string>>} */
  const files = JSON.parse(root.dataset.files ?? '{}');
  const cat = /** @type {HTMLElement} */ (root.querySelector('.mate-cat'));
  const jump = /** @type {HTMLElement} */ (root.querySelector('.mate-hop'));
  /** @type {Map<string, boolean>} */
  const ready = new Map();
  let shown = '';
  let wanted = '';

  /** @param {string} file */
  const draw = (file) => {
    shown = file;
    cat.style.backgroundImage = `url("${files[file]}")`;
    cat.style.backgroundSize = file.startsWith('ride') ? `${RIDE_FRAMES * 100}% 100%` : '100% 100%';
    cat.style.backgroundPosition = '0 0';
  };
  /** Decoded before it is shown, or the cat would be gone for as long as that takes. @param {string} file */
  const load = (file) => {
    if (!files[file] || ready.has(file)) return;
    ready.set(file, false);
    const picture = new Image();
    picture.src = /** @type {string} */ (files[file]);
    const done = () => {
      ready.set(file, true);
      if (wanted === file) draw(file);
    };
    picture.decode().then(done, done);
  };

  return {
    /** @param {readonly string[]} names */
    fetch: (names) => names.forEach(load),
    /** @param {string} name */
    has: (name) => ready.get(name) === true,

    /** Shows a picture, facing left or right. Until it is here the one before it stays. @param {string} name @param {number} facing */
    show(name, facing) {
      const file = fileOf(name, facing);
      if (file === wanted) return;
      wanted = file;
      if (ready.get(file)) draw(file);
      else load(file);
    },

    /** The wheels turn with the distance ridden: the strip steps its frames, and every picture rocks a little. @param {number} ridden */
    roll(ridden) {
      if (shown.startsWith('ride')) cat.style.backgroundPosition = `${(Math.floor(ridden / STEP) % RIDE_FRAMES) * (100 / (RIDE_FRAMES - 1))}% 0`;
      cat.style.transform = `translateY(${(Math.sin(ridden / 16) * 1.2).toFixed(2)}px)`;
    },

    /** @param {number} high */
    hop: (high) => void hopOf(jump, high),
  };
}

/** Puffs of dust, raised in the page and left there while the cat rides on. @param {HTMLElement} root */
export function createDust(root) {
  const puffs = [...root.querySelectorAll('.mate-puff')].map((el) => /** @type {HTMLElement} */ (el));
  let next = 0;
  /** @param {number} x @param {number} y @param {number} facing  The way the cat rides: dust goes the other. */
  return (x, y, facing) => {
    const puff = /** @type {HTMLElement} */ (puffs[next++ % puffs.length]);
    puff.style.left = `${x}px`;
    puff.style.top = `${y}px`;
    puff.animate(
      [
        { opacity: 0.55, transform: 'translate(-50%, -50%) scale(0.5)' },
        { opacity: 0, transform: `translate(calc(-50% - ${facing * 16}px), calc(-50% - 12px)) scale(1.7)` },
      ],
      { duration: 620, easing: 'ease-out' },
    );
  };
}
