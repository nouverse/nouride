/**
 * A file the daemon writes into an agent's folders, written as that agent (the isolation RFC's §3): one owner for each
 * file there, so the agent's own command can `chmod +x` a script `write` made, and `ssh` reads a config its user owns.
 * Through the helper's `put`, whole or not at all; where agents' commands run as the daemon's user, as the daemon,
 * the same way.
 *
 * And what an admin deletes there, deleted as that agent (`removeAsAgent`): what an agent's command made is its
 * user's, in folders the daemon's user often cannot change. And what its user keeps to itself, read as it
 * (`readTextAsAgent`).
 */

import { NourideError } from "@nouride/shared";
import { writeFileAtomic, writeTextFileAtomic } from "./fs.ts";
import { removePath } from "./remove.ts";
import { runCommand } from "./process.ts";
import { agentCommandsHaveOwnUsers, putAsAgent } from "./process-agents.ts";

/** Long enough for any file a tool writes; a write that takes longer is one that is stuck. */
const PUT_TIMEOUT_MS = 60_000;

export async function writeFileAsAgent(agent: string, path: string, data: string | Uint8Array): Promise<void> {
  const line = putAsAgent(agent, path);
  if (!line) {
    await (typeof data === "string" ? writeTextFileAtomic(path, data) : writeFileAtomic(path, data));
    return;
  }
  const out = await runCommand(line, { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs: PUT_TIMEOUT_MS, maxOutputBytes: 4096, stdin: data });
  if (out.exitCode !== 0) {
    const why = out.stderr.trim() || (out.timedOut ? "it took too long" : `exit ${out.exitCode}`);
    throw new NourideError("write_as_agent", `${path} could not be written as ${agent}: ${why}`, "A file could not be written.");
  }
}

/** A small file is read well inside this; one that is not is no file, and waits for somebody. */
const READ_TIMEOUT_MS = 5_000;

/**
 * What a file holds, to `most` bytes, read as `agent`: one its user made for itself alone (`chmod 600`) the daemon may
 * not open. Null where that user may not either, and where agents' commands run as the daemon's user, who was the one
 * turned away.
 */
export async function readTextAsAgent(agent: string, path: string, most: number, timeoutMs = READ_TIMEOUT_MS): Promise<string | null> {
  if (!agentCommandsHaveOwnUsers()) return null;
  const out = await runCommand(["head", "-c", String(most), "--", path], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs, maxOutputBytes: most, agent });
  if (out.timedOut) throw new Error(`${path} was not read in time`);
  return out.exitCode === 0 ? out.stdout : null;
}

/** A folder of many thousands of files is gone well inside this; one that is not is stuck. */
const REMOVE_TIMEOUT_MS = 120_000;

/** So many paths go on one `rm`: two hundred of the longest a system takes still fit on its command line. */
const REMOVED_AT_ONCE = 200;

/**
 * Each of `paths` and everything in it, deleted as `agent`: by `rm` run as that agent's user, which removes what that
 * user may and leaves the rest, a link deleted as the link and never followed. Where agents' commands run as the
 * daemon's user, the daemon deletes it itself. Whether it is gone is the caller's to look at: part of it may be
 * another's.
 */
export async function removeAsAgent(agent: string, ...paths: string[]): Promise<void> {
  if (!agentCommandsHaveOwnUsers()) {
    for (const path of paths) removePath(path);
    return;
  }
  for (let at = 0; at < paths.length; at += REMOVED_AT_ONCE) {
    await runCommand(["rm", "-rf", "--", ...paths.slice(at, at + REMOVED_AT_ONCE)], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs: REMOVE_TIMEOUT_MS, maxOutputBytes: 4096, agent });
  }
}
