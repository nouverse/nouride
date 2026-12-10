/**
 * The preview page of one of Nouride's own files (`modules/view/view.page.tsx`): where it is, which addresses it
 * opens, and what a file is shown as.
 *
 * A chat's attachment, a picture's "open", a page an agent wrote: each opened the file itself in a new tab, which in
 * an app that keeps one window is the window, with no dashboard around the file and no way back. They open this page
 * instead, by the file's own address under the control API, which is what decides who may read it.
 */

import { ApiError, control } from "@/commons/lib/api.client";
import { isMarkdown, languageOf } from "@/commons/lib/files/paths";

/** What the page shows a file as. `page`: HTML an agent wrote, in the preview's sandboxed frame. */
export type ViewKind = "picture" | "video" | "audio" | "pdf" | "page" | "text" | "other";

/** A file as the page opened it: what it is, its size where the daemon said one, and its words where it is words. */
export interface ViewedFile {
  kind: ViewKind;
  bytes: number | null;
  text?: string;
  /** Its words are longer than what is shown. */
  cut?: boolean;
}

/** As much of a file's words as the page reads: a longer one is shown as its beginning, and said to be. */
const TEXT_MAX_BYTES = 400 * 1024;

/** The picture types a browser draws without running anything in them: the daemon's own list (`rendersInline`). */
const PICTURE = /^image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon)$/;
const VIDEO_NAME = /\.(?:mp4|m4v|webm|mov|ogv)$/i;
const AUDIO_NAME = /\.(?:mp3|m4a|aac|wav|oga|ogg|opus)$/i;
const TEXT_NAME = /\.(?:txt|log|csv|tsv)$/i;

/**
 * What every address of the control API begins with, and the preview's under it. Joined, not written as a path: the
 * page calls no route of its own, and a path written out here is read as a call by the contract that holds each of
 * the dashboard's calls to a route the daemon has.
 */
const UNDER_CONTROL = [control, ""].join("/");
const UNDER_PREVIEW = [control, "preview", ""].join("/");

/**
 * Whether an address is a file the daemon's own routes serve, on this origin: nothing else is opened on the page. Read
 * as the browser would read it, so `..` or a second slash does not lead out of the control API.
 */
export function ownFile(src: string): boolean {
  if (!src.startsWith(UNDER_CONTROL)) return false;
  try {
    const read = new URL(src, "http://nouride.invalid");
    return read.host === "nouride.invalid" && read.pathname.startsWith(UNDER_CONTROL);
  } catch {
    return false;
  }
}

/** Whether an address is the daemon's preview of HTML an agent wrote, the one address a page is framed from. */
function isPreview(src: string): boolean {
  return new URL(src, "http://nouride.invalid").pathname.startsWith(UNDER_PREVIEW);
}

/** The page's route, under the router's base. */
const VIEW = "/view";

/** The page's own address for a file: `src` is the file's address, `name` what it is called. */
export function viewPage(src: string, name: string): string {
  return `${VIEW}?${new URLSearchParams({ src, name }).toString()}`;
}

/**
 * What a file is shown as: by the type the daemon sent it as, then by its name where the type says nothing (a clip a
 * chat platform passed on as bytes). HTML is a page only from the preview's address; from anywhere else it is read as
 * its source.
 */
export function viewKind(src: string, name: string, type: string): ViewKind {
  if (isPreview(src)) return "page";
  const said = type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (PICTURE.test(said)) return "picture";
  if (said.startsWith("video/") || VIDEO_NAME.test(name)) return "video";
  if (said.startsWith("audio/") || AUDIO_NAME.test(name)) return "audio";
  if (said === "application/pdf") return "pdf";
  if (said.startsWith("text/") || said === "application/json" || isMarkdown(name) || languageOf(name) !== undefined || TEXT_NAME.test(name)) return "text";
  return "other";
}

/** The beginning of an answer's words, up to `max` bytes, and whether there was more. */
async function beginning(response: Response, max: number): Promise<{ text: string; cut: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", cut: false };
  const pieces: Uint8Array[] = [];
  let held = 0;
  let cut = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (held + value.length > max) {
      pieces.push(value.subarray(0, max - held));
      cut = true;
      void reader.cancel();
      break;
    }
    pieces.push(value);
    held += value.length;
  }
  const all = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return { text: new TextDecoder().decode(all), cut };
}

/**
 * Open a file by its address: asked once, for its type and its size, and read on only where it is words. A picture,
 * a clip or a PDF is fetched by what draws it. A refusal is said in the daemon's own words.
 */
export async function openFile(src: string, name: string, get: typeof fetch = fetch): Promise<ViewedFile> {
  // A preview answers only its frame (a fetch is sent to the dashboard's page for it): the frame shows it, or why not.
  if (isPreview(src)) return { kind: "page", bytes: null };
  let response: Response;
  try {
    response = await get(src, { credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "cannot reach Nouride");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string; plain?: string };
    throw new ApiError(response.status, body.plain ?? body.error ?? "This file could not be opened.", undefined, `${src} answered ${response.status}`);
  }
  const kind = viewKind(src, name, response.headers.get("content-type") ?? "");
  const length = response.headers.get("content-length");
  const bytes = length !== null && /^\d+$/.test(length) ? Number(length) : null;
  if (kind !== "text") {
    void response.body?.cancel();
    return { kind, bytes };
  }
  return { kind, bytes, ...(await beginning(response, TEXT_MAX_BYTES)) };
}
