/**
 * What a message answers, kept beside it: a reply on a chat app or in the dashboard, with a copy of what it replied to.
 *
 * Beside the words and never in them. A turn's question held the quote in front, so a conversation begun by a reply was
 * named, listed and drawn by the message its person had answered. Whoever reads a question away from its conversation
 * asks for both together (`askedWith`).
 */

import { clipTrimmed } from "@nouride/shared";
import type { QuotedMessage } from "@nouride/wire";

/** How much of an answered message is kept with its reply, and of how many where several replies became one question. */
const KEPT_CHARS = 500;
const KEPT_AT_MOST = 10;

/** What is kept of the messages a question answers: each that says something, the first ones, cut. */
export function keptQuotes(answered: readonly QuotedMessage[]): QuotedMessage[] {
  return answered.filter((one) => one.text.trim()).slice(0, KEPT_AT_MOST).map((one) => ({ ...one, text: clipTrimmed(one.text.trim(), KEPT_CHARS) }));
}

/** A quote as a model reads it: each line of it marked, so none is read as the words of the person who answers it. */
export function quoteBlock(text: string | undefined, name: string | undefined): string {
  const quoted = text?.trim();
  return quoted ? `> ${name ? `[${name}]: ` : ""}${quoted.replace(/\n/g, "\n> ")}` : "";
}

/** A recorded question with what it answers over it: "yes, the second one" alone says nothing to anybody else. */
export function askedWith(turn: { prompt: string; quoted?: readonly QuotedMessage[] }): string {
  return [...(turn.quoted ?? []).map((one) => quoteBlock(one.text, one.name)), turn.prompt].filter(Boolean).join("\n\n");
}

/** As a column holds them. */
export function quotedColumn(quoted: readonly QuotedMessage[] | undefined): string | null {
  return quoted?.length ? JSON.stringify(quoted) : null;
}

/** Read back from a column. What does not read is a message that answered nothing, not a transcript that cannot open. */
export function parseQuoted(raw: string | null | undefined): { quoted: QuotedMessage[] } | Record<string, never> {
  if (!raw) return {};
  try {
    return quotedIn(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** The same, from a value already read: a row of the event stream's. */
export function quotedIn(value: unknown): { quoted: QuotedMessage[] } | Record<string, never> {
  const quoted = Array.isArray(value) ? value.filter((one): one is QuotedMessage => typeof (one as QuotedMessage | null)?.text === "string") : [];
  return quoted.length > 0 ? { quoted } : {};
}
