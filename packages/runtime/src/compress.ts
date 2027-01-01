/**
 * gzip for text (TD-001) — memory's transcript archive keeps each conversation compressed, and the control API sends its
 * longer answers so.
 *
 * `node:zlib` because every runtime this ships on has it; the format is plain gzip, so an archived
 * file opens with `gunzip` on any machine without Nouride.
 */

import { promisify } from "node:util";
import { gunzipSync, gzip, gzipSync } from "node:zlib";

const onAnotherThread = promisify(gzip);

export function gzipText(text: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(gzipSync(new TextEncoder().encode(text)));
}

/** The same, on another thread: for an answer somebody waits for, which nobody else is to wait for too. */
export async function gzipTextAside(text: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await onAnotherThread(new TextEncoder().encode(text)));
}

export function gunzipText(bytes: Uint8Array): string {
  return new TextDecoder().decode(gunzipSync(bytes));
}
