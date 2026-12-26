// @ts-check
/** The words of the page for an address that leads nowhere (`components/Lost.astro`). */

/** @typedef {typeof en} LostCopy */

export const en = {
  title: 'This address leads nowhere',
  description: 'There is no page at this address.',
  lead: 'The page may have moved, or the link has a typo in it. The cat has checked the map twice.',
  near: 'Did you mean one of these?',
  start: 'Or start from here',
  search: 'The search at the top of this page covers the whole manual.',
  /** The pages it always offers, by their address after the language. */
  links: { '': 'The front page', 'docs/start/install/': 'Install Nouride', 'docs/start/troubleshooting/': 'When it does not work' },
  game: 'Lost anyway? Deliver a few messages',
};

/** @type {LostCopy} */
export const id = {
  title: 'Alamat ini gak ke mana-mana',
  description: 'Gak ada halaman di alamat ini.',
  lead: 'Halamannya mungkin udah pindah, atau link-nya salah ketik. Kucingnya udah cek peta dua kali.',
  near: 'Maksudmu salah satu ini?',
  start: 'Atau mulai dari sini',
  search: 'Pencarian di atas halaman ini mencakup seluruh panduan.',
  links: { '': 'Halaman depan', 'docs/start/install/': 'Pasang Nouride', 'docs/start/troubleshooting/': 'Kalau belum jalan' },
  game: 'Mumpung nyasar, antar pesan dulu',
};

/** @param {string | undefined} locale @returns {LostCopy} */
export const lostCopy = (locale) => (locale === 'id' ? id : en);
