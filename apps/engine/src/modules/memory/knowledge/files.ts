/**
 * Changing the knowledge folder: a collection made, its settings written, a document added or removed (0.8.20).
 * The dashboard, the command line and an agent's `memory_write` all come through here, so a name
 * that would walk out of the folder, or over a file already there, is refused or renamed in one place.
 *
 * The index follows the folder (`sync.ts`): each change here is followed by a sync of its collection by the caller.
 */

import { dirExists, ensureDir, join, listDir, readTextFileSync, removePath, renamePath, statFile, writeFileAtomic, writeTextFileAtomic } from "@nouride/runtime";
import { startOf } from "@nouride/shared";
import { shortened, UNSEEN } from "@/commons/file-name.ts";
import { NOTE_MAX, isCollectionId, readCollection, renderSettings, SETTINGS_FILE, type Collection, type CollectionSettings } from "./collections.ts";

/**
 * Why a change to the knowledge folder was refused (0.8.20). `refused` is said to an agent and the command line; the
 * dashboard's words are worded at its route from `why`, never read out of that sentence.
 */
export type KnowledgeRefusal = { refused: string; why: "name" | "taken" | "missing" | "unread" };

/** A collection's id from its name: lowercase words joined by `-`, what a folder can be called anywhere. */
export function collectionIdOf(name: string): string {
  const id = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|(?<!-)-+$/g, "")
    .slice(0, 60);
  return id || "collection";
}

/**
 * A document's file name as given, made safe: no folder in it, nothing hidden, at most a sensible length. An upload's
 * name is the person's; the folder must never take it as a path.
 */
function documentNameOf(raw: string): string | null {
  const base = raw.split(/[\\/]/).pop()!.replace(UNSEEN, "").trim();
  if (!base || base === "." || base === ".." || base.startsWith(".")) return null;
  if (base === SETTINGS_FILE) return null;
  return shortened(base);
}

/** `name.ext`, else `name (2).ext`, … : free in every one of `dirs`, so a document never overwrites another by its name. */
function freeName(dirs: string | readonly string[], name: string): string {
  const taken = (candidate: string) => (typeof dirs === "string" ? [dirs] : dirs).some((dir) => statFile(join(dir, candidate)));
  if (!taken(name)) return name;
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken(candidate)) return candidate;
  }
}

export async function createCollection(root: string, id: string, settings: CollectionSettings): Promise<Collection | KnowledgeRefusal> {
  if (!isCollectionId(id)) return { refused: `"${id}" cannot be a collection's name: use letters, digits, spaces, "." "-" or "_".`, why: "name" };
  const dir = join(root, id);
  if (dirExists(dir)) return { refused: `There is already a collection called "${id}".`, why: "taken" };
  ensureDir(dir);
  await writeTextFileAtomic(join(dir, SETTINGS_FILE), renderSettings(settings));
  return readCollection(root, id);
}

/**
 * Why nothing goes beside a document in this collection's settings as they stand, or null. The file is written whole
 * each time. A comma left out by hand made it unreadable, and one title set after that put the defaults in the place
 * of every title, line and reader in it, with nothing said; a single wrong key would go the same way, and the note
 * that tells of it with it.
 */
export function settingsUnread({ id, problem }: Collection): KnowledgeRefusal | null {
  if (!problem) return null;
  return { refused: `The settings of "${id}" are not all readable, so nothing was written over them: ${problem}. Put its ${SETTINGS_FILE} right first.`, why: "unread" };
}

/** A collection's settings, all of them, as a form or a line beside a document leaves them. Never over a file that could not be read at all. */
export async function writeSettings(root: string, id: string, settings: CollectionSettings): Promise<Collection | KnowledgeRefusal> {
  if (!isCollectionId(id) || !dirExists(join(root, id))) return { refused: `There is no collection called "${id}".`, why: "missing" };
  const standing = readCollection(root, id);
  const unread = standing.unread ? settingsUnread(standing) : null;
  if (unread) return unread;
  await writeTextFileAtomic(join(root, id, SETTINGS_FILE), renderSettings(settings));
  return readCollection(root, id);
}

