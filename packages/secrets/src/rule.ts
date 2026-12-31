/**
 * What a row of the registry is (`patterns.ts`), and how its examples are made.
 */

export type SecretTier = "certain" | "context" | "eager";

/** Text a rule must take, and exactly the part of it that is the secret. */
export interface SecretExample {
  text: string;
  value: string;
}

export interface SecretPattern {
  /** Stable, kebab-case: what a log line names. */
  id: string;
  /** What a person reads: "an OpenAI-style key". */
  label: string;
  tier: SecretTier;
  /** What `redact` writes in its place: `[redacted:<redactAs>]`. */
  redactAs: string;
  /** Global. A named group `value` is the secret part; without one, the whole match is. */
  pattern: RegExp;
  /** Whether a matched value is a credential — a context rule's half of the decision. */
  accept?: (value: string) => boolean;
  examples: readonly SecretExample[];
  /** Text nothing in the registry may take from a message. */
  nearMisses?: readonly string[];
}

const BASE62 = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A credential-shaped string of `length` after `prefix`, the same on every run — for the examples. */
export function sample(prefix: string, length: number, alphabet = BASE62): string {
  let seed = [...`${prefix}${length}${alphabet}`].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);
  let out = prefix;
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    out += alphabet[(seed >>> 8) % alphabet.length];
  }
  return out;
}

/** An example whose whole text is the secret. */
export const whole = (text: string): SecretExample => ({ text, value: text });

/** An example where only `value` is the secret, between what names it and what follows it. */
export const within = (before: string, value: string, after = ""): SecretExample => ({ text: before + value + after, value });
