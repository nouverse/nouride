/**
 * A file on disk answered to a browser: the name it is saved under, made safe for a header, and its bytes whole or by
 * the range a player asks for. The chat's attachments and System's Files both hand files over, and a `<video>` reads
 * the same headers from each.
 */

import { closeBeneath, readBeneath, readFileBody, readFileRange, streamBeneath, type Beneath } from "@nouride/runtime";
import { UNSEEN } from "@/commons/file-name.ts";

/**
 * What a browser does with a file, shown or saved, and the name it goes by: a `Content-Disposition`.
 *
 * A header value cannot carry a quote or a newline without changing what the header means, and the name came from a chat
 * platform or a browser — neither of which promises anything about it. So it is said in plain characters, and where that
 * loses something of it once more as RFC 6266 writes any letter, which is the one a browser takes. Never with a character
 * that is not seen: one of them turns the rest of a name around, and a program reads as a picture.
 */
export function disposition(how: "inline" | "attachment", name: string): string {
  const plain = name.replace(/[^\x20-\x7E]|["\\]/g, "_").trim() || "file";
  const whole = name.replace(UNSEEN, "_").replace(/[/\\]/g, "_").trim();
  if (!whole || whole === plain) return `${how}; filename="${plain}"`;
  const written = encodeURIComponent(whole).replace(/['()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${how}; filename="${plain}"; filename*=UTF-8''${written}`;
}

/**
 * The byte window a `Range` header asks for, resolved against the real file size.
 *
 * Returns `null` when there is no usable range and the whole file should be sent — which includes the
 * multi-range form (`bytes=0-99,200-299`). Ignoring a range is explicitly allowed; answering one with
 * a body that is not what it asked for is not, and a media element resyncs from a 200 without
 * complaint. No media element sends a multi-range request anyway.
 *
 * `"unsatisfiable"` is the third outcome and it is separate on purpose: a start past the end of the
 * file is a 416 carrying the true size, not a silent full-body 200 the client will mis-parse as the
 * tail it asked for.
 *
 * Both ends are **inclusive**, as HTTP defines them. Three forms exist and the third is the one that
 * gets forgotten: `bytes=-500` means the *last* 500 bytes, not "from 0 to 500".
 */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | "unsatisfiable" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec((header ?? "").trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  // A zero-length file can satisfy no range at all, and the arithmetic below would produce -1.
  if (size === 0) return "unsatisfiable";

  let start: number;
  let end: number;

  if (!rawStart) {
    // Suffix form: the last N bytes, clamped to the whole file when N is larger than it.
    const suffix = Number.parseInt(rawEnd!, 10);
    if (suffix <= 0) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number.parseInt(rawStart, 10);
    // An absent or oversized end means "to the end of the file" — `bytes=0-` is what Chrome opens with.
    end = rawEnd ? Math.min(Number.parseInt(rawEnd, 10), size - 1) : size - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    return "unsatisfiable";
  }
  return { start, end };
}

/** What is read into memory to be sent, and so carries its length, which a browser shows a download's progress by; past it, a stream. */
const HELD_BYTES = 32 * 1024 * 1024;

/**
 * A file already opened (`openBeneath`), answered as `fileResponse` answers a path, and closed once it is sent. For one
 * that lies where an agent writes: read again by its path, a link put there meanwhile was followed with the daemon's own
 * rights, out of the folder it was asked from.
 */
export function openedResponse(opened: Beneath, request: Pick<Request, "method" | "headers">, headers: Record<string, string>): Response {
  const all = { ...headers, "accept-ranges": "bytes" };
  const range = parseRange(request.headers.get("range") ?? undefined, opened.size);
  if (range === "unsatisfiable") {
    closeBeneath(opened);
    return new Response(null, { status: 416, headers: { ...all, "content-range": `bytes */${opened.size}` } });
  }
  const { start, end } = range ?? { start: 0, end: opened.size - 1 };
  const length = end - start + 1;
  const said = { status: range ? 206 : 200, headers: { ...all, "content-length": String(length), ...(range ? { "content-range": `bytes ${start}-${end}/${opened.size}` } : {}) } };
  // Asked for its headers alone, nobody reads a body: nothing would ever close what a stream holds open.
  if (length > HELD_BYTES && request.method !== "HEAD") return new Response(streamBeneath(opened, start, end + 1), said);
  try {
    return new Response(request.method === "HEAD" ? null : new Uint8Array(readBeneath(opened, start, length)), said);
  } finally {
    closeBeneath(opened);
  }
}

/**
 * `path`'s bytes: all of them, or the range `asked` names (206), or a 416 that carries the true size where the range
 * starts past the file's end, since a client has no other way to correct its request.
 *
 * `accept-ranges` is said whether or not a range was asked for: a `<video>` decides how to load, and on Safari whether
 * to play at all, from this header on the first response. Streamed even when whole: nothing on this path holds a large
 * file in memory, and a request with no `Range` is the one that would hold the largest.
 */
export function fileResponse(path: string, size: number, asked: string | undefined, headers: Record<string, string>): Response {
  const all = { ...headers, "accept-ranges": "bytes" };
  const range = parseRange(asked, size);
  if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { ...all, "content-range": `bytes */${size}` } });
  if (range) {
    return new Response(readFileRange(path, range.start, range.end + 1), {
      status: 206,
      headers: { ...all, "content-length": String(range.end - range.start + 1), "content-range": `bytes ${range.start}-${range.end}/${size}` },
    });
  }
  return new Response(readFileBody(path), { headers: { ...all, "content-length": String(size) } });
}

/**
 * Types a browser renders without running anything in them.
 *
 * SVG is deliberately absent: it is an image to a person and a script host to a browser. PDF is in,
 * because every current browser renders it in an isolated viewer, and a report the agent produced is
 * the main thing an operator wants to *look* at rather than download.
 */
const INLINE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "application/pdf",
  "text/plain",
  /**
   * Audio, so the chat can play it where it stands.
   *
   * A voice note served as a download is a voice note nobody listens to — `<audio>` needs the bytes
   * inline. Safe for the same reason images are: a browser decodes these with a codec, not a script
   * engine, and unlike SVG there is no scripting surface in the format to abuse.
   */
  "audio/ogg",
  "audio/opus",
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/wav",
  "audio/webm",
  /**
   * Video, for the same reason and with the same safety argument as audio.
   *
   * A clip served as a download is a clip nobody watches: `<video>` needs the bytes inline, and an
   * agent that just recorded a screen capture has produced the one thing an operator most wants to
   * *look* at. These are container formats decoded by a codec — there is no scripting surface in them
   * to abuse, unlike SVG, which is why that one is still absent.
   */
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  "video/mpeg",
]);

export function rendersInline(mimeType: string): boolean {
  return INLINE_TYPES.has(mimeType.split(";")[0]?.trim().toLowerCase() ?? "");
}

/**
 * A file of a chat, sent by a person or by an agent.
 *
 * Serving somebody's uploaded file from the dashboard's own origin is how a stored-XSS gets in. An HTML file, or an
 * SVG, which can carry script, rendered inline would run with the dashboard's cookies. So `inline` is an allowlist of
 * types that browsers render without executing anything, and everything else downloads. `nosniff` is already set
 * globally, which stops a browser deciding for itself that a `.txt` is HTML.
 */
export function chatFileResponse(path: string, size: number, asked: string | undefined, file: { name: string; mimeType: string }): Response {
  return fileResponse(path, size, asked, {
    "content-type": file.mimeType || "application/octet-stream",
    "content-disposition": disposition(rendersInline(file.mimeType) ? "inline" : "attachment", file.name),
    // Kept a week: its address is its place in one turn or one message, and is never another file's. Private, because it
    // is somebody's, and by the session it was read in: a browser that somebody else signs in at asks for it again.
    "cache-control": "private, max-age=604800, immutable",
    vary: "cookie",
  });
}