/** A document's bytes into a collection, under a name of its own there. The path it was saved at, relative to the collection. */
export async function addDocument(root: string, id: string, name: string, bytes: Uint8Array): Promise<{ path: string } | KnowledgeRefusal> {
  if (!isCollectionId(id) || !dirExists(join(root, id))) return { refused: `There is no collection called "${id}".`, why: "missing" };
  const safe = documentNameOf(name);
  if (!safe) return { refused: `"${name}" cannot be a document's name.`, why: "name" };
  const path = freeName(join(root, id), safe);
  await writeFileAtomic(join(root, id, path), bytes);
  return { path };
}

/**
 * A document's title written beside its file's name in the collection's `knowledge.toml` (0.8.23), or taken off with
 * null. The file is never renamed: it keeps the name it came with, and the title is what search finds it by.
 */
export async function writeTitle(root: string, id: string, path: string, title: string | null): Promise<Collection | KnowledgeRefusal> {
  if (!isCollectionId(id) || !dirExists(join(root, id))) return { refused: `There is no collection called "${id}".`, why: "missing" };
  if (path.split("/").some((part) => !part || part === "." || part === ".." || part.startsWith("."))) return { refused: `"${path}" is not a document's path.`, why: "name" };
  if (title !== null && !statFile(join(root, id, path))) return { refused: `There is no document "${path}" in "${id}".`, why: "missing" };
  const collection = readCollection(root, id);
  const unread = settingsUnread(collection);
  if (unread) return unread;
  const titles = { ...collection.settings.titles };
  if (title === null) delete titles[path];
  else titles[path] = title;
  return await writeSettings(root, id, { ...collection.settings, titles });
}

/**
 * What a file is, written beside its name in the collection's `knowledge.toml`, or taken off with null: a line search
 * finds the file by when its own words are not read. Kept as `writeTitle` keeps a title, and for the same file.
 */
export async function writeNote(root: string, id: string, path: string, note: string | null): Promise<Collection | KnowledgeRefusal> {
  if (!isCollectionId(id) || !dirExists(join(root, id))) return { refused: `There is no collection called "${id}".`, why: "missing" };
  if (path.split("/").some((part) => !part || part === "." || part === ".." || part.startsWith("."))) return { refused: `"${path}" is not a document's path.`, why: "name" };
  if (note !== null && !statFile(join(root, id, path))) return { refused: `There is no document "${path}" in "${id}".`, why: "missing" };
  const collection = readCollection(root, id);
  const unread = settingsUnread(collection);
  if (unread) return unread;
  const notes = { ...collection.settings.notes };
  if (note === null) delete notes[path];
  else notes[path] = startOf(note.trim(), NOTE_MAX);
  return await writeSettings(root, id, { ...collection.settings, notes });
}

/** A document's file, by its path in the collection; false when there was none. A path out of the collection is never one. */
export function removeDocument(root: string, id: string, path: string): boolean {
  if (!isCollectionId(id) || path.split("/").some((part) => !part || part === "." || part === ".." || part.startsWith("."))) return false;
  const full = join(root, id, path);
  if (!statFile(full)) return false;
  removePath(full);
  return true;
}

/** A collection's folder, its documents with it. False when there was none. */
export function removeCollection(root: string, id: string): boolean {
  if (!isCollectionId(id) || !dirExists(join(root, id))) return false;
  removePath(join(root, id));
  return true;
}

/**
 * Documents an agent saved from a chat into a collection wider than that chat, waiting for an admin's yes: in the
 * collection's hidden `.pending/` folder, which the index never reads, each with what it is and where it came from.
 * A line an agent wrote about a file already in such a collection waits there too, as a file of its own that holds the
 * line: it changes what the collection's readers are told as a new document would.
 */
const PENDING = ".pending";

/** The chat a document was kept from, to be told the admin's answer (0.8.23). */
export interface PendingChat {
  agentId: string;
  gatewayId: string;
  chatId: string;
  chatType: "dm" | "group" | "channel";
}

export interface PendingDocument {
  path: string;
  title: string;
  savedAt: number;
  agent: string;
  /** Who and where, in words: "Sam, in a chat with Nouva". */
  from: string;
  source?: string;
  /** Absent on what waited from before 0.8.23: nobody is told of its answer. */
  chat?: PendingChat;
  /** What the file is, said by the agent that kept it: written beside it once it joins the collection. */
  note?: string;
  /** For a line that waits by itself: the document already in the collection that `note` is about. Nothing joins. */
  noteFor?: string;
}

