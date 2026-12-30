/**
 * A file an agent sends, on the wire and after: into a chat through a connection, and a copy of it kept with the files
 * of the chat it went to.
 *
 * One place for both sends. `send` puts a file into the chat its call came from, or with a `to` carries one into
 * another chat. Each hands the platform the same bytes the same way, and each leaves the chat it reached a copy it can
 * open: the dashboard draws a sent file from that copy, and `attachment_read` in that chat lists it, so whoever is
 * asked there about "the file you sent" can open it.
 */

import { UnderWayError } from "@nouride/gateways";
import { readFileBytes } from "@nouride/runtime";
import { contained, createLogger, type Attachment } from "@nouride/shared";
import { isStored } from "@/modules/attachments/store.ts";
import type { MissedFiles } from "@/modules/tools/builtins/attach.ts";
import type { PipelineDeps } from "./deps.ts";

const log = createLogger("pipeline.sent-files");

/**
 * The index an outbound file is stored under.
 *
 * The store's file names carry the index of the attachment *within its message*, and a sent file is kept one at a
 * time, so it is always the first. A shared constant rather than a bare `0` because the number means "position in the
 * message", not "the only one".
 */
const OUTBOUND_INDEX = 0;

/** What a send of files comes to: the ids, if any, whether it actually arrived, and when it will not, why. */
export interface SendAttachmentResult {
  ids: string[];
  delivered: boolean;
  /** The platform's refusal, in its words — a chat the bot cannot write to will not take the file later either. */
  refused?: string;
  /** The refusal is of a file still on its way: it may arrive, so it is sent no other way either (`UnderWayError`). */
  underWay?: true;
  /** None went out, and a connection that is down holds them: they go when it is back, and sent again are there twice. */
  held?: true;
  /** The files that did not go out, where others did. */
  missed?: MissedFiles;
}

/** A chat a file goes into: the connection it goes out on, and the chat there. */
export interface FilesTo {
  gatewayId: string;
  chatId: string;
}

/**
 * Put files on the wire into a chat. Several are one set (`OutboundMessage.together`): an album where the platform
 * has albums, in this order. `late` is handed those a connection held, once they are there: all of them, or the rest.
 */
export async function wireFiles(deps: Pick<PipelineDeps, "gateways">, to: FilesTo, files: readonly Attachment[], late?: (landed: readonly Attachment[]) => void): Promise<SendAttachmentResult> {
  const gateway = deps.gateways.get(to.gatewayId);
  if (!gateway) {
    log.warn("a file to send has no gateway", { gateway_id: to.gatewayId });
    return { ids: [], delivered: false };
  }
  let ids: string[];
  let missed: MissedFiles | undefined;
  try {
    ids = await gateway.send({
      gatewayId: to.gatewayId,
      chatId: to.chatId,
      // Empty: the caption rides on the attachment, so the adapter decides whether that is a separate
      // message or a caption field. A text here would be a second message nobody asked for.
      text: "",
      // Without where each was read from: that is for the sender's record, and a path of this machine is no platform's.
      attachments: files.map(({ readFrom: _from, ...file }) => file),
      ...(files.length > 1 ? { together: true as const } : {}),
      // What is left of a message is its end: the text is empty here, so these are the last of the files.
      onPartial: (rest, refused, underWay) => {
        missed = { files: files.slice(files.length - (rest.attachments?.length ?? 0)), ...(refused ? { refused } : {}), ...(underWay ? { underWay: true as const } : {}) };
      },
      ...(late ? { onDelivered: contained(log, "could not keep files that landed later", () => late(missed?.files ?? files)) } : {}),
    });
  } catch (err) {
    log.warn("a sent file was refused", { gateway_id: to.gatewayId, error: String(err) });
    return { ids: [], delivered: false, refused: err instanceof Error ? err.message : String(err), ...(err instanceof UnderWayError ? { underWay: true as const } : {}) };
  }
  // A transport with ids proves delivery by producing one. A transport without them has nothing to
  // prove it with, and its `send` throws when it fails — so reaching here is the proof.
  const delivered = gateway.addressableMessages === false || ids.length > 0;
  return { ids, ...(missed ? { missed } : {}), delivered, ...(delivered ? {} : { held: true as const }) };
}

/** A sent file's copy: where it lies, and the ref `attachment_read` opens it by in the chat it went to. */
export interface SentCopy {
  path: string;
  ref: string | null;
}

/**
 * Keep a copy of a file `agentId` sent, with the files of the chat it went to, and list it there.
 *
 * A sent file is handed over as a buffer and no path — for a local file because the platform wants bytes, for a URL
 * because it was fetched here. So there is nothing on disk to point a reader at unless one is made, and the right
 * place is the directory that conversation's inbound files live in: the retention sweep already governs it, and
 * `read` already reaches it.
 *
 * Listed in the chat's own index, so the *other* agents in the room can open it — the case that started the index:
 * one agent sent a photo, everybody else overheard the sentence and not the attachment, and asked about it they
 * correctly said they only receive text. The ref is keyed on the stored path rather than a message id, because an
 * outbound file has no message id worth keying on: the dashboard's connection returns none at all, and a platform's id
 * arrives after the send. The path carries the date, the conversation and the position, and one send writes one file.
 *
 * Null where it could not be kept. Never throws: the file is delivered by the time this runs, and losing the copy must
 * never turn a send that arrived into an error.
 */
export async function keepSentCopy(
  deps: Pick<PipelineDeps, "attachments" | "attachmentIndex">,
  to: FilesTo & { agentId: string; platform: string },
  attachment: Attachment,
): Promise<SentCopy | null> {
  if (!deps.attachments) return null;
  try {
    const outcome = await deps.attachments.store(
      { agentId: to.agentId, gatewayId: to.gatewayId, chatId: to.chatId },
      attachment,
      // The bytes are already in hand — this "fetch" is the identity. A file with neither buffer nor
      // a readable path is recorded as metadata only, which is still better than silence.
      async (candidate) => candidate.buffer ?? (candidate.url && !candidate.url.startsWith("http") ? await readFileBytes(candidate.url) : null),
      OUTBOUND_INDEX,
    );
    if (!isStored(outcome)) return null;
    const ref =
      deps.attachmentIndex?.register({
        key: `out:${outcome.localPath}`,
        gateway: to.platform,
        chatId: to.chatId,
        gatewayId: to.gatewayId,
        name: attachment.filename ?? "file",
        mimeType: attachment.mimeType,
        kind: attachment.type,
        ...(outcome.size === undefined ? {} : { size: outcome.size }),
        localPath: outcome.localPath,
        fromAgent: to.agentId,
        at: Date.now(),
      }) ?? null;
    return { path: outcome.localPath, ref };
  } catch (err) {
    log.debug("a sent file's copy was not kept", { agent_id: to.agentId, error: String(err) });
    return null;
  }
}
