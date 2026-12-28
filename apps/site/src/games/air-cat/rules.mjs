// @ts-check
/**
 * The game's rules, apart from any screen: the cat, what it throws, who is in its way, and what counts.
 *
 * Everything is in the units of the field (`level.mjs`), and time goes in steps of one size. Nothing is thrown by dice:
 * the same hand makes the same run, on a phone and on a desk. Only the room behind the cat is the stage's: a wide one has
 * more of it (`reachBack`).
 *
 * @typedef {import('./boss.mjs').Boss} Boss
 * @typedef {import('./foes.mjs').Dart} Dart
 * @typedef {import('./foes.mjs').Flying & { free?: boolean }} Foe  `free`: worth nothing.
 * @typedef {import('./level.mjs').Goods} Goods
 * @typedef {import('./weapons.mjs').Shot} Shot
 * @typedef {import('./weapons.mjs').Weapon} Weapon
 * @typedef {{ holds: Goods, x: number, y: number, from: number, age: number, free?: boolean }} Crate  `free`: worth no points.
 * @typedef {'ready' | 'flying' | 'lost' | 'won'} Mode
 * @typedef {'throw' | 'met' | 'fixed' | 'line' | 'crate' | 'spent' | 'hit' | 'bomb' | 'dart' | 'lash' | 'storm' | 'won' | 'lost'} What
 * @typedef {{ what: What, x: number, y: number, count: number, of?: string }} Happening  What a step did, for the screen and the speaker.
 *
 * @typedef {object} Run
 * @property {Mode} mode
 * @property {number} time      Seconds flown.
 * @property {number} over      Seconds since it ended.
 * @property {number} distance  How far the town below went by.
 * @property {number} speed     Units a second.
 * @property {{ x: number, y: number, vx: number, vy: number }} cat
 * @property {{ x: number, y: number }} aim  Where it is wanted, and flies to.
 * @property {number} back      How far back it can go.
 * @property {Record<'left' | 'right' | 'up' | 'down', boolean>} held  The keys that are down.
 * @property {number} hearts
 * @property {number} bombs
 * @property {number} safe      Seconds left in which nothing can hit it.
 * @property {Weapon} weapon
 * @property {number} left      Seconds left of what it throws. Of parcels there is no end.
 * @property {number} load      Seconds until it throws again.
 * @property {number} throws    How many times it threw.
 * @property {Shot[]} shots
 * @property {Foe[]} foes
 * @property {Dart[]} darts
 * @property {Crate[]} crates
 * @property {number} without   Seconds it had only parcels for the mainframe, and nothing better on its way.
 * @property {number} sent      How many crates were sent up to it there.
 * @property {{ x: number, y: number, age: number } | null} blast  The last bomb.
 * @property {Boss | null} boss
 * @property {number} next      Who comes next (`LEVEL`).
 * @property {number} born      How many came: the name of the next.
 * @property {Record<string, number>} lines  How many are left of each line that was begun.
 * @property {number} fixed     How many were put right.
 * @property {number} points
 * @property {string | null} hit  What ended it.
 * @property {Happening[]} happened  Since somebody last read and emptied it.
 */

import { BOSS, LASH, lashes, newBoss, stepBoss } from './boss.mjs';
import { FOES } from './foes.mjs';
import { BOMBS, HEARTS, sendUp, take, wear } from './goods.mjs';
import { FIELD, GROUND, LEVEL, STORM } from './level.mjs';
import { WEAPONS, fly, launch } from './weapons.mjs';

/** One step, in seconds. */
export const STEP = 1 / 120;

/** Where the cat sets off, and as far as it goes: it is drawn whole there, on the smallest stage. On a wide one it goes farther back. */
export const START = { x: 86, y: 240 };
export const BOUNDS = { left: 46, right: 420, top: 44, bottom: 358 };
/** The part of it that can be hit, about its middle: much smaller than it is drawn, so a near miss is a miss. */
export const BODY = 15;
/** It catches a crate from this near. */
const REACH = { x: 50, y: 56 };

