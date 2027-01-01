/**
 * A file put into the workspace from Files, one a request, its bytes as the body:
 *
 *   POST /system/files/upload?path=<folder>&name=<name>[&sub=<folders>][&replace=1]
 *
 * An admin's, as every files route. Where it may land and who writes it there is `upload-place.ts`'s; the write is the
 * helper's `put --under` (`writeUnder`), which walks from the workspace without following a link, writes only into a
 * folder of the writer's own, and never over a name without `replace`. The body is passed on as it arrives, never held
 * whole: a workspace file may be far larger than a chat's.
 *
 * A name the files listing hides may hold credentials: refused before a byte is written, pointing to the secret store,
 * where an agent's command is handed one by name and nothing shows its value.
 *
 * A folder a person uploads is its files, one a request, each with the folders it is in below `path` (`sub`): the
 * write makes the ones that are missing (`put --under --make`), and a name among them that is a link, a file or
 * another user's folder stops that file (409, `blocked`). A credential's name is refused in a folder as beside it.
 */

import type { SystemFileUploaded } from "@nouride/wire";
import { agentCommandsHaveOwnUsers, freeDiskBytes, MAKE_DEPTH, writeUnder } from "@nouride/runtime";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { leftOut } from "../system-files.ts";
import { uploadPlace } from "../upload-place.ts";
import { ADMINS_ONLY } from "./system-files.ts";
import { helperBehindSaid } from "@/service/helper-drift.ts";
import { HELPER_BEHIND } from "../plain.ts";

/** The most one file may be: 100 MB, a choice, well over a document, a sheet or a short video. */
const UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
/** Kept free on the folder's disk besides the file: a full disk stops the daemon's own database. */
const FREE_KEPT_BYTES = 1024 * 1024 * 1024;

/** One part of a path, as a person's file is named: kept as given, but no `/`, `\`, NUL or control, not `.` or `..`. */
function nameRefusal(name: string, what: "file" | "folder" = "file"): string | null {
  if (!name || name === "." || name === ".." || new TextEncoder().encode(name).length > 255) return `A ${what} needs a name of at most 255 bytes.`;
  // eslint-disable-next-line no-control-regex
  if (/[/\\\u0000-\u001f\u007f]/.test(name)) return `A ${what}'s name cannot hold a slash or a control character.`;
  return null;
}

/** The folders below the one uploaded into, as asked: each a name of one part, and no deeper than a write goes. */
function subRefusal(sub: string): string | null {
  if (!sub) return null;
  const parts = sub.split("/");
  if (parts.length > MAKE_DEPTH) return `A folder is uploaded ${MAKE_DEPTH} folders deep at most.`;
  for (const part of parts) {
    const refusal = nameRefusal(part, "folder");
    if (refusal) return refusal;
  }
  return null;
}

export function registerSystemUploadRoute(control: ControlApp, deps: ControlDeps, rootOf: () => string): void {
  control.post("/system/files/upload", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json(ADMINS_ONLY, 403);
    const folder = c.req.query("path") ?? "";
    const name = c.req.query("name") ?? "";
    const replace = c.req.query("replace") === "1";
    const sub = c.req.query("sub") ?? "";
    const badName = nameRefusal(name) ?? subRefusal(sub);
    if (badName) return c.json({ error: "bad name", reason: "name", plain: badName }, 400);
    const path = [folder.replace(/(?<!\/)\/+$/, ""), ...(sub ? [sub] : []), name].join("/");
    const credential = () => c.json({ error: "a credential's name", reason: "credential", plain: "This looks like a credential. Keep it in the secret store, where an agent's command is handed it by name and nothing shows its value." }, 422);
    // Asked of the name before anything else: nothing of a credential is written anywhere, and no folder made for it.
    if (leftOut(path.replace(/^\/+/, ""))) return credential();
    const place = uploadPlace(rootOf(), folder, new Set(deps.registry.everyId()));
    if (!place.ok) return c.json({ error: "not here", reason: "not-here", plain: place.why }, 403);
    // And of where the folder really is: written with a `.` in it or reached by a link, `.kube/config` read as no
    // credential's name and landed as one.
    if (leftOut(["workspace", place.at, ...(sub ? [sub] : []), name].join("/"))) return credential();
    const size = Number(c.req.header("content-length") ?? "NaN");
    if (!Number.isFinite(size)) return c.json({ error: "content-length required", reason: "size", plain: "The file's size was not sent. Try again." }, 411);
    if (size > UPLOAD_MAX_BYTES) return c.json({ error: "too large", reason: "size", plain: `A file is ${UPLOAD_MAX_BYTES / 1024 / 1024} MB at most.` }, 413);
    const free = (deps.freeDisk ?? freeDiskBytes)(`${place.under}/${place.at}`);
    if (free !== null && free < size + FREE_KEPT_BYTES) return c.json({ error: "disk nearly full", reason: "disk", plain: "The disk is nearly full: this file would leave less than 1 GB free." }, 507);
    const body = c.req.raw.body;
    if (!body) return c.json({ error: "no body", reason: "size", plain: "Nothing was sent." }, 400);
    c.env?.keepOpen?.(0);
    const written = await writeUnder(
      place.writer,
      {
        under: place.under,
        at: place.at,
        ...(sub ? { make: sub } : {}),
        name,
        mode: 0o664,
        // Every agent reads and edits a file in shared/: the group they share, where each is its own user.
        ...(place.shared && agentCommandsHaveOwnUsers() ? { group: "nr-agents" } : {}),
        replace,
        maxBytes: Math.min(size, UPLOAD_MAX_BYTES),
      },
      body,
    );
    if ("blocked" in written) return c.json({ error: "blocked", reason: "blocked", plain: `A name in ${sub} is taken there by a file, a link or another user's folder, so ${name} was not put into it.` }, 409);
    if ("exists" in written) return c.json({ error: "exists", reason: "exists", exists: [name], plain: `${name} is already there. Replace it, keep both, or skip it.` }, 409);
    if (!("written" in written)) {
      const why = "refused" in written ? written.refused : "not written";
      // Refused by a root helper older than this daemon: that, and the way out, rather than a try again that cannot
      // work. Such a helper answers what it does not know with its usage; a write it knows and could not do is the
      // write's own failure there too, and is said as on any other server.
      const behind = why.startsWith("usage:") ? helperBehindSaid() : null;
      return c.json({ error: behind ?? why, reason: "write", plain: behind ? HELPER_BEHIND : "It was not put there. Try again; if it fails again, whoever runs the server can see why." }, behind ? 424 : 400);
    }
    deps.audit.record({ action: "system_file_uploaded", actor: principal.actor, details: { path, bytes: written.bytes, replaced: replace } });
    return c.json({ ok: true, path, bytes: written.bytes, replaced: replace } satisfies SystemFileUploaded, 201);
  });
}
