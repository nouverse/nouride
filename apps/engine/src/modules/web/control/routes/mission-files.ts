/**
 * A file a mission handed back, served to its page: a picture its report draws in place (`![what it shows](flow.png)`),
 * and every other file to open or download. Only what was sent was anywhere before: a mission told to screenshot its
 * work named paths nobody could open.
 *
 * By its place among the mission's files and never by a path, so nothing is served but a file the mission itself
 * named; to whoever may see the mission, as its page is. One whose name says it may hold credentials (the files
 * listing's `leftOut`) is named on the page and never served.
 */

import { basename, extname, relative, statFile } from "@nouride/runtime";
import { asciiName, fileResponse } from "../file-response.ts";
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

export function registerMissionFileRoute(control: ControlApp, deps: ControlDeps): void {
  control.get("/missions/:id/files/:index", (c) => {
    const missions = deps.missions;
    if (!missions) return c.json({ error: "missions are not run in this process" }, 501);
    const mission = missions.find(c.req.param("id"));
    if (!mission || !thingsFor(deps, c.get("principal")).sees(thingOfMission(mission))) return c.json({ error: "no such file" }, 404);
    // A whole number and nothing else: `0x1` and `-1` are no place in a list.
    const place = c.req.param("index") ?? "";
    const path = /^\d+$/.test(place) ? mission.files[Number.parseInt(place, 10)]?.path : undefined;
    if (!path || leftOut(relative(mission.workdir, path))) return c.json({ error: "no such file" }, 404);
    const stat = statFile(path);
    // Named by the result and gone since: said as that, where a broken picture would read as a bug.
    if (!stat || stat.isDirectory) return c.json({ error: "that file is no longer on disk" }, 410);
    const ending = extname(path).slice(1).toLowerCase();
    const picture = RESULT_PICTURES[ending];
    if (picture && stat.size > RESULT_PICTURE_BYTES) return c.json({ error: "that picture is too large to draw here" }, 413);
    const shown = picture ?? SHOWN[ending];
    return fileResponse(path, stat.size, c.req.header("range"), {
      "content-type": shown ?? "application/octet-stream",
      "content-disposition": `${shown ? "inline" : "attachment"}; filename="${asciiName(basename(path))}"`,
      // Private, as it is somebody's work, and short, since a mission's folder is removed a week after it ends.
      "cache-control": "private, max-age=300",
    });
  });
}
