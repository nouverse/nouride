/**
 * The words in a knowledge document, by its kind (0.8.20).
 *
 * Text, Markdown, tables and web pages are read here; PDF and Office files by `doc.py` (`office.ts`). A kind Nouride does
 * not read (a picture, a video) is kept as it was, and says why its words are not read in a sentence a person reads;
 * the sync gives it what it is found by, its title and what is written about it (`sync.ts`).
 */

import { basename, extname, readTextFileIfExists } from "@nouride/runtime";
import { htmlText } from "./html-text.ts";
import { officeKind, readOffice, type OfficeReader } from "./office.ts";
import { normalizeTags } from "../tags.ts";
import { sectionsOfTable, sectionsOfText, tagsOf, titleOf, type Section } from "./sections.ts";

/** A file larger than this is listed, not read: past it, a document is an archive, not a reference. */
const FILE_MAX_BYTES = 50 * 1024 * 1024;
/** Sections searched of one file; the rest of a longer one is not. */
const SECTIONS_MAX = 2_000;

export type Extracted =
  | { kind: "read"; title: string; sections: Section[]; note?: string; tags?: string[] }
  /**
   * Kept and shown, its words not read, and why, for a person; `needs`, the program that would read it, when one is
   * missing; `passing`, where the read failed for a reason that is not the file's, so that it is read again.
   */
  | { kind: "listed" | "unreadable"; title: string; reason: string; needs?: string; passing?: true };

const name = (path: string) => basename(path, extname(path));

/** The sections of one file, at most `SECTIONS_MAX`, and what a person is told of the rest. */
function capped(title: string, sections: Section[]): Extracted {
  // A scanned PDF reads without an error and without a word: it was "indexed" with nothing in it, and the agent that kept
  // it was told it could be searched now. It is said instead, as any file that is kept and not searched is.
  if (sections.length === 0) return { kind: "unreadable", title, reason: "It has no text to read, as a scanned page has none." };
  if (sections.length <= SECTIONS_MAX) return { kind: "read", title, sections };
  return { kind: "read", title, sections: sections.slice(0, SECTIONS_MAX), note: `Only its first ${SECTIONS_MAX.toLocaleString("en")} sections are searched.` };
}

/** Tags a document carries at most: the graph's lines to them, not its subject index. */
const TAGS_MAX = 8;

/** A read with its frontmatter's tags, folded as memory folds a conversation's (no aliases: those are the vault's). */
function tagged(read: Extracted, raw: readonly string[]): Extracted {
  const tags = normalizeTags(raw, new Map()).slice(0, TAGS_MAX);
  return read.kind === "read" && tags.length ? { ...read, tags } : read;
}

/** A document's text. A pipe put in its place since it was listed is not waited for. */
async function textOf(path: string): Promise<string> {
  const text = await readTextFileIfExists(path, FILE_MAX_BYTES);
  if (text === null) throw new Error(`${path} is not there any more`);
  return text;
}

/** What a file says, by its kind. `size` is its size in bytes, as stat saw it; `office`, where `doc.py` is. */
export async function extract(path: string, size: number, office?: OfficeReader): Promise<Extracted> {
  const title = name(path);
  if (size > FILE_MAX_BYTES) return { kind: "unreadable", title, reason: "It is larger than 50 MB, so its words are not read." };
  const kind = extname(path).toLowerCase();
  const byDocPy = officeKind(kind);
  if (byDocPy && office) {
    const read = await readOffice(path, byDocPy, title, office);
    return read.kind === "read" ? capped(read.title, read.sections) : read;
  }
  switch (kind) {
    case ".md":
    case ".markdown":
    case ".txt":
    case ".text": {
      const text = await textOf(path);
      const named = titleOf(text, title);
      return tagged(capped(named, sectionsOfText(text, named)), tagsOf(text));
    }
    case ".json":
      return capped(title, sectionsOfText(await textOf(path), title));
    case ".csv":
    case ".tsv":
      return capped(title, sectionsOfTable(await textOf(path), title));
    case ".html":
    case ".htm": {
      const text = htmlText(await textOf(path));
      const named = titleOf(text, title);
      return capped(named, sectionsOfText(text, named));
    }
    default:
      return { kind: "listed", title, reason: "Nouride does not read the words of this kind of file." };
  }
}