/** It is where it is wanted almost at once, and no faster than this; a held key moves that place at a steady pace. */
const FOLLOWS = 0.045;
const FASTEST = 1100;
const PUSHED = 330;

/** After a hit nothing hits it for a while: time to get away. */
export const SAFE = 2;
/** How far a bomb clears, for how long, and what it does to whoever is stronger than that. */
export const BLAST = { r: 235, long: 0.5, hurts: 12 };
/** What running into somebody does to them. */
const BUMP = 5;
/** What the cat throws goes so far: a little beyond the field, where it is hazy. */
export const THROWN = FIELD.w + 60;

/** Whoever comes is there so many seconds before the time: under way, where only a wide stage shows it. */
const AHEAD = 3.2;
/** How fast the town goes by. */
export const SPEED = 260;
/** From the middle of the cat down to its wheels. */
export const WHEELS = 36;
/** Where it ends up when it has won: beside what is said then. */
const REST = { x: 64, y: 300 };
/** How it comes down on the parachute every scooter has: slowly, and back a little with the wind. */
const FALLS = { x: -60, y: 74 };

/** What is worth something beside putting somebody right (`FOES`). */
export const WORTH = { crate: 20, line: 50, boss: 1000, heart: 200, bomb: 100, second: 10 };
/** A mainframe put right in less than this, in seconds, is worth more, for every second less. */
const SWIFT = 75;

/** @returns {Run} */
export function newRun() {
  return {
    mode: 'ready', time: 0, over: 0, distance: 0, speed: SPEED,
    cat: { ...START, vx: 0, vy: 0 }, aim: { ...START }, back: BOUNDS.left, held: { left: false, right: false, up: false, down: false },
    hearts: HEARTS.first, bombs: BOMBS.first, safe: 0,
    weapon: 'parcel', left: 0, load: 0.6, throws: 0,
    shots: [], foes: [], darts: [], crates: [], without: 0, sent: 0, blast: null, boss: null,
    next: 0, born: 0, lines: {}, fixed: 0, points: 0, hit: null, happened: [],
  };
}

/** Whether somebody is on the field, or in the room behind it that the cat has: only there can they be hit, and be looked for. @param {Run} run @param {{ x: number, y: number }} it */
const onField = ({ back }, { x, y }) => x > back - BOUNDS.left && x < FIELD.w && y > 0 && y < FIELD.h;
/** Whether some stage still shows it: a narrow one may be very high, and nobody is taken away in plain sight. They come from the right. @param {{ x: number, y: number }} it */
const inSight = ({ x, y }) => x > -420 && y > -800 && y < 720;
/** @param {number} value @param {number} least @param {number} most */
const between = (value, least, most) => Math.max(least, Math.min(most, value));
/** The cat is wanted there: no farther than it goes. @param {Run} run @param {number} x @param {number} y */
export function aimAt(run, x, y) {
  if (run.mode !== 'flying') return;
  run.aim.x = between(x, run.back, BOUNDS.right);
  run.aim.y = between(y, BOUNDS.top, BOUNDS.bottom);
}
/** The stage begins there: the cat can go back to its edge, as near to it as on the smallest. @param {Run} run @param {number} edge */
export function reachBack(run, edge) {
  run.back = BOUNDS.left + Math.min(0, edge);
  aimAt(run, run.aim.x, run.aim.y);
}
/** So much farther than it was wanted. @param {Run} run @param {number} x @param {number} y */
export const steer = (run, x, y) => aimAt(run, run.aim.x + x, run.aim.y + y);

/** @param {Run} run @param {What} what @param {{ x: number, y: number }} at @param {number} [count] @param {string} [of] */
const tell = (run, what, { x, y }, count = 0, of) => run.happened.push({ what, x, y, count, of });
/** @param {Run} run */
export const isOver = (run) => run.mode === 'lost' || run.mode === 'won';

