// @ts-check
/**
 * One companion at a time.
 *
 * What moves it is fetched when it is first wanted, and in that time a reader may change their mind: off and on again,
 * or a finger for the mouse. What was out goes in before the next is asked for, and of those asked for only the last
 * comes out.
 *
 * @typedef {{ start(): void, stop(): void }} Mate
 */

/** @template {string} Kind @param {(kind: Kind) => Promise<Mate>} fetch @returns {(wanted: Kind | null) => Promise<void>} */
export function oneAtATime(fetch) {
  /** @type {Kind | null} */
  let kind = null;
  /** @type {Mate | null} */
  let out = null;
  let asked = 0;
  return async (wanted) => {
    if (wanted === kind) return;
    kind = wanted;
    out?.stop();
    out = null;
    const turn = ++asked;
    if (!wanted) return;
    const mate = await fetch(wanted);
    if (turn !== asked) return;
    out = mate;
    mate.start();
  };
}
