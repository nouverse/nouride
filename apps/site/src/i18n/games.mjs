// @ts-check
/** What the page says around a game, the same for every one of them. A game's own words are in its folder. */

/** @typedef {typeof en} GamesCopy */

export const en = {
  about: 'The cat works for Nouride: a few AI agents on a box you own, that you talk to from your chat app.',
  what: 'What is Nouride?',
  other: 'Bahasa Indonesia',
  play: 'Play',
  loading: 'Starting the scooter…',
  failed: 'The game did not load. Try again or reload the page.',
  noscript: 'The game needs JavaScript, which is turned off in this browser.',
  score: 'Score',
  best: 'Best',
  pause: 'Pause',
  paused: 'Paused',
  sound: 'Sound',
  again: 'Play again',
  record: 'New best!',
  dare: 'Dare a friend',
  copied: 'Link copied',
  dared: 'Somebody scored {n}. Beat that.',
  beaten: 'You beat {n}!',
  stands: '{n} still stands.',
};

/** @type {GamesCopy} */
export const id = {
  about: 'Kucing ini kerja buat Nouride: beberapa agent AI di mesin punyamu sendiri, yang kamu ajak ngobrol dari aplikasi chat.',
  what: 'Nouride itu apa?',
  other: 'English',
  play: 'Main',
  loading: 'Nyalain skuter dulu…',
  failed: 'Gamenya gagal dimuat. Coba lagi atau muat ulang halaman.',
  noscript: 'Game ini butuh JavaScript, dan di browser ini JavaScript lagi mati.',
  score: 'Skor',
  best: 'Terbaik',
  pause: 'Jeda',
  paused: 'Dijeda',
  sound: 'Suara',
  again: 'Main lagi',
  record: 'Rekor baru!',
  dare: 'Tantang teman',
  copied: 'Link disalin',
  dared: 'Ada yang dapat {n}. Berani lewati?',
  beaten: 'Kamu lewati {n}!',
  stands: '{n} belum terkejar.',
};

/** @param {string | undefined} locale @returns {GamesCopy} */
export const gamesCopy = (locale) => (locale === 'id' ? id : en);
