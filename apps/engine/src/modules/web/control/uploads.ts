/**
 * Files the dashboard sends, on their way to becoming attachments.
 *
 * Every other gateway hands the pipeline a *reference* — a Telegram file id, a Discord CDN URL — and
 * the attachment intake fetches it. A browser has no such reference: it holds bytes. So they land here
 * first, on disk, and what travels into the turn is a path, which is exactly the shape the local
 * gateway already knows how to read.
 *
 * ## Why this directory is a boundary, not just a folder
 *
 * `parseAttachments` accepts any path, which is right for the CLI — it runs as the operator, on their
 * own machine, and `/attach ~/report.pdf` in `nouride chat` is the whole point. It is wrong for a browser:
 * a dashboard account is not necessarily the host's owner, and a request that could name
 * `/etc/shadow` as an attachment would turn "send a file" into "read anything this daemon can". So the
 * chat route accepts paths only from inside this directory, and this module is the only thing that
 * writes here.
 *
 * ## How long a file stays here
 *
 * A file waits here with the message it was attached to, which the dashboard keeps in its box until the person sends
 * it: a week, and a send that comes later is refused by the file's name rather than handed to an agent that cannot
 * open it.
 *
 * Once it is sent, the durable copy is the agent's attachment store: the intake reads these bytes, writes them into
 * the conversation's own directory, and everything afterwards — the model, `read`, the retention sweep — works from
 * there. What is left here is a spare copy of something already saved, so it goes a day after the send rather than
 * living out the retention window twice. Where nobody was asked to read it, a picture sent in a room with no tag, no
 * agent has one and this is the file: it stays until the conversation's list of files lets it go.
 */

import {
  basename,
  ensureDir,
  fileExistsSync,
  join,
  listDir,
  removePath,
  statFile,
  writeFileAtomic,
} from "@nouride/runtime";
import { createLogger, newId } from "@nouride/shared";
import type { ChatAttachmentsPort } from "@/modules/attachments/chat-attachments.store.ts";

const log = createLogger("control.uploads");

/**
 * Files per request.
 *
 * A cap because a browser can offer a thousand-file directory in one drop, and without one the request
 * fills the disk before anything has validated it. Ten is more than a message needs and far less than
 * an accident.
 */
export const MAX_FILES_PER_REQUEST = 10;

/** How long a file waits here for its message: a week, as a message left half written over a weekend is still meant. */
const WAITING_DAYS = 7;

/**
 * How long a spare copy lives here once its message was sent.
 *
 * One day, because that is what it is: a copy of bytes the attachment store already holds. Anything
 * longer keeps two of every screenshot anybody ever sent, in a directory nothing reads.
 */
const SPARE_DAYS = 1;

export interface StoredUpload {
  /** The name on disk, which is deliberately not the name the person chose. */
  path: string;
  /** What they called it — for the chat, the prompt and the transcript. */
  name: string;
  mimeType: string;
  bytes: number;
}

/**
 * A filename that is safe to put on disk, from one that came out of a browser.
 *
 * Windows separators are flattened first: `name` is whatever the client sent, and a backslashed
 * traversal is a perfectly ordinary string in a multipart part header — one that `basename` does not
 * strip on Linux.
 */
