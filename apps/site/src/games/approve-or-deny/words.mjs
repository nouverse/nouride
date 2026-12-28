// @ts-check
/**
 * The game's own words on the page. `{n}`, `{c}` and `{s}` are numbers the game puts in. What the agents ask is on the
 * cards (`cards.en.mjs`, `cards.id.mjs`).
 *
 * `why` has a line for each way the last server can burn, by the last answer, and one for a shift that was worked to its end.
 *
 * @typedef {import('../shared/game.mjs').Words} Words
 */

/** @type {Words} */
export const en = {
  meta: {
    title: 'Approve or Deny: a small game by Nouride',
    description: 'You are the boss, and the AI agents keep asking. Approve or deny twenty requests a shift, before three servers burn down. In your browser.',
  },
  how: { mouse: '→ approves, ← denies. Or drag the card.', finger: 'Swipe right to approve, left to deny.' },
  stage: 'The game. The right arrow approves, the left arrow denies. P pauses, and the card can still be read.',
  resume: 'Back to work',
  loading: 'Opening the office…',
  counts: {},
  acts: {},
  answers: { deny: 'Deny', approve: 'Approve' },
  lines: {
    lost: '{n} settled before the last server went.',
    clean: 'All {n} settled. Not a scratch on the servers.',
    won: '{n} of {c} settled, {s} servers still up.',
    one: '{n} of {c} settled, on the last server.',
  },
  dare: 'I scored {n} in Approve or Deny. Your turn:',
  why: {
    approved: 'One yes too many.',
    denied: 'One no too many.',
    late: 'Too slow, once too often.',
    won: 'The office still stands!',
  },
};

/** @type {Words} */
export const id = {
  meta: {
    title: 'Approve or Deny: game kecil dari Nouride',
    description: 'Kamu bosnya, dan para agent AI minta izin terus. Approve atau deny dua puluh permintaan per shift, sebelum tiga server habis kebakar. Langsung di browser.',
  },
  how: { mouse: '→ approve, ← deny. Atau geser kartunya.', finger: 'Geser kanan buat approve, kiri buat deny.' },
  stage: 'Gamenya. Panah kanan buat approve, panah kiri buat deny. P buat jeda, dan kartunya tetap bisa dibaca.',
  resume: 'Balik kerja',
  loading: 'Buka kantor dulu…',
  counts: {},
  acts: {},
  answers: { deny: 'Deny', approve: 'Approve' },
  lines: {
    lost: '{n} izin beres sebelum server terakhir kebakar.',
    clean: '{n} izin beres semua. Servernya masih mulus.',
    won: '{n} dari {c} izin beres, {s} server masih nyala.',
    one: '{n} dari {c} izin beres, pakai server terakhir.',
  },
  dare: 'Skorku {n} di Approve or Deny. Giliranmu:',
  why: {
    approved: 'Kebanyakan bilang iya.',
    denied: 'Kebanyakan bilang enggak.',
    late: 'Kelamaan mikir.',
    won: 'Kantornya masih berdiri!',
  },
};
