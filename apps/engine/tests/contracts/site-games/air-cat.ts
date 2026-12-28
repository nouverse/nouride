/** Air Cat's rules and level for its tests, with no screen, and the open sky they are flown in. */

import { join } from "node:path";
import { SITE } from "./page.ts";

export const GAME = join(SITE, "src/games/air-cat");

export type Spot = { x: number; y: number };
export type Weapon = "parcel" | "letter" | "pigeon" | "stamp";
export type Goods = "letter" | "pigeon" | "stamp" | "bomb" | "heart";
export type Arrival = { kind: string; at: number; y: number; line?: number; holds?: Goods; speed?: number };
export type Foe = Arrival & Spot & { id: number; age: number; middle: number; hp: number; thrown: number; hurt: number; free?: boolean; hold?: number; sway?: number };
export type Dart = Spot & { kind: string; vx: number; vy: number; pull: number; r: number; age: number };
export type Shot = Spot & { kind: Weapon; vx: number; vy: number; age: number; met: number[] };
export type Boss = Spot & { hp: number; age: number; act: string; since: number; turn: number; lanes: number[]; calm: boolean };
export interface Run {
  mode: "ready" | "flying" | "lost" | "won";
  time: number;
  over: number;
  speed: number;
  distance: number;
  cat: Spot & { vx: number; vy: number };
  aim: Spot;
  back: number;
  held: Record<"left" | "right" | "up" | "down", boolean>;
  hearts: number;
  bombs: number;
  safe: number;
  weapon: Weapon;
  left: number;
  load: number;
  shots: Shot[];
  foes: Foe[];
  darts: Dart[];
  crates: Array<Spot & { holds: Goods; from: number; age: number; free?: boolean }>;
  boss: Boss | null;
  next: number;
  fixed: number;
  points: number;
  hit: string | null;
  happened: Array<Spot & { what: string; count: number; of?: string }>;
}
export interface Rules {
  STEP: number;
  START: Spot;
  BOUNDS: Record<"left" | "right" | "top" | "bottom", number>;
  BODY: number;
  HEARTS: { first: number; most: number };
  LASTS: { long: number; ends: number };
  SAFE: number;
  SPEED: number;
  BOMBS: { first: number; most: number };
  BLAST: { r: number; long: number; hurts: number };
  WHEELS: number;
  WORTH: Record<"crate" | "line" | "boss" | "heart" | "bomb" | "second", number>;
  newRun: () => Run;
  aimAt: (run: Run, x: number, y: number) => void;
  steer: (run: Run, x: number, y: number) => void;
  reachBack: (run: Run, edge: number) => void;
  bomb: (run: Run) => void;
  step: (run: Run) => void;
  darkness: (run: { time: number }) => number;
}
export interface Nature {
  hp: number;
  points: number;
  w: number;
  h: number;
  way: (foe: Partial<Foe>, age: number) => [number, number];
  throws?: { first: number; every: number; many: number };
}

export const rules = { ...(await import(join(GAME, "rules.mjs"))), ...(await import(join(GAME, "goods.mjs"))) } as Rules;
export const { FOES, WARNS, warning, dart } = (await import(join(GAME, "foes.mjs"))) as { FOES: Record<string, Nature>; WARNS: number; warning: (foe: Foe) => number; dart: (kind: string, x: number, y: number, vx: number, vy: number) => Dart };
export const { WEAPONS } = (await import(join(GAME, "weapons.mjs"))) as { WEAPONS: Record<Weapon, { every: number; hurts: number; fast: number; turns: number[] }> };
export const { BOSS, LANES, LASH, lashes } = (await import(join(GAME, "boss.mjs"))) as { BOSS: { hp: number; x: number; w: number; h: number }; LANES: number[]; LASH: { from: number; to: number; wide: number }; lashes: (boss: Boss) => boolean };
export const { placeField } = (await import(join(GAME, "sky.mjs"))) as { placeField: (view: { left: number; top: number; w: number; h: number; scale: number }) => void };
export const { FIELD, GROUND, LEVEL, ROWS, STEPS, STORM, SUPPLY } = (await import(join(GAME, "level.mjs"))) as { FIELD: { w: number; h: number }; GROUND: number; LEVEL: Arrival[]; ROWS: number[]; STEPS: Array<{ name: string; from: number; comes: Arrival[] }>; STORM: number; SUPPLY: { after: number; holds: Goods[]; heights: number[] } };
export const { STEP, START, BOUNDS, BODY, LASTS, newRun, aimAt, bomb, step } = rules;
/** How many there are to begin with. */
export const HEARTS = rules.HEARTS.first;

/** A run under way in an empty sky, with nothing to throw, or with a weapon that does not run out: whoever is there is put there by the test. */
export function inOpenSky(weapon?: Weapon, at: Spot = START): Run {
  const run = newRun();
  run.mode = "flying";
  run.next = LEVEL.length;
  Object.assign(run.cat, at);
  Object.assign(run.aim, at);
  if (weapon) Object.assign(run, { weapon, left: Infinity });
  run.load = weapon ? 0 : Infinity;
  return run;
}
/** Flies on for a while. */
export function play(run: Run, seconds: number, each?: (run: Run) => void): Run {
  for (let t = 0; t < seconds; t += STEP) {
    each?.(run);
    step(run);
  }
  return run;
}
let born = 100;
/** Somebody who stays where it is put, as strong as it comes. */
export function put(run: Run, kind: string, x: number, y: number, hp = FOES[kind]!.hp): Foe {
  const { way } = FOES[kind]!;
  // So long ago it came that it is there now: a bug flies through, the others are held.
  const [speed, age] = [1e-9, 5];
  const foe: Foe = { kind, at: 0, y, middle: y, speed, sway: 0, hold: x, id: born++, age, x, hp, thrown: 99, hurt: 9 };
  run.foes.push(foe);
  if (kind === "bug" || kind === "popup") foe.speed = (way(foe, 0)[0] - x) / age;
  return foe;
}
export const told = (run: Run, what: string) => run.happened.filter((one) => one.what === what);
