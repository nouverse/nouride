/**
 * Files waiting to be sent with the next message.
 *
 * Upload happens on pick, not on send. A person attaches three screenshots and then spends a minute
 * writing, and doing the work in that minute is the difference between "send" being instant and "send"
 * being a progress bar — and between a file that is too large being refused now, while they can pick a
 * different one, and being refused after they have written a paragraph.
 *
 * They are the box's, not the page's (`lib/chat-box.ts`): a file goes on uploading while another page is open, and is
 * attached still on the way back. What this tab holds of one, its bytes for a preview and for the pane to open, is
 * `lib/draft-file.ts`'s until the file is sent or taken out.
 */

import { useCallback } from "react";
import { api, ApiError } from "@/commons/lib/api";
import type { AttachedFile } from "@/commons/components/ui/FileDrop";
import { addFiles, endUpload, isUploading, readyFiles, removeFiles, useBoxFiles, type BoxFile, type ReadyAttachment } from "@/commons/lib/chat-box";
import { draftOf, keepDraft, opensBeforeSend } from "@/commons/lib/draft-file";

export interface Attachments {
  /** For the tray. */
  files: AttachedFile[];
  /** Uploaded and ready to travel with a message. */
  ready: ReadyAttachment[];
  /** Something is still on its way up. */
  uploading: boolean;
  /** Something the daemon does not have, on its way or refused: the send waits, or it would leave that file behind. */
  unsent: boolean;
  add: (files: File[]) => void;
  remove: (id: string) => void;
  /** Every file taken out: the message they were for was put aside for another one. */
  clear: () => void;
}

/** Said on a file whose upload this page's reload cut off: its bytes went with the page. */
const CUT_OFF = "not uploaded: attach it again";

/** A file of the box as the tray draws it: an image with its picture, while this tab has the picture. */
function drawn(file: BoxFile): AttachedFile {
  const { id, name, mimeType, bytes } = file;
  // Only images get a preview. An object URL for a 40MB video shows nothing useful.
  const image = mimeType.startsWith("image/") ? draftOf(id)?.url : undefined;
  return {
    id,
    name,
    mimeType,
    bytes,
    ...(image ? { previewUrl: image } : {}),
    opens: draftOf(id) !== null && opensBeforeSend(name, mimeType),
    ...(file.stored ? { status: "ready" } : isUploading(id) ? { status: "uploading" } : { status: "error", error: file.error ?? CUT_OFF }),
  };
}

/** The most one request carries, unless a single file is larger: it has two minutes to arrive, and the daemon takes 128 MB in one. */
const ONE_REQUEST = 32_000_000;
/** The most files the daemon takes from one pick (`MAX_FILES_PER_REQUEST`). More go together, for it to turn down. */
const MOST_FILES = 10;

/** A file picked, on its way to the daemon. */
interface Going {
  id: string;
  file: File;
}

/** Files in as many requests as they need, in the order they were picked: three videos it takes one by one were refused together. */
function inTurns(picked: Going[]): Going[][] {
  if (picked.length > MOST_FILES) return [picked];
  const turns: Going[][] = [];
  let room = -1;
  for (const going of picked) {
    if (going.file.size > room) {
      turns.push([]);
      room = ONE_REQUEST;
    }
    turns.at(-1)!.push(going);
    room -= going.file.size;
  }
  return turns;
}

/**
 * One request after another, each file told what came of it as its own is answered.
 *
 * The daemon answers in the order it was given, so the results are matched back by position. A file a request each
 * would multiply the round trips for the common case of dropping a handful of screenshots.
 */
async function upload(picked: Going[]): Promise<void> {
  for (const turn of inTurns(picked)) {
    // One taken out while those before it went up is not sent.
    const sent = turn.filter(({ id }) => isUploading(id));
    if (sent.length === 0) continue;
    try {
      const { files } = await api.chatUpload(sent.map(({ file }) => file));
      sent.forEach(({ id }, index) => endUpload(id, files[index] ? { stored: files[index] } : {}));
    } catch (err) {
      // The daemon's own sentence when it has one — "shot.png is 30MB, the limit is 20MB" is written
      // for the person looking at the tray, and replacing it with "upload failed" throws away the
      // only useful half.
      const error = err instanceof ApiError ? err.message : "could not be uploaded";
      for (const { id } of sent) endUpload(id, { error });
    }
  }
}

function attach(box: string, picked: File[]): void {
  if (picked.length === 0) return;
  const fresh: BoxFile[] = picked.map((file) => ({
    id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: file.name,
    mimeType: file.type || "application/octet-stream",
    bytes: file.size,
  }));
  fresh.forEach((file, index) => keepDraft(file.id, picked[index]!));
  addFiles(box, fresh);
  void upload(fresh.map(({ id }, index) => ({ id, file: picked[index]! })));
}

export function useAttachments(box: string): Attachments {
  const kept = useBoxFiles(box);
  return {
    files: kept.map(drawn),
    ready: readyFiles(kept),
    uploading: kept.some((file) => isUploading(file.id)),
    unsent: kept.some((file) => !file.stored),
    add: useCallback((picked: File[]) => attach(box, picked), [box]),
    remove: useCallback((id: string) => removeFiles(box, [id]), [box]),
    clear: useCallback(() => removeFiles(box), [box]),
  };
}
