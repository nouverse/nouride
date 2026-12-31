// @ts-check
/**
 * The game on a canvas: the sky, the town far below, who is up there, and the cat.
 *
 * Units are the rules' own: the field from its upper left corner, down as a canvas has it. What does harm has points and
 * a peach glow, what helps hangs from a parachute in a mint one: told apart by shape, and then by colour.
 *
 * @typedef {import('./rules.mjs').Run} Run
 * @typedef {import('../shared/view.mjs').View} View
 * @typedef {Record<'cat' | 'things' | 'mainframe', HTMLImageElement | ImageBitmap>} Pictures
 * @typedef {{ x: number, y: number, vx: number, vy: number, left: number, life: number, size: number, text?: string, piece?: Piece }} Bit  Something small that comes and goes: a puff, a number, a tick.
 * @typedef {keyof typeof PIECES} Piece
 */

import { createBackdrop, createSky } from '../shared/backdrop.mjs';
import { HILLS, TOWN, canvasBrush } from '../shared/town.mjs';
import { sheet } from '../shared/view.mjs';
import { BOSS, LASH } from './boss.mjs';
import { FOES, warning } from './foes.mjs';
import { FIELD, GROUND } from './level.mjs';
import { BLAST, SAFE, THROWN, WHEELS } from './rules.mjs';
import { CLOUDS, DASHES, FAR, LIGHT } from './sky.mjs';

/** The sheet of things: how many across, a cell in pixels; and of each piece its cell, and how many units that cell is wide. */
const ACROSS = 5;
const CELL = 200;
const PIECES = {
  bug: { at: 0, wide: 62 },
  drone: { at: 1, wide: 86 },
  server: { at: 2, wide: 104 },
  popup: { at: 3, wide: 84 },
  plug: { at: 4, wide: 66 },
  spark: { at: 5, wide: 50 },
  parcel: { at: 6, wide: 58 },
  letter: { at: 7, wide: 62 },
  pigeon: { at: 8, wide: 62 },
  glide: { at: 9, wide: 62 },
  stamp: { at: 10, wide: 74 },
  crate: { at: 11, wide: 88 },
  bomb: { at: 12, wide: 58 },
  heart: { at: 13, wide: 52 },
  tick: { at: 14, wide: 60 },
};
/** Where a piece is on the sheet. @param {Piece} name */
const cellOf = (name) => ({ x: (PIECES[name].at % ACROSS) * CELL, y: Math.floor(PIECES[name].at / ACROSS) * CELL });
/** Of the crate's cell, the parachute and its cords. */
const CHUTE = { x: 26, y: 2, w: 148, h: 104 };

/** Its cords go on to the cat from where the picture of them ends: so far to either side of its middle there, and so far here. */
const CORDS = [[33, 13.5], [22, 10.7], [8.5, 4.6]];

/** The strip of the cat: a pose in pixels, how large that is here, and the middle between its wheels in it. */
const POSE = { w: 245, h: 277, units: 0.316, wheels: { x: 148, y: 234 } };
/** Of each pose its place in the strip, how it leans of itself, and where its rocket ends, from the middle of the cat. */
const POSES = {
  level: { at: 0, leans: 0, end: [-39, 13] },
  climbing: { at: 1, leans: -0.19, end: [-42, 23] },
  diving: { at: 2, leans: 0.22, end: [-32, 5] },
  hit: { at: 3, leans: -0.23, end: [-42, 23] },
  won: { at: 4, leans: 0, end: [-40, 11] },
  throwing: { at: 5, leans: 0, end: [-39, 12] },
};
/** So much of the street is to be seen under a cat that came down there, and so much room it has at its back. */
const STREET = 26;
const BACK = 56;

/** The mainframe: a picture in pixels, how large that is here, and its middle in it. */
const FRAME = { w: 416, h: 560, units: 0.44, middle: { x: 196, y: 236 } };

