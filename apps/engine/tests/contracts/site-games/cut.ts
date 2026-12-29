/** The cut pictures of the site's games, as they are: where in each cell of a sheet something is drawn. */

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { ROOT, SITE } from "./page.ts";

export type Drawn = Record<"left" | "right" | "top" | "bottom", number>;

/** A sheet under `mascot/`, in cells of `w` by `h`: how large it is, and what each cell holds. Read by the site's own picture library, in a process of its own. */
export function drawnIn(file: string, w: number, h: number): { size: number[]; cells: Drawn[] } {
  const asked = `
    const sharp = (await import("sharp")).default;
    const { data, info } = await sharp(${JSON.stringify(join(ROOT, "packages/shared/assets/mascot", file))}).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const [w, h, cells] = [${w}, ${h}, []];
    for (let row = 0; row * h < info.height; row++) for (let col = 0; col * w < info.width; col++) {
      let [left, right, top, bottom] = [1e9, -1, 1e9, -1];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (data[((row * h + y) * info.width + col * w + x) * 4 + 3] < 60) continue;
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      cells.push({ left, right, top, bottom });
    }
    console.log(JSON.stringify({ size: [info.width, info.height], cells }));`;
  const run = spawnSync(process.execPath, ["-e", asked], { cwd: SITE, encoding: "utf8" });
  if (run.stderr) throw new Error(run.stderr);
  return JSON.parse(run.stdout) as { size: number[]; cells: Drawn[] };
}
