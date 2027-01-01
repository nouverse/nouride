/**
 * An agent's folders from its Folders card and `nouride agent folder add|rm|list`: listed with whether each reaches,
 * added (or given again, Fix) and taken away by an admin, who is not asked again: the agent's own ask is the one that
 * is (`folder`). And the host's folders as Nouride's own user sees them, for the sheet's browser, with their files where
 * a page picks one to go along with a note (`machine-files.ts`).
 *
 * Registered before `agents.ts`: `POST /agents/:id/:action` would otherwise take `POST /agents/:id/folders`.
 */

import type { AgentFolders, FolderBrowse, FolderChanged } from "@nouride/wire";
import { dirname, isAbsolute, join, listDir, resolve, statFile } from "@nouride/runtime";
import { atLeast } from "@/modules/users/auth.ts";
import type { FolderAccess, FolderRefusal } from "@/modules/setup/folders.ts";
import { refusalOf, type FolderRefusalKind } from "@/modules/setup/folder-words.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { keptOpen } from "../kept-open.ts";
import { heldBack } from "../machine-files.ts";
import { jsonBody } from "../payloads.ts";
import { CHANGED_MEANWHILE, NOT_RUNNING } from "../plain.ts";

/** Each refusal's status. Its sentence is the service's own, said to a person as it stands. */
const STATUS: Record<FolderRefusal, 400 | 404 | 409> = {
  agent: 404,
  path: 400,
  refused: 400,
  missing: 400,
  old: 409,
  unknown: 404,
  conflict: 409,
  unsaved: 400,
  stuck: 409,
  moved: 409,
  offline: 409,
};

const UNAVAILABLE = { error: "folders are not available on this daemon", plain: NOT_RUNNING };

/** A refusal in the page's words, by what it was: the folder and the name it holds are its only values. */
function plainOf(kind: FolderRefusalKind, path: string, name: string): string {
  switch (kind) {
    case "machine":
      return "/ is the whole machine: name the folder the agent needs.";
    case "home":
      return `${path} is ${name}'s whole home: name the folder inside it the agent needs.`;
    case "system":
      return `${path} is the system's own: no agent is given it.`;
    case "shared":
      return `${path} holds everyone's folders: name the folder inside it the agent needs.`;
    case "own":
      return `${path} is already the agent's own.`;
    case "private":
      return `${path} is in ${name}'s private folder, which no other agent is let into. What agents work on together goes in the shared folder, which each of them reads and writes.`;
    case "nouride":
      return `${path} is Nouride's own: no agent is given it.`;
    case "holds-nouride":
      return `${path} holds Nouride's own folder: name a folder inside it that does not.`;
    case "holds-home":
      return `${path} holds ${name}'s home: name a folder inside it.`;
    case "keys":
      return `${path} holds keys (${name}): no agent is given a folder of keys.`;
    case "settings":
      return `${path} holds what runs as ${name}: no agent is given it. Name a project folder.`;
    case "missing":
      return `There is no folder at ${path}.`;
    case "file":
      return `${path} is a file: name the folder it is in.`;
    case "no-acl":
      return `The drive ${path} is on cannot let one user in without changing who owns the files there, so the agent is not let in.`;
    case "read-only":
      return `${path} is on a drive nothing can write.`;
    case "nested":
      return `The agent already has ${name}, which holds ${path}.`;
    case "around":
      return `The agent can write ${name}, inside ${path}: take that one away first, or give ${path} read and write.`;
    case "unit":
      return `${path} cannot be opened for writing: its name holds a space, a quote, % or a backslash. Read only works, or name a folder without one.`;
    case "shared-closed":
      return `Every agent here runs as ${name}, which cannot open ${path} until Nouride is installed with its installer, which lets each agent in as its own user.`;
    case "closed":
      return `Every agent here runs as ${name}, which cannot open ${path}.`;
    case "late":
      return `Letting ${name} into ${path} took too long to be sure of. Its Folders card says whether it is in.`;
    case "container":
      return `This folder is not inside Nouride's container. Start it with -v ${path}:${path}, then add it here.`;
    case "path":
      return "Name the folder by its full path, starting with /.";
    case "old":
      return "The part of Nouride that lets an agent into a folder is from an earlier release. Running the installer again brings it up to date.";
    case "stuck":
      return `${name} the agent made in ${path} could not be handed to the folder's owner, so it is still listed; Remove tries again.`;
    case "not-found":
      return `${path} was moved since ${name} was let into it, and is not found. Say where it is now, or that it was deleted.`;
    case "not-it":
      return `${path} is not the folder the agent was let into as ${name}.`;
    case "offline":
      return `${path} is on a drive that is not connected now. Connect it, then press Remove again.`;
    case "other":
      return `${path} was not given to the agent. Details says why.`;
  }
}