/** A haze: the sky once more, thin at its left end. It is so smooth that it needs few pixels, and is made again only as the light changes. */
function createHaze() {
  const [w, h] = [64, 128];
  const pen = sheet(w, h);
  const sky = createSky(pen);
  const thin = pen.createLinearGradient(0, 0, w, 0);
  for (const [at, seen] of /** @type {const} */ ([[0, 0], [0.4, 0.5], [1, 0.92]])) thin.addColorStop(at, `rgba(0, 0, 0, ${seen})`);
  const was = { dark: -1, high: 0 };
  return {
    /** @param {number} dark @param {number} high  How much sky there is over the ground, in the town's units. */
    at(dark, high) {
      const same = dark === was.dark || (dark > 0 && dark < 1 && Math.abs(dark - was.dark) < 0.01);
      if (same && high === was.high) return pen.canvas;
      Object.assign(was, { dark, high });
      pen.globalCompositeOperation = 'source-over';
      pen.setTransform(1, 0, 0, h / high, 0, h);
      sky(dark, { left: 0, top: -high, w, h: high });
      pen.globalCompositeOperation = 'destination-in';
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.fillStyle = thin;
      pen.fillRect(0, 0, w, h);
      return pen.canvas;
    },
  };
}

/**
 * @param {View} on  Its `left` and `top` say where the field lies on the canvas.
 * @param {Pictures} pictures
 * @param {boolean} calm  No shaking and nothing that flickers: the reader asked for less motion.
 * @param {number} [far]  How large the mainframe is beside the cat: a picture may have it further off.
 */
