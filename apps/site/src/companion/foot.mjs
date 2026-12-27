// @ts-check
/** The window's foot, which is the cat's road on the landing page: how far along it the page puts the cat. */

/** So much of a window has gone by when the hero has: until then the cat of the page is the hero's own. */
const HERO = 0.6;

/** Whether the hero has gone by, and with it the time before the cat rides along the foot. */
export const heroIsBy = () => window.scrollY > window.innerHeight * HERO;

/** How much of the page has been scrolled through, from 0 to 1. */
export function readSoFar() {
  const whole = document.documentElement.scrollHeight - window.innerHeight;
  return whole > 0 ? Math.min(1, Math.max(0, window.scrollY / whole)) : 0;
}

/** Where a cat of this size stands on its road now, in the window: under the edge while the hero is there. @param {{ w: number, h: number }} size @returns {import('./spot.mjs').Box} */
export const onTheRoad = ({ w, h }) => ({ x: readSoFar() * Math.max(0, document.documentElement.clientWidth - w), y: window.innerHeight - (heroIsBy() ? h : 0), w, h });
