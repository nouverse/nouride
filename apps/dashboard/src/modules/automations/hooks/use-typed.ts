/**
 * A field's own copy of what a step holds, as it is typed: read back from the step, a line or a comma just begun would
 * be gone. Filled again when the step holds something these fields did not write last (a change applied or undone, one
 * made elsewhere): kept, the next key typed would write the old words back over it.
 */

import { useState } from "react";

/** `held`: what the step holds of it. `filled`: the field's copy of that. The writer is told what the step holds after. */
export function useTyped<T>(held: unknown, filled: () => T): [T, (typed: T, writes: unknown) => void] {
  const mark = (value: unknown): string => JSON.stringify(value ?? null);
  const [kept, setKept] = useState(() => ({ of: mark(held), typed: filled() }));
  if (kept.of !== mark(held)) setKept({ of: mark(held), typed: filled() });
  return [kept.typed, (typed, writes) => setKept({ of: mark(writes), typed })];
}
