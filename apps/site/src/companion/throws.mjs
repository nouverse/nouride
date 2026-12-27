// @ts-check
/**
 * What the cat throws: to the point the reader clicked, in an arc, where it lands with a small burst and is gone.
 *
 * Only a click on bare ground is one: what can be pressed keeps its click to itself, and so does a selected text.
 *
 * @typedef {import('./spot.mjs').Point} Point
 */

const PRESSED = 'a, button, input, select, textarea, label, summary, video, audio, iframe, dialog, [role="button"], [tabindex="0"], [contenteditable]';
/** In the air at once, at most. */
const MOST = 6;
/** The points of the arc that are written down: between two of them it is a straight line nobody sees. */
const POINTS = 10;

/** @param {MouseEvent} event */
export function isBareGround(event) {
  const { target } = event;
  if (event.defaultPrevented || event.button !== 0 || !(target instanceof Element) || target.closest(PRESSED)) return false;
  // Whatever else says it can be pressed says so to the hand.
  if (getComputedStyle(target).cursor === 'pointer') return false;
  return window.getSelection()?.isCollapsed ?? true;
}

/** The way through the air, as frames of an animation: up over the straight line, and down to the point. @param {Point} from @param {Point} to @param {number} turns  In degrees. */
export function arcOf(from, to, turns) {
  const high = 50 + Math.hypot(to.x - from.x, to.y - from.y) * 0.18;
  return Array.from({ length: POINTS + 1 }, (_, i) => {
    const t = i / POINTS;
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t - high * 4 * t * (1 - t);
    return { transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${(turns * t).toFixed(0)}deg) scale(${(0.5 + 0.5 * Math.min(1, t * 2)).toFixed(2)})` };
  });
}

/** @param {HTMLElement} root  The element of `components/Mate.astro`. */
export function createThrows(root) {
  /** @type {Set<HTMLElement>} */
  const flying = new Set();
  /** A drawing of its own for each throw. @param {string} name @param {Point} at */
  const put = (name, at) => {
    const el = /** @type {HTMLElement} */ (root.querySelector(`[data-thrown="${name}"]`)?.cloneNode(true));
    el.removeAttribute('data-thrown');
    el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
    root.append(el);
    flying.add(el);
    return el;
  };
  /** @param {HTMLElement} el */
  const drop = (el) => {
    flying.delete(el);
    el.remove();
  };

  /** @param {import('./roles.mjs').Thrown} name @param {Point} to */
  const land = (name, to) => {
    const at = `translate(${to.x}px, ${to.y}px) translate(-50%, -50%)`;
    const burst = put('burst', to);
    burst.animate([{ opacity: 1, transform: `${at} scale(0.4)` }, { opacity: 0, transform: `${at} scale(1.5)` }], { duration: 420, easing: 'ease-out', fill: 'forwards' }).onfinish = () => drop(burst);
    const el = put(name, to);
    // A stamp comes down hard and leaves its mark a while; the rest settles and is gone sooner.
    const [down, stays] = name === 'stamp' ? [1.7, 1700] : [1.25, 1000];
    el.animate(
      [
        { opacity: 1, transform: `${at} scale(${down})`, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
        { opacity: 1, transform: `${at} rotate(-8deg) scale(0.94)`, offset: 0.14 },
        { opacity: 1, transform: `${at} rotate(-8deg) scale(1)`, offset: 0.24 },
        { opacity: 1, transform: `${at} rotate(-8deg) scale(1)`, offset: 0.75 },
        { opacity: 0, transform: `${at} rotate(-8deg) scale(0.9)` },
      ],
      { duration: stays, fill: 'forwards' },
    ).onfinish = () => drop(el);
  };

  return {
    /** @param {import('./roles.mjs').Thrown} name @param {Point} from @param {Point} to  Both on the page. */
    throw(name, from, to) {
      if (flying.size >= MOST * 2) return;
      const el = put(name, from);
      const far = Math.hypot(to.x - from.x, to.y - from.y);
      el.animate(arcOf(from, to, to.x < from.x ? -360 : 360), { duration: Math.min(820, 380 + far * 0.55), easing: 'linear', fill: 'forwards' }).onfinish = () => {
        // Swept away while it flew: it lands nowhere.
        if (!flying.has(el)) return;
        drop(el);
        land(name, to);
      };
    },
    /** What is still in the air goes with the cat. */
    sweep: () => flying.forEach(drop),
  };
}
