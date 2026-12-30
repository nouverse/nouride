/**
 * Comparing two versions, which is the whole of "is there something newer".
 *
 * Deliberately not a semver library. The only versions this ever sees are the ones this
 * project publishes — `0.3.2`, and a tag `v0.3.2` — and a dependency here would be a
 * dependency in a module whose entire point is having none.
 *
 * A pre-release sorts *below* the release of the same numbers, and two pre-releases are ordered as semver orders them.
 */

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  /** Everything after a `-`, or empty for a release. */
  prerelease: string;
}

/**
 * Accepts `1.2.3`, `v1.2.3`, `1.2.3-rc.1`. Returns null for anything else.
 *
 * Null rather than a zero version: a tag nobody can parse must not silently become
 * `0.0.0` and make every install look out of date.
 */
export function parseVersion(raw: string): ParsedVersion | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(raw.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? "",
  };
}

/** -1, 0 or 1 — `a` older, same, newer. */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): -1 | 0 | 1 {
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  if (a.prerelease === b.prerelease) return 0;
  // A release outranks any pre-release carrying the same numbers.
  if (a.prerelease === "") return 1;
  if (b.prerelease === "") return -1;
  return comparePrereleases(a.prerelease.split("."), b.prerelease.split("."));
}

/** Part by part, numbers as numbers and below words, fewer parts first: as text, `rc.10` was older than `rc.2`. */
function comparePrereleases(a: readonly string[], b: readonly string[]): -1 | 0 | 1 {
  for (let at = 0; at < Math.min(a.length, b.length); at += 1) {
    const [left, right] = [a[at]!, b[at]!];
    if (left === right) continue;
    const [leftNumber, rightNumber] = [/^\d+$/.test(left), /^\d+$/.test(right)];
    if (leftNumber !== rightNumber) return leftNumber ? -1 : 1;
    if (!leftNumber) return left < right ? -1 : 1;
    if (Number(left) !== Number(right)) return Number(left) < Number(right) ? -1 : 1;
  }
  return Math.sign(a.length - b.length) as -1 | 0 | 1;
}

/**
 * Is `candidate` newer than `current`?
 *
 * False when either is unparseable, which is the safe direction: an install that cannot
 * read one of the two numbers should report "no update" rather than offer to replace
 * itself on the strength of a string it did not understand.
 */
export function isNewer(current: string, candidate: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(candidate);
  if (!a || !b) return false;
  return compareVersions(b, a) === 1;
}

/** Whether the two name one version, a tag's `v` aside. False when either is unparseable, as above. */
export function isSameVersion(one: string, other: string): boolean {
  const a = parseVersion(one);
  const b = parseVersion(other);
  return a !== null && b !== null && compareVersions(a, b) === 0;
}
