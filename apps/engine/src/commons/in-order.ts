/**
 * Whether a text holds each of these, one behind the other: `curl` and, behind it, `tar`.
 *
 * As one pattern (`curl[^;]*tar`) the second is looked for again from every place the first stands, so the work grows with
 * the square of a text that says the first often, and nothing can stop a pattern once it runs in the daemon's one thread.
 */
export function holdsInOrder(text: string, ...parts: readonly RegExp[]): boolean {
  let rest = text;
  for (const part of parts) {
    const found = part.exec(rest);
    if (!found) return false;
    rest = rest.slice(found.index + found[0].length);
  }
  return true;
}
