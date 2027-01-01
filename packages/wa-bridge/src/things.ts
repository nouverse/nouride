/**
 * What a person sends that is neither words nor a file, read off the message as WhatsApp has it: a place, people's
 * contacts, a poll, a sticker that no picture is behind. Unread, such a message said nothing and was let go of, and
 * its sender got no answer.
 */

import type { proto } from "@whiskeysockets/baileys";
import type { SentThing } from "./protocol.ts";

/** A sticker that is a drawing the phone plays (Lottie): its file is no picture, and nothing here could make it one. */
export const drawnByPhone = (sticker: proto.Message.IStickerMessage): boolean => sticker.isLottie === true || sticker.mimetype === "application/was";

/** What the content of a message is, its wrappers taken off; null for words, for a file, and for what is no message. */
export function thingIn(content: proto.IMessage | undefined): SentThing | null {
  const [place, live] = [content?.locationMessage, content?.liveLocationMessage];
  const at = place ?? live;
  if (typeof at?.degreesLatitude === "number" && typeof at.degreesLongitude === "number") {
    return {
      kind: "location",
      latitude: at.degreesLatitude,
      longitude: at.degreesLongitude,
      ...(place?.name ? { name: place.name } : {}),
      ...(place?.address ? { address: place.address } : {}),
      ...(live || place?.isLive ? { live: true as const } : {}),
    };
  }
  const contacts = content?.contactMessage ? [content.contactMessage] : content?.contactsArrayMessage?.contacts;
  if (contacts?.length) {
    return { kind: "contacts", contacts: contacts.map(({ displayName, vcard }) => ({ ...(displayName ? { name: displayName } : {}), ...(vcard ? { card: reachedBy(vcard) } : {}) })) };
  }
  const poll = content?.pollCreationMessage ?? content?.pollCreationMessageV2 ?? content?.pollCreationMessageV3 ?? content?.pollCreationMessageV5;
  if (poll) {
    return {
      kind: "poll",
      question: poll.name ?? "",
      options: (poll.options ?? []).map((option) => option.optionName ?? ""),
      // One, or as many as the number says: nought is any number of them.
      ...(poll.selectableOptionsCount === 1 ? {} : { several: true as const }),
    };
  }
  const sticker = content?.stickerMessage;
  if (sticker && drawnByPhone(sticker)) return { kind: "sticker", ...(sticker.accessibilityLabel ? { label: sticker.accessibilityLabel } : {}) };
  return null;
}

/** A line of a contact card that says who it is of or how to reach them, after the group some phones write before it. */
const SAYS_WHO = /^(?:[\w-]{1,40}\.)?(?:FN|ORG|TEL|EMAIL)[;:]/i;

/** The most of those lines that are handed up, well past what one person has: a card of thousands is somebody's joke. */
const LINES_OF_A_CARD = 50;

/** Those lines of a card. The rest stays here: a photo is tens of kilobytes, and one message may hold 257 cards. */
function reachedBy(card: string): string {
  // A long line goes on in the next, after a space or a tab.
  const lines = card.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  return lines.filter((line) => SAYS_WHO.test(line)).slice(0, LINES_OF_A_CARD).join("\n");
}
