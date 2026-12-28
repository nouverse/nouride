// @ts-check
/**
 * The mouse, held by a game it steers. Left free it wanders off the stage in the middle of a run, and the player with it.
 * So while such a game is played the browser keeps it there (Pointer Lock) and says how far it was moved, which pulls
 * the player along as a finger does. Escape lets it go, and the game rests; so does whatever else ends the play.
 *
 * Where the browser does not hold it, the mouse is where the player goes, as long as it is over the stage.
 *
 * @typedef {import('./game.mjs').Touch} Touch
 * @typedef {import('./game.mjs').Spot} Spot
 */

/** Just after Escape a browser does not hold the mouse again for a little over a second: it is asked once more then, in ms. */
const AGAIN = 1400;

/**
 * @param {object} how
 * @param {HTMLElement} how.stage
 * @param {() => boolean} how.playing
 * @param {(what: Touch, spot: Spot) => void} how.point
 * @param {() => void} how.pause  It was let go, by Escape or by the browser.
 */
export function createMouse({ stage, playing, point, pause }) {
  const isHeld = () => document.pointerLockElement === stage;
  /** How far it went since it was held: a finger that never leaves the stage. */
  let at = { id: -1, x: 0, y: 0, mouse: false };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let later;

  const ask = async () => {
    try {
      await stage.requestPointerLock();
    } catch {
      // `pointerlockerror` says so too, or this browser has no such thing.
    }
  };
  const forget = () => {
    clearTimeout(later);
    later = undefined;
  };
  const take = () => {
    if (isHeld() || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    forget();
    ask();
  };
  const free = () => {
    forget();
    if (isHeld()) document.exitPointerLock();
  };

  document.addEventListener('pointerlockchange', () => {
    if (!isHeld()) {
      point('up', at);
      pause();
    } else if (playing()) point('down', (at = { ...at, x: 0, y: 0 }));
    // It came when the game rested already.
    else free();
  });
  document.addEventListener('pointerlockerror', () => {
    if (later === undefined && playing()) later = setTimeout(ask, AGAIN);
  });
  document.addEventListener('mousemove', ({ movementX, movementY }) => {
    if (isHeld() && playing()) point('move', (at = { ...at, x: at.x + movementX, y: at.y + movementY }));
  });

  return { isHeld, take, free };
}
