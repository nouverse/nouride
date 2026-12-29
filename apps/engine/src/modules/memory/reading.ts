/**
 * A conversation read back whole, in pages — what `memory` hands the model.
 *
 * Its messages are the archive's rows (`memory-messages.store.ts`), every word as it was said; an episode the archive
 * holds no rows of (a file restored from a backup, or copied from another install) is read from its file's transcript.
 * A long conversation is read a page at a time, each page whole messages and saying which ones, and naming the next:
 * nothing is cut out of the middle. A message longer than a page is the one message of the pages it takes, in parts.
 */

import type { Person } from "@nouride/shared";
import { localTime } from "@/commons/clock.ts";
import { entriesOf } from "./cut.ts";
import type { MessageRow } from "./memory-messages.store.ts";

/** Characters of transcript one page holds: a 20,000-character message is read whole, with room around it. */
const PAGE_CHARS = 24_000;

export interface ReadMessage {
  /** `HH:MM` on the install's clock. */
  time: string;
  name: string;
  text: string;
}

/** The archive's rows as messages. */
function messagesOfRows(rows: readonly MessageRow[], people: readonly Person[], timeZone: string): ReadMessage[] {
  return entriesOf(rows, people).map((entry) => ({ time: localTime(entry.at, timeZone).time, name: entry.name, text: entry.text }));
}

/** An episode file's transcript as messages: each begins at a `HH:MM · Name` line, as a cut writes it. */
export function messagesOfTranscript(transcript: string): ReadMessage[] {
  const out: ReadMessage[] = [];
  for (const line of transcript.replace(/(?<!\n)\n+$/, "").split("\n")) {
    const header = /^(\d{2}:\d{2}) · (.+)$/.exec(line);
    if (header) out.push({ time: header[1]!, name: header[2]!, text: "" });
    else if (out.length) out[out.length - 1]!.text += `${out[out.length - 1]!.text ? "\n" : ""}${line}`;
  }
  // The blank line a transcript puts between two messages is not part of the first one.
  return out.map((message) => ({ ...message, text: message.text.replace(/(?<!\n)\n+$/, "") }));
}

/** One page: whole messages `from` to `to` (1-based), or `part` of the one message too long for a page. */
export interface Page {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  part?: { n: number; of: number };
  text: string;
}

const block = (message: ReadMessage, text = message.text) => `${message.time} · ${message.name}\n${text}`;

/** Every page of a conversation, in order. Pure: the same messages give the same pages, so a page number holds. */
function pagesOf(messages: readonly ReadMessage[]): Omit<Page, "page" | "pages">[] {
  const pages: Omit<Page, "page" | "pages">[] = [];
  const total = messages.length;
  let open: { from: number; blocks: string[]; size: number } | null = null;
  const close = () => {
    if (open) pages.push({ from: open.from, to: open.from + open.blocks.length - 1, total, text: open.blocks.join("\n\n") });
    open = null;
  };
  messages.forEach((message, index) => {
    const whole = block(message);
    if (whole.length > PAGE_CHARS) {
      close();
      const of = Math.ceil(message.text.length / PAGE_CHARS);
      for (let n = 1; n <= of; n += 1) pages.push({ from: index + 1, to: index + 1, total, part: { n, of }, text: block(message, message.text.slice((n - 1) * PAGE_CHARS, n * PAGE_CHARS)) });
      return;
    }
    if (open && open.size + whole.length + 2 > PAGE_CHARS) close();
    open ??= { from: index + 1, blocks: [], size: 0 };
    open.blocks.push(whole);
    open.size += whole.length + 2;
  });
  close();
  return pages;
}

/** Page `n` of a conversation (1-based), or null past its last. A conversation with no messages has one empty page. */
export function pageOf(messages: readonly ReadMessage[], n: number): Page | null {
  const pages = pagesOf(messages);
  if (pages.length === 0) return n === 1 ? { page: 1, pages: 1, from: 0, to: 0, total: 0, text: "" } : null;
  const found = pages[n - 1];
  return found ? { ...found, page: n, pages: pages.length } : null;
}

/** A conversation read for a page: the episode, and its messages from the archive, or from its file where it has no rows. */
export function conversationMessages(rows: readonly MessageRow[], transcript: string, people: readonly Person[], timeZone: string): ReadMessage[] {
  return rows.length ? messagesOfRows(rows, people, timeZone) : messagesOfTranscript(transcript);
}
