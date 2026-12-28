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

/** The best while a page is open. It is known here too: a browser that keeps nothing would call every run a new best. @param {string} key */
export function createBest(key) {
  let here = 0;
  const now = () => Math.max(here, bestScore(key));
  return {
    now,
    /** Says whether it is a new best, and keeps it if so. @param {number} score */
    keep(score) {
      if (score <= now()) return false;
      here = Math.min(MOST, score);
      try {
        localStorage.setItem(key, String(here));
      } catch {
        // For this visit only.
      }
      return true;
    },
  };
}

/** The score a page's address dares its reader to beat. @param {string} hash @returns {number | null} */
export function daredBy(hash) {
  const score = Number(/^#beat=(\d{1,6})$/.exec(hash)?.[1] ?? 0);
  return score > 0 ? score : null;
}

/** @param {string} page  The game's own page. @param {number} score */
export const dareLink = (page, score) => `${page}#beat=${Math.min(MOST, Math.max(1, Math.floor(score)))}`;
