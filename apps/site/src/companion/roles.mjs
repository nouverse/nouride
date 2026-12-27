// @ts-check
/**
 * What the cat is on its way with, chapter by chapter: the picture it rides in, the one it rests in,
 * and what it throws to where the reader clicks.
 *
 * Each means what its pose means elsewhere (the design rules' table): the parcel is a message carried, the stamp an
 * approval, the headlight the night chapter's, the book what is remembered. A name is a file of `mascot/companion`,
 * which `components/Mate.astro` turns into its address; a chapter is a section's `data-role`.
 *
 * @typedef {'letter' | 'stamp' | 'flag' | 'star'} Thrown  A drawing in `components/Mate.astro`.
 * @typedef {{ ride: string, rest: string, throws: Thrown }} Role
 */

/** @type {Readonly<Record<string, Role>>} */
export const ROLES = {
  hero: { ride: 'ride', rest: 'hello', throws: 'letter' },
  tour: { ride: 'ride', rest: 'lookout', throws: 'letter' },
  chats: { ride: 'delivery', rest: 'delivery', throws: 'letter' },
  missions: { ride: 'flag', rest: 'flag', throws: 'flag' },
  approvals: { ride: 'stamp', rest: 'stamp', throws: 'stamp' },
  office: { ride: 'night', rest: 'night', throws: 'star' },
  learn: { ride: 'ride', rest: 'book', throws: 'letter' },
  play: { ride: 'ride', rest: 'peace', throws: 'letter' },
  box: { ride: 'ride', rest: 'coffee', throws: 'letter' },
  editions: { ride: 'ride', rest: 'coffee', throws: 'letter' },
  close: { ride: 'ride', rest: 'peace', throws: 'letter' },
};

/** The pictures it rides in, which have a second file facing left. */
export const TURNS = ['ride', 'delivery', 'flag', 'stamp', 'night'];

/** The frames of the `ride` strip; every other picture is one. */
export const RIDE_FRAMES = 6;

/** @param {string | undefined} chapter @returns {Role} */
export const roleOf = (chapter) => ROLES[chapter ?? 'hero'] ?? /** @type {Role} */ (ROLES.hero);

/** The file a picture is drawn from, facing a way: one with no left of its own keeps looking right. @param {string} name @param {number} facing */
export const fileOf = (name, facing) => (facing < 0 && TURNS.includes(name) ? `${name}-left` : name);
