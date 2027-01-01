/**
 * How many projects `lint:types` checks at once and what each may use, by what `tsc` was measured to take. Apart from
 * `check-types.ts`, which checks as it is loaded, so that a test can ask.
 */

/** The projects that take the most, each with its peak in MB, rounded up: these are started first, in this order. */
export const LONG_POLES: Readonly<Record<string, number>> = { "apps/engine": 2_400, "apps/dashboard/tests": 1_500, "apps/dashboard": 950 };
/** What every other project stays under. */
const ANY_OTHER = 600;

/**
 * As many as there are cores, while they fit into memory beside each other. The largest are started first, so the first
 * ones of the list together take the most that so many of them ever do.
 */
export function jobsThatFit(projects: readonly string[], cores: number, availableMb: number): number {
  let left = availableMb;
  let jobs = 0;
  while (jobs < Math.min(cores, projects.length)) {
    left -= LONG_POLES[projects[jobs]!] ?? ANY_OTHER;
    if (left < 0) break;
    jobs += 1;
  }
  return Math.max(1, jobs);
}

/**
 * What `tsc` is started with: a heap that the largest project fits into, the same on every machine. Left to itself Node
 * gives a process a quarter of the memory there is, and with 8 GB the engine's check ran out of it on one run and passed
 * on the next. What somebody set in `NODE_OPTIONS` comes after it, and is the one that holds.
 */
export function tscEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  return { ...env, NODE_OPTIONS: ["--max-old-space-size=3072", env.NODE_OPTIONS].filter(Boolean).join(" ") };
}