/** Somebody is put right. What the cat threw is still under way when it is out of it, and counts no more. @param {Run} run @param {Foe} foe */
function putRight(run, foe) {
  foe.hp = 0;
  if (run.mode === 'lost') {
    tell(run, 'fixed', { x: foe.x, y: foe.y }, 0, foe.kind);
    return;
  }
  run.fixed++;
  const points = foe.free ? 0 : FOES[foe.kind].points;
  run.points += points;
  tell(run, 'fixed', { x: foe.x, y: foe.y }, points, foe.kind);
  if (foe.line === undefined) return;
  const name = String(foe.line);
  run.lines[name] = (run.lines[name] ?? LEVEL.filter((one) => 'line' in one && one.line === foe.line).length) - 1;
  if (run.lines[name]) return;
  run.points += WORTH.line;
  tell(run, 'line', { x: foe.x, y: foe.y }, WORTH.line);
}
/** @param {Run} run @param {Foe} foe @param {number} much */
function strike(run, foe, much) {
  foe.hp -= much;
  foe.hurt = 0;
  if (foe.hp <= 0) putRight(run, foe);
}

/** The mainframe is up again, and with it everything it upset. @param {Run} run @param {Boss} boss */
function win(run, boss) {
  run.mode = 'won';
  boss.calm = true;
  boss.lanes = [];
  run.darts = [];
  for (const foe of run.foes) if (foe.hp > 0) putRight(run, Object.assign(foe, { free: true, line: undefined }));
  run.points += WORTH.boss + run.hearts * WORTH.heart + run.bombs * WORTH.bomb + Math.round(Math.max(0, SWIFT - boss.age)) * WORTH.second;
  tell(run, 'won', boss, run.points);
}
/** @param {Run} run @param {number} much */
function strikeBoss(run, much) {
  const { boss } = run;
  if (!boss || run.mode !== 'flying') return;
  boss.hp = Math.max(0, boss.hp - much);
  if (!boss.hp) win(run, boss);
}

/** @param {Run} run @param {string} by */
function hurt(run, by) {
  if (run.safe > 0 || run.mode !== 'flying') return;
  run.hearts--;
  run.safe = SAFE;
  tell(run, 'hit', run.cat, run.hearts, by);
  if (run.hearts > 0) return;
  run.mode = 'lost';
  run.hit = by;
  tell(run, 'lost', run.cat);
}

/** Clears what is near. @param {Run} run */
export function bomb(run) {
  if (run.mode !== 'flying' || !run.bombs || (run.blast && run.blast.age < BLAST.long)) return;
  run.bombs--;
  run.blast = { x: run.cat.x, y: run.cat.y, age: 0 };
  run.safe = Math.max(run.safe, BLAST.long + 0.3);
  tell(run, 'bomb', run.cat, run.bombs);
  const reached = run.foes.filter((foe) => foe.hp > 0 && foe.x < FIELD.w + 20 && Math.hypot(foe.x - run.cat.x, foe.y - run.cat.y) < BLAST.r + FOES[foe.kind].w / 2);
  for (const foe of reached) strike(run, foe, BLAST.hurts);
  const { boss } = run;
  if (boss && Math.hypot(Math.max(0, boss.x - BOSS.w / 2 - run.cat.x), Math.max(0, Math.abs(boss.y - run.cat.y) - BOSS.h / 2)) < BLAST.r) strikeBoss(run, BLAST.hurts);
}

/** @param {Run} run */
function moveCat(run) {
  const { cat, aim, held } = run;
  if (run.mode === 'lost') {
    const down = cat.y >= GROUND - WHEELS;
    cat.vx = down ? 0 : FALLS.x;
    cat.vy = down ? 0 : FALLS.y;
  } else {
    if (run.mode === 'won') {
      aim.x += (REST.x - aim.x) * 1.4 * STEP;
      aim.y += (REST.y - aim.y) * 1.4 * STEP;
    }
    const across = Number(held.right) - Number(held.left);
    const along = Number(held.down) - Number(held.up);
    const pace = PUSHED * (across && along ? Math.SQRT1_2 : 1) * STEP;
    if (across || along) steer(run, across * pace, along * pace);
    const [far, high] = [aim.x - cat.x, aim.y - cat.y];
    const pull = Math.min((1 - Math.exp(-STEP / FOLLOWS)) / STEP, FASTEST / Math.max(1, Math.hypot(far, high)));
    cat.vx = far * pull;
    cat.vy = high * pull;
  }
  cat.x += cat.vx * STEP;
  cat.y = Math.min(GROUND - WHEELS, cat.y + cat.vy * STEP);
}

