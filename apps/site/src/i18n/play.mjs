// @ts-check
/**
 * The game's words. `{n}` and `{m}` are numbers the game puts in.
 *
 * `hit` has a line for everything on the road that can stop the cat, by its name in `play/course.mjs`.
 */

/** @typedef {typeof en} PlayCopy */

export const en = {
  name: 'Special Delivery',
  meta: {
    title: 'Special Delivery: a small game by Nouride',
    description: 'Ride along with the Nouride cat: jump over cut cables, catch the messages, drop them in the mailbox. One button, in your browser.',
  },
  section: {
    title: 'They work. You play.',
    lead: 'A mission takes its time. Until it is done, help the cat bring the messages home.',
    link: 'Open it on its own page',
  },
  page: {
    lead: 'Jump over what is broken, catch the messages, drop them in the mailbox.',
    about: 'The cat works for Nouride: a few AI agents on a box you own, that you talk to from your chat app.',
    what: 'What is Nouride?',
    other: 'Bahasa Indonesia',
  },
  play: 'Play',
  loading: 'Starting the scooter…',
  failed: 'The game did not load. Try again or reload the page.',
  how: { mouse: 'Space or a click jumps. Hold it to jump higher.', finger: 'Tap to jump. Hold to jump higher.' },
  noscript: 'The game needs JavaScript, which is turned off in this browser.',
  stage: 'The game. Space or the up arrow jumps, P pauses.',
  score: 'Score',
  best: 'Best',
  carried: 'Messages on board',
  pause: 'Pause',
  paused: 'Paused',
  resume: 'Ride on',
  sound: 'Sound',
  again: 'Play again',
  record: 'New best!',
  result: '{n} messages delivered, {m} m ridden.',
  one: '1 message delivered, {m} m ridden.',
  dare: 'Dare a friend',
  dareText: 'I scored {n} in Special Delivery. Your turn:',
  copied: 'Link copied',
  dared: 'Somebody scored {n}. Beat that.',
  beaten: 'You beat {n}!',
  stands: '{n} still stands.',
  hit: {
    cable: 'Caught on a cut cable.',
    cone: 'The cone was there first.',
    barrier: 'Road closed. Now the cat knows.',
    server: 'Ran into a server that was down anyway.',
    bug: 'Stopped by a bug. It happens.',
    noSignal: 'Jumped right into a dead spot.',
  },
};

/** @type {PlayCopy} */
export const id = {
  name: 'Antar Pesan',
  meta: {
    title: 'Antar Pesan: game kecil dari Nouride',
    description: 'Ikut kucing Nouride naik skuter: lompati kabel putus, tangkap pesannya, masukkan ke kotak surat. Satu tombol, langsung di browser.',
  },
  section: {
    title: 'Mereka kerja. Kamu main.',
    lead: 'Misi butuh waktu. Sambil nunggu, bantu kucingnya antar pesan sampai tujuan.',
    link: 'Buka di halamannya sendiri',
  },
  page: {
    lead: 'Lompati yang rusak, tangkap pesannya, masukkan ke kotak surat.',
    about: 'Kucing ini kerja buat Nouride: beberapa agent AI di mesin punyamu sendiri, yang kamu ajak ngobrol dari aplikasi chat.',
    what: 'Nouride itu apa?',
    other: 'English',
  },
  play: 'Main',
  loading: 'Nyalain skuter dulu…',
  failed: 'Gamenya gagal dimuat. Coba lagi atau muat ulang halaman.',
  how: { mouse: 'Tekan Space atau klik buat lompat. Tahan biar lebih tinggi.', finger: 'Ketuk buat lompat. Tahan biar lebih tinggi.' },
  noscript: 'Game ini butuh JavaScript, dan di browser ini JavaScript lagi mati.',
  stage: 'Gamenya. Space atau panah atas buat lompat, P buat jeda.',
  score: 'Skor',
  best: 'Terbaik',
  carried: 'Pesan yang dibawa',
  pause: 'Jeda',
  paused: 'Dijeda',
  resume: 'Lanjut',
  sound: 'Suara',
  again: 'Main lagi',
  record: 'Rekor baru!',
  result: '{n} pesan sampai, {m} m ditempuh.',
  one: '1 pesan sampai, {m} m ditempuh.',
  dare: 'Tantang teman',
  dareText: 'Skorku {n} di Antar Pesan. Giliranmu:',
  copied: 'Link disalin',
  dared: 'Ada yang dapat {n}. Berani lewati?',
  beaten: 'Kamu lewati {n}!',
  stands: '{n} belum terkejar.',
  hit: {
    cable: 'Nyangkut di kabel putus.',
    cone: 'Cone-nya udah di situ dari tadi.',
    barrier: 'Jalan ditutup. Sekarang kucingnya tahu.',
    server: 'Nabrak server yang memang lagi down.',
    bug: 'Dihentikan bug. Biasa.',
    noSignal: 'Lompat persis ke area tanpa sinyal.',
  },
};

/** @param {string | undefined} locale @returns {PlayCopy} */
export const playCopy = (locale) => (locale === 'id' ? id : en);
