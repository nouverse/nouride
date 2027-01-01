/**
 * What is written in a chat's box and not sent: its words, the files attached to it and the message it answers, kept in
 * this browser until the message is sent or the box is emptied. Half a message written before another page was opened was
 * gone on the way back.
 *
 * By the person and the chat (`boxOf`), so each chat has its own, one not begun included, and nobody finds another
 * person's words in a browser they share. The Chats page, the floating chat and the chat over a page draw one box for one
 * conversation, and another tab follows. Each is a key of its own: a letter typed draws the box again, and not the
 * conversation around it, which has the files.
 *
 * A file is kept as the daemon stored it (`uploads.ts` in the engine), never its bytes: those are this tab's while it
 * is open (`draft-file.ts`), and a reload leaves the file attached with nothing here to show of it.
 */

import { useCallback, type SetStateAction } from "react";
import type { UploadedFile } from "@nouride/wire";
import { keepNow, keptNow, useKept } from "@/commons/hooks/use-kept";
import { dropAsks, type ChatAsks, askText } from "./chat-draft";
import { dropDraft } from "./draft-file";
import type { Answered } from "./said";

/** A file in a box: where the daemon keeps it once it is uploaded, or why it was not. With neither it is on its way. */
export interface BoxFile {
  id: string;
  name: string;
  mimeType: string;
  bytes: number;
  stored?: UploadedFile;
  error?: string;
}

interface Contents {
  words: string;
  files: BoxFile[];
  answers: Answered | null;
}

/** The chat a box is for: a room, a conversation, or one not begun, which is its agent's. */
export interface BoxChat {
  roomChatId?: string | undefined;
  sessionId?: string | undefined;
  agentId?: string | undefined;
}

const NO_FILES: BoxFile[] = [];
const wordsKey = (box: string) => `nouride-chat-words:${box}`;
const filesKey = (box: string) => `nouride-chat-files:${box}`;
const answersKey = (box: string) => `nouride-chat-answers:${box}`;

type Fields = Record<string, unknown> | null | undefined;
const isWords = (value: unknown): value is string => typeof value === "string";
const isFile = (value: Fields): boolean => typeof value === "object" && value !== null && isWords(value.name) && isWords(value.mimeType) && typeof value.bytes === "number";
const isFiles = (value: unknown): value is BoxFile[] =>
  Array.isArray(value) && value.every((file: Fields) => isFile(file) && isWords(file!.id) && (file!.error === undefined || isWords(file!.error)) && (file!.stored === undefined || (isFile(file!.stored as Fields) && isWords((file!.stored as UploadedFile).path))));
const isAnswered = (value: unknown): value is Answered | null => {
  const said = value as Fields;
  return isWords(said?.id) && isWords(said.text) && [said.agentId, said.name].every((who) => who === undefined || isWords(who));
};

/** A box by its name here: whose it is, and which chat's. */
export const boxOf = (who: string, chat: BoxChat): string => `${who}:${chat.roomChatId ? `room:${chat.roomChatId}` : (chat.sessionId ?? `new:${chat.agentId ?? ""}`)}`;

const inBox = (box: string): Contents => ({ words: keptNow(wordsKey(box), "", isWords), files: keptNow(filesKey(box), NO_FILES, isFiles), answers: keptNow(answersKey(box), null, isAnswered) });

function setWords(box: string, next: SetStateAction<string>): void {
  const words = typeof next === "function" ? next(inBox(box).words) : next;
  keepNow(wordsKey(box), words === "" ? undefined : words);
}

function setFiles(box: string, change: (was: BoxFile[]) => BoxFile[]): void {
  const files = change(inBox(box).files);
  keepNow(filesKey(box), files.length === 0 ? undefined : files);
}

const setAnswers = (box: string, message: Answered | null): void => keepNow(answersKey(box), message ?? undefined);

/** The words in a box, and a way to write them: whoever draws them is drawn again as they change, here or in another tab. */
export function useWords(box: string): [string, (next: SetStateAction<string>) => void] {
  const [words] = useKept(wordsKey(box), "", isWords);
  return [words, useCallback((next: SetStateAction<string>) => setWords(box, next), [box])];
}

/** Puts words before what is typed in a box: the message a topic is started from, over what is asked about it. */
export const putBefore = (box: string, words: string): void => setWords(box, (was) => words + was);

/** The files in a box, followed as its words are (`use-attachments.ts` draws and uploads them). */
export const useBoxFiles = (box: string): BoxFile[] => useKept(filesKey(box), NO_FILES, isFiles)[0];

