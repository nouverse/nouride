/**
 * What was sent with a side question, read for it: a `/btw` written as the caption of a picture or a file.
 *
 * A side question has no tools, so nothing in it can open a file. The daemon reads each one before the question is
 * asked, by the readers it has, inside the side question's own minute:
 *
 * - a picture is shown beside the question, or put into words where this install reads pictures with another model;
 * - a text file is given as its text, and a PDF or an Office file as the text `doc.py` reads from it, both to
 *   `attachment_read`'s limit, a cut said with how much was read;
 * - anything else (a video, sound, an archive, a file of no kind read here) is named with the reason it was not read,
 *   and is not fetched at all.
 *
 * None of it is the conversation's, as the question is not. The bytes go to a folder of the side question's own, inside
 * the daemon's data where no agent's command reaches, and the folder is removed when the side question ends: not to the
 * attachment store, whose files a later turn opens. The file the caption came with is never put on the conversation's
 * list of files (`arrival.ts`) and the others of a burst are taken back off it (`unlist`), so no later turn is handed
 * them and `attachment_read` lists none of them.
 */

import { extname, join, randomHex, readFileBytes, readHeadBytes, removePath } from "@nouride/runtime";
import { createLogger, formatBytes, imageMode, type Attachment, type ImageRefPart, type LoadedAgent, type MessageEnvelope } from "@nouride/shared";
import { ownAttachmentRefs } from "@/modules/attachments/chat-attachments.store.ts";
import { isStored, type AttachmentOutcome, type StoredAttachment } from "@/modules/attachments/store.ts";
import { readImage } from "@/modules/attachments/vision.ts";
import { docPyIn, officeKind, readOffice, TRAIL_MARK, type OfficeReader, type Section } from "@/modules/memory/index.ts";
import { TEXT_LIMIT } from "@/modules/tools/builtins/attachment.ts";
import { documentKindFor, looksBinary } from "@/modules/tools/builtins/document-kind.ts";
import { MAX_CARRIED_IMAGES } from "./attachments.ts";
import type { PipelineDeps } from "./deps.ts";

const log = createLogger("pipeline.side-files");

/** The folder in the daemon's data each side question's own folder is made in. */
const FOLDER = "side-questions";

type Deps = Pick<PipelineDeps, "config" | "registry" | "providers" | "usage" | "gateways" | "attachments" | "attachmentIndex" | "builtinSkillsDir">;

/** What a side question is handed of the files sent with it. */
export interface SideFilesRead {
  /** Each file's name, in the order sent: what the question's frame lists. */
  names: string[];
  /** The pictures shown beside the question. */
  pictures: ImageRefPart[];
  /** Each file under its name: its text, that it is shown, or why it was not read. Empty when nothing was sent. */
  text: string;
}

const NOTHING: SideFilesRead = { names: [], pictures: [], text: "" };

/** One file, as the question carries it. */
interface Entry {
  lines: string[];
  picture?: ImageRefPart;
}

/** A file the answer cannot speak for, said with the reason and where it is better sent. */
function unseen(name: string, reason: string, how = "was not read"): Entry {
  return { lines: [`[${name} ${how}: ${reason}. It is better sent in the chat.]`] };
}

/** Text to the limit, and the line above it: a cut one says how much of it is there. */
function textEntry(name: string, text: string): Entry {
  if (text.length <= TEXT_LIMIT) return { lines: [`[${name}, its text:]`, text] };
  const count = (n: number) => n.toLocaleString("en");
  return { lines: [`[${name}, its text, cut: the first ${count(TEXT_LIMIT)} of ${count(text.length)} characters are below, and the rest was not read.]`, text.slice(0, TEXT_LIMIT)] };
}

/** A document's sections as one text: a sheet's or a heading's name, and its pages, said where they change. */
function textOfSections(sections: readonly Section[], title: string): string {
  const out: string[] = [];
  let last = "";
  for (const section of sections) {
    const under = section.trail.startsWith(`${title}${TRAIL_MARK}`) ? section.trail.slice(title.length + TRAIL_MARK.length) : "";
    const pages = section.pageFrom === undefined ? "" : section.pageFrom === section.pageTo ? `page ${section.pageFrom}` : `pages ${section.pageFrom} to ${section.pageTo}`;
    const where = [under, pages].filter(Boolean).join(", ");
    if (where && where !== last) out.push(`(${where})`);
    last = where;
    out.push(section.text);
  }
  return out.join("\n\n");
}

