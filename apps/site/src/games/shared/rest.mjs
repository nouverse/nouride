// @ts-check
/**
 * When a game rests: its player is not looking, or is busy elsewhere on the page. It never plays on for nobody.
 */

/** It rests when less of the stage than this is in the window. */
export const IN_VIEW = 0.4;

/**
 * @param {object} on
 * @param {HTMLElement} on.root   The game on its page, its buttons too.
 * @param {HTMLElement} on.stage
 * @param {(stays?: boolean) => void} on.pause  `stays`: the player looks away and will be back at the game, so its way on is put under the focus. Not where the focus is what left.
 * @param {(share: number) => void} on.seen     How much of the stage is in the window now.
 * @param {(turned: boolean) => void} on.laidOut  The stage has another size; `turned`: another width too, as on a phone that was turned.
 */
export function restWhenLeft({ root, stage, pause, seen, laidOut }) {
  root.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && !root.contains(event.relatedTarget)) pause(false);
  });
  // A click elsewhere on the page takes the keys from it too, and leaves the focus on nothing.
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.target instanceof Node && !root.contains(event.target)) pause(false);
  });
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  window.addEventListener('blur', () => pause());
  new IntersectionObserver((entries) => seen(entries.at(-1)?.intersectionRatio ?? 1), { threshold: [0, IN_VIEW, 1] }).observe(stage);
  let wide = stage.clientWidth;
  new ResizeObserver(() => {
    const turned = stage.clientWidth !== wide;
    wide = stage.clientWidth;
    laidOut(turned);
  }).observe(stage);
}
