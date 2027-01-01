/**
 * What an amount of NOU costs. Nouverse sells its credit at two fixed prices, one in dollars and one in rupiah that is
 * set for Indonesia. Neither is the other at an exchange rate, so no amount is worked out from the other one, and nothing
 * that reads as a rate ("≈", "/") stands between the two.
 *
 * What one NOU costs is Nouverse's to say: its last word that was read here, and before any the release's own copy.
 */

import type { LicenseStatus, NouRate } from "@nouride/wire";
import { CARRIED } from "./release-copy";

export const rateNow = ({ rate }: Pick<LicenseStatus, "rate">): NouRate => rate ?? CARRIED.rate;

/** Nouverse's own page about it. */
export const ABOUT_NOU = "https://www.nouverse.com/credits";

/** `1000` as `1,000`: a whole number that may hold more digits than a number does. */
export const grouped = (credits: string): string => BigInt(credits).toLocaleString("en-US");

/** `500` as `$50`, and `505` as `$50.50`: cents only where there are any. */
export function dollars(credits: string, { USD }: NouRate): string {
  const cents = BigInt(credits) * BigInt(USD);
  const rest = cents % 100n;
  return `$${(cents / 100n).toLocaleString("en-US")}${rest === 0n ? "" : `.${String(rest).padStart(2, "0")}`}`;
}

/** `500` as `Rp500.000`: with dots, as it is written in Indonesia. */
export const rupiah = (credits: string, { IDR }: NouRate): string => `Rp${(BigInt(credits) * BigInt(IDR)).toLocaleString("id-ID")}`;
