/**
 * What NOU costs, written here and nowhere else. Nouverse sells its credit at two fixed prices, one in dollars and one
 * in rupiah that is set for Indonesia. Neither is the other at an exchange rate, so no amount is worked out from the
 * other one, and nothing that reads as a rate ("≈", "/") stands between the two.
 */

/** Of one NOU. */
const CENTS = 10n;
const RUPIAH = 1_000n;

/** Nouverse's own page about it. */
export const ABOUT_NOU = "https://www.nouverse.com/credits";

/** `1000` as `1,000`: a whole number that may hold more digits than a number does. */
export const grouped = (credits: string): string => BigInt(credits).toLocaleString("en-US");

/** `500` as `$50`, and `505` as `$50.50`: cents only where there are any. */
export function dollars(credits: string): string {
  const cents = BigInt(credits) * CENTS;
  const rest = cents % 100n;
  return `$${(cents / 100n).toLocaleString("en-US")}${rest === 0n ? "" : `.${rest}`}`;
}

/** `500` as `Rp500.000`: with dots, as it is written in Indonesia. */
export const rupiah = (credits: string): string => `Rp${(BigInt(credits) * RUPIAH).toLocaleString("id-ID")}`;
