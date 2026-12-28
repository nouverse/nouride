// @ts-check
/**
 * The game's own words. `{n}`, `{p}` and `{h}` are numbers the game puts in.
 *
 * `why` has a line for everything that can hit the cat, by its name in the rules, and one for a run that was won.
 *
 * @typedef {import('../shared/game.mjs').Words} Words
 */

/** @type {Words} */
export const en = {
  meta: {
    title: 'Air Cat: a small game by Nouride',
    description: 'The Nouride cat takes off: parcels, letters, pigeons and a stamp against bugs, spam and pop-ups, and an old mainframe at the end. In your browser.',
  },
  how: { mouse: 'Fly with the mouse or the arrow keys. The cat throws by itself. Click or Space: a bomb. Esc: pause.', finger: 'Drag to fly. The cat throws by itself; the bomb is in the corner.' },
  stage: 'The game. The arrow keys fly, the cat throws by itself, Space drops a bomb, P pauses.',
  resume: 'Fly on',
  counts: { hearts: 'Hearts left' },
  lasts: { letter: 'Throwing letters for a while', pigeon: 'Throwing pigeons for a while', stamp: 'Throwing the stamp for a while' },
  acts: { bomb: 'Bomb' },
  lines: {
    way: '{n} put right, {p}% of the way to the mainframe.',
    there: '{n} put right, and {p}% of the mainframe.',
    won: '{n} put right, with {h} hearts left.',
    just: '{n} put right, on the last heart.',
  },
  dare: 'I scored {n} in Air Cat. Your turn:',
  why: {
    bug: 'Flew into a bug. It happens.',
    popup: 'Closed by a pop-up. Usually it is the other way round.',
    drone: 'Bumped into a drone full of spam.',
    server: 'That server was in a bad mood already.',
    spark: 'One spark too many.',
    plug: 'Hit by a flying plug.',
    lash: 'Tripped over a cable, in mid-air.',
    boss: 'Too close to the old mainframe.',
    won: 'The mainframe is back up!',
  },
};

/** @type {Words} */
export const id = {
  meta: {
    title: 'Air Cat: game kecil dari Nouride',
    description: 'Kucing Nouride terbang: paket, surat, merpati, dan stempel lawan bug, spam, dan pop-up, lalu mainframe tua di ujungnya. Langsung di browser.',
  },
  how: { mouse: 'Terbang pakai mouse atau tombol panah, lemparnya otomatis. Klik atau Space buat bom, Esc buat jeda.', finger: 'Geser buat terbang, lemparnya otomatis. Bomnya di pojok.' },
  stage: 'Gamenya. Tombol panah buat terbang, lemparnya otomatis, Space buat bom, P buat jeda.',
  resume: 'Terbang lagi',
  counts: { hearts: 'Sisa nyawa' },
  lasts: { letter: 'Sementara melempar surat', pigeon: 'Sementara melempar merpati', stamp: 'Sementara melempar stempel' },
  acts: { bomb: 'Bom' },
  lines: {
    way: '{n} dibereskan, {p}% jalan ke mainframe.',
    there: '{n} dibereskan, plus {p}% mainframe-nya.',
    won: '{n} dibereskan, sisa {h} nyawa.',
    just: '{n} dibereskan, pakai nyawa terakhir.',
  },
  dare: 'Skorku {n} di Air Cat. Giliranmu:',
  why: {
    bug: 'Nabrak bug. Biasa.',
    popup: 'Ditutup pop-up. Biasanya kebalik.',
    drone: 'Nabrak drone penuh spam.',
    server: 'Server yang itu memang lagi emosi.',
    spark: 'Kena percikan sekali kebanyakan.',
    plug: 'Kena colokan terbang.',
    lash: 'Kesandung kabel, di udara.',
    boss: 'Kedekatan sama mainframe tua.',
    won: 'Mainframe-nya nyala lagi!',
  },
};
