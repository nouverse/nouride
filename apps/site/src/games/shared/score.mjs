// @ts-check
/**
 * A player's best score, kept in this browser and nowhere else, and the score a link dares somebody to beat. That one
 * is in the link itself, after the `#`, which a browser does not send: no server knows who dared whom.
 */

const MOST = 999_999;

/** @param {string} key  Where this game keeps it (`games/catalog.mjs`). @returns {number}  Nought where there is none, or where the browser keeps nothing. */
export function bestScore(key) {
  try {
    const kept = Number(localStorage.getItem(key));
    return Number.isInteger(kept) && kept > 0 && kept <= MOST ? kept : 0;
  } catch {
    return 0;
  }
}

/** Says whether it is a new best, and keeps it if so. @param {string} key @param {number} score */
export function keepScore(key, score) {
  if (score <= bestScore(key)) return false;
  try {
    localStorage.setItem(key, String(Math.min(MOST, score)));
  } catch {
    // Kept nowhere: it was still a best.
  }
  return true;
}

/** The score a page's address dares its reader to beat. @param {string} hash @returns {number | null} */
export function daredBy(hash) {
  const score = Number(/^#beat=(\d{1,6})$/.exec(hash)?.[1] ?? 0);
  return score > 0 ? score : null;
}

/** @param {string} page  The game's own page. @param {number} score */
export const dareLink = (page, score) => `${page}#beat=${Math.min(MOST, Math.max(1, Math.floor(score)))}`;
