/** The longest message taken from another program or server, by a pipe or over HTTP: more than one with a large file in it. */
export const LONGEST_MESSAGE = 128 * 1024 * 1024;

/**
 * The body of an answer from outside, held to a size while it is read: `null` where it is larger.
 *
 * Before anything is read where the server says how large it is, and against what comes either way: that header is a
 * claim, and a body sent in chunks has none. `arrayBuffer()` holds the whole of it before anything can look.
 */
export async function readAtMost(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const over = async () => {
    // Let go of rather than left unread: an unread body holds its connection until it is collected.
    await response.body?.cancel().catch(() => {});
    return null;
  };
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) return over();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > maxBytes) return null;
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
