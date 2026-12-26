// @ts-check
/** The words on the one control over the cat (`components/CatSwitch.astro`): the landing page's and the docs' alike. */

/** @typedef {typeof en} CatCopy */

export const en = {
  /** What the switch is for, as a screen reader says it, with "on" or "off" after it. */
  name: 'The cat comes along',
  /** What it says beside itself, turned on and turned off. */
  on: 'The cat comes along',
  off: 'The cat stays put',
};

/** @type {CatCopy} */
export const id = {
  name: 'Kucingnya ikut',
  on: 'Kucingnya ikut',
  off: 'Kucingnya diam di tempat',
};

/** @param {string | undefined} locale */
export const catCopy = (locale) => (locale === 'id' ? id : en);
