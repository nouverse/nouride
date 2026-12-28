/**
 * An editor's prompt as a message an agent takes: its words, and the files that go with them.
 *
 * A short text the editor put in, such as the file a person has open, stays in the words, where the agent reads it at
 * once. A long one goes as a file, as a picture does: a message has an end, and a whole source file is added to a prompt
 * without a thought for it.
 */

import type { ContentBlock } from "@nouride/acp";
import { readFileBytes, statFile } from "@nouride/runtime";
import { formatBytes } from "@nouride/shared";

export interface PromptFile {
  name: string;
  type: string;
  bytes: Uint8Array;
}

/** A text the editor put in goes as a file past this many characters. */
const IN_THE_WORDS = 20_000;
/** A file of this machine's is not even read past this: any install takes less with a message, and says so itself. */
const MOST_BYTES = 50 * 1024 * 1024;

const ENDINGS: Readonly<Record<string, string>> = { "image/jpeg": "jpg", "image/svg+xml": "svg", "audio/mpeg": "mp3", "audio/x-wav": "wav" };

/** `linked`: the agent does not see this machine, so a file the editor only points to is read here and goes along. */
export async function messageOf(blocks: readonly ContentBlock[], { linked }: { linked: boolean }): Promise<{ text: string; files: PromptFile[] }> {
  const words: string[] = [];
  const files: PromptFile[] = [];
  /** An address, as the words have it. An agent given a path alone looks for it where it works. */
  const placed = (uri: string): string => (linked && uri.startsWith("file:") ? `${asPath(uri)}, which is on my computer and not on yours` : uri);
  /** A file goes along, and the words keep its name where it stood in them. */
  const attach = (file: PromptFile, named: boolean): void => {
    files.push(file);
    if (named) words.push(`(${file.name}, attached)`);
  };
  for (const block of blocks) {
    switch (block.type) {
      case "text":
        words.push(block.text);
        break;
      case "image":
      case "audio": {
        const from = "uri" in block && block.uri ? nameIn(block.uri) : "";
        attach({ name: from || `${block.type}-${files.length + 1}.${ENDINGS[block.mimeType] ?? block.mimeType.split("/")[1] ?? "bin"}`, type: block.mimeType, bytes: decoded(block.data) }, false);
        break;
      }
      case "resource": {
        const { resource } = block;
        const name = nameIn(resource.uri) || "file";
        if ("blob" in resource) attach({ name, type: resource.mimeType ?? "", bytes: decoded(resource.blob) }, true);
        else if (resource.text.length > IN_THE_WORDS) attach({ name, type: resource.mimeType ?? "text/plain", bytes: new TextEncoder().encode(resource.text) }, true);
        else words.push(`${resource.uri ? placed(resource.uri) : "a file"}:\n${fenced(resource.text)}`);
        break;
      }
      case "resource_link": {
        const file = linked ? await fileAt(block.uri, block.mimeType) : null;
        if (file) attach(file, true);
        else if (block.uri) words.push(`(${placed(block.uri)})`);
        break;
      }
      // A kind of block newer than this is passed over: nothing in it is known to be words.
    }
  }
  return { text: words.filter(Boolean).join("\n\n"), files };
}

/** The file an address on this machine names; null for a folder, one that is empty or not there, and any other address. */
async function fileAt(uri: string, type: string | undefined): Promise<PromptFile | null> {
  if (!uri.startsWith("file:")) return null;
  const path = pathIn(uri);
  const stat = path === null ? null : statFile(path);
  if (path === null || !stat || stat.size === 0) return null;
  const name = nameIn(uri);
  if (stat.size > MOST_BYTES) throw new Error(`${name} is ${formatBytes(stat.size)}, too large to go with a message.`);
  try {
    return { name, type: type ?? "", bytes: await readFileBytes(path) };
  } catch {
    // A folder, or not this user's to read: the agent is told where it is.
    return null;
  }
}

/** The path a `file:` address names, without the lines an editor adds to it (`#L10-20`). */
function pathIn(uri: string): string | null {
  try {
    return decodeURIComponent(new URL(uri).pathname) || null;
  } catch {
    return null;
  }
}

/** A `file:` address as a person reads one: its path, with the lines an editor adds to it. */
function asPath(uri: string): string {
  const path = pathIn(uri);
  return path === null ? uri : `${path}${new URL(uri).hash}`;
}

/** What an address calls its file: its last part. */
function nameIn(uri: string): string {
  const last = uri.split(/[?#]/)[0]!.split("/").at(-1) ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

const decoded = (data: string): Uint8Array => new Uint8Array(Buffer.from(data, "base64"));

/** A text set apart, by a fence longer than any it holds. */
export function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}