/** The message that what is in a box answers, followed as its words are, and a way to answer another one, or none. */
export function useAnswers(box: string): [Answered | null, (message: Answered | null) => void] {
  const [answers] = useKept(answersKey(box), null, isAnswered);
  return [answers, useCallback((message: Answered | null) => setAnswers(box, message), [box])];
}

/** Whether a message waits in a box: words, or a file. */
export function boxHolds(box: string): boolean {
  const { words, files } = inBox(box);
  return words.trim() !== "" || files.length > 0;
}

/** Which box a file on its way to the daemon is in. The answer goes to the box the file is in by then (`moveBox`). */
const uploading = new Map<string, string>();
export const isUploading = (id: string): boolean => uploading.has(id);

export function addFiles(box: string, files: BoxFile[]): void {
  for (const file of files) uploading.set(file.id, box);
  setFiles(box, (was) => [...was, ...files]);
}

/** What came of a file's upload: where it is stored, or why it is not. A file taken out meanwhile has no row to say it on. */
export function endUpload(id: string, came: Pick<BoxFile, "stored" | "error">): void {
  const box = uploading.get(id);
  uploading.delete(id);
  if (box !== undefined) setFiles(box, (was) => was.map((file) => (file.id === id ? { ...file, ...came } : file)));
}

/** Files gone from a box, with what this tab held of them: taken out by the person, or sent. */
function letGo(files: readonly { id: string }[]): void {
  for (const { id } of files) {
    uploading.delete(id);
    dropDraft(id);
  }
}

/** Takes files out of a box: one the person removed, or all of them (`ids` left out). */
export function removeFiles(box: string, ids?: readonly string[]): void {
  const gone = inBox(box).files.filter((file) => !ids || ids.includes(file.id));
  setFiles(box, (was) => was.filter((file) => !gone.some((one) => one.id === file.id)));
  letGo(gone);
}

function take(box: string): Contents {
  const held = inBox(box);
  setWords(box, "");
  setFiles(box, () => NO_FILES);
  setAnswers(box, null);
  return held;
}

/** Fills a box with one content after another, each on lines of its own. One message answers one: the later pick stands. */
function fill(box: string, first: Contents, then: Contents): void {
  setWords(box, [first.words, then.words].filter((words) => words.trim() !== "").join("\n"));
  setFiles(box, () => [...first.files, ...then.files]);
  setAnswers(box, then.answers ?? first.answers);
}

/** What was written in one box goes on in another: a chat not begun has the conversation its first message started. */
export function moveBox(from: string, to: string): void {
  const typed = take(from);
  for (const { id } of typed.files) if (uploading.has(id)) uploading.set(id, to);
  fill(to, inBox(to), typed);
}

/** What was typed in one box after its words had moved on (`moveBox`): the rest of them, put right after. */
export function bringTyped(from: string, to: string): void {
  const { words } = inBox(from);
  setWords(from, "");
  setWords(to, (was) => was + words);
}

/** A chat deleted takes what was waiting in its box with it, elements picked for it included. */
export function forgetBox(who: string, chat: BoxChat): void {
  letGo(take(boxOf(who, chat)).files);
  if (chat.sessionId) dropAsks(chat.sessionId);
}

/** What a message is sent with, for each file the daemon has. */
export interface ReadyAttachment {
  path: string;
  mimeType: string;
  filename: string;
}

export const readyFiles = (files: readonly BoxFile[]): ReadyAttachment[] =>
  files.flatMap(({ stored }) => (stored ? [{ path: stored.path, mimeType: stored.mimeType, filename: stored.name }] : []));

/** A message as it leaves its box. `outcome` is told whether the daemon took it, and the box it goes back to where that is another. */
export interface Outgoing {
  text: string;
  files: ReadyAttachment[];
  answers: Answered | null;
  outcome: (taken: boolean, back?: string) => void;
}

/**
 * Takes the message out of a box to be sent: its words with the elements picked for it (`askText`), its files, and what
 * it answers. The box is empty at once, and one the daemon refuses is put back, before anything written since: an agent
 * put to sleep meanwhile left the person with an error and nothing of what they had written.
 */
export function takeMessage(box: string, asks: ChatAsks | undefined): Outgoing {
  const held = take(box);
  const rows = asks?.rows ?? [];
  asks?.clear();
  return {
    text: rows.length > 0 ? askText(rows, held.words) : held.words.trim(),
    files: readyFiles(held.files),
    answers: held.answers,
    outcome: (taken, back = box) => {
      if (taken) return letGo(held.files);
      fill(back, held, inBox(back));
      for (const row of rows) asks?.add(row);
    },
  };
}
