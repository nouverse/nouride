/**
 * `memory_write` about=knowledge: a document someone hands an agent to keep, into the knowledge base
 * (0.8.20), with the English title search finds it by (0.8.23); and, with `document`, what a file already kept is,
 * written or corrected. Its own file since the title: the memory tools' file was past its size, and keeping a document
 * is the one part of `memory_write` that reads files and talks to collections.
 */

import { basename, closeBeneath, movedWhileRead, openBeneath, readBeneath, resolveWithin, statFile } from "@nouride/runtime";
import type { ToolContext, ToolResult } from "@nouride/shared";
import { sentName, storedName } from "@/modules/attachments/store.ts";
import { memoryTextIsEnglish, TITLE_MAX, type Memory, type Speaker } from "@/modules/memory/index.ts";
import type { AttachmentReadOptions } from "@/modules/tools/builtins/attachment.ts";
import { textHoldsCredential, type FileChecks } from "@/modules/tools/builtins/local-file.ts";
import { holdsCredentials } from "@/modules/tools/credential-files.ts";

/** A file the agent may hand over: one under the roots this turn may read, a chat's attachments among them. */
function rootsOf(ctx: ToolContext): string[] {
  return [ctx.workspaceDir, ...ctx.workspaceRoots, ...(ctx.privateDir ? [ctx.privateDir] : []), ...(ctx.readOnlyRoots ?? [])];
}

function fileWithin(ctx: ToolContext, asked: string): string | null {
  for (const root of rootsOf(ctx)) {
    try {
      const path = resolveWithin(root, asked);
      if (statFile(path) && !statFile(path)!.isDirectory) return path;
    } catch {
      // Not under this root: the next one may hold it.
    }
  }
  return null;
}

/**
 * The name a file of this chat was sent under, not the one it is stored by. Storing makes a name safe for a path and
 * puts a prefix in front: a file sent on Telegram with a space in its name was kept with an underscore for it (0.8.20's
 * check on the box). The conversation's list of files has the name as it was sent; a file not in it keeps its own.
 */
function nameAsSent(path: string, ctx: ToolContext, files?: Pick<AttachmentReadOptions, "list">): string {
  const stored = storedName(basename(path));
  const listed = files?.list(ctx, 200).find((file) => file.localPath !== undefined && basename(file.localPath) === stored);
  return listed?.name ?? sentName(basename(path));
}

/**
 * Who is answered from the collection a document went into, as the agent is to say it: it guessed where a fact was
 * read, and told a person theirs was one chat's.
 */
function collectionReadWhere(saved: { readers: "everyone" | "admins" | "people" | "group"; inGroups: boolean }): string {
  // One open to everyone is wider than any chat, so a document for it waits for an admin and is never said here.
  if (saved.readers === "everyone") return "";
  if (saved.readers === "group") return "This collection is one group's: used in that group, whoever is asking there.";
  const whose = saved.readers === "admins" ? "the admins'" : "its people's";
  return saved.inGroups
    ? `This collection is ${whose}: used in a direct chat with one of them, and in a group on the turns one of them is the one speaking.`
    : `This collection is ${whose}: used in a direct chat with one of them, and in no group.`;
}

/** What an agent is told when a kept document's title is missing or not English. */
const KEEP_TITLE =
  "Give the document a `title` in English: what it is, with its own terms as they are, e.g. \"NIB, business registration certificate (Nomor Induk Berusaha)\". Search finds it by those words in any language.";

/**
 * `memory_write` about=knowledge (0.8.20): a document someone handed over to keep, into a collection.
 * A new collection is for the people in this chat; one wider than them waits for an admin's yes, which the agent says.
 */