export function createScene({ pen, view }, pictures, calm, far = 1) {
  const brush = canvasBrush(pen);
  const town = createBackdrop(pen, [HILLS, TOWN, CLOUDS]);
  const haze = createHaze();
  /** @type {Bit[]} */
  let bits = [];
  let shake = 0;
  let lean = 0;
  /** Where the top of the stage is by now. */
  let top = view.top;
  /** Seconds since it was hit, and since it threw a bomb. */
  const since = { hit: 9, bomb: 9, puff: 0 };
  const { dot } = brush;

  /** A piece of the sheet, by its middle. @param {Piece} name @param {number} x @param {number} y @param {{ turn?: number, size?: number, flip?: boolean }} [how] */
  const put = (name, x, y, { turn = 0, size = 1, flip = false } = {}) => {
    const cell = cellOf(name);
    const across = PIECES[name].wide * size;
    pen.save();
    pen.translate(x, y);
    if (turn) pen.rotate(turn);
    if (flip) pen.scale(1, -1);
    pen.drawImage(pictures.things, cell.x, cell.y, CELL, CELL, -across / 2, -across / 2, across, across);
    pen.restore();
  };
  /** A soft round light behind something. @param {number} x @param {number} y @param {number} r @param {string} colour @param {number} seen */
  const glow = (x, y, r, colour, seen) => {
    pen.fillStyle = colour;
    pen.globalAlpha = seen * 0.5;
    dot(x, y, r);
    pen.globalAlpha = seen;
    dot(x, y, r * 0.78);
    pen.globalAlpha = 1;
  };

  /** @param {number} dark @param {number} distance */
  const drawBack = (dark, distance) => {
    pen.save();
    pen.translate(0, GROUND);
    pen.scale(FAR, FAR);
    const stage = { left: view.left / FAR, top: (top - GROUND) / FAR, w: view.w / FAR, h: (GROUND - top) / FAR + 1 };
    town.sky(dark, stage, view.light ? { ...LIGHT, x: view.light.x / FAR, y: (view.light.y - GROUND) / FAR } : { ...LIGHT, x: FIELD.w / FAR - LIGHT.x });
    town.pass(dark, distance, stage);
    const under = (top + view.h - GROUND) / FAR;
    if (under > 0) {
      town.both(dark, (paint) => {
        pen.fillStyle = paint.ground;
        pen.fillRect(stage.left, 0, stage.w, under + 2);
        pen.fillStyle = paint.edge;
        pen.fillRect(stage.left, 0, stage.w, 4);
        if (view.light) return;
        pen.fillStyle = paint.mark;
        const from = DASHES.first - ((distance * DASHES.pace) % DASHES.apart);
        for (let x = from; x < stage.w; x += DASHES.apart) brush.box(stage.left + x, 34, 56, 6, 3);
      });
    }
    pen.restore();
  };

  /** Beside the field it is hazy: who comes is seen coming, and what the cat throws goes no farther. @param {number} dark */
  const drawHaze = (dark) => {
    const from = FIELD.w + 8;
    const wide = view.left + view.w - from;
    if (wide > 20) pen.drawImage(haze.at(dark, (GROUND - top) / FAR), from, top, wide + 1, GROUND - top);
  };

  /** @param {Run} run @param {number} ahead @param {number} now */
  const drawCrates = (run, ahead, now) => {
    for (const crate of run.crates) {
      const x = crate.x - 78 * ahead;
      glow(x, crate.y, 52 + (calm ? 0 : Math.sin(now * 5) * 3), '#a5e6d0', 0.42);
      put('crate', x, crate.y, { turn: Math.sin(now * 1.9 + crate.from) * 0.05 });
      put(crate.holds, x, crate.y + 24, { size: 0.78 });
    }
  };

  /** @param {Run} run @param {number} ahead @param {number} now */
  const drawFoes = (run, ahead, now) => {
    for (const foe of run.foes) {
      const [x, y] = FOES[foe.kind].way(foe, foe.age + ahead);
      if (x > view.left + view.w + 60 || x < view.left - 60) continue;
      const warns = warning(foe);
      const jolt = foe.hurt < 0.12 ? 1 + 0.09 * (1 - foe.hurt / 0.12) : 1;
      if (foe.kind === 'bug') put('bug', x, y, { turn: Math.sin(now * 17 + foe.id) * 0.09, size: jolt });
      else if (foe.kind === 'popup') put('popup', x, y + Math.sin(now * 3 + foe.id) * 1.5, { size: jolt });
      else if (foe.kind === 'drone') {
        pen.fillStyle = '#8f8ba3';
        pen.globalAlpha = 0.5;
        for (const side of [-1, 1]) dot(x + side * 34.5, y - 29, calm ? 15 : 9 + 7 * Math.abs(Math.sin(now * 41 + side)), 2.4);
        pen.globalAlpha = 1;
        put('drone', x, y, { turn: Math.sin(now * 2.6 + foe.id) * 0.05, size: jolt });
        if (warns) {
          pen.strokeStyle = '#d8543c';
          pen.lineWidth = 3;
          pen.lineCap = 'round';
          for (const [i, r] of [11, 19, 27].entries()) {
            if (warns < (i + 1) / 3.2) continue;
            pen.beginPath();
            pen.arc(x - 14, y + 20, r, Math.PI * 0.82, Math.PI * 1.18);
            pen.stroke();
          }
        }
      } else put('server', x + (calm ? 0 : Math.sin(now * 62) * 2.4 * warns), y, { size: jolt + warns * 0.05 });
    }
  };

  /** @param {Run} run @param {number} now */
  const drawBoss = (run, now) => {
    const { boss } = run;
    if (!boss) return;
    const { middle, w, h } = FRAME;
    const units = FRAME.units * far;
    const jolt = calm || boss.calm ? 0 : Math.sin(now * 23) * 0.8;
    pen.drawImage(pictures.mainframe, boss.calm ? w : 0, 0, w, h, boss.x - middle.x * units + jolt, boss.y - middle.y * units, w * units, h * units);
    if (boss.calm) return;
    if (boss.act === 'fan' && boss.since < 0.7) {
      // It draws a breath.
      pen.strokeStyle = '#f08a6c';
      pen.lineWidth = 3.5;
      pen.globalAlpha = boss.since / 0.7;
      pen.beginPath();
      pen.arc(boss.x - 44, boss.y - 26, 46 - 34 * (boss.since / 0.7), 0, Math.PI * 2);
      pen.stroke();
      pen.globalAlpha = 1;
    }
    if (boss.act === 'swarm' && boss.since < 0.6) for (const [i, at] of [[-52, 40], [-66, 58], [-40, 66]].entries()) put('bug', boss.x + at[0], boss.y + at[1] + (calm ? 0 : Math.sin(now * 30 + i * 2) * 3), { size: 0.55 * (boss.since / 0.6) });
    const bar = { x: boss.x - 62, y: boss.y - BOSS.h / 2 - 44, w: 124, h: 9 };
    brush.dip('#8a83a3', 0.5);
    brush.box(bar.x, bar.y, bar.w, bar.h, 4.5);
    brush.dip('#f08a6c');
    if (boss.hp > 0) brush.box(bar.x, bar.y, Math.max(9, (bar.w * boss.hp) / BOSS.hp), bar.h, 4.5);
    pen.globalAlpha = 1;
  };

  /** A marked lane, and the cable that comes along it. @param {Run} run @param {number} now */
  const drawLash = ({ boss }, now) => {
    if (!boss || boss.calm || boss.act !== 'lash') return;
    const { since, lanes } = boss;
    // As far as the cat can go back, and a little beyond.
    const end = Math.min(0, view.left) - 20;
    for (const lane of lanes) {
      const from = boss.x - 52;
      if (since < LASH.from) {
        const near = Math.min(1, since / 0.2);
        pen.globalAlpha = near * 0.2;
        pen.fillStyle = '#f08a6c';
        pen.fillRect(end, lane - LASH.wide, from - end, LASH.wide * 2);
        pen.globalAlpha = near * 0.85;
        pen.strokeStyle = '#d8543c';
        pen.lineWidth = 3;
        pen.setLineDash([14, 12]);
        pen.lineDashOffset = calm ? 0 : now * 70;
        for (const side of [-1, 1]) {
          pen.beginPath();
          pen.moveTo(end, lane + side * LASH.wide);
          pen.lineTo(from, lane + side * LASH.wide);
          pen.stroke();
        }
        pen.setLineDash([]);
        pen.globalAlpha = 1;
        continue;
      }
      const out = since < LASH.to ? Math.min(1, (since - LASH.from) / 0.1) : Math.max(0, 1 - (since - LASH.to) / 0.25);
      if (!out) continue;
      const tip = from - (from - end + 10) * out;
      pen.lineCap = 'round';
      for (const [colour, wide] of /** @type {const} */ ([['#2a2536', 13], ['#6b6779', 7]])) {
        pen.strokeStyle = colour;
        pen.lineWidth = wide;
        pen.beginPath();
        pen.moveTo(boss.x - 20, boss.y + 86);
        pen.bezierCurveTo(boss.x - 60, boss.y + 110, boss.x - 30, lane, from - 30, lane);
        pen.lineTo(tip + 34, lane);
        pen.stroke();
      }
      // The plug at its end, without the cable it was drawn with.
      const plug = cellOf('plug');
      pen.drawImage(pictures.things, plug.x, plug.y, CELL * 0.68, CELL, tip - 16, lane - 40, 80 * 0.68, 80);
    }
  };

  /** What goes beyond the field thins out on the way to where it ends. @param {Run} run @param {number} ahead @param {number} now */
  const drawShots = (run, ahead, now) => {
    for (const shot of run.shots) {
      const x = shot.x + shot.vx * ahead;
      const y = shot.y + shot.vy * ahead;
      pen.globalAlpha = Math.max(0, Math.min(1, (THROWN - x) / (THROWN - FIELD.w)));
      const turn = Math.atan2(shot.vy, shot.vx);
      if (shot.kind === 'parcel') put('parcel', x, y, { turn: shot.age * 7 });
      else if (shot.kind === 'pigeon') put(Math.sin(now * 24 + shot.age) > 0 ? 'pigeon' : 'glide', x, y, { turn, flip: Math.abs(turn) > Math.PI / 2 });
      else put(shot.kind, x, y, { turn });
    }
    pen.globalAlpha = 1;
  };

  /** @param {Run} run @param {number} ahead */
  const drawDarts = (run, ahead) => {
    for (const dart of run.darts) {
      const x = dart.x + dart.vx * ahead;
      const y = dart.y + dart.vy * ahead;
      glow(x, y, dart.r + 9, '#f08a6c', 0.38);
      put(dart.kind, x, y, { turn: dart.age * (dart.kind === 'plug' ? -4.4 : 3) });
    }
  };

  /** @param {Run} run @param {number} ahead @param {number} now */
  const drawCat = (run, ahead, now) => {
    // Out of it, it goes with the wind, and not off the stage.
    const x = Math.max(run.mode === 'lost' ? view.left + BACK : -Infinity, run.cat.x + run.cat.vx * ahead);
    const y = run.cat.y + run.cat.vy * ahead;
    const name = run.mode === 'lost' || since.hit < 0.5 ? 'hit' : run.mode === 'won' ? 'won' : since.bomb < 0.4 ? 'throwing' : lean < -0.32 ? 'climbing' : lean > 0.32 ? 'diving' : 'level';
    const { at, leans, end } = POSES[name];
    // Nothing hits it for a while: it is there only half. By turns, or evenly for who wants it calm.
    const spared = run.mode === 'flying' && run.safe > 0 && run.safe < SAFE - 0.2;
    pen.save();
    pen.translate(x, y);
    if (run.mode === 'lost') {
      const open = Math.min(1, run.over / 0.35);
      const crate = cellOf('crate');
      pen.drawImage(pictures.things, crate.x + CHUTE.x, crate.y + CHUTE.y, CHUTE.w, CHUTE.h, -52 * open, -22 - 73 * open, 104 * open, 73 * open);
      pen.strokeStyle = '#3a2f3b';
      pen.lineWidth = 1.5;
      pen.beginPath();
      for (const [from = 0, to = 0] of CORDS) {
        for (const side of [-open, open]) {
          pen.moveTo(side * from, -22.4);
          pen.lineTo(side * to, 3);
        }
      }
      pen.stroke();
      pen.rotate(Math.sin(run.over * 1.8) * 0.06);
    } else {
      pen.rotate(lean * 0.26);
      // Each pose is drawn standing on the same wheels, so its own lean is taken out about them: about the middle of the cat the wheels swing, and all of it jumps as the pose changes.
      pen.translate(0, WHEELS);
      pen.rotate(name === 'hit' ? 0 : -leans);
      pen.translate(0, -WHEELS);
    }
    if (spared) pen.globalAlpha = calm || Math.sin(now * 40) > 0 ? 0.5 : 1;
    if (run.mode !== 'lost' && since.hit > 0.5) {
      const long = 15 + Math.max(-4, Math.min(12, run.cat.vx / 26)) + (calm ? 0 : Math.sin(now * 57) * 3.5);
      pen.save();
      pen.translate(end[0] ?? 0, end[1] ?? 0);
      pen.rotate(leans);
      for (const [colour, r, part] of /** @type {const} */ ([['#f08a6c', 6.5, 1], ['#ffd98a', 3.8, 0.6]])) {
        pen.fillStyle = colour;
        pen.beginPath();
        pen.moveTo(1, -r);
        pen.quadraticCurveTo(-long * part * 0.7, -r, -long * part, 0);
        pen.quadraticCurveTo(-long * part * 0.7, r, 1, r);
        pen.fill();
      }
      pen.restore();
    }
    const { w, h, units, wheels } = POSE;
    pen.drawImage(pictures.cat, at * w, 0, w, h, -wheels.x * units, WHEELS - wheels.y * units, w * units, h * units);
    pen.restore();
    pen.globalAlpha = 1;
  };
  /** @param {Run} run */
  const drawBlast = ({ blast }) => {
    if (!blast || blast.age > BLAST.long + 0.2) return;
    const part = Math.min(1, blast.age / 0.32);
    const r = BLAST.r * (1 - (1 - part) ** 3);
    const seen = 1 - Math.max(0, blast.age - 0.2) / (BLAST.long);
    pen.fillStyle = '#a5e6d0';
    pen.globalAlpha = 0.28 * seen;
    dot(blast.x, blast.y, r);
    pen.globalAlpha = seen;
    pen.strokeStyle = '#4fb897';
    pen.lineWidth = 6;
    pen.beginPath();
    pen.arc(blast.x, blast.y, r, 0, Math.PI * 2);
    pen.stroke();
    pen.globalAlpha = 1;
  };

  /** @param {number} dark */
  const drawBits = (dark) => {
    for (const bit of bits) {
      const left = bit.left / bit.life;
      if (bit.text) {
        pen.globalAlpha = Math.min(1, left * 2);
        pen.fillStyle = dark > 0.5 ? '#c5f0e0' : '#096550';
        pen.font = `500 ${bit.size}px Fredoka, Manrope, sans-serif`;
        pen.textAlign = 'center';
        pen.fillText(bit.text, bit.x, bit.y);
      } else if (bit.piece) {
        pen.globalAlpha = Math.min(1, left * 2.2);
        put(bit.piece, bit.x, bit.y, { size: bit.size * Math.min(1, 0.45 + (1 - left) * 3) });
      } else {
        pen.globalAlpha = left * 0.45;
        pen.fillStyle = dark > 0.5 ? '#b9b3d6' : '#ffffff';
        dot(bit.x, bit.y, bit.size * (1.7 - left));
      }
    }
    pen.globalAlpha = 1;
  };

  /** @param {number} x @param {number} y @param {number} many @param {number} fast @param {number} size */
  const puffs = (x, y, many, fast, size) => {
    for (let i = 0; i < many; i++) {
      const turn = (i / many) * Math.PI * 2 + 0.4;
      bits.push({ x, y, vx: Math.cos(turn) * fast, vy: Math.sin(turn) * fast, left: 0.32, life: 0.32, size });
    }
  };

  return {
    /** The canvas has another size, or shows it more sharply. */
    fit: () => town.fit(view.k * FAR),

    /** What just happened, as it is seen. @param {readonly import('./rules.mjs').Happening[]} happened */
    show(happened) {
      for (const { what, x, y, count, of } of happened) {
        if (what === 'met') puffs(x + (of === 'spark' || of === 'plug' ? 0 : 12), y, 3, 60, 4);
        if (what === 'fixed') {
          const large = of === 'server' ? 0.95 : of === 'bug' ? 0.5 : 0.68;
          puffs(x, y, large > 0.6 ? 7 : 4, 90, 7);
          bits.push({ x, y, vx: 0, vy: -34, left: 0.6, life: 0.6, size: large, piece: 'tick' });
        }
        if (what === 'line') bits.push({ x, y: y - 26, vx: 0, vy: -40, left: 1.1, life: 1.1, size: 24, text: `+${count}` });
        if (what === 'crate') {
          puffs(x, y, 8, 110, 6);
          bits.push({ x, y: y - 12, vx: 0, vy: -56, left: 1, life: 1, size: 1.15, piece: /** @type {Piece} */ (of) });
        }
        if (what === 'hit') {
          since.hit = 0;
          shake = calm ? 0 : 1;
          puffs(x, y, 9, 130, 8);
        }
        if (what === 'bomb') since.bomb = 0;
        if (what === 'lash') shake = calm ? 0 : Math.max(shake, 0.5);
        if (what === 'won') for (let i = 0; i < 9; i++) bits.push({ x: x - 96 + i * 24, y: y - 40 - (i % 3) * 22, vx: (i - 4) * 16, vy: -58 - (i % 2) * 30, left: 1.5 + (i % 3) * 0.2, life: 1.9, size: 0.62, piece: i % 2 ? 'heart' : 'tick' });
      }
    },

    /** One frame. @param {Run} run @param {number} ahead  Seconds since the last whole step. @param {number} seconds  Since the last frame. @param {number} now @param {number} dark */
    draw(run, ahead, seconds, now, dark) {
      since.hit += seconds;
      since.bomb += seconds;
      shake = Math.max(0, shake - seconds * 3);
      const wanted = run.mode === 'flying' ? Math.max(-1, Math.min(1, run.cat.vy / 300)) : 0;
      lean += (wanted - lean) * Math.min(1, seconds * 9);
      since.puff -= seconds;
      if (!calm && run.mode === 'flying' && seconds && since.puff <= 0) {
        since.puff = 0.09;
        bits.push({ x: run.cat.x - 56, y: run.cat.y + 14, vx: -run.speed * 0.7 - 30, vy: 6, left: 0.5, life: 0.5, size: 5 });
      }
      bits = bits.filter((bit) => (bit.left -= seconds) > 0);
      for (const bit of bits) {
        bit.x += bit.vx * seconds;
        bit.y += bit.vy * seconds;
      }
      // A wide stage shows no ground: it goes along with a cat that comes down there, no faster than that.
      top = run.mode === 'lost' ? Math.max(view.top, run.cat.y + run.cat.vy * ahead + WHEELS + STREET * Math.min(1, run.over) - view.h) : view.top;
      const jolt = shake * shake * 6;
      pen.setTransform(view.k, 0, 0, view.k, (Math.sin(now * 71) * jolt - view.left) * view.k, (Math.cos(now * 83) * jolt - top) * view.k);
      const flown = run.distance + run.speed * ahead;
      drawBack(dark, flown);
      drawLash(run, now);
      drawBoss(run, now);
      drawFoes(run, ahead, now);
      drawCrates(run, ahead, now);
      drawShots(run, ahead, now);
      drawBlast(run);
      drawCat(run, ahead, now);
      drawDarts(run, ahead);
      drawHaze(dark);
      drawBits(dark);
    },
  };
}
