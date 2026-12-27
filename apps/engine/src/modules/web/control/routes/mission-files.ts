/**
 * A mission's files, served to its page:
 *
 *   GET /missions/:id/files/:index        one it handed back: a picture its report draws in place
 *                                         (`![what it shows](flow.png)`), and every other file to open or download
 *   GET /missions/:id/came/:key/:index    one that came with a person's note (`key` its id) or their answer (`key` when
 *                                         the question was asked)
 *
 * By its place on the mission's record and never by a path, so nothing is served but what the mission itself named or
 * was sent; to whoever may see the mission, as its page is. One whose name says it may hold credentials (the files
 * listing's `leftOut`) is named on the page and never served.
 *
 * Its agent writes in that folder after a file was put there, and may put a link where the file was. So what is served
 * is what was opened, and only while it lies in the mission's folder: by its path alone, such a link was followed with
 * the daemon's rights, to whatever its agent and the person who asked could not read themselves.
 */

import { basename, closeBeneath, extname, openBeneath, relative, type Beneath } from "@nouride/runtime";
import { privateWorkspace } from "@nouride/persona";
import type { Mission, NoteFile } from "@/modules/missions/types.ts";
import { ownFolderOf } from "@/modules/missions/worktree.ts";
import { asciiName, openedResponse } from "../file-response.ts";
import { leftOut } from "../system-files.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { thingOfMission, thingsFor } from "../whose.ts";

/**
 * What the page may draw, by the file's ending: what a browser draws as a picture and nothing else. Not an SVG: opened
 * by its address it is a document, and what it holds would run as the dashboard.
 */
const RESULT_PICTURES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/**
 * What is shown as it is rather than downloaded: a PDF, which the daemon lets its own pages frame, and words, as plain
 * text whatever they are, so an HTML file is read and never run.
 */
const SHOWN: Readonly<Record<string, string>> = { pdf: "application/pdf", txt: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8", log: "text/plain; charset=utf-8", csv: "text/plain; charset=utf-8", json: "text/plain; charset=utf-8" };

/** A result's picture past this is not drawn in the page: 20 MB, a choice, well over a diagram or a screenshot. */
const RESULT_PICTURE_BYTES = 20 * 1024 * 1024;

/** A file of a mission's, opened where it lies in `folder`, or null where there is none: gone, a folder, a link, not readable. */
function openedInFolder(folder: string, path: string): Beneath | null {
  try {
    const opened = openBeneath([folder], path);
    if (typeof opened === "string") return null;
    if (!opened.isDirectory) return opened;
    closeBeneath(opened);
    return null;
  } catch {
    return null;
  }
}

/** One of a mission's files as its page is sent it: drawn or shown where a browser does that safely, else to save. */
function missionFileResponse(opened: Beneath, name: string, request: Request): Response {
  const ending = extname(name).slice(1).toLowerCase();
  const picture = RESULT_PICTURES[ending];
  if (picture && opened.size > RESULT_PICTURE_BYTES) {
    closeBeneath(opened);
    return Response.json({ error: "that picture is too large to draw here" }, { status: 413 });
  }
  const shown = picture ?? SHOWN[ending];
  return openedResponse(opened, request, {
    "content-type": shown ?? "application/octet-stream",
    "content-disposition": `${shown ? "inline" : "attachment"}; filename="${asciiName(name)}"`,
    // Private, as it is somebody's work, and short, since a mission's folder is removed a week after it ends.
    "cache-control": "private, max-age=300",
  });
}

const at = <T>(list: readonly T[] | undefined, place: string): T | undefined => (/^\d+$/.test(place) ? list?.[Number.parseInt(place, 10)] : undefined);

/** One of the things that came with a note or an answer, by the note's id or by when its question was asked. */
function cameWith(mission: Mission, key: string, place: string): NoteFile | undefined {
  const words = mission.told.find((one) => one.id === key) ?? mission.answers.find((one) => String(one.at) === key);
  return at(words?.files, place);
}

export function registerMissionFileRoute(control: ControlApp, deps: ControlDeps): void {
  control.get("/missions/:id/files/:index", (c) => {
    const missions = deps.missions;
    if (!missions) return c.json({ error: "missions are not run in this process" }, 501);
    const mission = missions.find(c.req.param("id"));
    if (!mission || !thingsFor(deps, c.get("principal")).sees(thingOfMission(mission))) return c.json({ error: "no such file" }, 404);
    // A whole number and nothing else: `0x1` and `-1` are no place in a list.
    const path = at(mission.files, c.req.param("index"))?.path;
    if (!path || leftOut(relative(mission.workdir, path))) return c.json({ error: "no such file" }, 404);
    const opened = openedInFolder(mission.workdir, path);
    // Named by the result and gone since: said as that, where a broken picture would read as a bug.
    if (!opened) return c.json({ error: "that file is no longer on disk" }, 410);
    return missionFileResponse(opened, basename(path), c.req.raw);
  });

  control.get("/missions/:id/came/:key/:index", (c) => {
    const missions = deps.missions;
    if (!missions) return c.json({ error: "missions are not run in this process" }, 501);
    const mission = missions.find(c.req.param("id"));
    if (!mission || !thingsFor(deps, c.get("principal")).sees(thingOfMission(mission))) return c.json({ error: "no such mission" }, 404);
    const came = cameWith(mission, c.req.param("key"), c.req.param("index"));
    // A folder is only named: what is in it is opened where that machine's files are.
    if (!came || came.kind === "folder") return c.json({ error: "no such file" }, 404);
    // In the folder the daemon made for the mission, wherever the mission works.
    const opened = openedInFolder(ownFolderOf(privateWorkspace(deps.ctx.config.daemon.workspaceDir, mission.agentId), mission.id), came.path);
    if (!opened) return c.json({ error: "that file is no longer on disk" }, 410);
    return missionFileResponse(opened, came.name, c.req.raw);
  });
}