export async function keepDocument(knowledge: Pick<Memory["knowledge"], "keep"> & Partial<Pick<Memory["knowledge"], "note">>, args: Record<string, unknown>, ctx: ToolContext, speaker: Speaker, files?: Pick<AttachmentReadOptions, "list">, checks: Pick<FileChecks, "childEnv" | "daemonValues"> = {}): Promise<ToolResult> {
  // A file already kept, named by its id: `content` is what it is, and nothing new is kept.
  if (typeof args.document === "string" && args.document.trim()) return await noteDocument(knowledge, args.document.trim(), args, ctx, speaker);
  const collection = typeof args.collection === "string" ? args.collection.trim() : "";
  if (!collection) return { content: "`collection` must name where to keep it: an existing collection, or a new name.", isError: true };
  const text = typeof args.content === "string" ? args.content : "";
  const asked = typeof args.file === "string" ? args.file.trim() : "";
  if (!text.trim() && !asked) return { content: "Give the document as `content`, or a `file` to keep.", isError: true };
  // The title is what search finds a document by: in English, an English search finds one written in any language,
  // with search by meaning or without it (0.8.23). Checked as memory's English is.
  const title = typeof args.title === "string" ? args.title.trim() : "";
  if (!title) return { content: KEEP_TITLE, isError: true };
  if (title.length > TITLE_MAX) return { content: `\`title\` is at most ${TITLE_MAX} characters: what the document is, not a summary of it.`, isError: true };
  if (!memoryTextIsEnglish(title)) return { content: `${KEEP_TITLE} This one is not in English.`, isError: true };
  let file: { name: string; bytes: Uint8Array } | undefined;
  if (asked) {
    const path = fileWithin(ctx, asked);
    if (!path) return { content: `No file "${asked}" that you may read here: an attachment of this chat, or one in your workspace.`, isError: true };
    // Read through what was opened, beneath the roots it was found in: never through a link swapped in since.
    const opened = openBeneath(rootsOf(ctx), path);
    if (opened === "missing") return { content: `No file "${asked}" that you may read here: an attachment of this chat, or one in your workspace.`, isError: true };
    if (opened === "moved") return { content: movedWhileRead(asked), isError: true };
    try {
      const bytes = readBeneath(opened);
      // Whoever reads the collection reads a kept file as it is, so one with credentials is refused as a sent one is.
      if (holdsCredentials(opened.at, new TextDecoder().decode(bytes))) return { content: `\`${asked}\` holds credentials, and a kept document is read as it is: nothing masks it there. Leave it where it is, or keep a copy without the values.`, isError: true };
      if (textHoldsCredential(bytes, ctx.agentId, checks)) return { content: `\`${asked}\` contains the value of a credential, and a kept document is read as it is: nothing masks it there. Take the value out, then keep it.`, isError: true };
      file = { name: nameAsSent(path, ctx, files), bytes };
    } finally {
      closeBeneath(opened);
    }
  }
  const result = await knowledge.keep(speaker, {
    collection,
    title,
    ...(text.trim() ? { text } : {}),
    ...(file ? { file } : {}),
    ...(typeof args.source === "string" && args.source.trim() ? { source: args.source.trim() } : {}),
    ...(ctx.senderName?.trim() ? { name: ctx.senderName.trim() } : {}),
    where: `in a ${ctx.chatType === "dm" ? "one-to-one" : "group"} chat with ${ctx.agentId}`,
  });
  if ("refused" in result) return { content: result.refused, isError: true };
  if ("waiting" in result) {
    return {
      content: `"${result.waiting.collection}" is open to more people than this chat, so the document waits for an admin's yes on the dashboard before it joins it. Tell them so.`,
      isError: false,
      metadata: { about: "knowledge", waiting: true },
    };
  }
  const { saved } = result;
  const made = result.made ? ", a collection made now for the people in this chat" : "";
  // Where a file's own words are not read, what it is found by is said, and what to give for it to be found by more:
  // by the kept file's id. It said "kept with the same `file`", which kept the file a second time.
  const found = saved.noted ? "" : ` Say what it shows: \`memory_write\` about=knowledge with document="${saved.item}" and \`content\`, and it is found by that too.`;
  const read = saved.archived
    ? "The collection is archived, so it is kept but not searched until someone brings it back."
    : saved.status === "indexed"
      ? "It can be searched now."
      : `${saved.reason ?? "Its words could not be read: it is kept as it is, and found by its title."}${found}`;
  const back = file ? ` \`send\` with document="${saved.item}" sends the file itself, here or in any chat that may read this collection.` : "";
  return { content: `Kept in "${saved.collection}" as ${saved.path}${made}. ${read}${back} ${collectionReadWhere(saved)}`.trimEnd(), isError: false, metadata: { about: "knowledge" } };
}

/**
 * `memory_write` about=knowledge with `document`: what a file already kept is, written or corrected. For a file whose
 * words are not read, which is found by its title and by this line and by nothing else: one put in the folder by hand
 * or added on the dashboard has none, and one kept with a wrong line was found by the wrong words.
 */
async function noteDocument(knowledge: Partial<Pick<Memory["knowledge"], "note">>, document: string, args: Record<string, unknown>, ctx: ToolContext, speaker: Speaker): Promise<ToolResult> {
  if (!knowledge.note) return { content: "What a kept file is cannot be written here.", isError: true };
  if (typeof args.file === "string" && args.file.trim()) return { content: "`document` names a file already kept: give `content` saying what it is, and no `file`. To keep a new file, leave `document` out.", isError: true };
  const text = typeof args.content === "string" ? args.content.trim() : "";
  if (!text) return { content: "Give `content`: what the file is and shows, which search finds it by.", isError: true };
  const result = await knowledge.note(speaker, {
    item: document,
    text,
    ...(ctx.senderName?.trim() ? { name: ctx.senderName.trim() } : {}),
    where: `in a ${ctx.chatType === "dm" ? "one-to-one" : "group"} chat with ${ctx.agentId}`,
  });
  if ("refused" in result) return { content: result.refused, isError: true };
  if ("waiting" in result) {
    return {
      content: `"${result.waiting.collection}" is open to more people than this chat, so what you wrote about "${result.waiting.title}" waits for an admin's yes on the dashboard before the file is found by it. Tell them so.`,
      isError: false,
      metadata: { about: "knowledge", waiting: true },
    };
  }
  return { content: `Written beside "${result.noted.title}" in "${result.noted.collection}": the file is found by it now.`, isError: false, metadata: { about: "knowledge" } };
}
