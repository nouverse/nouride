/**
 * The copy of the two editions a release carries (`scripts/release/license-copy.ts`), and of what a NOU costs: what the
 * License page shows on a Nouride that has never read the Vault. The one in this tree is whole and holds no price of an
 * edition; a release without a whole one of its own is refused by `publish.ts`, which says every reason beside its others
 * (`publish.test.ts`).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sniffImageMime } from "@nouride/shared";
import type { Offered } from "@/modules/license/client.ts";
import { COMMUNITY, PRO, RATE } from "../license/nouverse.ts";
import { copyRefusals, writeCopy } from "../../../../scripts/release/license-copy.ts";

const HERE = new URL("../../../dashboard/src/modules/license/release-copy/", import.meta.url).pathname;
const FILES = ["community.webp", "editions.json", "pro.webp"];
const NOW = new Date("2026-12-26T04:00:00Z");
/** A picture of one point. */
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));

const made: string[] = [];
const folder = () => {
  made.push(mkdtempSync(join(tmpdir(), "nouride-license-copy-")));
  return made.at(-1)!;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The Vault, with what differs in its answer, and the picture it hands on at every address. */
const vault = (over: Partial<Offered> = {}, picture: Uint8Array | null = PNG) => ({
  offer: async (): Promise<Offered> => ({ community: COMMUNITY, pro: PRO, rate: RATE, build: "none", libraryUrl: null, ...over }),
  picture: async () => picture && { type: "image/png", bytes: picture },
});
const words = (dir: string) => JSON.parse(readFileSync(join(dir, "editions.json"), "utf8")) as Record<string, unknown> & { release: string };
const COMMAND = "bun run scripts/release/license-copy.ts";
const refused = (reason: string) => `the License page's copy of the editions ${reason}: ${COMMAND}`;

describe("the copy in this tree", () => {
  test("is whole: both editions in words, each with its picture", () => {
    expect(copyRefusals(words(HERE).release)).toEqual([]);
    for (const which of ["community", "pro"]) expect({ which, type: sniffImageMime(readFileSync(join(HERE, `${which}.webp`))) }).toEqual({ which, type: "image/webp" });
  });

  test("holds no price of an edition, no limit on moving, and nothing that opens for a day; and what a NOU costs", () => {
    const { release, writtenAt, rate, ...editions } = words(HERE);
    expect(rate).toEqual({ USD: expect.stringMatching(/^[1-9]\d*$/), IDR: expect.stringMatching(/^[1-9]\d*$/) });
    expect([release, writtenAt]).toEqual([expect.stringMatching(/^\d+\.\d+\.\d+$/), expect.stringMatching(/^\d{4}-\d\d-\d\d$/)]);
    expect(Object.keys(editions).sort()).toEqual(["community", "pro"]);
    for (const edition of Object.values(editions)) expect(Object.keys(edition as object).sort()).toEqual(["alt", "benefits", "description", "url"]);
    expect(JSON.stringify(editions)).not.toMatch(/NOU\b|\$|Rp|X-Amz|\?/);
  });
});

describe("a release's own copy", () => {
  test("is what the Vault says when it is written, with the pictures as WebP, and is that version's", async () => {
    const dir = join(folder(), "made-by-it");
    const weights = await writeCopy(vault(), "0.8.99", NOW, dir);
    expect(readdirSync(dir).sort()).toEqual(FILES);
    expect(words(dir)).toEqual({
      release: "0.8.99",
      writtenAt: "2026-12-26",
      rate: RATE,
      community: { url: COMMUNITY.url, description: COMMUNITY.description, benefits: COMMUNITY.benefits, alt: COMMUNITY.picture.alt },
      pro: { url: PRO.url, description: PRO.description, benefits: PRO.benefits, alt: PRO.picture.alt },
    });
    for (const which of ["community.webp", "pro.webp"]) {
      const bytes = readFileSync(join(dir, which));
      expect({ which, type: sniffImageMime(bytes), said: weights[which] }).toEqual({ which, type: "image/webp", said: bytes.length });
    }
    expect(copyRefusals("0.8.99", dir)).toEqual([]);
  });

  test("is not written where the Vault does not have both whole: which is said, and the one there is stays", async () => {
    const dir = folder();
    await writeCopy(vault(), "0.8.98", NOW, dir);
    const before = FILES.map((name) => readFileSync(join(dir, name)));
    const nothing = "no page, no description, no benefits, no picture, no words for its picture";
    const missing: [string, string, string, ReturnType<typeof vault>][] = [
      ["Pro is not on sale", "pro", nothing, vault({ pro: null })],
      ["Pro cannot be read", "pro", nothing, vault({ pro: undefined })],
      ["Community is not listed", "community", nothing, vault({ community: undefined })],
      ["it says nothing of what Pro is", "pro", "no description", vault({ pro: { ...PRO, description: null } })],
      ["it says nothing of what Pro brings", "pro", "no benefits", vault({ pro: { ...PRO, benefits: [] } })],
      ["Pro has no picture", "pro", "no picture, no words for its picture", vault({ pro: { ...PRO, picture: null } })],
      ["Pro's picture is not said in words", "pro", "no words for its picture", vault({ pro: { ...PRO, picture: { ...PRO.picture, alt: "" } } })],
      ["a picture does not come", "community", "no picture", vault({}, null)],
    ];
    for (const [what, which, lacks, service] of missing) {
      const said = await writeCopy(service, "0.8.99", NOW, dir).then(() => "written", (err: Error) => err.message);
      expect({ what, said }).toEqual({ what, said: `the Vault does not have ${which} whole now, so nothing was written: ${lacks}` });
    }
    expect(await writeCopy(vault({ rate: undefined }), "0.8.99", NOW, dir).then(() => "written", (err: Error) => err.message)).toBe("the Vault does not say what a NOU costs, so nothing was written");
    expect(FILES.map((name) => readFileSync(join(dir, name)))).toEqual(before);
  });

  test("with none, one that cannot be read, a picture gone, words gone, or another release's, it is refused with what writes it", async () => {
    const dir = folder();
    expect(copyRefusals("0.8.99", dir)).toEqual([refused("cannot be read"), refused("has no picture of community"), refused("has no picture of pro")]);
    await writeCopy(vault(), "0.8.98", NOW, dir);
    expect(copyRefusals("0.8.98", dir)).toEqual([]);
    expect(copyRefusals("0.8.99", dir)).toEqual([refused("is 0.8.98's, not 0.8.99's")]);
    const whole = words(dir);
    for (const gone of ["url", "description", "benefits", "alt"]) {
      writeFileSync(join(dir, "editions.json"), JSON.stringify({ ...whole, pro: { ...(whole.pro as object), [gone]: gone === "benefits" ? [] : "" } }));
      expect({ gone, said: copyRefusals("0.8.98", dir) }).toEqual({ gone, said: [refused("has not all the words of pro")] });
    }
    for (const rate of [undefined, {}, { ...RATE, USD: "0" }, { USD: "10" }]) {
      writeFileSync(join(dir, "editions.json"), JSON.stringify({ ...whole, rate }));
      expect({ rate, said: copyRefusals("0.8.98", dir) }).toEqual({ rate, said: [refused("does not say what a NOU costs")] });
    }
    writeFileSync(join(dir, "editions.json"), JSON.stringify({ ...whole, release: undefined }));
    expect(copyRefusals("0.8.98", dir)).toEqual([refused("is no release's, not 0.8.98's")]);
    writeFileSync(join(dir, "editions.json"), "{");
    rmSync(join(dir, "pro.webp"));
    expect(copyRefusals("0.8.98", dir)).toEqual([refused("cannot be read"), refused("has no picture of pro")]);
  });
});
