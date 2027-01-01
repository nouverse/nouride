/**
 * What a person sends that is neither words nor a file, in words for the agent: a place, people's contacts, a poll, a
 * sticker with no picture to show. Each adapter says what its platform told it (`SentThing`), and the words are made
 * here, the same on every platform: unread, such a message was no message at all, and its sender got no answer.
 *
 * Most of it was written by somebody else than the sender: a card is named by whoever keeps it, a place by whoever put
 * it on a map. So each part of it is one line of at most its own length, with nothing in it that closes the brackets
 * it is said in, and nothing that tags an agent: who a message in a room is for is never read off a card in it.
 */

import { clipTrimmed, inert, oneLine, type SentThing } from "@nouride/shared";
import { readCard } from "./contact-card.ts";

/** The most of each part that is said, in characters: what the platforms allow it, or well past what one is. */
const MOST = { name: 120, address: 240, reach: 60, question: 300, option: 120 } as const;
/** The most of one person's numbers, and of their e-mail addresses. */
const MOST_WAYS = 5;
/** The most a list takes, a poll's options or the people on a card: WhatsApp sends up to 257 contacts at once. */
const MOST_OF_A_LIST = 6_000;

/** What a message says: its own words, and under them what was sent with it that is no file. */
export function wordsWith(text: string, thing: SentThing | null | undefined): string {
  return [text, thing ? wordsOf(thing) : ""].filter((part) => part.trim()).join("\n");
}

function wordsOf(thing: SentThing): string {
  switch (thing.kind) {
    case "location": {
      const at = [thing.latitude, thing.longitude].map((degrees) => Number(degrees.toFixed(6))).join(", ");
      const named = [quoted(thing.name, MOST.name), said(thing.address, MOST.address)].filter(Boolean).join(", ");
      const place = named ? `${named}, at ${at}` : at;
      return thing.live ? `[Live location: ${place} at the time of this message; later moves are not passed on]` : `[Location: ${place}]`;
    }
    case "contacts": {
      return `[${thing.contacts.length === 1 ? "Contact" : `${thing.contacts.length} contacts`}: ${listed(thing.contacts, personOf, "; ") || "nothing on it to read"}]`;
    }
    case "poll": {
      const options = listed(thing.options, (option) => quoted(option, MOST.option), ", ");
      return `[Poll: ${quoted(thing.question, MOST.question)}${options && ` Options: ${options}.`} ${thing.several ? "Several answers allowed" : "One answer each"}; the votes are not passed on]`;
    }
    case "sticker":
      return `[Sticker${thing.label ? `: ${quoted(thing.label, MOST.name)}` : ""}, an animation with no picture to show you]`;
  }
}

/** One person of a contact message: their name, where they work, and how to reach them. */
function personOf({ name, phone, card }: Extract<SentThing, { kind: "contacts" }>["contacts"][number]): string {
  const read = readCard(card ?? "");
  // By its digits: one number is often on a card twice, written differently.
  const numbers = new Map<string, string>();
  for (const number of [phone ?? "", ...read.phones]) {
    const digits = number.replace(/\D/g, "");
    if (number.trim() && !numbers.has(digits)) numbers.set(digits, number);
  }
  const phones = first([...numbers.values()]).map((number) => said(number, MOST.reach));
  return [said(name || read.name, MOST.name), said(read.organisation, MOST.name), ...phones, ...first(read.emails.filter(isAddress))].filter(Boolean).join(", ");
}

/** An e-mail address whose `@` the router does not read as a tag: a Latin letter or a digit stands before it. */
const isAddress = (text: string): boolean => text.length <= MOST.reach && /^[\w.%+-]*[A-Za-z0-9]@[\w.-]+$/.test(text);

/** The first few of a person's numbers, and how many there are past them. */
function first(ways: readonly string[]): string[] {
  return ways.length > MOST_WAYS ? [...ways.slice(0, MOST_WAYS), `and ${ways.length - MOST_WAYS} more`] : [...ways];
}

/** What is on a list, each put in words as the list comes to it: as far as its room goes, and how many were left out. */
function listed<T>(items: readonly T[], word: (item: T) => string, between: string): string {
  let list = "";
  for (const [index, item] of items.entries()) {
    const part = word(item);
    if (!part) continue;
    if (list && list.length + between.length + part.length > MOST_OF_A_LIST) return `${list}${between}and ${items.length - index} more`;
    list = list ? `${list}${between}${part}` : part;
  }
  return list;
}

/** A part as it is said: one line, cut, with no bracket of its own and nobody tagged. */
function said(text: string | undefined, most: number): string {
  return clipTrimmed(oneLine(inert(text ?? "")).replace(/\[/g, "(").replace(/\]/g, ")"), most);
}

/** The same in quotes: a name or a question, which are words of somebody's own. */
function quoted(text: string | undefined, most: number): string {
  const words = said(text, most).replace(/"/g, "'");
  return words && `"${words}"`;
}
