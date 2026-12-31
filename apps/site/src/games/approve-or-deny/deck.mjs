// @ts-check
/**
 * The cards as they are written down, one line each, and as the game has them. Each language has its own, written in it
 * (`cards.en.mjs`, `cards.id.mjs`), and only the reader's is fetched.
 *
 * @typedef {'wave' | 'laptop' | 'point' | 'box' | 'search' | 'plane' | 'calendar' | 'wrench'} Pose  What the cat does while it asks.
 * @typedef {readonly [from: string, pose: Pose, ask: string, small: string, oops: string]} Line  Whose agent asks, how, and for what; the small line under it, which holds the answer; and what comes of the wrong one.
 * @typedef {Record<'approve' | 'deny', readonly Line[]>} Answers  By the answer that is right.
 * @typedef {import('./level.mjs').Card & { from: string, pose: Pose, ask: string, small: string, oops: string }} Ask
 *
 * @typedef {object} Says  What is said around a card.
 * @property {(from: string) => string} who
 * @property {Record<'approved' | 'denied' | 'late', string>} did   Over what came of it: what the player did.
 * @property {Record<'approved' | 'denied' | 'late', string>} sent  The same as the player tells it to a friend.
 * @property {readonly string[]} late   What comes of no answer at all: the agent did as it liked.
 * @property {Record<'right' | 'wrong', string>} was  To a reader who does not see it: how the answer was.
 * @property {readonly string[]} servers  And how many servers are left after a mistake, from none.
 */

/** @param {Record<import('./level.mjs').Level, Answers>} cards  By how hard they are to tell. @returns {Ask[]} */
export const deckOf = (cards) =>
  /** @type {const} */ ([1, 2, 3]).flatMap((level) =>
    /** @type {const} */ (['approve', 'deny']).flatMap((answer) =>
      cards[level][answer].map(([from, pose, ask, small, oops]) => ({ level, ok: answer === 'approve', reads: ask.length + small.length, tells: oops.length, from, pose, ask, small, oops })),
    ),
  );
