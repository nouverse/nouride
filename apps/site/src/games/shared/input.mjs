// @ts-check
/**
 * The keys and the fingers of a game. They are the game's only while it is played, and only while the focus is in it:
 * anywhere else on the page a space still scrolls.
 *
 * @typedef {import('./game.mjs').Touch} Touch
 * @typedef {import('./game.mjs').Spot} Spot
 */

/**
 * @param {object} how
 * @param {HTMLElement} how.root   The game on its page: its keys are heard here.
 * @param {HTMLElement} how.stage  What is drawn on: its fingers are felt here.
 * @param {readonly HTMLElement[]} how.buttons  On the stage, each with what it does (`data-act`): for a thumb, beside the finger that is on the stage already.
 * @param {() => boolean} how.playing
 * @param {Readonly<Record<string, string>>} how.keys  What a key does, by its place on the keyboard.
 * @param {(name: string, on: boolean) => void} how.act
 * @param {(what: Touch, spot: Spot) => void} how.point
 * @param {() => void} how.pause   Escape and P.
 * @param {ReturnType<typeof import('./mouse.mjs').createMouse>} [how.mouse]  Of a game it steers.
 */
export function listen({ root, stage, buttons, playing, keys, act, point, pause, mouse }) {
  /** The game's keys that are still down. When a card comes meanwhile its button has the focus, and a key coming up there would press it. @type {Set<string>} */
  const held = new Set();

  root.addEventListener('keydown', (event) => {
    if (!playing()) {
      if (!event.repeat) held.delete(event.code);
      else if (held.has(event.code)) event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // A button in the corner is still a button.
    if (event.target instanceof HTMLButtonElement && (event.code === 'Space' || event.code === 'Enter')) return;
    const name = keys[event.code];
    if (name) {
      held.add(event.code);
      if (!event.repeat) act(name, true);
    } else if (event.code === 'Escape' || event.code === 'KeyP') pause();
    else return;
    event.preventDefault();
  });
  root.addEventListener('keyup', (event) => {
    const name = keys[event.code];
    if (!name) return;
    act(name, false);
    if (held.has(event.code) && !playing()) event.preventDefault();
    held.delete(event.code);
  });

  /** @param {PointerEvent} event @returns {Spot} */
  const spotOf = (event) => {
    const { left, top } = stage.getBoundingClientRect();
    return { id: event.pointerId, x: event.clientX - left, y: event.clientY - top, mouse: event.pointerType === 'mouse' };
  };
  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !playing()) return;
    event.preventDefault();
    if (event.pointerType !== 'mouse' || !mouse) point('down', spotOf(event));
    // Free, a press on the stage has it held. Held, it reaches no button there, so its own does what one of them does.
    else if (!mouse.isHeld()) mouse.take();
    else if (keys.Mouse) {
      act(keys.Mouse, true);
      act(keys.Mouse, false);
    }
  });
  // A finger that slides off the stage is still the one that came down on it.
  window.addEventListener('pointermove', (event) => {
    if (playing() && !(event.pointerType === 'mouse' && mouse?.isHeld())) point('move', spotOf(event));
  });
  window.addEventListener('pointerup', (event) => point('up', spotOf(event)));
  window.addEventListener('pointercancel', (event) => point('up', { ...spotOf(event), taken: true }));
  // A long press is a part of the game, not a menu.
  for (const el of [stage, ...buttons]) el.addEventListener('contextmenu', (event) => playing() && event.preventDefault());

  for (const button of buttons) {
    const name = button.dataset.act ?? '';
    // As the thumb comes down: a click would come when it is gone again.
    button.addEventListener('pointerdown', (event) => {
      if (event.button === 0 && playing()) act(name, true);
    });
    for (const end of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(end, () => act(name, false));
    // From a keyboard, or read out: there is no more than the click.
    button.addEventListener('click', (event) => {
      if (!event.detail && playing()) {
        act(name, true);
        act(name, false);
      } else if (playing()) stage.focus({ preventScroll: true });
    });
  }
}
