/**
 * The files an app gives an agent with a message: each its words, its bytes, or where on the web it lies.
 *
 * Read whole before anything is fetched or kept, and refused whole where one of them cannot be read: a message whose
 * file was left out would be answered as if it had been there. Words are a way of their own because a model writes a
 * text file as it is and bytes only in base64, which it gets wrong past a few lines.
 */

import { type Attachment, formatBytes } from "@nouride/shared";

/** How many files go with one message: as many as with one from the dashboard. */
const MOST_FILES = 10;

/** One file as an app gave it. `name` and `type` are empty where it said none. */
export interface GivenFile {
  name: string;
  type: string;
  from: { bytes: Uint8Array } | { url: string };
}

/** What the daemon does with them (`boot/app-files.ts`). */
export interface FilesIn {
  /** The most one file may hold, in bytes: the install's one limit for whatever comes in. */
  maxBytes: () => number;
  /** Fetch those that lie elsewhere and keep them all, for the message to carry; or why it is not sent. */
  take(files: readonly GivenFile[], signal: AbortSignal): Promise<{ files: Attachment[] } | { refused: string }>;
}

const line = (description: string) => ({ type: "string", description });

/** `files`, as the tools that send a message have it. */
export const FILES_GIVEN = {
  type: "array",
  description: `Files to go with it, at most ${MOST_FILES}. Each has a \`name\` and one of \`text\`, \`data\` or \`url\`.`,
  items: {
    type: "object",
    properties: {
      name: line("What it is called, with its ending: notes.md, chart.png."),
      text: line("What is in it, where that is text."),
      data: line("What is in it, in base64, where it is not text."),
      url: line("Or the http(s) address of the file itself, which Nouride fetches."),
      type: line("Its media type, where the name does not say it."),
    },
  },
};

/** How a file is spoken of to the app that gave it: by its name, or by its place where it has none. */
export const calledFile = (name: string, at: number): string => (name ? `"${name.slice(0, 120)}"` : `File ${at + 1}`);

const said = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const MEDIA_TYPE = /^[\w!#$&^.+-]{1,127}\/[\w!#$&^.+-]{1,127}(?:;[ -~]{1,200})?$/;
/**
 * A media type as an app wrote it, or none where it is not one: the file's name says what it is then. It is kept with the
 * conversation and sent with the file to whoever opens it, which one of two lines broke.
 */
const typeSaid = (value: unknown): string => (MEDIA_TYPE.test(said(value)) ? said(value) : "");
/** Base64 as the standard or a URL has it. */
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/;
const DATA_URL = /^data:([^;,]*)(?:;[^;,]*)*;base64,/i;
/** The most a data URL says before its bytes: a type and what belongs to it. */
const LONGEST_HEAD = 1000;

/** The bytes and the type `data` stands for, or null where it is no base64. */
function decoded(data: string): { bytes: Uint8Array; type: string } | null {
  const head = DATA_URL.exec(data.slice(0, LONGEST_HEAD));
  const packed = (head ? data.slice(head[0].length) : data).replace(/\s+/g, "");
  if (packed === "") return { bytes: new Uint8Array(), type: "" };
  // One letter over a whole group of four stands for no byte: it was cut off.
  if (!BASE64.test(packed) || packed.replace(/(?<!=)=+$/, "").length % 4 === 1) return null;
  return { bytes: new Uint8Array(Buffer.from(packed, "base64")), type: typeSaid(head?.[1]) };
}

/**
 * Take what is in the files of a call out of the call, once it was read from there: the call may wait minutes for the
 * agent's answer, and as many as wait would each hold its files in memory for as long.
 */
export function letGoOf(asked: unknown): void {
  for (const one of Array.isArray(asked) ? asked : []) {
    if (!one || typeof one !== "object") continue;
    delete (one as Record<string, unknown>).text;
    delete (one as Record<string, unknown>).data;
  }
}

/** The files of one message, or why it is refused, in words its app can act on. */
export function filesGiven(asked: unknown, maxBytes: number): { files: GivenFile[] } | { refused: string } {
  if (asked === undefined || asked === null) return { files: [] };
  if (!Array.isArray(asked)) return { refused: "`files` is a list of files." };
  if (asked.length > MOST_FILES) return { refused: `That is ${asked.length} files, and one message takes ${MOST_FILES} at most. Send the rest with another.` };
  const files: GivenFile[] = [];
  for (const [at, one] of asked.entries()) {
    const file = (one && typeof one === "object" ? one : {}) as Record<string, unknown>;
    const name = said(file.name);
    const called = calledFile(name, at);
    // A client that fills in every field sends the ones it does not use empty.
    const ways = (["text", "data", "url"] as const).filter((way) => said(file[way]) !== "");
    if (ways.length !== 1) return { refused: ways.length ? `${called} has ${ways.map((way) => `\`${way}\``).join(" and ")}: give one of them.` : `${called} is empty: give its \`text\`, its \`data\` or its \`url\`.` };
    const type = typeSaid(file.type);
    if (ways[0] === "url") {
      files.push({ name, type, from: { url: said(file.url) } });
      continue;
    }
    if (!name) return { refused: `${called} has no \`name\`.` };
    // As it was written, with the space around it: only whether there is any was asked above.
    const content = ways[0] === "text" ? { bytes: new TextEncoder().encode(String(file.text)), type: "" } : decoded(said(file.data));
    if (!content) return { refused: `The \`data\` of ${called} is not base64. Give text as \`text\`.` };
    if (content.bytes.byteLength === 0) return { refused: `${called} is empty.` };
    if (content.bytes.byteLength > maxBytes) return { refused: `${called} is ${formatBytes(content.bytes.byteLength)}, over the ${formatBytes(maxBytes)} one file may be here.` };
    files.push({ name, type: type || content.type || (ways[0] === "text" ? "text/plain" : ""), from: { bytes: content.bytes } });
  }
  return { files };
}
