/**
 * What the page sends for an upload (`POST /system/files/upload`): one file a request, its bytes as the body, with the
 * folders it goes in below the folder open where it is a folder's (`sub`). And a folder's files sent in turn, into the
 * folder as it is named there: its own name, the next free one beside one that is there, or the one there (a merge,
 * where a file of the same name in it is replaced).
 */

import { api } from "@/commons/lib/api";
import { control } from "@/commons/lib/api.client";
import type { Leaf, Tree } from "./folder-tree";

/** The daemon's answer to one file: its status, its words, and which refusal it was. */
export interface Sent {
  status: number;
  plain?: string;
  reason?: string;
}

/** `name (2).ext`, the next free one beside a name that is there. */
export function keepBothName(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

/** One file to the folder, with its progress. */
export function send(folder: string, file: File, name: string, replace: boolean, onProgress: (share: number) => void, sub = ""): Promise<Sent> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${control}/system/files/upload?${new URLSearchParams({ path: folder, name, ...(sub ? { sub } : {}), ...(replace ? { replace: "1" } : {}) })}`);
    request.setRequestHeader("content-type", "application/octet-stream");
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onload = () => {
      let said: { plain?: string; reason?: string } = {};
      try {
        said = JSON.parse(request.responseText) as typeof said;
      } catch {
        said = {};
      }
      resolve({ status: request.status, ...(said.plain ? { plain: said.plain } : {}), ...(said.reason ? { reason: said.reason } : {}) });
    };
    request.onerror = () => resolve({ status: 0, plain: "The connection dropped before it was sent." });
    request.send(file);
  });
}

/** What is at a path now, asked of the daemon: a listing shows only so many entries, and may be a moment old. */
export async function whatIsAt(path: string): Promise<"folder" | "file" | null> {
  try {
    return (await api.systemFiles(path)).file ? "file" : "folder";
  } catch {
    // Not there, not to be listed, or not answered: the upload itself says the last two.
    return null;
  }
}

/** The next free name beside a folder's that is there: `name (2)`, `name (3)`. */
export async function freeName(folder: string, name: string): Promise<string | null> {
  for (let n = 2; n < 100; n += 1) {
    if ((await whatIsAt(`${folder}/${keepBothName(name, n)}`)) === null) return keepBothName(name, n);
  }
  return null;
}

/**
 * The answers that are not one file's but every file's of a folder: no connection, signed out, not allowed here, a
 * root helper older than the daemon, a disk nearly full.
 */
const EVERY_FILES: readonly number[] = [0, 401, 403, 424, 503, 507];

/**
 * A folder's files, one after the other, into `as` in `folder`. `merge`: a file of the same name there is replaced,
 * which each file is sent to do from the first: asked only after a refusal, a file that is there went up twice.
 * Each file that did not land is handed to `refused` with its path and the daemon's answer; how many landed. An
 * answer that is every file's ends the folder there (`stopped`): sent on, each file left went up whole to be told
 * the same, a row each.
 */
export async function sendTree(folder: string, tree: Tree, as: string, merge: boolean, onSent: (sent: number) => void, refused: (leaf: Leaf, path: string, answer: Sent) => void): Promise<{ landed: number; stopped: Sent | null }> {
  let landed = 0;
  for (const [at, leaf] of tree.leaves.entries()) {
    const sub = `${as}${leaf.sub.slice(tree.name.length)}`;
    const answer = await send(folder, leaf.file, leaf.file.name, merge, () => {}, sub);
    if (EVERY_FILES.includes(answer.status)) return { landed, stopped: answer };
    if (answer.status === 201) landed += 1;
    else refused(leaf, `${sub}/${leaf.file.name}`, answer);
    onSent(at + 1);
  }
  return { landed, stopped: null };
}
