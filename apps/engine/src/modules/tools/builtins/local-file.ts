/**
 * A file of an agent's folders, read and checked before it goes anywhere outside them: into this chat or another
 * (`attach.ts`), or to a mission with a person's note (`mission-given.ts`). One reader, so no check can hold on one way
 * out and miss on another: inside the directories the agent may read, there, not empty, under the install's limit, no
 * credential file, none of the agent's credentials or the daemon's in its text, and what its name says it is.
 */

import { basename, closeBeneath, dirname, extname, isAbsolute, join, movedWhileRead, openBeneath, readBeneath, resolveWithin, statFile, type Beneath } from "@nouride/runtime";
import { formatBytes, looksLikeHtml, sniffImageMime, type Attachment, type AttachmentType, type ToolContext } from "@nouride/shared";
import { credentialSendRefusal, holdsCredential, holdsCredentials } from "@/modules/tools/credential-files.ts";
import { looksBinary } from "@/modules/tools/builtins/document-kind.ts";
import { rootsFor } from "@/modules/tools/builtins/files.ts";
import { MIME_BY_EXTENSION, TYPE_BY_EXTENSION } from "@/modules/tools/builtins/sent-file-types.ts";

/** What a file of the agent's folders is checked with before it leaves: the size cap, and the credentials looked for in it. */
export interface FileChecks {
  maxBytes: number;
  /**
   * This agent's credentials, to check a text file for before it leaves (`exec_secrets` values).
   *
   * A file on a chat platform cannot be masked the way a tool result is — it goes byte for byte — so a
   * script or a log that picked up a key is refused here instead of being posted. Absent: not checked.
   */
  childEnv?: (agentId: string) => Record<string, string>;
  /**
   * The daemon's own secrets' values, checked for as the agent's are: an agent that may read the shared credentials
   * folder could copy a key there into a text file and send it to a chat as it is. Absent: not checked.
   */
  daemonValues?: () => Record<string, string>;
}

/** A file as it was read and checked, with where it lies. */
export interface LocalFile {
  file: Attachment & { buffer: Uint8Array };
  at: string;
}

/**
 * Why a file was not taken, in `send`'s words. `why` for a caller that sends nothing to a chat and says the same thing in
 * words of its own; `at`, with a directory, is where it lies.
 */
export type Unread = { error: string; why?: "empty" | "large" | "credential" | "holds" } | { error: string; why: "directory"; at: string };

/**
 * What the bytes say, against what the name said.
 *
 * Returns a refusal when the two disagree in the way that actually happens — a file named like a
 * picture whose contents are a web page — and a corrected mime type when they disagree harmlessly.
 *
 * The case, in full: an agent asked to find a photo picked a URL ending in `.jpg`, the host was
 * behind Cloudflare, and 5KB of `Just a moment...` came back. This tool named the file from the
 * extension, sent it as `image/jpeg`, and reported `Sent shiba-inu.jpg` — so the chat showed a broken
 * image, the operator was told it had arrived, and the next agent to open it blamed its own vision
 * model for a 400. Refusing here is the only place that reads as the truth.
 */
export function checkBytes(
  bytes: Uint8Array,
  named: { filename: string; type: AttachmentType; mimeType: string },
): { error: string } | { mimeType: string } {
  if (named.type === "image" && looksLikeHtml(bytes)) {
    return {
      error:
        `That is not an image: it is an HTML page (${formatBytes(bytes.byteLength)}), even though it ` +
        `is named \`${named.filename}\`. A Cloudflare check or a login wall answers that way. Nothing ` +
        `was sent; try a different source, or open the page with \`web_fetch\` if the picture's real URL ` +
        `is inside it.`,
    };
  }
  // A real image whose extension lies is corrected rather than refused: the file works, only the
  // label was wrong, and a platform decides how to render from the label.
  const sniffed = sniffImageMime(bytes);
  return { mimeType: sniffed && named.type === "image" ? sniffed : named.mimeType };
}

/** Whether a file that is text holds one of the agent's credentials or of the daemon's. */
export function textHoldsCredential(bytes: Uint8Array, agentId: string, checks: Pick<FileChecks, "childEnv" | "daemonValues">): boolean {
  return !looksBinary(bytes.subarray(0, 4096)) && holdsCredential(new TextDecoder().decode(bytes), checks.childEnv?.(agentId), checks.daemonValues?.());
}

/**
 * A file of the workspace, read and checked as every file `send` sends is, or why it is not sent: inside the
 * directories the agent may read, there, not empty, under the install's limit, no credential file, none of the
 * agent's credentials in its text, and what its name says it is.
 */
