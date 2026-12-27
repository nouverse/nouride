/**
 * The files people sent in a room or a group, as its transcript hands them over: each under the message it came with.
 *
 * A turn has the files of the question it answers, so in a chat with one agent they are drawn from there. A room's
 * message is a line of its own: two agents may answer it, or nobody, and a few sent close together are read as one. So
 * its files are looked up by the message, in the conversation's list of files, which every message's are put on as it
 * arrives (`ChatAttachmentIndex`).
 *
 * The client is handed an address by the message and a place in it, never a path. What is opened is the copy an agent
 * was given to read, else the upload as it came: a path of any other kind, which `nouride chat` may send, stays unread.
 */

import type { MessageFile } from "@nouride/wire";
import { statFile } from "@nouride/runtime";
import { messageAttachmentRefs } from "@/modules/attachments/chat-attachments.store.ts";
import type { RoomMessage } from "@/modules/chat-events/room-messages.store.ts";
import type { ControlDeps } from "./types.ts";

type Sources = Pick<ControlDeps, "attachmentIndex" | "uploads">;

interface KeptFile {
  path: string;
  bytes: number;
}

/** One file of a message, where its bytes are on this machine. Null where they are not. */
export function keptFile(deps: Sources, message: RoomMessage, index: number): KeptFile | null {
  if (!message.attachments?.[index]) return null;
  const scope = { gateway: message.gatewayId.split(":")[0]!, gatewayId: message.gatewayId, chatId: message.chatId, chatType: "group" as const };
  // By whichever numbered the message, the chat or this connection: the line does not say, and one of the two is listed.
  for (const idsPerConnection of [false, true]) {
    const ref = messageAttachmentRefs({ ...scope, idsPerConnection }, message.id, index + 1)[index]!;
    const listed = deps.attachmentIndex?.find(ref, scope);
    if (!listed) continue;
    const upload = listed.handle?.url;
    for (const path of [listed.localPath, upload && deps.uploads?.holds(upload) ? upload : undefined]) {
      const stat = path ? statFile(path) : null;
      if (path && stat && !stat.isDirectory) return { path, bytes: stat.size };
    }
  }
  return null;
}

/** The messages with each file's size and its address, where it can be opened. */
export function withFiles(deps: Sources, messages: RoomMessage[]): (Omit<RoomMessage, "attachments"> & { attachments?: MessageFile[] })[] {
  return messages.map((message) => {
    if (!message.attachments) return message;
    const at = ["", "chats", message.gatewayId, message.chatId, "messages", message.id, "files"].map(encodeURIComponent).join("/");
    const attachments = message.attachments.map(({ name, mimeType, kind }, index): MessageFile => {
      const kept = keptFile(deps, message, index);
      return { name, mimeType, kind, ...(kept ? { bytes: kept.bytes, url: `${at}/${index}` } : {}) };
    });
    return { ...message, attachments };
  });
}
