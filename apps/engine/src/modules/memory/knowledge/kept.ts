/**
 * A document kept from a chat, a line written about a file already kept, and a kept file handed back to a chat: what
 * an agent's `memory_write` (about knowledge) and `send` (`document`) do in the knowledge base. Their own file
 * since a file of any kind is kept with a line saying what it is and sent back as it is: `surface.ts` is what the
 * dashboard and the command line read and change.
 */

import { join, statFile } from "@nouride/runtime";
import { readCollections, readersOfConversation, widens, type Collection } from "./collections.ts";
import { addDocument, addPending, addPendingNote, collectionIdOf, createCollection, declinePending, pendingOf, settingsUnread, writeNote, writeTitle, type PendingChat } from "./files.ts";
import { parseItem, sectionItem } from "./knowledge.store.ts";
import type { Asker, KnowledgeDeps } from "./surface.ts";

/** What keeping and handing back are done with: the knowledge base, which collections a conversation may use, a sync. */
export interface Keeping {
  knowledge: KnowledgeDeps;
  usable: (asker: Asker) => Collection[];
  sync: (only?: string) => Promise<unknown>;
  now: () => number;
}

/** A document an agent keeps from a chat (`memory_write` about knowledge). */
export interface KeepRequest {
  /** The collection, by its name or id: a new name makes one, for the people in this chat. */
  collection: string;
  /** What the document is: a page's heading, and a file's title kept beside its name. */
  title?: string;
  /** Markdown, written by the agent or read from a page. Beside a `file`, what the file is: the line search finds it by. */
  text?: string;
  /** A file kept as it is: an attachment of the chat, or one in the agent's workspace. */
  file?: { name: string; bytes: Uint8Array };
  /** The web address a page came from. */
  source?: string;
  /** Who and where, in words, for the admin a wider collection asks: "Sam, in a one-to-one chat with nouva". */
  from: string;
  /** The day it is saved, for its frontmatter. */
  day: string;
  /** The chat it was kept from: told the admin's answer when it waits for one. */
  chat?: PendingChat;
}

export type KeepResult =
  | {
      /**
       * `item` is the id search gives it and `send` sends its file by; `noted`, that a line about a file was kept
       * with it; `readers` and `inGroups`, who is answered from its collection and whether that goes with them into a
       * group, for the agent to say.
       */
      saved: { collection: string; path: string; status: string; reason?: string; archived?: true; item: string; noted?: true; readers: "everyone" | "admins" | "people" | "group"; inGroups: boolean };
      made: boolean;
    }
  | { waiting: { collection: string; path: string } }
  | { refused: string };

/** A document written from words: its title as a heading unless it has one, its source and day in its frontmatter. */
function asMarkdown(request: Pick<KeepRequest, "title" | "text" | "source" | "day">): string {
  const front = request.source ? `---\nsource: ${request.source}\nsaved: ${request.day}\n---\n` : "";
  const text = (request.text ?? "").trim();
  const heading = /^#\s/.test(text) || !request.title ? "" : `# ${request.title}\n\n`;
  return `${front}${heading}${text}\n`;
}

/**
 * Keep a document from a chat. Into a new collection, made for the people in this chat, or one whose readers are no
 * wider than them: saved at once. Into one wider than that: it waits for an admin's yes. An agent never widens who may
 * be answered from a collection.
 */
