import { formatBytes } from "./bytes.ts";

/** The longest message taken from another program or server, by a pipe or over HTTP: more than one with a large file in it. */
export const LONGEST_MESSAGE = 128 * 1024 * 1024;

/** The longest answer taken from a service that is asked for something small: a search, a list of models, a version. */
const LONGEST_ANSWER = 32 * 1024 * 1024;

/**
 * The body of an answer from outside, held to a size while it is read: `null` where it is larger.
 *
 * Before anything is read where the server says how large it is, and against what comes either way: that header is a
 * claim, and a body sent in chunks has none. `arrayBuffer()` holds the whole of it before anything can look.
 */
export async function readAtMost(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) {
    // Let go of rather than left unread: an unread body holds its connection until it is collected.
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const { chunks, total } = await chunksOf(response, maxBytes);
  return total > maxBytes ? null : joined(chunks, total);
}

/**
 * The whole of a service's answer, as text and as the JSON it is: how every answer that is worth nothing in part is read.
 * `text()` and `json()` hold all of it, however long it goes on, before anything can look: one without an end took the
 * daemon's memory. Longer than `maxBytes`, it is an error that says so.
 */
export async function wholeText(response: Response, maxBytes = LONGEST_ANSWER): Promise<string> {
  const bytes = await readAtMost(response, maxBytes);
  if (!bytes) throw new Error(`the answer is longer than ${formatBytes(maxBytes)}, and was not read to its end`);
  return new TextDecoder().decode(bytes);
}

export async function wholeJson(response: Response, maxBytes = LONGEST_ANSWER): Promise<unknown> {
  return JSON.parse(await wholeText(response, maxBytes));
}

/**
 * The beginning of an answer from outside as text, and whether there was more of it: for one that is worth reading
 * however long it is, a page or a log. What is past `maxBytes` is let go of unread, and a letter cut there is left out.
 */
export async function readStart(response: Response, maxBytes: number): Promise<{ text: string; more: boolean }> {
  const { bytes, more } = await readStartBytes(response, maxBytes);
  return { text: new TextDecoder().decode(bytes, { stream: more }), more };
}

/** `readStart` before it is decoded, for a reader that has to find out what the bytes are written in. */
export async function readStartBytes(response: Response, maxBytes: number): Promise<{ bytes: Uint8Array; more: boolean }> {
  const { chunks, total } = await chunksOf(response, maxBytes);
  return { bytes: joined(chunks, Math.min(total, maxBytes)), more: total > maxBytes };
}

/** What came up to the chunk that passes `maxBytes`, that one included. Leaving the loop there lets go of the rest. */
async function chunksOf(response: Response, maxBytes: number): Promise<{ chunks: Uint8Array[]; total: number }> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
    total += chunk.byteLength;
    if (total > maxBytes) break;
  }
  return { chunks, total };
}

function joined(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk.subarray(0, length - offset), offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
