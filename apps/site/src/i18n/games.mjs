// @ts-check
/** What the page says around a game, the same for every one of them. A game's own words are in its folder. */

/** @typedef {typeof en} GamesCopy */

export const en = {
  list: {
    title: 'Games',
    lead: 'Small games with the Nouride cat, right in your browser. Nothing to install, no account.',
    meta: { title: 'Games by Nouride', description: 'Small games with the Nouride cat, right in your browser. Nothing to install, no account.' },
  },
  all: 'All games',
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
  next: 'Or try {game}',
  record: 'New best!',
  dared: 'Somebody scored {n}. Beat that.',
  beaten: 'You beat {n}!',
  stands: '{n} still stands.',
  beat: 'Can you beat that?',
  share: 'Share',
  sheet: {
    title: 'Share your score',
    close: 'Close',
    size: 'Size',
    sizes: { story: 'Story', post: 'Post', square: 'Square' },
    save: 'Download',
    copy: 'Copy link',
    copied: 'Link copied',
    hint: 'The link dares a friend to beat {n}. A picture carries no link: in a Story, paste it into a link sticker.',
    refused: 'This browser did not take the picture. Download it and share it from there.',
    failed: 'The picture did not work out here. The link does:',
  },
};

/** @type {GamesCopy} */
export const id = {
  list: {
    title: 'Game',
    lead: 'Game kecil bareng kucing Nouride, langsung di browser. Gak perlu instal, gak perlu akun.',
    meta: { title: 'Game dari Nouride', description: 'Game kecil bareng kucing Nouride, langsung di browser. Gak perlu instal, gak perlu akun.' },
  },
  all: 'Semua game',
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
  next: 'Atau coba {game}',
  record: 'Rekor baru!',
  dared: 'Ada yang dapat {n}. Berani lewati?',
  beaten: 'Kamu lewati {n}!',
  stands: '{n} belum terkejar.',
  beat: 'Bisa lewati ini?',
  share: 'Bagikan',
  sheet: {
    title: 'Bagikan skormu',
    close: 'Tutup',
    size: 'Ukuran',
    sizes: { story: 'Story', post: 'Post', square: 'Kotak' },
    save: 'Unduh',
    copy: 'Salin link',
    copied: 'Link disalin',
    hint: 'Link-nya nantang teman buat lewati {n}. Gambar gak bawa link: di Story, tempel link-nya di stiker link.',
    refused: 'Browser ini gak mau terima gambarnya. Unduh dulu, lalu bagikan dari situ.',
    failed: 'Gambarnya gagal dibuat di sini. Link-nya tetap jalan:',
  },
};

/** @param {string | undefined} locale @returns {GamesCopy} */
export const gamesCopy = (locale) => (locale === 'id' ? id : en);
