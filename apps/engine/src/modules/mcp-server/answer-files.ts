/**
 * The files an agent sent in an app's conversation, as the app gets them: named in the answer, each with a link that
 * opens it for an hour (`file-links.ts`), and one handed over in a call of its own where its model is to see it.
 *
 * What is served is the daemon's own copy (`pipeline/sent-files.ts`), found by its place on the turn that sent it. No
 * path of this machine is ever told or taken.
 */

import { readFileBytes, readHeadBytes, statFile } from "@nouride/runtime";
import { clip } from "@nouride/shared";
import type { TurnAttachment, TurnRecord } from "@/modules/turns/turns.store.ts";
import type { AppPerson } from "./app-person.ts";
import type { CallPart } from "./tool-group.ts";

/** What the daemon tells of them beside the files themselves (`boot/app-files.ts`). */
export interface FilesOut {
  /** The dashboard page that shows a file whole, such as a site it made, for a person who has an account there. */
  page(person: AppPerson, file: TurnAttachment): string | null;
}

/** One file of an answer, as its app is told of it. */
export interface AnswerFile {
  file: string;
  name: string;
  type: string;
  /** What the agent wrote under it. */
  said?: string;
  bytes?: number;
  link?: string;
  page?: string;
  /** It was sent, and is not kept any more. */
  gone?: true;
}

/** A sent file's copy, where it still lies. */
export interface KeptFile {
  path: string;
  name: string;
  type: string;
  size: number;
}

/** The most a call hands over of a file that is no text, and of one that is. */
const MOST_BYTES = 3 * 1024 * 1024;
const MOST_TEXT = 100_000;
/** The pictures a model is shown; any other kind goes as the file it is. */
const SHOWN = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** A file's id in an answer: the turn that sent it and its place there. */
export const fileId = (turn: string, at: number): string => `${turn}.${at}`;

/** What a file's id names, or null for anything else. */
export function namedFile(id: unknown): { turn: string; at: number } | null {
  const parts = /^(turn_[0-9a-f]{20})\.(\d{1,4})$/.exec(typeof id === "string" ? id.trim() : "");
  return parts ? { turn: parts[1]!, at: Number(parts[2]) } : null;
}

/** The copy of a file a turn sent, where there is one: never one that came in with the question. */
export function keptFile(turn: TurnRecord, at: number): KeptFile | null {
  const file = turn.attachments?.[at];
  if (file?.direction !== "out" || !file.path) return null;
  const stat = statFile(file.path);
  return stat ? { path: file.path, name: file.name, type: file.mimeType || "application/octet-stream", size: stat.size } : null;
}

/** The files a turn sent, in the order it sent them. */
export function filesOf(turn: TurnRecord, tell: { link: (at: number) => string; page: (file: TurnAttachment) => string | null }): AnswerFile[] {
  return (turn.attachments ?? []).flatMap((file, at): AnswerFile[] => {
    if (file.direction !== "out") return [];
    const kept = keptFile(turn, at);
    const page = tell.page(file);
    return [{ file: fileId(turn.id, at), name: file.name, type: file.mimeType, ...(file.caption ? { said: file.caption } : {}), ...(kept ? { bytes: kept.size, link: tell.link(at) } : { gone: true as const }), ...(page ? { page } : {}) }];
  });
}

/** Words, where the bytes are words: whole letters of UTF-8, the last of them perhaps cut off, and none of them a zero. */
function wordsIn(bytes: Uint8Array): string | null {
  try {
    const words = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
    return words.includes("\0") ? null : words;
  } catch {
    return null;
  }
}

/**
 * What is in a file, for the app's model to have in the answer: its words, the picture, or its bytes. `cut` where that
 * is not all of it, and no part at all where it is too large to be handed over so: its link opens it whole.
 */
export async function handedOver({ path, type, size }: KeptFile, uri: string): Promise<{ part?: CallPart; cut?: true }> {
  const words = wordsIn(await readHeadBytes(path, Math.min(size, MOST_BYTES)));
  if (words !== null) return { part: { type: "text", text: clip(words, MOST_TEXT) }, ...(size > MOST_BYTES || words.length > MOST_TEXT ? { cut: true as const } : {}) };
  if (size > MOST_BYTES) return { cut: true };
  const data = Buffer.from(await readFileBytes(path)).toString("base64");
  return { part: SHOWN.has(type) ? { type: "image", data, mimeType: type } : { type: "resource", resource: { uri, mimeType: type, blob: data } } };
}