export async function localFile(raw: string, ctx: ToolContext, options: FileChecks): Promise<LocalFile | Unread> {
  // The same sandbox and the same root list `read` uses — reached through `rootsFor` rather than
  // rebuilt here, so a change to what an agent may open cannot apply to reading and miss sending.
  // Read mode: putting a file on the wire is a read, and it must reach read-only roots such as
  // the background-job log directory, which is exactly where a long build log lives.
  const roots = rootsFor(ctx, "read");
  const within = roots.flatMap((root) => {
    try {
      return [resolveWithin(root, raw)];
    } catch {
      return []; // Not under this root.
    }
  });
  if (within.length === 0) return { error: `\`${raw}\` is outside the directories you may use (${roots.length} configured).` };
  // A relative path names the file in the first of the agent's folders that holds it. Read against the first folder
  // alone, the path the daemon itself gives for a page of the agent's (`artifacts/menu/menu.pdf`, in its own folder)
  // was a file that "does not exist" to an agent whose first folder is the one it shares.
  const resolved = within.find((path) => statFile(path) !== null);
  if (!resolved) return { error: `\`${raw}\` does not exist.${elsewhere(raw, roots)}` };
  return await checkedFile(resolved, raw, ctx, options, roots);
}

/**
 * For a relative path in none of the agent's folders: where the file is when the path was written from a folder above
 * one of them (`private/<agent>/report.pdf`, as seen from the folder that holds every agent's), said with the path to
 * give. An agent that named its PDF so was told only that it did not exist, and found the full path by trying.
 */
function elsewhere(raw: string, roots: readonly string[]): string {
  if (isAbsolute(raw)) return "";
  for (const above of roots.flatMap((root) => [dirname(root), dirname(dirname(root))])) {
    const at = join(above, raw);
    if (!statFile(at)) continue;
    for (const root of roots) {
      try {
        return ` A relative path is looked for in each folder you work in, and that one is written from above them: the file is at \`${resolveWithin(root, at)}\`. Give that path.`;
      } catch {
        // Not in this folder: the next.
      }
    }
  }
  return "";
}

/**
 * A file at a path the daemon has already decided this turn may send from, read and checked: one of the agent's own
 * directories (`localFile`), or a kept document's (`SendFileOptions.documentFile`). `raw` is how the agent named it.
 */
export async function checkedFile(
  resolved: string,
  raw: string,
  ctx: Pick<ToolContext, "agentId">,
  options: FileChecks,
  roots: readonly string[] = [resolved],
): Promise<LocalFile | Unread> {
  // Opened once and read through what was opened, beneath `roots` (the file itself where the daemon named it): a link
  // swapped in after the check is never followed to another file (`openBeneath`).
  const opened = openBeneath(roots, resolved);
  if (opened === "missing") return { error: `\`${raw}\` does not exist.` };
  if (opened === "moved") return { error: movedWhileRead(raw) };
  try {
    return await checkedOpened(opened, resolved, raw, ctx, options);
  } finally {
    closeBeneath(opened);
  }
}

async function checkedOpened(opened: Beneath, resolved: string, raw: string, ctx: Pick<ToolContext, "agentId">, options: FileChecks): Promise<LocalFile | Unread> {
  const stat = { size: opened.size };
  if (opened.isDirectory) return { error: `\`${raw}\` is a directory.`, why: "directory", at: opened.at };
  if (stat.size === 0) {
    // Platforms reject a zero-byte upload, and the refusal reads as a network fault. Saying so
    // here turns it into something the model can act on — usually the command wrote nothing.
    return { error: `\`${raw}\` is empty, so there is nothing to send.`, why: "empty" };
  }
  if (stat.size > options.maxBytes) {
    return { error: `\`${raw}\` is ${formatBytes(stat.size)}, over the ${formatBytes(options.maxBytes)} limit for this install. Send an excerpt, or compress it first.`, why: "large" };
  }

  const filename = basename(resolved);
  const extension = extname(filename).toLowerCase();
  const buffer = Buffer.from(readBeneath(opened));
  // A credential file is never put on a chat platform, where nothing masks it — see `credential-files.ts`. Judged on the
  // file as opened: a folder on the way swapped for a link after the check led to `.docker/config.json`, sent unmasked.
  if (holdsCredentials(opened.at, new TextDecoder().decode(buffer))) return { error: credentialSendRefusal(raw), why: "credential" };
  if (textHoldsCredential(buffer, ctx.agentId, options)) {
    return { error: `\`${raw}\` contains the value of a credential, and a file sent to a chat goes as it is: nothing can mask it there. Take the value out, or send the file without it.`, why: "holds" };
  }
  /**
   * The same check as the URL path, and needed for the same reason.
   *
   * A file on disk is not more trustworthy than a URL when the thing that put it there was a
   * download: the agent that hit the Cloudflare page saved it to its workspace first and sent it
   * from there, which is exactly this branch.
   */
  const checked = checkBytes(buffer, {
    filename,
    type: TYPE_BY_EXTENSION[extension] ?? "file",
    mimeType: MIME_BY_EXTENSION[extension] ?? "application/octet-stream",
  });
  if ("error" in checked) return { error: checked.error };

  return { file: { type: TYPE_BY_EXTENSION[extension] ?? "file", buffer, mimeType: checked.mimeType, filename, size: stat.size, readFrom: resolved }, at: resolved };
}

