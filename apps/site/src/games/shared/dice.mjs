// @ts-check
/** Dice that fall the same for the same run: `seed` is where they stand, and each roll moves it on. From 0 to 1. @param {{ seed: number }} run */
export function roll(run) {
  run.seed = (run.seed + 0x6d2b79f5) >>> 0;
  let t = run.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