/** @param {Run} run */
function throwing(run) {
  const { weapon } = run;
  if (wear(run, STEP)) tell(run, 'spent', run.cat, 0, weapon);
  run.load -= STEP;
  if (run.load > 0) return;
  run.load += WEAPONS[run.weapon].every;
  const from = { x: run.cat.x + 34, y: run.cat.y - 4 };
  run.shots.push(...launch(run.weapon, from, run.throws++));
  tell(run, 'throw', from, 0, run.weapon);
}

/** @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b @param {number} w @param {number} h  How near is touching. */
const near = (a, b, w, h) => Math.abs(a.x - b.x) < w && Math.abs(a.y - b.y) < h;
/** Whether a round thing touches one with corners. @param {{ x: number, y: number }} round @param {number} r @param {{ x: number, y: number }} box @param {{ w: number, h: number }} size */
const touches = (round, r, box, { w, h }) => Math.hypot(Math.max(0, Math.abs(round.x - box.x) - w / 2), Math.max(0, Math.abs(round.y - box.y) - h / 2)) < r;

/** What the cat threw, on its way and at whom it finds. @param {Run} run */
function moveShots(run) {
  const { boss } = run;
  const there = run.foes.filter((foe) => foe.hp > 0 && onField(run, foe));
  const wanted = boss && !boss.calm ? [...there, boss] : there;
  run.shots = run.shots.filter((shot) => {
    fly(shot, wanted, STEP);
    const { w, h, hurts } = WEAPONS[shot.kind];
    for (const foe of there) {
      const nature = FOES[foe.kind];
      if (foe.hp <= 0 || shot.met.includes(foe.id) || !near(shot, foe, (w + nature.w) / 2, (h + nature.h) / 2)) continue;
      strike(run, foe, hurts);
      tell(run, 'met', shot, 0, shot.kind);
      if (shot.kind !== 'stamp' || foe.hp > 0) return false;
      shot.met.push(foe.id);
    }
    if (boss && !boss.calm && near(shot, boss, (w + BOSS.w) / 2, (h + BOSS.h) / 2)) {
      strikeBoss(run, hurts);
      tell(run, 'met', shot, 0, shot.kind);
      return false;
    }
    return shot.x < THROWN && inSight(shot);
  });
}

/** A crate comes down: seen from so far away as whoever comes. @param {Run} run @param {{ holds: Goods, y: number }} what @param {number} age @param {boolean} [free] */
const letDown = (run, { holds, y }, age, free) => run.crates.push({ holds, x: FIELD.w + 400, y, from: y, age, free });

/** Whoever comes now. @param {Run} run */
function arrive(run) {
  for (let one = LEVEL[run.next]; one && one.at - AHEAD <= run.time; one = LEVEL[++run.next]) {
    const age = run.time - one.at;
    if (one.kind === 'crate') letDown(run, one, age);
    else run.foes.push({ ...one, id: run.born++, age, x: FIELD.w + 400, middle: one.y, hp: FOES[one.kind].hp, thrown: 0, hurt: 9 });
  }
  if (run.boss) {
    const more = sendUp(run, STEP, AHEAD, run.back - BOUNDS.left);
    // Worth nothing but what is in it: who takes longer with the mainframe would get the more points.
    if (more) letDown(run, more, -AHEAD, true);
    return;
  }
  if (run.time < STORM - AHEAD) return;
  run.boss = newBoss();
  tell(run, 'storm', run.boss);
}

