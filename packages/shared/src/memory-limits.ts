/**
 * The ceiling on an agent's own `MEMORY.md`: the number, where the warning starts, and why a pack's own is refused.
 * Apart from the config's types, since three things read it: the pack loader, `memory_write`, and the dashboard's list
 * of an agent's files.
 */

/**
 * How long an agent's own `MEMORY.md` may grow by its own writes, in characters, where its pack does not say
 * (`[memory] max_chars`).
 *
 * The whole file is in the system prompt of every request, an internal agent's and a coding CLI's alike, and nothing
 * held it: one grew to about 80,000 characters, some 20,000 tokens on every request. 32,000 is about 8,000 tokens:
 * room for what an agent that does many kinds of work has to keep, and a quarter of a small model's window at most.
 */
export const MEMORY_MAX_CHARS = 32_000;

/** From this share of the ceiling each write says how close the file is. */
export const MEMORY_NEAR_SHARE = 0.8;

/** A ceiling under this could not hold a starter file and a few sections: a typo, not a choice. */
export const MEMORY_MAX_CHARS_FLOOR = 4_000;

/** Why this ceiling is not allowed, or null when it is: the pack loader's rule. */
export function memoryMaxCharsRefusal(value: unknown, where: string): string | null {
  if (!Number.isInteger(value) || (value as number) < MEMORY_MAX_CHARS_FLOOR) {
    return `${where} must be a whole number of at least ${MEMORY_MAX_CHARS_FLOOR}, got ${JSON.stringify(value)}`;
  }
  return null;
}

/** The ceiling one agent's `MEMORY.md` is held to: its pack's own, else the default. */
export function memoryMaxCharsFor(agent: { config: { memoryMaxChars?: number } } | undefined): number {
  return agent?.config.memoryMaxChars ?? MEMORY_MAX_CHARS;
}
