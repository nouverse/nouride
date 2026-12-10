/**
 * Which artifact a request names, and whether its person may open it: an `.html` file in an agent's own folder
 * (`workspace/private/<agent>/`), by its path there.
 *
 * An admin opens and edits any `.html` there, as the files preview lets an admin. Anyone else opens and edits only
 * what is under that agent's `artifacts/`, checked on the real path, for an agent that is on: the dashboard lets a
 * signed-in person talk to every agent that is on, so those are the ones they may talk to. A path the files listing
 * hides (credentials, keys) is refused for everyone. Every read and write of it is then the agent's own
 * (`readUnder`, `writeUnder`), so what is shown is never more than the agent could read.
 */

import { realPathStrict } from "@nouride/runtime";
import type { Principal } from "@/modules/users/auth.ts";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlDeps } from "./types.ts";
import { filesRoot, leftOut } from "./system-files.ts";

export type ArtifactPlace =
  | { ok: true; agent: string; /** The agent's folder, where it really is. */ under: string; /** The file, under it. */ path: string; folder: string; name: string }
  | { ok: false; status: 400 | 403 | 404; plain: string };

const NOT_THERE = { ok: false, status: 404, plain: "That artifact is not there." } as const;

/** One part of a path as the helper takes it: not empty, not `.` or `..`, no slash, backslash or control character. */
function onePart(part: string): boolean {
  // eslint-disable-next-line no-control-regex
  return part !== "" && part !== "." && part !== ".." && Buffer.byteLength(part) <= 255 && !/[\\/\u0000-\u001f\u007f]/.test(part);
}

export function artifactPlace(deps: Pick<ControlDeps, "ctx" | "registry">, principal: Principal, agentId: string, asked: string): ArtifactPlace {
  const agent = deps.registry.get(agentId);
  if (!agent) return NOT_THERE;
  const path = asked.replace(/^\/+/, "");
  const parts = path.split("/");
  if (!parts.every(onePart) || !/\.html?$/i.test(path)) return { ok: false, status: 400, plain: "An artifact is an .html file in an agent's folder." };
  if (leftOut(`workspace/private/${agentId}/${path}`)) return { ok: false, status: 403, plain: "That file may hold credentials, so it is not opened here." };
  const admin = atLeast(principal, "admin");
  if (!admin && (!agent.config.enabled || parts[0] !== "artifacts")) return { ok: false, status: 403, plain: "You can open an agent's artifacts, in its artifacts folder. Ask an admin for anything else of its folder." };
  const workspace = realPathStrict(`${filesRoot(deps.ctx.configSource, deps.ctx.config.daemon.dataDir)}/workspace`);
  const under = workspace ? realPathStrict(`${workspace}/private/${agentId}`) : null;
  if (!under) return NOT_THERE;
  const real = realPathStrict(`${under}/${path}`);
  if (!real) return NOT_THERE;
  // On the real path: a link out of the folder, or out of `artifacts/` for one who may open only that, is no way in.
  const inside = admin ? `${under}/` : `${under}/artifacts/`;
  if (!real.startsWith(inside)) return { ok: false, status: 403, plain: "That file is not in the agent's artifacts." };
  return { ok: true, agent: agentId, under, path, folder: parts.slice(0, -1).join("/"), name: parts.at(-1)! };
}
