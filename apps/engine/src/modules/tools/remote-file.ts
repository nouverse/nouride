/**
 * A file that lies on the web, fetched by the daemon: one an agent sends into a chat by its address (`builtins/attach.ts`),
 * and one a connected app hands an agent by its address (`boot/app-files.ts`).
 *
 * Telegram and Discord will both fetch a URL themselves, which is one fewer moving part and how OpenClaw does it.
 * Fetching it ourselves buys three things that turned out to matter more:
 *
 * - **The SSRF guard applies.** `checkUrl` validates every redirect hop, and the URL here came from a model reading
 *   search results, the least trustworthy source of a URL there is.
 * - **The size cap is ours.** A platform refusing a 30MB file answers with its own error, which the model cannot act on.
 *   Ours names the limit.
 * - **It works for URLs the platform cannot reach.** A self-hosted SearXNG on a private address serves thumbnails
 *   Telegram's servers will never see.
 */

import { basename, extname } from "@nouride/runtime";
import { type AttachmentType, formatBytes } from "@nouride/shared";
import { readAtMost } from "@/commons/read-at-most.ts";
import { EXTENSION_BY_MIME, MIME_BY_EXTENSION, TYPE_BY_EXTENSION } from "./builtins/sent-file-types.ts";
import { checkUrl, judgedFetch, type UrlPolicy } from "./url-safety.ts";

export interface RemoteFileOptions {
  /** Which addresses may be fetched: the same policy `web_fetch` uses. */
  urlPolicy: UrlPolicy;
  maxBytes: number;
  /** Ends the fetch before its own thirty seconds are over. */
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /**
   * Injectable so a test does not need DNS.
   *
   * `checkUrl` resolves the hostname for real, which is the point of it, and it means a test using a made-up domain
   * fails on the lookup rather than on the thing it is asserting. `web_fetch` takes the same override for the same
   * reason.
   */
  checkUrlImpl?: typeof checkUrl;
}

const FETCH_MS = 30_000;

/** What an address holds, and the type it is served as; or why it was not fetched, for a model to read. */
export async function fetchFile(url: string, options: RemoteFileOptions): Promise<{ bytes: Uint8Array; contentType: string } | { error: string }> {
  // From the addresses each hop's check judged, never from a second lookup of the name.
  const doFetch = judgedFetch(options.fetchImpl);
  const check = options.checkUrlImpl ?? checkUrl;
  let target = url;

  // Redirects followed by hand, so every hop is checked. `redirect: "follow"` hides the intermediate
  // URLs, which makes a public URL that 302s to a private one indistinguishable from a normal fetch.
  for (let hop = 0; hop < 5; hop++) {
    const verdict = await check(target, options.urlPolicy);
    if (!verdict.allowed) return { error: `Refused: ${verdict.reason ?? "blocked by the URL policy"}` };

    const over = AbortSignal.timeout(FETCH_MS);
    const res = await doFetch(
      target,
      {
        redirect: "manual",
        signal: options.signal ? AbortSignal.any([over, options.signal]) : over,
        headers: {
          accept: "*/*",
          // Named, because a request without one is refused outright by a lot of the web. Wikimedia
          // answers **HTTP 400** to a UA-less fetch, which found this the first time a real image URL
          // was tried: the error reads like a bad URL and is not. The same reason `web_search`'s
          // keyless sources carry one.
          "user-agent": "nouride/0.1 (+https://github.com/nouverse/nouride)",
        },
      },
      verdict.addresses ?? [],
    );

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) return { error: `The server redirected without saying where (HTTP ${res.status}).` };
      target = new URL(location, target).toString();
      continue;
    }
    if (!res.ok) return { error: `The server answered HTTP ${res.status} for that URL.` };

    // Said with its size where the server declares it; and held to the limit while it is read either way, since the
    // header is optional and only a claim: a file with none was read whole into memory before it was refused.
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > options.maxBytes) {
      return {
        error: `That file is ${formatBytes(declared)}, over the ${formatBytes(options.maxBytes)} limit for this install.`,
      };
    }

    const bytes = await readAtMost(res, options.maxBytes);
    if (!bytes) return { error: `That file is over the ${formatBytes(options.maxBytes)} limit for this install.` };
    if (bytes.byteLength === 0) return { error: "That URL returned an empty file." };

    return { bytes, contentType: (res.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "" };
  }

  return { error: "That URL redirected too many times." };
}

/** What a file is: by its name where the ending says it, else by the type it came with. */
export function fileKind(name: string, contentType: string): { type: AttachmentType; mimeType: string } {
  const extension = extname(name).toLowerCase();
  if (TYPE_BY_EXTENSION[extension] || MIME_BY_EXTENSION[extension]) {
    return { type: TYPE_BY_EXTENSION[extension] ?? "file", mimeType: MIME_BY_EXTENSION[extension] ?? (contentType || "application/octet-stream") };
  }
  const kind = contentType.split("/")[0];
  return { type: kind === "image" || kind === "video" || kind === "audio" ? kind : "file", mimeType: contentType || "application/octet-stream" };
}

/**
 * Name and type a remote file.
 *
 * The URL's last path segment is the filename when it looks like one, because that is what the
 * person receiving it will see. When it does not (a CDN URL ending in a hash, a query-string image
 * service), the content type decides, and the fallback is a plain `file` rather than a guess: a
 * `.jpg` extension on an HTML error page is a worse outcome than an unnamed download.
 */
export function nameRemote(url: string, contentType: string): { filename: string; type: AttachmentType; mimeType: string } {
  let candidate = "";
  try {
    candidate = basename(new URL(url).pathname);
  } catch {
    candidate = "";
  }

  const extension = extname(candidate).toLowerCase();
  if (TYPE_BY_EXTENSION[extension] || MIME_BY_EXTENSION[extension]) return { filename: candidate, ...fileKind(candidate, contentType) };

  const stem = candidate.replace(/\.[^.]*$/, "") || "download";
  return { filename: `${stem}${EXTENSION_BY_MIME[contentType] ?? ""}`, ...fileKind("", contentType) };
}
