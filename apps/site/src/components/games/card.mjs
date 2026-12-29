// @ts-check
/**
 * What moves on the card of a game that asks (`Card.astro`, `Answers.astro`). The game says in every frame what is on it
 * and where it is (`Asked` in `games/shared/game.mjs`), and only what is another than before is written on the page.
 *
 * @typedef {import('../../games/shared/game.mjs').Game} Game
 */

/** @param {HTMLElement} root  The game on its page. @param {Game} game @param {{ playing: () => boolean, after: () => void }} how  `after`: an answer was pressed with a finger or a mouse. */
export function createCard(root, game, { playing, after }) {
  /** @param {string} name */
  const part = (name) => /** @type {HTMLElement | null} */ (root.querySelector(`[data-${name}]`));
  const [paper, pile, heard] = [part('paper'), part('pile'), part('heard')];
  const words = { who: part('who'), what: part('what'), small: part('small'), nth: part('nth') };
  /** What was written last, by its name. @type {Map<string, string>} */
  const written = new Map();
  /** @param {string} name @param {string} value @param {(value: string) => void} write */
  const put = (name, value, write) => {
    if (written.get(name) === value) return;
    written.set(name, value);
    write(value);
  };

  for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-answer]'))) {
    // A click, and not the finger coming down: whoever thinks better of it slides off, and one that moves the page has answered nothing.
    button.addEventListener('click', ({ detail }) => {
      if (!playing()) return;
      game.act(button.dataset.answer ?? '', true);
      game.act(button.dataset.answer ?? '', false);
      if (detail) after();
    });
  }

  return {
    /** As it stands now. */
    show() {
      const now = game.asked?.();
      if (!now || !paper) return;
      for (const [name, el] of Object.entries({ ...words, heard })) if (el) put(name, now[/** @type {keyof typeof words | 'heard'} */ (name)], (text) => (el.textContent = text));
      for (const name of /** @type {const} */ (['x', 'turn', 'seen', 'leans', 'left'])) put(`--${name}`, String(Math.round(now[name] * 1000) / 1000), (value) => paper.style.setProperty(`--${name}`, value));
      for (const [name, el] of /** @type {const} */ ([['ends', paper], ['held', paper], ['tells', root]])) put(`data-${name}`, String(now[name]), () => el.toggleAttribute(`data-${name}`, now[name]));
    },

    /** The game is told where the card is that covers some of its canvas: this one, or after a run the one with the score. */
    lies() {
      const card = /** @type {HTMLElement | null} */ (root.dataset.state === 'over' ? root.querySelector('.outcome') : pile);
      if (card) game.behind?.({ left: card.offsetLeft, top: card.offsetTop, width: card.offsetWidth });
    },
  };
}