/** A name as it is said in the question: one line, and none of the brackets the question's own notes are written in. */
function shownName(attachment: Attachment, position: number, several: boolean): string {
  const given = (attachment.filename ?? "").replace(/[[\]\r\n]+/g, " ").trim().slice(0, 120);
  if (given) return given;
  const kind = attachment.type === "image" ? "picture" : attachment.type;
  return several ? `${kind} ${position + 1}` : kind;
}

/** Why a file is not fetched at all: its reading would not fit in a side question's minute, by its kind or its name. */
function notFetched(attachment: Attachment): string | null {
  if (attachment.type === "video") return "a video takes longer to open than a side question has";
  if (attachment.type === "voice" || attachment.type === "audio") return "sound is not listened to in a side question";
  if (documentKindFor(attachment.filename ?? "")?.kind === "archive") return "an archive takes longer to open than a side question has";
  return null;
}

/** A folder removed, and never a throw: what removes it runs where a side question ends, which must end whatever a disk says. */
function remove(path: string): void {
  try {
    removePath(path);
  } catch (err) {
    log.warn("a side question's folder could not be removed", { error: String(err) });
  }
}

export class SideFiles {
  /** Whether what a process that ended mid-question left in the folder was removed: once, before the first is made. */
  private cleared = false;

  constructor(private readonly deps: Deps) {}

  /**
   * The message's files out of the conversation's list. The one the caption came with was never put on it
   * (`arrival.ts`); the others of a burst, an album's pictures that carry no caption, were listed as they arrived, each
   * under the message it came with. Whatever comes of the question (answered, refused as one at a time, sent with no
   * words): a file sent with `/btw` is not one the conversation holds.
   */
  unlist(envelope: MessageEnvelope): void {
    if (envelope.attachments?.length) this.deps.attachmentIndex?.forget(ownAttachmentRefs(envelope));
  }

  /**
   * The files read for `question`, and what removes the folder they were read in. `discard` is called when the side
   * question ends, however it ends: a reader `signal` did not stop may write after it, so the folder is removed again
   * once the reading has ended too.
   */
  take(agent: LoadedAgent, envelope: MessageEnvelope, question: string, signal: AbortSignal): { read: Promise<SideFilesRead>; discard: () => void } {
    const attachments = envelope.attachments ?? [];
    if (attachments.length === 0) return { read: Promise.resolve(NOTHING), discard: () => {} };
    const parent = join(this.deps.config.daemon.dataDir, FOLDER);
    if (!this.cleared) remove(parent);
    this.cleared = true;
    const dir = join(parent, randomHex(8));
    const read = this.read(agent, envelope, { question, dir, signal });
    return {
      read,
      discard: () => {
        remove(dir);
        void read.catch(() => {}).then(() => remove(dir));
      },
    };
  }

  private async read(agent: LoadedAgent, envelope: MessageEnvelope, at: { question: string; dir: string; signal: AbortSignal }): Promise<SideFilesRead> {
    const startedAt = Date.now();
    const attachments = envelope.attachments ?? [];
    const refs = ownAttachmentRefs(envelope);
    const names = attachments.map((attachment, position) => shownName(attachment, position, attachments.length > 1));
    const fetched = await this.fetch(agent, envelope, at);
    // The first pictures are the ones looked at, in the order sent: a file's bytes say it is one only once fetched.
    let pictures = 0;
    const ranks = fetched.map((outcome) => (outcome && typeof outcome !== "string" && isStored(outcome) && outcome.type === "image" ? pictures++ : -1));
    const entries = await Promise.all(
      fetched.map(async (outcome, position): Promise<Entry> => {
        const name = names[position]!;
        if (typeof outcome === "string") return unseen(name, outcome);
        if (!isStored(outcome)) return unseen(name, outcome.unavailable);
        try {
          if (outcome.type === "image") return await this.picture(agent, name, outcome, { ...at, rank: ranks[position]!, ref: refs[position]! });
          return await this.words(name, outcome, at);
        } catch (err) {
          log.warn("a side question's file could not be read", { agent_id: agent.config.id, error: String(err) });
          return unseen(name, "it could not be opened");
        }
      }),
    );
    const shown = entries.flatMap((entry) => (entry.picture ? [entry.picture] : []));
    log.info("a side question's files read", { agent_id: agent.config.id, chat_id: envelope.chatId, files: attachments.length, shown: shown.length, ms: Date.now() - startedAt });
    return { names, pictures: shown, text: entries.map((entry) => entry.lines.join("\n")).join("\n\n") };
  }

