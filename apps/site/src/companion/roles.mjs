// @ts-check
/**
 * What the cat is on its way with, chapter by chapter: the picture it rides in and the one it rests in.
 *
 * Each means what its pose means elsewhere (the design rules' table): the parcel is a message carried, the stamp an
 * approval, the headlight the night chapter's, the book what is remembered. A name is a file of `mascot/companion`,
 * which `landing/Companion.astro` turns into its address; a chapter is a section's `data-role`.
 *
 * @typedef {{ ride: string, rest: string }} Role
 */

/** @type {Readonly<Record<string, Role>>} */
export const ROLES = {
  hero: { ride: 'ride', rest: 'hello' },
  tour: { ride: 'ride', rest: 'lookout' },
  chats: { ride: 'delivery', rest: 'delivery' },
  missions: { ride: 'flag', rest: 'flag' },
  approvals: { ride: 'stamp', rest: 'stamp' },
  office: { ride: 'night', rest: 'night' },
  learn: { ride: 'ride', rest: 'book' },
  play: { ride: 'ride', rest: 'peace' },
  box: { ride: 'ride', rest: 'coffee' },
  editions: { ride: 'ride', rest: 'coffee' },
  close: { ride: 'ride', rest: 'peace' },
};

/** The pictures it rides in, which have a second file facing left. */
export const TURNS = ['ride', 'delivery', 'flag', 'stamp', 'night'];

/** The frames of the `ride` strip; every other picture is one. */
export const RIDE_FRAMES = 6;

/** @param {string | undefined} chapter @returns {Role} */
export const roleOf = (chapter) => ROLES[chapter ?? 'hero'] ?? /** @type {Role} */ (ROLES.hero);

/** The file a picture is drawn from, facing a way: one with no left of its own keeps looking right. @param {string} name @param {number} facing */
export const fileOf = (name, facing) => (facing < 0 && TURNS.includes(name) ? `${name}-left` : name);
