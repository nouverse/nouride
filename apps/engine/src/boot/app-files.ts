/**
 * Files between a connected app and an agent (`modules/mcp-server/given-files.ts`, `answer-files.ts`), over the parts of a
 * running daemon.
 *
 * One an app gives lands where the dashboard's uploads do, and goes into the turn as one of those does: read by the
 * agent from its own copy, kept as long as every file of a chat is, and the copy here swept a day later.
 */

import { type Attachment, type GlobalConfig, looksLikeHtml } from "@nouride/shared";
import type { FilesOut } from "@/modules/mcp-server/answer-files.ts";
import { calledFile, type FilesIn, type GivenFile } from "@/modules/mcp-server/given-files.ts";
import { fetchFile, fileKind, nameRemote, type RemoteFileOptions } from "@/modules/tools/remote-file.ts";
import type { UploadStore } from "@/modules/web/control/uploads.ts";
import { artifactOfPage, dashboardLink } from "@/modules/web/links.ts";

/** How long the files of one message may take to come in together: an app waits, and gives up on a call that says nothing. */
const FETCH_ALL_MS = 60_000;

export interface AppFilesDeps {
  config: Pick<GlobalConfig, "attachments" | "security" | "dashboard">;
  uploads: Pick<UploadStore, "save" | "markSent">;
  /** How an address is reached, and how long a message's files may take: a test gives its own. */
  fetching?: Pick<RemoteFileOptions, "fetchImpl" | "checkUrlImpl"> & { withinMs?: number };
}

type Came = { bytes: Uint8Array; name: string; type: Attachment["type"]; mimeType: string };

export function appFiles({ config, uploads, fetching }: AppFilesDeps): FilesIn & FilesOut {
  const maxBytes = () => config.attachments.maxSizeMb * 1024 * 1024;

  /** What a file is, and what is in it, fetched where it lies elsewhere. */
  async function brought(file: GivenFile, signal: AbortSignal): Promise<Came | { error: string }> {
    if ("bytes" in file.from) return { bytes: file.from.bytes, name: file.name, ...fileKind(file.name, file.type) };
    const { url } = file.from;
    try {
      const fetched = await fetchFile(url, { ...fetching, urlPolicy: { allowPrivate: config.security.web.allowPrivateUrls }, maxBytes: maxBytes(), signal });
      if ("error" in fetched) return fetched;
      const { filename, ...kind } = nameRemote(url, file.type || fetched.contentType);
      return { bytes: fetched.bytes, name: file.name || filename, ...(file.name ? fileKind(file.name, file.type || fetched.contentType) : kind) };
    } catch (err) {
      // Its own thirty seconds, or what all of a message may take.
      return { error: err instanceof Error && err.name === "TimeoutError" ? "It took too long." : "Nothing answered at that address." };
    }
  }

  return {
    maxBytes,

    async take(files, signal) {
      const kept: Attachment[] = [];
      const over = AbortSignal.any([signal, AbortSignal.timeout(fetching?.withinMs ?? FETCH_ALL_MS)]);
      let refused: string | undefined;
      // One after another, each on disk before the next: ten large ones are never held at once.
      for (const [at, file] of files.entries()) {
        const came = await brought(file, over);
        const wrong = "error" in came ? came.error : came.type === "image" && looksLikeHtml(came.bytes) ? "What is there is a web page and not a picture." : null;
        if (wrong !== null || "error" in came) {
          refused = `Nothing was sent, since ${calledFile(file.name, at)} could not be had. ${wrong}`;
          break;
        }
        const { path, name, bytes } = await uploads.save({ name: came.name, mimeType: came.mimeType, bytes: came.bytes });
        // Never a voice note, which is heard as its sender's own words: what an app hands over is somebody's recording.
        kept.push({ type: came.type === "voice" ? "audio" : came.type, url: path, mimeType: came.mimeType, filename: name, size: bytes });
      }
      // Sent or not, nothing waits for them here as a file in the dashboard's box does.
      uploads.markSent(kept);
      return refused === undefined ? { files: kept } : { refused };
    },

    page(person, { page }) {
      const artifact = page && person.id.startsWith("web:") ? artifactOfPage(page) : null;
      return artifact ? dashboardLink(config.dashboard, { kind: "artifact", ...artifact }) : null;
    },
  };
}