  /** Each file into the side question's folder, by the store's own limits and the connection's own fetch: or why not. */
  private async fetch(agent: LoadedAgent, envelope: MessageEnvelope, at: { dir: string; signal: AbortSignal }): Promise<(AttachmentOutcome | string)[]> {
    const attachments = envelope.attachments ?? [];
    const store = this.deps.attachments?.rootedAt(at.dir);
    const gateway = this.deps.gateways.get(envelope.gatewayId);
    const fetcher = gateway?.fetchAttachment?.bind(gateway);
    const scope = { agentId: agent.config.id, gatewayId: envelope.gatewayId, chatId: envelope.chatId };
    return await Promise.all(
      attachments.map(async (attachment, position) => {
        const skipped = notFetched(attachment);
        if (skipped) return skipped;
        if (!store) return "files are not taken in on this install";
        if (!fetcher) return "this connection cannot fetch files";
        return await store.store(scope, attachment, fetcher, position, at.signal);
      }),
    );
  }

  /** A picture: shown, put into words by the model this install reads pictures with, or said not to be seen. */
  private async picture(agent: LoadedAgent, name: string, file: StoredAttachment, at: { question: string; signal: AbortSignal; rank: number; ref: string }): Promise<Entry> {
    const media = this.deps.config.media;
    const mode = imageMode(media);
    if (mode === "off") return unseen(name, "reading pictures is switched off on this install", "is not shown");
    if (at.rank >= MAX_CARRIED_IMAGES) return unseen(name, `a side question takes ${MAX_CARRIED_IMAGES} pictures at most`, "is not shown");
    if ((file.size ?? 0) > media.maxImageBytes) {
      return unseen(name, `it is larger than a picture a model is sent (${formatBytes(file.size ?? 0)}, the limit is ${formatBytes(media.maxImageBytes)})`, "is not shown");
    }
    if (mode === "native") {
      return {
        lines: [`[${name}: a picture, shown to you with this question.]`],
        picture: { type: "image_ref", ref: at.ref, localPath: file.localPath, mimeType: file.mimeType, filename: name },
      };
    }
    const described = await readImage(this.deps, { agentId: agent.config.id, bytes: await readFileBytes(file.localPath), mimeType: file.mimeType, ...(file.size === undefined ? {} : { size: file.size }), prompt: at.question, signal: at.signal });
    if ("error" in described) return unseen(name, described.error);
    return { lines: [`[${name}: a picture, put into words for you by another model:]`, described.description] };
  }

  /** A file that is no picture: a document through `doc.py`, text as it is, or named as a kind not read here. */
  private async words(name: string, file: StoredAttachment, at: { dir: string; signal: AbortSignal }): Promise<Entry> {
    const kind = officeKind(extname(file.filename ?? "").toLowerCase());
    if (kind) {
      const skills = this.deps.builtinSkillsDir;
      if (!skills) return unseen(name, "the document reader is not part of this install");
      // Its cache and its work are in the side question's folder: the knowledge base's cache is for what is kept.
      const reader: OfficeReader = { script: docPyIn(skills), cacheDir: join(at.dir, "documents") };
      const read = await readOffice(file.localPath, kind, name, reader, at.signal);
      if (read.kind === "unreadable") return unseen(name, `${read.reason.replace(/\.$/, "")}${read.needs ? ` (${read.needs})` : ""}`);
      if (read.sections.length === 0) return unseen(name, "it has no text to read, as a scanned page has none");
      return textEntry(name, textOfSections(read.sections, name));
    }
    if (looksBinary(await readHeadBytes(file.localPath, TEXT_LIMIT))) return unseen(name, `it is not text, a picture or a document read here (${file.mimeType})`);
    return textEntry(name, new TextDecoder().decode(await readFileBytes(file.localPath)));
  }
}
