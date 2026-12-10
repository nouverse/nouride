/**
 * Where a person's upload may land in the workspace, and who writes it there, as a security review of uploads asked.
 *
 * Into `workspace/shared/` and any folder under it, and `workspace/private/<agent>/` and any folder under it, for an
 * agent there is; never into `workspace/` or `workspace/private/` themselves, nor a `private/<name>` of no agent.
 * Judged on the path as written and on where it really is: a link `shared/x -> ../../data` passes a check of the
 * written path alone. The helper's walk (`put --under`) holds it again at the moment of the write.
 *
 * Who writes: in `private/<agent>/`, always that agent, as the folder above is its own and it could swap what is in
 * it; in `shared/` itself and a folder the daemon made there, the daemon; in a folder an agent made there, that agent.
 */

import { fileOwner, realPathStrict, statFile, userNameOf } from "@nouride/runtime";
import { resolveInside } from "./system-files.ts";

export type UploadPlace =
  | { ok: true; /** The workspace, where it really is: the walk's root. */ under: string; /** The folder under it, where it really is. */ at: string; writer: string | null; shared: boolean }
  | { ok: false; why: string };

const NOT_HERE = "Files go into shared/ or an agent's own folder in private/, or a folder in either.";

/** Whether `parts` is a folder an upload may go into: in `shared/`, or in `private/<agent>/` of an agent there is. */
function zoneOf(parts: readonly string[], agents: ReadonlySet<string>): { shared: true } | { agent: string } | null {
  if (parts[0] !== "workspace") return null;
  if (parts[1] === "shared") return { shared: true };
  if (parts[1] === "private" && parts[2] && agents.has(parts[2])) return { agent: parts[2] };
  return null;
}

/** `asked`, a folder's path as the listing writes it, as an upload's destination; or why not, in the page's words. */
export function uploadPlace(root: string, asked: string, agents: ReadonlySet<string>): UploadPlace {
  const at = resolveInside(root, asked);
  if (!at.ok) return { ok: false, why: at.reason === "missing" ? "That folder is no longer there." : NOT_HERE };
  if (!statFile(at.real)?.isDirectory) return { ok: false, why: "That is a file, not a folder." };
  const written = zoneOf(at.path.split("/"), agents);
  const real = zoneOf(at.led.split("/"), agents);
  // The same zone both ways: a link from shared/ into an agent's folder, or out of the workspace, is no way in.
  if (!written || !real || JSON.stringify(written) !== JSON.stringify(real)) return { ok: false, why: NOT_HERE };
  const workspace = realPathStrict(`${root}/workspace`);
  if (!workspace || !at.real.startsWith(`${workspace}/`)) return { ok: false, why: NOT_HERE };
  const under = workspace;
  const inside = at.real.slice(workspace.length + 1);
  if ("agent" in real) return { ok: true, under, at: inside, writer: real.agent, shared: false };
  // In shared/: the daemon in shared/ itself and in its own folders; the agent whose folder it is, in one it made.
  const owner = fileOwner(at.real);
  if (inside === "shared" || owner === process.getuid?.()) return { ok: true, under, at: inside, writer: null, shared: true };
  const name = owner === null ? null : userNameOf(owner);
  const agent = name?.startsWith("nr-") ? name.slice(3) : null;
  if (agent && agents.has(agent)) return { ok: true, under, at: inside, writer: agent, shared: true };
  return { ok: false, why: "That folder belongs to another user on this machine, so nothing is put into it from here." };
}
