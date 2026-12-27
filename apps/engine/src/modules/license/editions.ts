/**
 * What the License page shows of the two editions, and whose word it is: the Vault's now, or its last whole one, kept
 * here for a Nouride that is offline or that was started again while Nouverse was away. Such a page had two empty cards.
 *
 * Kept in `editions/` beside the database, each edition by itself: its words with when they were read, and its
 * picture's bytes, since a picture's address in the Vault opens for a day or two. Only a whole edition replaces the one
 * kept, its picture first, so until the words that name a picture are there the ones before them still are, with
 * theirs. That Pro is not on sale is the Vault's word too, and is kept as one. What a NOU costs is kept beside them, since
 * a price is worked out from it.
 *
 * It is the shop window and nothing else. How often a license can be moved is not kept, and what build one brings,
 * buying one and moving one are asked of Nouverse when they matter.
 */

import { createLogger, sniffImageMime } from "@nouride/shared";
import { fileExistsSync, join, listDir, readFileBytes, readTextFileSync, removePath, sha256Text, writeFileAtomic, writeTextFileAtomic } from "@nouride/runtime";
import type { LicenseEdition, LicenseShown, LicenseStatus, NouRate } from "@nouride/wire";
import { readEdition, readRate, type Edition, type LicenseService, type Offered, type Picture } from "./client.ts";

const log = createLogger("license");

export type EditionName = LicenseStatus["edition"];
const EDITIONS: readonly EditionName[] = ["community", "pro"];

/** An edition's words on disk, or that there is none on sale, and when the Vault said so. */
interface Kept {
  readAt: number;
  edition: Edition | null;
}

export class Editions {
  /** Where the Vault has the pictures of its last answer, by the name each has here. */
  private readonly addresses = new Map<string, string>();
  /** Pictures on their way: the page asks for one while it is being kept, and it is downloaded once. */
  private readonly coming = new Map<string, Promise<Picture | null>>();
  private keeping: Promise<void> = Promise.resolve();
  private readonly folder: string;
  private readonly rateFile: string;

  constructor(private readonly deps: { dataDir: string; picture: LicenseService["picture"]; now: () => number }) {
    this.folder = join(deps.dataDir, "editions");
    this.rateFile = join(this.folder, "rate.json");
  }

  /** The Vault answered: its word on each edition is kept in its own time, one answer after the other, so the newest stays. */
  answered(offer: Offered): void {
    const readAt = this.deps.now();
    for (const which of EDITIONS) {
      const edition = offer[which];
      if (edition === undefined) continue;
      if (edition?.picture) this.addresses.set(fileOf(which, nameOf(edition.picture.url)), edition.picture.url);
      this.keeping = this.keeping
        .then(() => this.keep(which, { readAt, edition }))
        .catch((err: unknown) => log.warn("what the Vault says of an edition could not be kept, and the last one stays", { edition: which, error: String(err) }));
    }
    const { rate } = offer;
    if (!rate) return;
    this.keeping = this.keeping
      .then(() => writeTextFileAtomic(this.rateFile, `${JSON.stringify({ unit: "NOU", ...rate })}\n`))
      .catch((err: unknown) => log.warn("what a NOU costs could not be kept, and the last one stays", { error: String(err) }));
  }

  /** What a NOU costs: by the answer now, by the last one that said it, or null where none did. */
  rate(offer: Offered | null): NouRate | null {
    if (offer?.rate) return offer.rate;
    try {
      return readRate(JSON.parse(readTextFileSync(this.rateFile))) ?? null;
    } catch {
      return null;
    }
  }

  /** `offer`: the Vault's answer now, or null where none came. */
  shown(which: EditionName, offer: Offered | null): LicenseShown {
    const now = offer?.[which];
    if (now !== undefined) return { from: "vault", edition: now && named(now) };
    const kept = this.last(which);
    return kept ? { from: "kept", readAt: kept.readAt, edition: kept.edition && named(kept.edition) } : { from: "release" };
  }

  /** An edition's picture by its name on the page: from the disk, and until it is there, from the Vault. */
  async picture(which: EditionName, v: string): Promise<Picture | null> {
    // It names a file here, and is a stranger's to write.
    if (!/^[0-9a-f]{16}$/.test(v)) return null;
    const file = fileOf(which, v);
    if (fileExistsSync(join(this.folder, file))) {
      const bytes = await readFileBytes(join(this.folder, file));
      const type = sniffImageMime(bytes);
      return type ? { type, bytes } : null;
    }
    const address = this.addresses.get(file);
    if (!address) return null;
    const coming = this.coming.get(file) ?? this.download(file, address).finally(() => this.coming.delete(file));
    this.coming.set(file, coming);
    return coming;
  }

  private async download(file: string, address: string): Promise<Picture | null> {
    const picture = await this.deps.picture(address);
    if (picture) await writeFileAtomic(join(this.folder, file), picture.bytes);
    return picture;
  }

  private async keep(which: EditionName, { readAt, edition }: Kept): Promise<void> {
    const picture = edition?.picture ? fileOf(which, nameOf(edition.picture.url)) : null;
    if (edition?.picture && !(await this.picture(which, nameOf(edition.picture.url)))) throw new Error("its picture did not come");
    // Less what opens the picture for a day, and less what is never read from here.
    const words = edition && { ...edition, picture: edition.picture && { ...edition.picture, url: placeOf(edition.picture.url) }, moves: null };
    await writeTextFileAtomic(this.words(which), `${JSON.stringify({ readAt, edition: words } satisfies Kept)}\n`);
    // The pictures of the words before these.
    for (const { name } of listDir(this.folder)) if (PICTURE.test(name) && name.startsWith(`${which}-`) && name !== picture) removePath(join(this.folder, name));
  }

  /** Read as the Vault's own answer is, so a file from another version that this one cannot read is none. */
  private last(which: EditionName): Kept | null {
    try {
      const { readAt, edition: said } = JSON.parse(readTextFileSync(this.words(which))) as Record<string, unknown>;
      const edition = readEdition(said, false);
      return typeof readAt === "number" && edition !== undefined ? { readAt, edition } : null;
    } catch {
      return null;
    }
  }

  private readonly words = (which: EditionName) => join(this.folder, `${which}.json`);
}

/** A picture kept whole: never one still being written beside it. */
const PICTURE = /^(community|pro)-[0-9a-f]{16}$/;

/** Where the Vault keeps a picture, less what opens it for a day: the same tomorrow, and another one for another picture. */
const placeOf = (url: string): string => url.split("?")[0]!;
const nameOf = (url: string): string => sha256Text(placeOf(url)).slice(0, 16);
const fileOf = (which: EditionName, v: string): string => `${which}-${v}`;

const named = (edition: Edition): LicenseEdition => ({ ...edition, picture: edition.picture && { v: nameOf(edition.picture.url), alt: edition.picture.alt } });
