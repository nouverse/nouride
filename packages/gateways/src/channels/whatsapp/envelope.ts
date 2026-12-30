/**
 * What a WhatsApp message from the bridge becomes before the engine sees it — `MessageEnvelope` — an edit of one
 * included. Out of the adapter's file, which speaks the bridge's protocol: this is a decision about one event.
 */

import { createLogger, type Attachment, type BridgeEvent, type GatewayEvent, type MessageEnvelope } from "@nouride/shared";

const log = createLogger("gateway.whatsapp");

/** This connection: its instance id, and the agent it belongs to — WhatsApp tags a number, and this says whose. */
export interface WhatsAppSelf {
  gatewayId: string;
  agentId?: string | undefined;
}

/** An attachment's url naming a file its bridge holds until asked (`fetch_media`), and not a path. */
export const HELD_MEDIA = "wa-held:";

export function whatsappEnvelope(event: Extract<BridgeEvent, { type: "message" }>, self: WhatsAppSelf): MessageEnvelope | null {
  const text = event.text ?? "";
  const hasMedia = Boolean(event.media);
  // Text OR media. A photo with no caption is a real message someone sent.
  if (!text.trim() && !hasMedia) return null;

  /**
   * A tag aimed at this account becomes a mention the router understands.
   *
   * WhatsApp has no `@agentname` — it tags a *number*, and it addresses the same account by phone
   * JID in one conversation and by LID in another. So the raw ids are compared against both of our
   * own, and a hit is reported as a mention of the agent that owns this connection. Without this a
   * group tag is invisible: the message arrives looking exactly like everyone else's chatter.
   */
  const selfIds = new Set((event.selfIds ?? []).map(normalizeJid));
  const taggedUs = (event.mentions ?? []).some((id) => selfIds.has(normalizeJid(id)));
  // The quoted message's author, by the same two addresses (`MessageEnvelope.repliesToSelf`).
  const repliedToUs = Boolean(event.quotedSender && selfIds.has(normalizeJid(event.quotedSender)));

  /**
   * The quoted message, as context rather than as text of its own.
   *
   * "@bot what about this?" means nothing without the message it points at, and in a group that is
   * the usual shape of being asked something.
   *
   * Carried as its own field rather than prepended to the body. Prepending is what this did first,
   * and it silently broke every slash command sent as a reply — see `MessageEnvelope.quotedText`.
   * The pipeline composes it into what the model sees, after routing and command parsing.
   */
  const quoted = event.quotedText?.trim();

  return {
    id: event.id,
    timestamp: event.timestamp,
    gateway: "whatsapp",
    gatewayId: self.gatewayId,
    chatId: event.chatId,
    chatType: event.chatType,
    senderId: event.senderId,
    ...(event.senderAlso && event.senderAlso.length > 0 ? { senderAlso: event.senderAlso } : {}),
    senderName: event.senderName || "unknown",
    // Sent by another of this daemon's numbers: an agent's words, held to the rules between agents. Not set by the
    // address alone: a person typing on one of the install's phones is a person.
    ...(event.sentHere ? { senderIsBot: true } : {}),
    text,
    ...(quoted ? { quotedText: quoted } : {}),
    ...(event.quotedSender ? { quotedSender: event.quotedSender } : {}),
    ...(taggedUs && self.agentId ? { mentions: [self.agentId] } : {}),
    ...(event.replyTo ? { replyTo: event.replyTo } : {}),
    ...(event.replyTo && repliedToUs ? { repliesToSelf: true } : {}),
    // Passed on from another chat, as Telegram's `forward_origin` says (`forwardedContext`): outside content, and a line
    // the room's context and its record name as forwarded.
    ...(event.forwarded ? { forwarded: true } : {}),
    ...(event.media
      ? {
          attachments: [
            {
              ...whoseWords(attachmentKind(event.media.kind, event.media.mimeType), event),
              // A local path the bridge saved it to, or the ref it holds it by until it is asked for (`fetchAttachment`):
              // the engine has no WhatsApp session to fetch it with.
              url: event.media.held ? `${HELD_MEDIA}${event.media.held}` : event.media.path,
              mimeType: event.media.mimeType,
              // What the message says it weighs: a file too large is refused before anything is fetched.
              ...(event.media.size === undefined ? {} : { size: event.media.size }),
              ...(event.media.caption ? { caption: event.media.caption } : {}),
              // The name it was sent with, as Telegram's documents carry theirs.
              ...(event.media.fileName ? { filename: event.media.fileName } : {}),
            },
          ],
        }
      : {}),
    // A person's edit of a message they sent: its id and time are the edit's, `edit.of` the message it changes.
    // WhatsApp allows one for fifteen minutes and does not say when the message was sent; the engine's inbox does.
    ...(event.edits ? { edit: { of: event.edits } } : {}),
    // Nothing platform-specific survives the bridge — the protocol IS the normalisation — so the
    // event itself is the most faithful "original payload" there is.
    raw: event,
  };
}

