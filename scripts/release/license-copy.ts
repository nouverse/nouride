#!/usr/bin/env bun
/**
 * The two editions as a release carries them: what the License page shows where the Vault cannot be read and never was
 * on that machine, so an install with no internet has a whole page. Written from the Vault for each release, once its
 * version is set:
 *
 *   bun run scripts/release/license-copy.ts
 *
 * The words go to `editions.json` and the pictures beside it, as WebP: a tenth of what the Vault has them in. There is no
 * price of an edition among them, as it would be as old as the release. What a NOU costs is there: it changes seldom, and
 * a page that never read it would have nothing to say of it. Where the Vault does not have it all, it says what is
 * missing and writes nothing.
 *
 * `publish.ts` refuses a release whose copy is not whole or is another release's. One that cannot wait for the Vault goes
 * out with the copy there is, by its version put in `editions.json` by hand.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createLicenseService, licenseServiceUrl, readRate, type LicenseService, type Offered } from "../../apps/engine/src/modules/license/client.ts";

const ROOT = new URL("../../", import.meta.url).pathname;
const COPY = "apps/dashboard/src/modules/license/release-copy";
const EDITIONS = ["community", "pro"] as const;
/** What a picture weighs is its bytes in every install: at this, one is about 60 KB, and looks as it does in the Vault. */
const QUALITY = 90;

/** An edition's words. `alt`: its picture's, which is `<edition>.webp`. */
interface Carried {
  url: string;
  description: string;
  benefits: string[];
  alt: string;
}
type Copy = Record<(typeof EDITIONS)[number], Carried> & { release: string; writtenAt: string; rate: NonNullable<Offered["rate"]> };

function readCopy(dir: string): Partial<Copy> | null {
  try {
    return JSON.parse(readFileSync(join(dir, "editions.json"), "utf8")) as Partial<Copy>;
  } catch {
    return null;
  }
}

/** Why the copy in `dir` is not `version`'s, whole; nothing where it is. */
export function copyRefusals(version: string, dir = join(ROOT, COPY)): string[] {
  const copy = readCopy(dir);
  const wordless = (which: (typeof EDITIONS)[number]) => {
    const { url, description, benefits, alt }: Partial<Carried> = copy?.[which] ?? {};
    return !(url && description && benefits?.length && alt);
  };
  const out = [
    ...(copy === null ? ["cannot be read"] : []),
    ...(copy !== null && copy.release !== version ? [`is ${copy.release ?? "no release"}'s, not ${version}'s`] : []),
    ...(copy === null ? [] : EDITIONS.filter(wordless).map((which) => `has not all the words of ${which}`)),
    ...(copy !== null && !readRate({ unit: "NOU", ...copy.rate }) ? ["does not say what a NOU costs"] : []),
    ...EDITIONS.filter((which) => !existsSync(join(dir, `${which}.webp`))).map((which) => `has no picture of ${which}`),
  ];
  return out.map((reason) => `the License page's copy of the editions ${reason}: bun run scripts/release/license-copy.ts`);
}

/** Write what the Vault has now as `version`'s copy, and give each picture's weight. Nothing is written where it throws. */
export async function writeCopy(service: Pick<LicenseService, "offer" | "picture">, version: string, now: Date, dir = join(ROOT, COPY)): Promise<Record<string, number>> {
  const offer = await service.offer({ version, target: "linux-x64", track: "latest" });
  if (!offer.rate) throw new Error("the Vault does not say what a NOU costs, so nothing was written");
  const words: Partial<Copy> = { release: version, writtenAt: now.toISOString().slice(0, 10), rate: offer.rate };
  const pictures: Record<string, Uint8Array> = {};
  for (const which of EDITIONS) {
    const { url, description, benefits, picture } = offer[which] ?? {};
    const drawn = picture ? await service.picture(picture.url) : null;
    const lacks = Object.entries({ page: url, description, benefits: benefits?.length, picture: drawn, "words for its picture": picture?.alt }).filter(([, has]) => !has);
    if (!url || !description || !benefits || !picture || !drawn || lacks.length > 0) {
      throw new Error(`the Vault does not have ${which} whole now, so nothing was written: no ${lacks.map(([what]) => what).join(", no ")}`);
    }
    words[which] = { url, description, benefits, alt: picture.alt };
    pictures[`${which}.webp`] = await new Bun.Image(drawn.bytes).webp({ quality: QUALITY }).bytes();
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "editions.json"), `${JSON.stringify(words, null, 2)}\n`);
  for (const [name, bytes] of Object.entries(pictures)) writeFileSync(join(dir, name), bytes);
  return Object.fromEntries(Object.entries(pictures).map(([name, { length }]) => [name, length]));
}

if (import.meta.main) {
  const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
  try {
    const pictures = await writeCopy(createLicenseService(licenseServiceUrl(process.env)), version, new Date());
    console.log(`${COPY} is ${version}'s: ${Object.entries(pictures).map(([name, bytes]) => `${name} ${Math.round(bytes / 1024)} KB`).join(", ")}`);
  } catch (err) {
    console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
