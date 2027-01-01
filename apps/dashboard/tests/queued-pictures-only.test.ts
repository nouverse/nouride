/**
 * Every picture a conversation asks the daemon for takes its turn (`ui/QueuedPicture.tsx`): a plain `<img>` of one in the
 * parts a conversation is drawn from asks beside the two on their way, and a dozen of them hold every connection again.
 *
 * Plain ones are right where there is one at a time (the gallery, the file pane), and where nothing is asked for (a
 * picture of a draft, drawn from the browser's own copy).
 */

import { expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { Glob } from "bun";

const SRC = join(import.meta.dir, "..", "src");
/** What a conversation is drawn from. */
const PARTS = ["commons/components/chat/**/*.tsx", "commons/components/artifacts/**/*.tsx", "commons/components/turns/**/*.tsx", "modules/chat/**/*.tsx"];

test("no picture of a conversation is asked for beside the queue", () => {
  const files = PARTS.flatMap((part) => [...new Glob(part).scanSync(SRC)]);
  // Were the folders moved, this would hold of nothing.
  expect(files.length).toBeGreaterThan(40);
  const plain = files.filter((file) => /<img\b/.test(readFileSync(join(SRC, file), "utf8")));
  expect(plain).toEqual([]);
  expect(files.filter((file) => /<QueuedPicture\b/.test(readFileSync(join(SRC, file), "utf8"))).map((file) => file.split("/").at(-1)).sort()).toEqual(["Album.tsx", "ArtifactCard.tsx", "Attachments.tsx", "ChatArtifacts.tsx"]);
});
