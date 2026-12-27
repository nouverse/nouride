/**
 * The two editions as this release carries them, for the page of a Nouride that has never read the Vault, and what a NOU
 * cost at its release. The words and the pictures beside this file are written from the Vault for each release
 * (`scripts/release/license-copy.ts`), and hold no price of an edition: that is read there, or it is not said.
 */

import community from "./community.webp";
import pro from "./pro.webp";
import words from "./editions.json";

const carried = ({ url, description, benefits, alt }: (typeof words)["pro"], src: string) => ({ url, description, benefits, picture: { src, alt } });

export const CARRIED = { community: carried(words.community, community), pro: carried(words.pro, pro), rate: words.rate };