/** @param {Run} run */
function moveFoes(run) {
  run.foes = run.foes.filter((foe) => {
    foe.age += STEP;
    foe.hurt += STEP;
    const { way, throws } = FOES[foe.kind];
    [foe.x, foe.y] = way(foe, foe.age);
    if (throws && run.mode === 'flying' && foe.hp > 0 && foe.thrown < throws.many && foe.age >= throws.first + foe.thrown * throws.every && onField(run, foe)) {
      run.darts.push(throws.dart(foe, run.cat));
      tell(run, 'dart', foe, 1, foe.kind);
      foe.thrown++;
    }
    return foe.hp > 0 && inSight(foe);
  });
  run.darts = run.darts.filter((dart) => {
    dart.age += STEP;
    dart.vy += dart.pull * STEP;
    dart.x += dart.vx * STEP;
    dart.y += dart.vy * STEP;
    const { blast } = run;
    if (blast && blast.age < BLAST.long && Math.hypot(dart.x - blast.x, dart.y - blast.y) < BLAST.r) {
      tell(run, 'met', dart, 0, dart.kind);
      return false;
    }
    return inSight(dart);
  });
}

/** Crates come down slowly, and are caught by being there. @param {Run} run */
function moveCrates(run) {
  run.crates = run.crates.filter((crate) => {
    crate.age += STEP;
    crate.x = FIELD.w + 50 - 78 * crate.age;
    crate.y = crate.from + 20 * crate.age + 14 * Math.sin(crate.age * 1.7);
    if (run.mode !== 'flying' || !near(crate, run.cat, REACH.x, REACH.y)) return inSight(crate);
    const points = crate.free ? 0 : WORTH.crate;
    run.points += points;
    take(run, crate.holds);
    tell(run, 'crate', crate, points, crate.holds);
    return false;
  });
}

/** Whom the cat runs into, and what runs into it. @param {Run} run */
function meet(run) {
  const { cat, boss } = run;
  for (const foe of run.foes) {
    if (foe.hp <= 0 || run.safe > 0 || !touches(cat, BODY, foe, FOES[foe.kind])) continue;
    strike(run, foe, BUMP);
    hurt(run, foe.kind);
  }
  run.darts = run.darts.filter((dart) => {
    if (run.safe > 0 || Math.hypot(dart.x - cat.x, dart.y - cat.y) >= BODY + dart.r) return true;
    hurt(run, dart.kind);
    return false;
  });
  if (!boss || boss.calm) return;
  if (lashes(boss) && cat.x < boss.x && boss.lanes.some((lane) => Math.abs(cat.y - lane) < LASH.wide + BODY)) hurt(run, 'lash');
  if (touches(cat, BODY, boss, BOSS)) hurt(run, 'boss');
}

/** One step of the run. Before it begins nothing moves. @param {Run} run */
export function step(run) {
  if (run.mode === 'ready') return;
  if (run.mode === 'flying') {
    run.time += STEP;
    // The wind drops as the storm comes.
    run.speed = SPEED * between((STORM + 1.5 - run.time) / 4, 0, 1);
    arrive(run);
  } else {
    run.over += STEP;
    run.speed *= Math.exp(-1.6 * STEP);
  }
  run.distance += run.speed * STEP;
  run.safe = Math.max(0, run.safe - STEP);
  if (run.blast) run.blast.age += STEP;
  moveCat(run);
  if (run.mode === 'flying') throwing(run);
  moveShots(run);
  moveFoes(run);
  moveCrates(run);
  if (run.boss) stepBoss(run, run.boss, STEP);
  if (run.mode === 'flying') meet(run);
}

/** How far the level is, from 0 to 1 where the mainframe stands. @param {Run} run */
export const wayTo = (run) => between(run.time / STORM, 0, 1);

/** How dark it is, from 0 by day to 1 at night: it gets dark on the way to the storm. @param {Run} run */
export function darkness({ time }) {
  const at = between((time - STORM * 0.6) / (STORM * 0.3), 0, 1);
  return at * at * (3 - 2 * at);
}
