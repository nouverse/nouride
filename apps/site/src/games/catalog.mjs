// @ts-check
/**
 * The site's games, once. The page that lists them, the links to each, their addresses in both languages, the sitemap and
 * the previews are all made of this: a new game is one entry here and one folder beside it, named as its address.
 *
 * Plain data, read by `astro.config.mjs` and the tests too: nothing of a game's own code is loaded by reading it.
 *
 * @typedef {import('./shared/game.mjs').Locale} Locale
 *
 * @typedef {object} Entry
 * @property {string} id    Its address under `/play/`, and its folder.
 * @property {Record<Locale, string>} name
 * @property {Record<Locale, string>} line  What you do in it.
 * @property {string} picture  On the list: in its folder, one by `day` and one by `night`, drawn by the game itself (`apps/site/scripts/draw-games.ts`).
 * @property {string} best  Where a browser keeps its best score.
 */

/** @type {readonly Entry[]} */
export const GAMES = [
  {
    id: 'approve-or-deny',
    name: { en: 'Approve or Deny', id: 'Approve or Deny' },
    line: {
      en: 'The agents ask, you decide. Three mistakes, and the servers are gone.',
      id: 'Para agent minta izin, kamu yang mutusin. Tiga kali salah, servernya habis.',
    },
    picture: 'card-{when}.webp',
    best: 'nouride-approve-or-deny-best',
  },
  {
    id: 'special-delivery',
    name: { en: 'Special Delivery', id: 'Antar Pesan' },
    line: {
      en: 'Jump over what is broken, catch the messages, drop them in the mailbox.',
      id: 'Lompati yang rusak, tangkap pesannya, masukkan ke kotak surat.',
    },
    picture: 'card-{when}.webp',
    // It was the only game there was when browsers began to keep it.
    best: 'nouride-play-best',
  },
  {
    id: 'air-cat',
    name: { en: 'Air Cat', id: 'Air Cat' },
    line: {
      en: 'Throw parcels at bugs, spam and pop-ups, and put an old mainframe right.',
      id: 'Lempar paket ke bug, spam, dan pop-up, lalu bereskan mainframe tua.',
    },
    picture: 'card-{when}.webp',
    best: 'nouride-air-cat-best',
  },
];

/** The address of the list, or of a game on it, in a language. @param {string} locale @param {string} [id] */
export const playPath = (locale, id) => `/${locale === 'id' ? 'id' : 'en'}/play/${id ? `${id}/` : ''}`;

/** The game that had the list's address to itself, when it was the only one: a dare sent then still leads there. */
export const FIRST = 'special-delivery';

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