export function safeFileName(raw: string): string {
  const flattened = raw.replaceAll("\\", "/");
  const base = basename(flattened).trim();
  const cleaned = base
    .replace(/[^A-Za-z0-9._\-()[\] ]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  return cleaned || "file";
}

/** Why this file cannot be accepted, or null. */
export function refuseUpload(file: { name: string; size: number }, maxBytes: number): string | null {
  if (file.size <= 0) return `"${file.name}" is empty`;
  if (file.size > maxBytes) {
    const mb = (n: number) => Math.max(1, Math.round(n / 1024 / 1024));
    return `"${file.name}" is ${mb(file.size)}MB, over the limit of ${mb(maxBytes)}MB`;
  }
  return null;
}

/** A file as a message names it: its path here, and what the person calls it. */
type Named = { url?: string; filename?: string };

/**
 * Why a message cannot take these files with it, or null.
 *
 * A browser may only attach what it uploaded. `parseAttachments` takes any path, which is correct for the CLI: it runs
 * as the operator, on their own machine. From a browser it would mean a dashboard account could name `/etc/shadow` as
 * an attachment and have the agent read it out. So the path has to be one this daemon wrote itself, in the uploads
 * directory, and nothing else is accepted. And the file has to be there still: one that waited longer than its week is
 * gone, and the person is told which.
 */
export function refuseAttached(uploads: Pick<UploadStore, "holds"> | undefined, files: readonly Named[]): { error: string; plain?: string } | null {
  if (files.some(({ url }) => !uploads?.holds(url ?? ""))) {
    return { error: "attachments have to be uploaded through /chat/upload first: a path from anywhere else is not accepted here" };
  }
  const gone = files.filter(({ url }) => !fileExistsSync(url!)).map(({ filename }) => `"${filename}"`);
  if (gone.length === 0) return null;
  const [is, it] = gone.length === 1 ? ["is", "it"] : ["are", "them"];
  return {
    error: `${gone.join(", ")} ${is} no longer in the uploads: a file not sent is kept for ${WAITING_DAYS} days`,
    plain: `${gone.join(", ")} ${is} not here any more: a file waits ${WAITING_DAYS} days for its message to be sent. Take ${it} out of the message and attach ${it} again.`,
  };
}

export class UploadStore {
  /** When each file went with a message: from then on what is here is a spare copy. Forgotten by a restart, which keeps it for the week. */
  private readonly sent = new Map<string, number>();

  constructor(
    readonly dir: string,
    /** The conversations' lists of files: which of what is here one still names and nothing else holds. */
    private readonly listed: Pick<ChatAttachmentsPort, "onlyCopies">,
  ) {}

  /**
   * Write one file and say where it went.
   *
   * The stored name is `<id>-<safe name>`: the id makes a collision impossible without hiding what the
   * file is, which matters because the agent is about to be handed this path — and a directory of
   * `a3f9c2.bin` is one nobody can reason about.
   */
  async save(file: { name: string; mimeType: string; bytes: Uint8Array }): Promise<StoredUpload> {
    ensureDir(this.dir);
    const name = safeFileName(file.name);
    const path = join(this.dir, `${newId("up")}-${name}`);
    await writeFileAtomic(path, file.bytes);
    return { path, name, mimeType: file.mimeType, bytes: file.bytes.byteLength };
  }

  /**
   * Is this path one of ours?
   *
   * What the chat route asks before letting a browser name a file. Directly inside the directory, not
   * anywhere beneath it — there are no subdirectories here, so a path claiming one is a path trying
   * something.
   */
  holds(path: string): boolean {
    const prefix = this.dir.endsWith("/") ? this.dir : `${this.dir}/`;
    if (!path.startsWith(prefix)) return false;
    const rest = path.slice(prefix.length);
    return rest.length > 0 && !rest.includes("/");
  }

  /** These files went with a message. */
  markSent(files: readonly Named[], now: number = Date.now()): void {
    for (const { url } of files) if (url) this.sent.set(url, now);
  }

  /** Delete what waited longer than `days` for its message, and the spare copies of what was sent. Called from the daily sweep. */
  sweep(days: number = WAITING_DAYS, now: number = Date.now()): number {
    if (days <= 0) return 0;
    const day = 24 * 60 * 60_000;
    const needed = this.listed.onlyCopies("web");
    let removed = 0;
    for (const entry of listDir(this.dir)) {
      if (entry.isDirectory) continue;
      const path = join(this.dir, entry.name);
      if (needed.has(path)) continue;
      const sentAt = this.sent.get(path);
      const stat = statFile(path);
      if (stat && (sentAt === undefined ? stat.mtimeMs < now - days * day : sentAt < now - SPARE_DAYS * day)) {
        removePath(path);
        this.sent.delete(path);
        removed += 1;
      }
    }
    if (removed > 0) log.debug("old upload copies removed", { files: removed });
    return removed;
  }
}
