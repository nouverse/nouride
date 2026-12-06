/**
 * A pack's own ceiling on its agent's `MEMORY.md`: `[memory] max_chars` in its `config.toml`.
 *
 * Absent stays absent, so an agent that never set one follows the default the day it changes.
 */

import { ConfigError, memoryMaxCharsRefusal } from "@nouride/shared";

/** The pack's ceiling as the agent's config holds it, or nothing where the pack does not say. Refused by its file and field. */
export function memoryCeilingOf(value: unknown, where: string): { memoryMaxChars?: number } {
  if (value === undefined || value === null) return {};
  const refusal = memoryMaxCharsRefusal(value, where);
  if (refusal) throw new ConfigError(refusal);
  return { memoryMaxChars: value as number };
}
