/**
 * A file put into the workspace from Files, one a request, its bytes as the body:
 *
 *   POST /system/files/upload?path=<folder>&name=<name>[&replace=1]
 *
 * An admin's, as every files route. Where it may land and who writes it there is `upload-place.ts`'s; the write is the
 * helper's `put --under` (`writeUnder`), which walks from the workspace without following a link, writes only into a
 * folder of the writer's own, and never over a name without `replace`. The body is passed on as it arrives, never held
 * whole: a workspace file may be far larger than a chat's.
 *
 * A name the files listing hides may hold credentials: refused before a byte is written, pointing to the secret store,
 * where an agent's command is handed one by name and nothing shows its value.
 */

import type { SystemFileUploaded } from "@nouride/wire";
import { agentCommandsHaveOwnUsers, freeDiskBytes, writeUnder } from "@nouride/runtime";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { leftOut } from "../system-files.ts";
import { uploadPlace } from "../upload-place.ts";
import { ADMINS_ONLY } from "./system-files.ts";

/** The most one file may be: 100 MB, a choice, well over a document, a sheet or a short video. */
const UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
/** Kept free on the folder's disk besides the file: a full disk stops the daemon's own database. */
const FREE_KEPT_BYTES = 1024 * 1024 * 1024;

/** One part of a path, as a person's file is named: kept as given, but no `/`, `\`, NUL or control, not `.` or `..`. */
function nameRefusal(name: string): string | null {
  if (!name || name === "." || name === ".." || new TextEncoder().encode(name).length > 255) return "A file needs a name of at most 255 bytes.";
  // eslint-disable-next-line no-control-regex
  if (/[/\\\u0000-\u001f\u007f]/.test(name)) return "A file's name cannot hold a slash or a control character.";
  return null;
}

export function registerSystemUploadRoute(control: ControlApp, deps: ControlDeps, rootOf: () => string): void {
  control.post("/system/files/upload", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json(ADMINS_ONLY, 403);
    const folder = c.req.query("path") ?? "";
    const name = c.req.query("name") ?? "";
    const replace = c.req.query("replace") === "1";
    const badName = nameRefusal(name);
    if (badName) return c.json({ error: "bad name", reason: "name", plain: badName }, 400);
    // Asked of the name before anything else: nothing of a credential is written anywhere.
    if (leftOut(`${folder}/${name}`.replace(/^\/+/, ""))) {
      return c.json({ error: "a credential's name", reason: "credential", plain: "This looks like a credential. Keep it in the secret store, where an agent's command is handed it by name and nothing shows its value." }, 422);
    }
    const place = uploadPlace(rootOf(), folder, new Set(deps.registry.everyId()));
    if (!place.ok) return c.json({ error: "not here", reason: "not-here", plain: place.why }, 403);
    const size = Number(c.req.header("content-length") ?? "NaN");
    if (!Number.isFinite(size)) return c.json({ error: "content-length required", reason: "size", plain: "The file's size was not sent. Try again." }, 411);
    if (size > UPLOAD_MAX_BYTES) return c.json({ error: "too large", reason: "size", plain: `A file is ${UPLOAD_MAX_BYTES / 1024 / 1024} MB at most.` }, 413);
    const free = freeDiskBytes(`${place.under}/${place.at}`);
    if (free !== null && free < size + FREE_KEPT_BYTES) return c.json({ error: "disk nearly full", reason: "disk", plain: "The disk is nearly full: this file would leave less than 1 GB free." }, 507);
    const body = c.req.raw.body;
    if (!body) return c.json({ error: "no body", reason: "size", plain: "Nothing was sent." }, 400);
    c.env?.keepOpen?.(0);
    const written = await writeUnder(
      place.writer,
      {
        under: place.under,
        at: place.at,
        name,
        mode: 0o664,
        // Every agent reads and edits a file in shared/: the group they share, where each is its own user.
        ...(place.shared && agentCommandsHaveOwnUsers() ? { group: "nr-agents" } : {}),
        replace,
        maxBytes: Math.min(size, UPLOAD_MAX_BYTES),
      },
      body,
    );
    const path = `${folder.replace(/\/+$/, "")}/${name}`;
    if ("exists" in written) return c.json({ error: "exists", reason: "exists", exists: [name], plain: `${name} is already there. Replace it, keep both, or skip it.` }, 409);
    if (!("written" in written)) return c.json({ error: "refused" in written ? written.refused : "not written", reason: "write", plain: "It was not put there. Try again; if it fails again, whoever runs the server can see why." }, 400);
    deps.audit.record({ action: "system_file_uploaded", actor: principal.actor, details: { path, bytes: written.bytes, replaced: replace } });
    return c.json({ ok: true, path, bytes: written.bytes, replaced: replace } satisfies SystemFileUploaded, 201);
  });
}