/** A change refused, answered: the domain's sentence for the CLI, the page's words beside it. */
function refused(result: { refused: FolderRefusal; error: string }, path: string) {
  const { kind, path: at, name } = refusalOf(result.error, path);
  return { body: { error: result.error, plain: result.refused === "conflict" ? CHANGED_MEANWHILE : plainOf(kind, at, name) }, status: STATUS[result.refused] };
}

/** The most a browse lists, of folders and of files: in a folder of thousands, one is named by pasting its path. */
const BROWSE_MAX = 500;

export function registerFolderRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/agents/:id/folders", async (c) => {
    if (!deps.folders) return c.json(UNAVAILABLE, 501);
    const id = c.req.param("id");
    const folders = await deps.folders.list(id);
    if (!folders) return c.json({ error: `no agent "${id}"` }, 404);
    return c.json({ folders, kind: deps.folders.kind, editable: atLeast(c.get("principal"), "admin") } satisfies AgentFolders);
  });

  control.post("/agents/:id/folders", async (c) => {
    if (!deps.folders) return c.json(UNAVAILABLE, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const access: FolderAccess = body.access === "read" ? "read" : "write";
    if (typeof body.path !== "string" || !body.path.trim()) return c.json({ error: "path must be a folder's full path", plain: "Name the folder by its full path, starting with /." }, 400);
    const result = await deps.folders.add({ agentId: c.req.param("id"), path: body.path, access, actor: principal.actor });
    if (!result.ok) {
      const answer = refused(result, body.path);
      return c.json(answer.body, answer.status);
    }
    return c.json(result satisfies FolderChanged);
  });

  control.delete("/agents/:id/folders", keptOpen, async (c) => {
    if (!deps.folders) return c.json(UNAVAILABLE, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);
    const path = c.req.query("path") ?? "";
    if (!path.trim()) return c.json({ error: "path must name one of the agent's folders", plain: "Name the folder to take away." }, 400);
    // A folder moved and not found: where the person says it is now, or that it was deleted; one on a drive not
    // connected: that the drive is gone for good.
    const at = c.req.query("now-at")?.trim();
    const gone = c.req.query("gone") === "1";
    const driveGone = c.req.query("drive-gone") === "1";
    if ([at !== undefined, gone, driveGone].filter(Boolean).length > 1) return c.json({ error: "now-at, gone and drive-gone are one or another", plain: "Say one of them: where the folder is now, that it was deleted, or that its drive is gone for good." }, 400);
    if (at !== undefined && !isAbsolute(at)) return c.json({ error: "now-at must be a full path", plain: "Name where the folder is now by its full path, starting with /." }, 400);
    const now = at ? { at: resolve(at) } : gone ? { gone: true as const } : driveGone ? { driveGone: true as const } : undefined;
    const result = await deps.folders.remove({ agentId: c.req.param("id"), path, actor: principal.actor, ...(now ? { now } : {}) });
    if (!result.ok) {
      const answer = refused(result, path);
      return c.json(answer.body, answer.status);
    }
    return c.json(result satisfies FolderChanged);
  });

  // The host's folders as Nouride's own user sees them: an admin's alone, since it names what is on the machine.
  control.get("/folders/browse", (c) => {
    if (!atLeast(c.get("principal"), "admin")) return c.json({ error: "admin only" }, 403);
    if (!deps.folders) return c.json(UNAVAILABLE, 501);
    const given = c.req.query("path") ?? "/";
    const path = isAbsolute(given) ? resolve(given) : "/";
    const reach = deps.folders.reach(path);
    const parent = path === "/" ? null : dirname(path);
    if (reach === "missing" || reach === "file") return c.json({ path, parent, folders: [], said: `There is no folder at ${path}.` } satisfies FolderBrowse);
    if (reach === "closed" || reach === "privacy") {
      return c.json({ path, parent, folders: [], said: `Nouride cannot look inside ${path}. Paste the path of the folder in it instead.` } satisfies FolderBrowse);
    }
    // With its files, to take one along with a note: then nothing is listed that a note would be refused with.
    const withFiles = c.req.query("files") === "1";
    const shown = listDir(path)
      .filter((entry) => !entry.name.startsWith(".") && !(withFiles && heldBack(deps, join(path, entry.name))))
      .map((entry) => ({ name: entry.name, path: join(path, entry.name), folder: entry.isDirectory, file: entry.isFile }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const folders = shown.filter((entry) => entry.folder);
    const files = withFiles ? shown.filter((entry) => entry.file) : [];
    const more = Math.max(0, folders.length - BROWSE_MAX) + Math.max(0, files.length - BROWSE_MAX);
    return c.json({
      path,
      parent,
      folders: folders.slice(0, BROWSE_MAX).map(({ name, path: at }) => ({ name, path: at })),
      ...(withFiles ? { files: files.slice(0, BROWSE_MAX).map(({ name, path: at }) => ({ name, path: at, size: statFile(at)?.size ?? 0 })) } : {}),
      ...(more > 0 ? { more } : {}),
      said: null,
    } satisfies FolderBrowse);
  });
}
