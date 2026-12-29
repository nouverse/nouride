/** A file a WhatsApp message carried, fetched for a turn (`channels/whatsapp/media.ts`). */

import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@nouride/shared";
import { HELD_MEDIA } from "../src/channels/whatsapp/envelope.ts";
import { fetchWhatsAppFile } from "../src/channels/whatsapp/media.ts";

test("one the bridge held is read where it was saved, however long, and removed there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wa-media-"));
  try {
    const path = join(dir, "film.mp4");
    writeFileSync(path, "its first bytes");
    truncateSync(path, 17 * 1024 * 1024);
    const asked: string[] = [];
    const got = await fetchWhatsAppFile({ type: "video", mimeType: "video/mp4", url: `${HELD_MEDIA}ref-1` }, async (ref) => (asked.push(ref), path), createLogger("test"));
    expect([asked, got?.length, new TextDecoder().decode(got?.subarray(0, 15)), existsSync(path)]).toEqual([["ref-1"], 17 * 1024 * 1024, "its first bytes", false]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
