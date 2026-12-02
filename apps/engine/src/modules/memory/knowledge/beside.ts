/**
 * What is written beside a document's name in its collection's `knowledge.toml`, set and taken off: its title, the
 * words search finds it by in any language, and for a file whose own words are not read, what it is. Part of the
 * knowledge base's surface (`surface.ts`), for the dashboard and the command line; `files.ts` does the writing.
 */

import { readCollection } from "./collections.ts";
import { writeNote, writeTitle, type KnowledgeRefusal } from "./files.ts";
import type { KnowledgeDocument } from "./knowledge.store.ts";
import type { KnowledgeDeps } from "./surface.ts";

export function writtenBeside(deps: { knowledge: KnowledgeDeps | undefined; sync: (only?: string) => Promise<unknown> }) {
  const { knowledge } = deps;
  const none = { refused: "This Nouride keeps no knowledge base.", why: "missing" } as const;
  return {
    /**
     * A document's title set, or taken off with null, and the document read again with it: its sections' trails carry
     * it into search. The file keeps its name.
     */
    async retitle(id: string, path: string, title: string | null): Promise<{ document: KnowledgeDocument | null } | KnowledgeRefusal> {
      if (!knowledge) return none;
      if (!knowledge.store.document(id, path)) return { refused: `There is no document "${path}" in "${id}".`, why: "missing" };
      const written = await writeTitle(knowledge.root, id, path, title);
      if ("refused" in written) return written;
      // Taken off, the title the file gives itself comes back only from a read: the row goes, and the sync reads it anew.
      if (title === null) knowledge.store.remove(id, path);
      await deps.sync(id);
      return { document: knowledge.store.document(id, path) };
    },
    /**
     * What a file is, written beside it or taken off with null: the line search finds a file by when its own words
     * are not read. Refused for a document that is read: it is found by its words, and a line beside it would be
     * found by nobody.
     */
    async renote(id: string, path: string, note: string | null): Promise<{ document: KnowledgeDocument | null } | KnowledgeRefusal | { refused: string; why: "read" }> {
      if (!knowledge) return none;
      const document = knowledge.store.document(id, path);
      if (!document) return { refused: `There is no document "${path}" in "${id}".`, why: "missing" };
      if (document.status === "indexed" && note !== null) return { refused: `"${document.title}" is read for its own words and found by them.`, why: "read" };
      const written = await writeNote(knowledge.root, id, path, note);
      if ("refused" in written) return written;
      await deps.sync(id);
      return { document: knowledge.store.document(id, path) };
    },
    /** What is written beside each file of a collection that has a line, by its path: the page shows it on the file's row. */
    notes: (id: string): Readonly<Record<string, string>> => (knowledge ? (readCollection(knowledge.root, id).settings.notes ?? {}) : {}),
  };
}
