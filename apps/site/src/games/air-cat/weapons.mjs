// @ts-check
/**
 * What the cat has on board. It never stops throwing it, straight ahead: aiming is being in the right place.
 *
 * @typedef {'parcel' | 'letter' | 'pigeon' | 'stamp'} Weapon
 * @typedef {{ kind: Weapon, x: number, y: number, vx: number, vy: number, age: number, met: number[] }} Shot  `met`: whom it went through already.
 * @typedef {{ x: number, y: number }} Spot
 */

/**
 * `every`: seconds from one throw to the next. `hurts`: how much a hit is worth. `w` and `h`: the part that hits.
 *
 * Parcels are quick and go straight. Letters leave three at a time, to the sides too. Pigeons find their way, and are
 * weak. A stamp is slow, large and heavy: it goes on through whatever it puts right.
 *
 * @type {Readonly<Record<Weapon, { every: number, hurts: number, w: number, h: number, fast: number, turns: readonly number[] }>>}
 */
export const WEAPONS = {
  parcel: { every: 1 / 7, hurts: 1, w: 26, h: 26, fast: 640, turns: [0] },
  letter: { every: 1 / 4, hurts: 1, w: 32, h: 22, fast: 580, turns: [-0.2, 0, 0.2] },
  pigeon: { every: 1 / 3.6, hurts: 1, w: 30, h: 28, fast: 400, turns: [-0.5, 0.5] },
  stamp: { every: 0.85, hurts: 12, w: 48, h: 54, fast: 340, turns: [0] },
};

/** How fast a pigeon turns, in radians a second, and how long it looks for somebody, in seconds. */
const TURNS = 5.5;
const LOOKS = 2.4;

/** One throw. Pigeons leave one at a time, to one side and then to the other. @param {Weapon} kind @param {Spot} from @param {number} count  How many throws there were. @returns {Shot[]} */
export function launch(kind, { x, y }, count) {
  const { fast, turns } = WEAPONS[kind];
  const now = kind === 'pigeon' ? [turns[count % turns.length] ?? 0] : turns;
  return now.map((turn) => ({ kind, x, y, vx: fast * Math.cos(turn), vy: fast * Math.sin(turn), age: 0, met: [] }));
}

/** On its way for `seconds`, and a pigeon toward the nearest there is. @param {Shot} shot @param {readonly Spot[]} foes @param {number} seconds */
export function fly(shot, foes, seconds) {
  shot.age += seconds;
  if (shot.kind === 'pigeon' && shot.age < LOOKS && foes.length) {
    const near = foes.reduce((best, foe) => (Math.hypot(foe.x - shot.x, foe.y - shot.y) < Math.hypot(best.x - shot.x, best.y - shot.y) ? foe : best));
    const now = Math.atan2(shot.vy, shot.vx);
    const off = Math.atan2(near.y - shot.y, near.x - shot.x) - now;
    // The shorter way round.
    const turn = Math.atan2(Math.sin(off), Math.cos(off));
    const to = now + Math.max(-TURNS * seconds, Math.min(TURNS * seconds, turn));
    const { fast } = WEAPONS.pigeon;
    shot.vx = fast * Math.cos(to);
    shot.vy = fast * Math.sin(to);
  }
  shot.x += shot.vx * seconds;
  shot.y += shot.vy * seconds;
}