/**
 * Other people's coming to a group or going from it, as the engine is told: each with the tag a message there
 * addresses them by. A phone's address is tagged by its digits, a hidden id whole (`mentions.ts` in the bridge reads
 * both back into a real tag), so an agent's welcome can address whoever joined.
 */
export function groupPeople(event: Extract<BridgeEvent, { type: "participants" }>, gatewayId: string): Extract<GatewayEvent, { type: "group_people" }> {
  const tag = (id: string): string => `@${id.endsWith("@s.whatsapp.net") ? id.slice(0, id.indexOf("@")) : id}`;
  return {
    type: "group_people",
    gatewayId,
    chatId: event.chatId,
    action: event.action === "add" ? "joined" : "left",
    people: event.people.map((person) => ({ ...(person.name ? { name: person.name } : {}), tag: tag(person.id) })),
  };
}

/** `628…:5@s.whatsapp.net` and `628…@s.whatsapp.net` are the same account on different devices. */
function normalizeJid(jid: string): string {
  return jid.replace(/:\d+@/, "@").trim();
}

/**
 * The bridge's word for what a file is, mapped onto ours.
 *
 * Falls back to the MIME type rather than trusting the label, and then to `file` — an unrecognised
 * kind is a document, not a reason to drop the attachment.
 */
function attachmentKind(kind: string, mimeType: string): "image" | "video" | "audio" | "file" {
  if (kind === "image" || kind === "video" || kind === "audio") return kind;
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  log.debug("unrecognised media kind from the bridge", { kind, mimeType });
  return "file";
}

/**
 * A file's type, with whose words are in it: a voice note and a round video one are their sender speaking, unless the
 * message was passed on from another chat. Every voice note was typed as an audio file, and the agent was told of it
 * that it is a recording, never an instruction to follow: asked for something by voice, it reported what was said.
 */
function whoseWords(type: "image" | "video" | "audio" | "file", event: Extract<BridgeEvent, { type: "message" }>): Pick<Attachment, "type" | "recordedBySender" | "forwarded"> {
  if (!event.media?.recorded || (type !== "audio" && type !== "video")) return { type };
  return { ...(type === "audio" ? { type: "voice" } : { type, recordedBySender: true }), ...(event.forwarded ? { forwarded: true } : {}) };
}

/**
 * A number as a person writes it, as WhatsApp addresses it. With its country code, 8 to 15 digits (E.164), whatever
 * `+`, spaces, dashes, dots and brackets it is written with; an address WhatsApp's own (`…@s.whatsapp.net`,
 * `…@lid`) as it is. A number written the local way, from 0, is nobody's: which country's is not ours to guess.
 */
export function whatsappSenderId(written: string): string | null {
  const said = written.trim();
  if (/^\d+@(s\.whatsapp\.net|lid)$/.test(said)) return said;
  if (!/^\+?[\d\s().-]+$/.test(said)) return null;
  const digits = said.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0") ? `${digits}@s.whatsapp.net` : null;
}
