/**
 * What an agent gives a mission from the chat it answers, by the call's `attachments`: files for a draft, and files and
 * folders with a person's note (`tell`) or answer (`answer`). Each is named by the ref of a file of this chat, as
 * `attachment_read` lists it, or by a path of the agent's own folders, read and checked as `send` reads one
 * (`local-file.ts`). So nobody reaches a file through a mission that the agent could not reach before, and a file that
 * holds a credential goes no further by being named here.
 *
 * All of what a call names is opened before anything is said to a mission, or none of it is given.
 */

import { basename, isAbsolute } from "@nouride/runtime";
import { formatBytes, type ToolContext, type ToolResult } from "@nouride/shared";
import type { ChatAttachment } from "@/modules/attachments/chat-attachments.store.ts";
import { INPUTS_MAX, type GivenFile } from "@/modules/missions/inputs.ts";
import type { GivenToNote } from "@/modules/missions/note-keeping.ts";
import type { OpenedAttachment } from "./attachment.ts";
import { localFile, type FileChecks } from "./local-file.ts";
import { refused } from "./mission-claims.ts";

/** Where what a call names is found and opened. */
export interface GivenFiles {
  /** A file of this conversation, as `attachment_read` finds it. */
  find: (ctx: ToolContext, ref: string) => ChatAttachment | null;
  open: (ctx: ToolContext, file: ChatAttachment) => Promise<OpenedAttachment>;
  /** A file or a folder of the agent's own, by its path (`pathToGive`). */
  at: (ctx: ToolContext, path: string) => Promise<GivenToNote | { error: string }>;
}

/** A path of the agent's own folders, for a mission: a file with its bytes, a folder by where it lies, or why neither. */
export async function pathToGive(raw: string, ctx: ToolContext, checks: FileChecks): Promise<GivenToNote | { error: string }> {
  const read = await localFile(raw, ctx, checks);
  if ("file" in read) return { name: read.file.filename ?? basename(read.at), bytes: read.file.buffer };
  switch (read.why) {
    case "directory":
      return { folder: read.at };
    case "empty":
      return { error: `\`${raw}\` is empty, so there is nothing to give.` };
    case "large":
      return { error: `\`${raw}\` is over the ${formatBytes(checks.maxBytes)} limit for this install. Name the folder it is in instead, or give an excerpt.` };
    case "credential":
      return { error: `\`${raw}\` holds credentials, so it is not given to a mission. What the work needs of it is kept as a secret, and the mission is told the secret's name.` };
    case "holds":
      return { error: `\`${raw}\` contains the value of a credential, so it is not given to a mission. Take the value out, and tell the mission the name of the secret it is kept under.` };
    default:
      return { error: read.error };
  }
}

/** One thing a call names, opened. */
async function opened(named: string, ctx: ToolContext, files: GivenFiles): Promise<GivenToNote | { error: string }> {
  const file = files.find(ctx, named);
  if (file) {
    const read = await files.open(ctx, file);
    return "error" in read ? { error: `${file.name} could not be read: ${read.error}` } : { name: file.name, bytes: read.bytes };
  }
  // A link is words: it goes where it can be pressed, and nothing is fetched for it here.
  if (/^https?:\/\//i.test(named)) return { error: `${named} is a link: write it in the text, not in \`attachments\`.` };
  const read = await files.at(ctx, named);
  if (!("error" in read) || isAbsolute(named)) return read;
  return { error: `${read.error} A file of this conversation is named by its ref, as \`attachment_read\` lists it.` };
}

/** Everything a call names in `attachments`, in its order; the refusal where one of them cannot be given. */
export async function givenWith(value: unknown, ctx: ToolContext, files: GivenFiles | undefined): Promise<GivenToNote[] | ToolResult> {
  const named = (Array.isArray(value) ? value : []).flatMap((one) => (typeof one === "string" && one.trim() ? [one.trim()] : []));
  if (named.length === 0) return [];
  if (!files) return refused("This daemon gives a mission no files.");
  if (named.length > INPUTS_MAX) return refused(`One call gives ${INPUTS_MAX} files and folders at most, and this names ${named.length}. Put the rest in one archive.`);
  const given: GivenToNote[] = [];
  for (const one of named) {
    const read = await opened(one, ctx, files);
    if ("error" in read) return refused(read.error);
    given.push(read);
  }
  return given;
}

/** A draft's files, which are copied into its folder: a folder is not, and the brief is where one is named. */
export async function givenToDraft(value: unknown, ctx: ToolContext, files: GivenFiles | undefined): Promise<GivenFile[] | ToolResult> {
  const given = await givenWith(value, ctx, files);
  if (!Array.isArray(given)) return given;
  const copied: GivenFile[] = [];
  for (const one of given) {
    if ("folder" in one) return refused(`${one.folder} is a folder, and a draft is given files: name the folder in its \`brief\`, with what is in it.`);
    copied.push(one);
  }
  return copied;
}
