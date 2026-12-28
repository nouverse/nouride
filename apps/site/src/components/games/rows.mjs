// @ts-check
/**
 * How wide each card of the list is, in sixths of a row, so that every row is full however many games there are: two to
 * a row, larger and first, as often as it takes for the rest to come out in rows of three.
 *
 * @param {number} count @returns {number[]}
 */
export function widths(count) {
  if (count === 1) return [6];
  const pairs = 2 * ((3 - (count % 3)) % 3);
  return Array.from({ length: count }, (_, i) => (i < pairs ? 3 : 2));
}
