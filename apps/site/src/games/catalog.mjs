// @ts-check
/**
 * The site's games, once. The list page, the links to each, the languages' addresses, the sitemap and the previews are
 * all made of this: a new game is one entry here and one folder beside it, named as its address.
 *
 * Plain data, read by `astro.config.mjs` and the tests too: nothing of a game's own code is loaded by reading it.
 *
 * @typedef {import('./shared/game.mjs').Locale} Locale
 *
 * @typedef {object} Entry
 * @property {string} id    Its address under `/play/`, and its folder.
 * @property {Record<Locale, string>} name
 * @property {Record<Locale, string>} line  What you do in it.
 * @property {string} best  Where a browser keeps its best score.
 */

/** @type {readonly Entry[]} */
export const GAMES = [
  {
    id: 'special-delivery',
    name: { en: 'Special Delivery', id: 'Antar Pesan' },
    line: {
      en: 'Jump over what is broken, catch the messages, drop them in the mailbox.',
      id: 'Lompati yang rusak, tangkap pesannya, masukkan ke kotak surat.',
    },
    // It was the only game there was when browsers began to keep it.
    best: 'nouride-play-best',
  },
];

/** The game's address in a language. @param {string} locale */
export const playPath = (locale) => `/${locale === 'id' ? 'id' : 'en'}/play/`;

/** @param {string} id @returns {Entry} */
export function gameById(id) {
  const game = GAMES.find((one) => one.id === id);
  if (!game) throw new Error(`games/catalog.mjs has no game "${id}"`);
  return game;
}

/** The one after it, for a player who wants another. Nothing where there is no other. @param {string} id @returns {Entry | undefined} */
export function gameAfter(id) {
  const at = GAMES.findIndex((one) => one.id === id);
  const next = GAMES[(at + 1) % GAMES.length];
  return next?.id === id ? undefined : next;
}