const isChat = (value: unknown): value is PendingChat =>
  typeof value === "object" && value !== null && ["agentId", "gatewayId", "chatId"].every((key) => typeof (value as Record<string, unknown>)[key] === "string") &&
  ["dm", "group", "channel"].includes((value as PendingChat).chatType);

const isPending = (value: unknown): value is Omit<PendingDocument, "path"> =>
  typeof value === "object" && value !== null && typeof (value as PendingDocument).title === "string" && typeof (value as PendingDocument).savedAt === "number" &&
  typeof (value as PendingDocument).agent === "string" && typeof (value as PendingDocument).from === "string" &&
  ((value as PendingDocument).chat === undefined || isChat((value as PendingDocument).chat)) &&
  [(value as PendingDocument).note, (value as PendingDocument).noteFor].every((line) => line === undefined || typeof line === "string");

export async function addPending(root: string, id: string, name: string, bytes: Uint8Array, about: Omit<PendingDocument, "path">): Promise<{ path: string } | KnowledgeRefusal> {
  if (!isCollectionId(id) || !dirExists(join(root, id))) return { refused: `There is no collection called "${id}".`, why: "missing" };
  const safe = documentNameOf(name);
  if (!safe) return { refused: `"${name}" cannot be a document's name.`, why: "name" };
  const dir = join(root, id, PENDING);
  ensureDir(dir);
  // Free in what waits and in the collection: approved, it must not land on a document already there.
  const path = freeName([dir, join(root, id)], safe);
  await writeFileAtomic(join(dir, path), bytes);
  await writeTextFileAtomic(join(dir, `${path}.why.json`), JSON.stringify(about));
  return { path };
}

export function pendingOf(root: string, id: string): PendingDocument[] {
  const dir = join(root, id, PENDING);
  if (!isCollectionId(id) || !dirExists(dir)) return [];
  return listDir(dir)
    .filter((entry) => entry.isFile && !entry.name.endsWith(".why.json"))
    .flatMap((entry) => {
      const why = statFile(join(dir, `${entry.name}.why.json`)) ? (JSON.parse(readTextFileSync(join(dir, `${entry.name}.why.json`))) as unknown) : null;
      return isPending(why) ? [{ path: entry.name, ...why }] : [];
    })
    // Two saved in one millisecond keep the order they were written in by name: a folder's listing has none on Linux,
    // and the page's list changed order between two reads.
    .sort((a, b) => a.savedAt - b.savedAt || a.path.localeCompare(b.path));
}

/**
 * A line about a document already in the collection, kept aside until an admin says yes: `about.noteFor` is the
 * document, `about.note` the line. The file that holds it is named after the document's, and is never one itself.
 */
export async function addPendingNote(root: string, id: string, about: Omit<PendingDocument, "path"> & { note: string; noteFor: string }): Promise<{ path: string } | KnowledgeRefusal> {
  return await addPending(root, id, `${about.noteFor.split("/").at(-1)!}.line.txt`, new TextEncoder().encode(`${about.note}\n`), about);
}

/**
 * An admin's yes: the document joins the collection under a name of its own there. Its path, or null when none waits.
 * Not for a line that waits by itself (`noteFor`): that is written beside its document, and then taken out as a no is.
 */
export function approvePending(root: string, id: string, path: string): string | null {
  const dir = join(root, id, PENDING);
  if (!isCollectionId(id) || path.includes("/") || path.startsWith(".") || !statFile(join(dir, path))) return null;
  const target = freeName(join(root, id), path);
  renamePath(join(dir, path), join(root, id, target));
  removePath(join(dir, `${path}.why.json`));
  return target;
}

/** An admin's no: what waited is deleted. So is a line that was written beside its document: it waits no more. */
export function declinePending(root: string, id: string, path: string): boolean {
  const dir = join(root, id, PENDING);
  if (!isCollectionId(id) || path.includes("/") || path.startsWith(".") || !statFile(join(dir, path))) return false;
  removePath(join(dir, path));
  removePath(join(dir, `${path}.why.json`));
  return true;
}