export async function keepFromChat(keeping: Keeping, asker: Asker, request: KeepRequest): Promise<KeepResult> {
  const { knowledge, now } = keeping;
  const name = request.collection.trim();
  if (!name) return { refused: "Name the collection to keep it in." };
  const id = collectionIdOf(name);
  const known = readCollections(knowledge.root).find((collection) => collection.id === id || collection.settings.name.toLowerCase() === name.toLowerCase());
  const file = request.file ?? (request.text?.trim() ? { name: `${(request.title ?? "Note").replace(/[\\/]/g, "-")}.md`, bytes: new TextEncoder().encode(asMarkdown(request)) } : null);
  if (!file) return { refused: "Give the document's text, or a file." };
  const forChat = readersOfConversation(asker.audience);
  let made = false;
  let target = known;
  if (!target) {
    const created = await createCollection(knowledge.root, id, { name, description: "", agents: null, readers: forChat, about: [], archived: false });
    if ("refused" in created) return created;
    target = created;
    made = true;
  } else if (widens(target.settings.readers, forChat, knowledge.admins())) {
    const waiting = await addPending(knowledge.root, target.id, file.name, file.bytes, {
      title: request.title ?? file.name,
      savedAt: now(),
      agent: asker.agentId,
      from: request.from,
      ...(request.source ? { source: request.source } : {}),
      ...(request.chat ? { chat: request.chat } : {}),
      // What the agent said a file is waits with it: approved without it, a picture joined with nothing to be found by.
      ...(request.file && request.text?.trim() ? { note: request.text.trim() } : {}),
    });
    return "refused" in waiting ? waiting : { waiting: { collection: target.settings.name, path: waiting.path } };
  }
  // A file keeps its name, and its title beside it: what search finds it by. A page has its title as its heading,
  // unless its text came with a heading of its own: then the title goes beside it too.
  const title = request.title && (request.file || /^#\s/.test((request.text ?? "").trim())) ? request.title : null;
  // What a file is, said by the agent that was shown it: a picture has no words of its own to be found by.
  const note = request.file ? (request.text ?? "").trim() : "";
  // Before the file goes in: refused after it, the agent was told it was not kept, and it was there.
  const unread = title || note ? settingsUnread(target) : null;
  if (unread) return unread;
  const added = await addDocument(knowledge.root, target.id, file.name, file.bytes);
  if ("refused" in added) return added;
  if (title) {
    const titled = await writeTitle(knowledge.root, target.id, added.path, title);
    if ("refused" in titled) return titled;
  }
  if (note) {
    const noted = await writeNote(knowledge.root, target.id, added.path, note);
    if ("refused" in noted) return noted;
  }
  await keeping.sync(target.id);
  const document = knowledge.store.document(target.id, added.path);
  return {
    saved: {
      collection: target.settings.name,
      path: added.path,
      status: document?.status ?? "indexed",
      ...(document?.reason ? { reason: document.reason } : {}),
      ...(target.settings.archived ? { archived: true } : {}),
      item: sectionItem(target.id, added.path, 0),
      ...(note ? { noted: true as const } : {}),
      readers: target.settings.readers.kind,
      inGroups: target.settings.inGroups ?? asker.brings ?? true,
    },
    made,
  };
}

/** A line an agent writes about a file already kept (`memory_write` about knowledge, with `document`). */
export interface NoteRequest {
  /** The file, by the id search gave it. */
  item: string;
  /** What the file is and shows: the line search finds it by. */
  text: string;
  from: string;
  chat?: PendingChat;
}

export type NoteResult = { noted: { collection: string; title: string } } | { waiting: { collection: string; title: string } } | { refused: string };

/**
 * What a file already kept is, written or corrected from a chat: for a file whose own words are not read, put in the
 * folder by hand, added on the dashboard, or kept with a line that is wrong. Only in a collection this conversation
 * may be answered from, and under keeping's rule: at once where the collection's readers are no wider than the chat's
 * people, and waiting for an admin's yes where they are. The line is what those readers are told the file is.
 */
export async function noteFromChat(keeping: Keeping, asker: Asker, request: NoteRequest): Promise<NoteResult> {
  const { knowledge, now } = keeping;
  const parsed = parseItem(request.item) ?? parseItem(`${request.item.trim()}#all`);
  const nothing = { refused: `no document "${request.item}" that this chat may read` };
  if (!parsed) return nothing;
  const collection = keeping.usable(asker).find((candidate) => candidate.id === parsed.collection);
  const document = collection ? knowledge.store.document(parsed.collection, parsed.path) : null;
  if (!collection || !document) return nothing;
  if (document.status === "indexed") return { refused: `"${document.title}" is read for its own words and found by them. A line is for a file whose words are not read: a picture, a video, a scan.` };
  const note = request.text.trim();
  const told = { collection: collection.settings.name, title: document.title };
  if (widens(collection.settings.readers, readersOfConversation(asker.audience), knowledge.admins())) {
    // One line waits for a file at a time: a second one is the first, corrected.
    for (const before of pendingOf(knowledge.root, collection.id)) if (before.noteFor === document.path) declinePending(knowledge.root, collection.id, before.path);
    const waiting = await addPendingNote(knowledge.root, collection.id, { title: document.title, savedAt: now(), agent: asker.agentId, from: request.from, ...(request.chat ? { chat: request.chat } : {}), note, noteFor: document.path });
    return "refused" in waiting ? waiting : { waiting: told };
  }
  const written = await writeNote(knowledge.root, collection.id, document.path, note);
  if ("refused" in written) return written;
  await keeping.sync(collection.id);
  return { noted: told };
}

/**
 * A kept document's own file, for an agent to send into the chat it is asked from: by the id search gave one of its
 * sections, and only from a collection this conversation may be answered from. The knowledge folder is not one an
 * agent's file tools reach, so a file kept there could be found and never handed back; and opening the folder to
 * them would pass over each collection's readers, which this asks first.
 */
export function keptFile(keeping: Pick<Keeping, "knowledge" | "usable">, asker: Asker, item: string): { path: string; name: string; title: string } | { refused: string } {
  // A file is its whole document, so an id written without its section number names the same one. A model asked for
  // "the price list as a file" wrote it so, was told there was no such document, and spent two more steps finding out.
  const parsed = parseItem(item) ?? parseItem(`${item.trim()}#all`);
  const { knowledge } = keeping;
  const nothing = { refused: `no document "${item}" that this chat may read` };
  if (!parsed) return nothing;
  const collection = keeping.usable(asker).find((candidate) => candidate.id === parsed.collection);
  const document = collection ? knowledge.store.document(parsed.collection, parsed.path) : null;
  if (!collection || !document) return nothing;
  const path = join(collection.dir, ...document.path.split("/"));
  if (!statFile(path)) return { refused: `"${document.title}" is no longer in "${collection.settings.name}": its file is gone.` };
  return { path, name: document.path.split("/").at(-1)!, title: document.title };
}
