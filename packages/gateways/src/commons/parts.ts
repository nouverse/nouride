/**
 * A message sent in parts, its text and then its files, and what is left of one that landed only in part. Apart from
 * `resilience.ts`, which holds and sends again what this leaves.
 */

import type { Attachment, OutboundMessage } from "@nouride/shared";

/**
 * A message that landed in part: its first chunks or attachments went out, then one failed. Thrown by a
 * gateway's `deliver` so `send` buffers only what is left — re-sending the whole message would show the
 * person the part they already have a second time.
 */
export class PartialDeliveryError extends Error {
  override name = "PartialDeliveryError";
  constructor(
    /** The ids of what did go out — the message was delivered, if not all of it. */
    readonly sentIds: string[],
    /** What is still to send: the remaining text and attachments, quoting nothing. */
    readonly remaining: OutboundMessage,
    readonly reason: unknown,
  ) {
    super(`delivered in part: ${String(reason)}`);
  }
}

/** What a failed part leaves to send: the rest of the text, or — once the text went — the rest of the files. */
export function remainingAfter(
  msg: OutboundMessage,
  at: { textParts: readonly string[]; textIndex: number } | { attachmentIndex: number },
): OutboundMessage {
  const { replyTo: _replyTo, ...rest } = msg;
  return "textIndex" in at
    ? { ...rest, text: at.textParts.slice(at.textIndex).join("\n\n") }
    : { ...rest, text: "", attachments: (msg.attachments ?? []).slice(at.attachmentIndex) };
}

/**
 * Send a message the way every adapter does — its text in parts, then its files, each part pushing the id
 * it got onto `ids` — and when a part fails after an earlier one landed, throw a `PartialDeliveryError`
 * naming what is left. The adapters keep everything that is platform-specific; this keeps the one rule
 * they share.
 */
export async function deliverInParts(
  msg: OutboundMessage,
  textParts: readonly string[],
  send: {
    text: (part: string, index: number, ids: string[]) => Promise<void>;
    attachment: (attachment: Attachment, ids: string[]) => Promise<void>;
    /**
     * Several files as one message, for a platform that has that. Used only for a message that says its files are
     * one set (`OutboundMessage.together`). `take` says how many of the files still to send, from the first of
     * them, can go as one: fewer than two is none, and that file goes by itself.
     */
    album?: { take: (left: readonly Attachment[]) => number; send: (files: readonly Attachment[], ids: string[]) => Promise<void> };
  },
  /** Waited for before each part — every one is a message of its own to the platform (`Pacer`). */
  pace: () => Promise<void> = async () => {},
): Promise<string[]> {
  const ids: string[] = [];
  let at: Parameters<typeof remainingAfter>[1] = { textParts, textIndex: 0 };
  try {
    for (const [index, part] of textParts.entries()) {
      at = { textParts, textIndex: index };
      await pace();
      await send.text(part, index, ids);
    }
    const files = msg.attachments ?? [];
    const album = msg.together ? send.album : undefined;
    for (let index = 0; index < files.length; ) {
      // What is left, should this part fail, starts at the first file of it that did not land.
      at = { attachmentIndex: index };
      await pace();
      const together = album ? album.take(files.slice(index)) : 0;
      if (album && together >= 2) {
        const before = ids.length;
        await album.send(files.slice(index, index + together), ids).catch((err: unknown) => {
          // A refused album may go file by file: what landed of it, an id each, is not sent again.
          at = { attachmentIndex: index + ids.length - before };
          throw err;
        });
        index += together;
      } else {
        await send.attachment(files[index]!, ids);
        index += 1;
      }
    }
  } catch (err) {
    if (ids.length === 0) throw err;
    throw new PartialDeliveryError([...ids], remainingAfter(msg, at), err);
  }
  return ids;
}
