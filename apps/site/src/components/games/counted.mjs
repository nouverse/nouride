// @ts-check
/**
 * What is counted of the games, beside the visits the site counts: that one is begun, how it ended, and that it was
 * shared. It says which game and a few numbers of the run, and nothing of who plays.
 *
 * The site's counter is not there for a reader who blocks it, and a game is played the same without it.
 *
 * @typedef {{ track: (what: string, about: Record<string, string | number | boolean>) => unknown }} Counter
 */

/** @param {'game-start' | 'game-over' | 'game-share'} what @param {Record<string, string | number | boolean>} about */
export function counted(what, about) {
  const { umami } = /** @type {{ umami?: Counter }} */ (/** @type {unknown} */ (window));
  try {
    umami?.track(what, about);
  } catch {
    // What stands in for it where it is blocked may know no `track`. That is no reason to stop a game.
  }
}
