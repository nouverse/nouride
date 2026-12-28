/**
 * An editor's prompt as a message an agent takes: its words, and the files that go with them.
 *
 * A short text the editor put in, such as the file a person has open, stays in the words, where the agent reads it at
 * once. A long one goes as a file, as a picture does: a message has an end, and a whole source file is added to a prompt
 * without a thought for it.
 */

import type { ContentBlock } from "@nouride/acp";
import { readFileBytes, resolve, statFile } from "@nouride/runtime";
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

/**
 * How OpenBot gives a file that is no picture and no sound: a block of its own, with this line alone in it. The same
 * line among other words may be anybody's, so no file is read for it.
 */
const ATTACHED = /^Attached local file: (\/[^\n]+)$/;

const ENDINGS: Readonly<Record<string, string>> = { "image/jpeg": "jpg", "image/svg+xml": "svg", "audio/mpeg": "mp3", "audio/x-wav": "wav" };

/** Whether a path is in one of these folders, or is one. */
export const within = (path: string, folders: readonly string[]): boolean => folders.some((folder) => `${path}/`.startsWith(folder === "/" ? folder : `${folder}/`));

/**
 * `folders`: those of this machine the agent works in; null where it works on another. A file the editor only points to
 * is read here and goes along, unless it is in one of them, where the agent opens it itself.
 */
export async function messageOf(blocks: readonly ContentBlock[], { folders }: { folders: readonly string[] | null }): Promise<{ text: string; files: PromptFile[] }> {
  const words: string[] = [];
  const files: PromptFile[] = [];
  /** A path, as the words have it. An agent given a path alone looks for it where it works. */
  const placed = (path: string): string => (folders === null ? `${path}, which is on my computer and not on yours` : path);
  const address = (uri: string): string => (folders === null && uri.startsWith("file:") ? placed(asPath(uri)) : uri);
  /** A file goes along, and the words keep its name where it stood in them. */
  const attach = (file: PromptFile, named: boolean): void => {
    files.push(file);
    if (named) words.push(`(${file.name}, attached)`);
  };
  /** The file at a path of this machine's, where it is one to go along. */
  const taken = async (path: string | null, type?: string): Promise<PromptFile | null> => (path === null || (folders && within(resolve(path), folders)) ? null : fileAt(path, type));
  for (const block of blocks) {
    switch (block.type) {
      case "text": {
        const path = ATTACHED.exec(block.text)?.[1];
        const file = path ? await taken(path) : null;
        if (file) files.push(file);
        // The words before it have named it by that path already: which file it is now is said beside it.
        words.push(!path ? block.text : file ? `(${path}, attached as ${file.name})` : `(${placed(path)})`);
        break;
      }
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
        else words.push(`${resource.uri ? address(resource.uri) : "a file"}:\n${fenced(resource.text)}`);
        break;
      }
      case "resource_link": {
        const file = await taken(block.uri.startsWith("file:") ? pathIn(block.uri) : null, block.mimeType);
        if (file) attach(file, true);
        else if (block.uri) words.push(`(${address(block.uri)})`);
        break;
      }
      // A kind of block newer than this is passed over: nothing in it is known to be words.
    }
  }
  return { text: words.filter(Boolean).join("\n\n"), files };
}

/** The file at a path; null for a folder, and for one that is empty or not there. */
async function fileAt(path: string, type: string | undefined): Promise<PromptFile | null> {
  const stat = statFile(path);
  if (!stat || stat.size === 0) return null;
  const name = path.split("/").at(-1)!;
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

/** Words from elsewhere among an answer's own, none of them read as its markup. */
export const literal = (text: string): string => text.replace(/[\\`*_~[\]<>|]/g, "\\$&");

/** A text set apart, by a fence longer than any it holds. */
export function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}
