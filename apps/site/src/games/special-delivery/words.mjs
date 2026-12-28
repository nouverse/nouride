// @ts-check
/**
 * The game's own words. `{n}` and `{m}` are numbers the game puts in.
 *
 * `why` has a line for everything on the road that can stop the cat, by its name in `level.mjs`.
 *
 * @typedef {import('../shared/game.mjs').Words} Words
 */

/** @type {Words} */
export const en = {
  meta: {
    title: 'Special Delivery: a small game by Nouride',
    description: 'Ride along with the Nouride cat: jump over cut cables, catch the messages, drop them in the mailbox. One button, in your browser.',
  },
  how: { mouse: 'Space or a click jumps. Hold it to jump higher.', finger: 'Tap to jump. Hold to jump higher.' },
  stage: 'The game. Space or the up arrow jumps, P pauses.',
  resume: 'Ride on',
  counts: { carried: 'Messages on board' },
  acts: {},
  lines: { result: '{n} messages delivered, {m} m ridden.', one: '1 message delivered, {m} m ridden.' },
  dare: 'I scored {n} in Special Delivery. Your turn:',
  why: {
    cable: 'Caught on a cut cable.',
    cone: 'The cone was there first.',
    barrier: 'Road closed. Now the cat knows.',
    server: 'Ran into a server that was down anyway.',
    bug: 'Stopped by a bug. It happens.',
    noSignal: 'Jumped right into a dead spot.',
  },
};

/** @type {Words} */
export const id = {
  meta: {
    title: 'Antar Pesan: game kecil dari Nouride',
    description: 'Ikut kucing Nouride naik skuter: lompati kabel putus, tangkap pesannya, masukkan ke kotak surat. Satu tombol, langsung di browser.',
  },
  how: { mouse: 'Tekan Space atau klik buat lompat. Tahan biar lebih tinggi.', finger: 'Ketuk buat lompat. Tahan biar lebih tinggi.' },
  stage: 'Gamenya. Space atau panah atas buat lompat, P buat jeda.',
  resume: 'Lanjut',
  counts: { carried: 'Pesan yang dibawa' },
  acts: {},
  lines: { result: '{n} pesan sampai, {m} m ditempuh.', one: '1 pesan sampai, {m} m ditempuh.' },
  dare: 'Skorku {n} di Antar Pesan. Giliranmu:',
  why: {
    cable: 'Nyangkut di kabel putus.',
    cone: 'Cone-nya udah di situ dari tadi.',
    barrier: 'Jalan ditutup. Sekarang kucingnya tahu.',
    server: 'Nabrak server yang memang lagi down.',
    bug: 'Dihentikan bug. Biasa.',
    noSignal: 'Lompat persis ke area tanpa sinyal.',
  },
};
