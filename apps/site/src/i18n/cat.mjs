// @ts-check
/** The words round the cat: on its sign (`components/CatSign.astro`) and on its way back (`components/CatBack.astro`). */

/** @typedef {typeof en} CatCopy */

export const en = {
  /** What it holds up when the page stops: that it can be clicked. */
  sign: 'Click me!',
  /** What sends it home: to its road at the foot of the landing page, and to its corner in the docs. */
  toRoad: 'Back to the road',
  toCorner: 'Back to the corner',
};

/** @type {CatCopy} */
export const id = {
  sign: 'Klik aku!',
  toRoad: 'Balik ke jalan',
  toCorner: 'Balik ke pojok',
};

/** @param {string | undefined} locale */
export const catCopy = (locale) => (locale === 'id' ? id : en);
