/**
 * Reading attachment metadata off a Discord message.
 *
 * See the note in `channels/telegram/attachments.ts`: this was the third concern in the shared
 * module, and it belongs beside the adapter that is its only caller.
 */

import type { Attachment } from "@nouride/shared";
import { attachmentTypeFor } from "../../commons/attachments.ts";

/** Discord's attachment shape, narrowed to what we read. */
export interface DiscordAttachmentLike {
  url?: string;
  name?: string | null;
  contentType?: string | null;
  size?: number;
  duration?: number | null;
}

/**
 * `voice`: the message is a voice one, which Discord says of the message and not of its file. Recorded in the app, it is
 * its sender speaking, and typed as an audio file the agent was told it is a recording, never an instruction to follow.
 * One that was forwarded is somebody else speaking.
 */
export function discordAttachments(attachments: readonly DiscordAttachmentLike[], message: { voice?: boolean; forwarded?: boolean } = {}): Attachment[] {
  return attachments.map((attachment) => {
    const mimeType = attachment.contentType ?? "application/octet-stream";
    const type = attachmentTypeFor(mimeType);
    return {
      ...(message.voice && type === "audio" ? { type: "voice" as const, ...(message.forwarded ? { forwarded: true } : {}) } : { type }),
      ...(attachment.url ? { url: attachment.url } : {}),
      mimeType,
      ...(attachment.name ? { filename: attachment.name } : {}),
      ...(attachment.size !== undefined ? { size: attachment.size } : {}),
      ...(attachment.duration !== null && attachment.duration !== undefined
        ? { duration: attachment.duration }
        : {}),
    };
  });
}
