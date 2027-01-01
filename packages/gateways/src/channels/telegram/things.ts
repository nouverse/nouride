/**
 * What a Telegram message is that is neither words nor a file: a place, a contact, a poll. Its words are made where
 * every platform's are (`commons/things.ts`).
 */

import type { Message } from "grammy/types";
import type { SentThing } from "@nouride/shared";

export function telegramThing({ venue, location, contact, poll }: Pick<Message, "venue" | "location" | "contact" | "poll">): SentThing | null {
  // A place with a name on the map comes with its bare place beside it, for apps that know no names.
  if (venue) return { kind: "location", latitude: venue.location.latitude, longitude: venue.location.longitude, name: venue.title, address: venue.address };
  if (location) return { kind: "location", latitude: location.latitude, longitude: location.longitude, ...(location.live_period ? { live: true as const } : {}) };
  if (contact) {
    const name = [contact.first_name, contact.last_name].filter(Boolean).join(" ");
    return { kind: "contacts", contacts: [{ name, phone: contact.phone_number, ...(contact.vcard ? { card: contact.vcard } : {}) }] };
  }
  if (poll) return { kind: "poll", question: poll.question, options: poll.options.map((option) => option.text), ...(poll.allows_multiple_answers ? { several: true as const } : {}) };
  return null;
}
