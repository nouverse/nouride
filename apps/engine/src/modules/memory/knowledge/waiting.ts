/**
 * What waits in a collection for an admin's yes (`files.ts`), and the answer: a document an agent kept from a chat
 * whose people are fewer than the collection's readers, or a line it wrote there about a file already kept. Part of
 * the knowledge base's surface (`surface.ts`), for the dashboard's routes; out of that file since a line waits too.
 */

import { readCollection } from "./collections.ts";
import { approvePending, declinePending, pendingOf, settingsUnread, writeNote, writeTitle, type KnowledgeRefusal, type PendingDocument } from "./files.ts";
import type { KnowledgeDocument } from "./knowledge.store.ts";
import type { KnowledgeDeps } from "./surface.ts";

export function waitingAnswers(deps: { knowledge: KnowledgeDeps | undefined; sync: (only?: string) => Promise<unknown> }) {
  const { knowledge } = deps;
  return {
    /** Documents saved from a chat, and lines written from one, that wait for an admin's yes. */
    pending: (id: string): PendingDocument[] => (knowledge ? pendingOf(knowledge.root, id) : []),
    /**
     * An admin's yes: the document joins its collection and is read. A line that waited for a file already there
     * (`noteFor`) is written beside that file, and nothing joins: the answer is the file it is about. Refused, and
     * still waiting, while the collection's settings cannot take what goes beside it.
     */
    async approve(id: string, path: string): Promise<{ path: string; document: KnowledgeDocument | null } | KnowledgeRefusal | null> {
      const waiting = knowledge ? pendingOf(knowledge.root, id).find((document) => document.path === path) : undefined;
      // The title it was kept with goes with it, unless it was only its name: a page's is its heading already.
      const title = waiting && waiting.title !== path && waiting.title !== path.replace(/\.[^.]+$/, "") ? waiting.title : null;
      // Looked at before anything moves: joined first, it stood there without its title and its line, and both were gone.
      const unread = knowledge && (title || waiting?.note) ? settingsUnread(readCollection(knowledge.root, id)) : null;
      if (unread) return unread;
      if (knowledge && waiting?.noteFor !== undefined) {
        // Written first: a file that is gone refuses it, and the line still waits to be declined.
        const written = await writeNote(knowledge.root, id, waiting.noteFor, waiting.note ?? "");
        if ("refused" in written) return written;
        if (!declinePending(knowledge.root, id, path)) return null;
        await deps.sync(id);
        return { path: waiting.noteFor, document: knowledge.store.document(id, waiting.noteFor) };
      }
      const joined = knowledge ? approvePending(knowledge.root, id, path) : null;
      if (!knowledge || !joined) return null;
      if (title) await writeTitle(knowledge.root, id, joined, title);
      // And what the agent said the file is: a picture that joined without it had nothing but its title to be found by.
      if (waiting?.note) await writeNote(knowledge.root, id, joined, waiting.note);
      await deps.sync(id);
      return { path: joined, document: knowledge.store.document(id, joined) };
    },
    decline: (id: string, path: string): boolean => (knowledge ? declinePending(knowledge.root, id, path) : false),
  };
}
