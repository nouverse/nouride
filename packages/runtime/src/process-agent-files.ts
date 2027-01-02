/**
 * A file the daemon writes into an agent's folders, written as that agent (the isolation RFC's §3): one owner for each
 * file there, so the agent's own command can `chmod +x` a script `write` made, and `ssh` reads a config its user owns.
 * Through the helper's `put`, whole or not at all; where agents' commands run as the daemon's user, as the daemon,
 * the same way.
 *
 * And what an admin deletes there, deleted as that agent (`removeAsAgent`): what an agent's command made is its
 * user's, in folders the daemon's user often cannot change. And what its user keeps to itself, read as it
 * (`readTextAsAgent`), or looked through for some words (`wordsHeldAsAgent`).
 */

import { relative } from "node:path";
import { NourideError } from "@nouride/shared";
import { fileOwner, writeFileAtomic, writeTextFileAtomic } from "./fs.ts";
import { removePath } from "./remove.ts";
import { runCommand } from "./process.ts";
import { agentCommandsHaveOwnUsers, agentCommandsRunAsDaemon, putAsAgent } from "./process-agents.ts";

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

/** So many paths go on one command: two hundred of the longest a system takes still fit on its line. */
const PATHS_AT_ONCE = 200;

/** A folder of many thousands of files is looked through well inside this. */
const SEARCH_TIMEOUT_MS = 120_000;
const SEARCH_MOST = 4 * 1024 * 1024;

/**
 * Goes into the agent's folder, looks from there through every path it is given for the words it is sent, and says that
 * it got to the end: turned away from the folder, or killed, it does not.
 */
const SEARCH = `cd "$0" || exit; grep -rohIF --exclude-dir='.[!/]*' --exclude-dir=node_modules -f - "$@"; [ $? -le 2 ] && echo ended`;

/** What `grep` says of what its user may not open, and of what has gone since it was listed: all the rest was looked through. */
const PASSED_OVER = /: (?:Permission denied|No such file or directory)$/;

/**
 * Each of `words` that the text files at `paths` hold, or any under one that is a folder, a line for each time, looked
 * for as `agent`: what its user keeps to itself (`0600`, `0700`) the daemon may not open. What that user may not open
 * either is passed over, and so is all of it where agents' commands run as the daemon's user, who was the one turned
 * away. No link is followed, and no hidden folder is gone into, nor one of packages. Many on one command: beginning one
 * takes longer than looking through a page.
 *
 * A search that was refused, died or broke off throws: it found nothing because it did not look. So it says itself that
 * it ended, and what `grep` complains of is read, which ends with 2 for a file it may not open as for having no memory
 * left.
 *
 * Each path is told from `own`, the agent's folder: by the whole of one, which has `.nouride` in it, all of it is a
 * hidden folder's. An agent that cannot be in its own folder cannot be asked, and of a folder further in `grep` says why.
 */
export async function wordsHeldAsAgent(agent: string, own: string, paths: readonly string[], words: readonly string[], timeoutMs = SEARCH_TIMEOUT_MS): Promise<string> {
  if (agentCommandsRunAsDaemon()) {
    // Where the agent's folder is another's it has a user of its own, which nothing can ask now: a helper that is down since
    // the start, on an install whose unit does not say that there are such users.
    if (fileOwner(own) !== process.getuid?.()) throw new Error(`${paths[0]} was not looked through: ${agent} has a user of its own, which cannot be asked now`);
    return "";
  }
  const held: string[] = [];
  for (let at = 0; at < paths.length; at += PATHS_AT_ONCE) {
    const these = paths.slice(at, at + PATHS_AT_ONCE).map((path) => `./${relative(own, path)}`);
    const out = await runCommand(["sh", "-c", SEARCH, own, ...these], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs, maxOutputBytes: SEARCH_MOST, agent, stdin: `${words.join("\n")}\n` });
    // On a line of its own: a place that it found may end so too.
    const found = /^((?:[^]*\n)?)ended\n$/.exec(out.stdout)?.[1];
    // A complaint to each, and not a line: there may be one in a file's name.
    const brokeOff = out.stderr.trimEnd().split(/\n(?=grep: )/).find((one) => one.startsWith("grep: ") && !PASSED_OVER.test(one));
    if (found === undefined || brokeOff || out.truncated) throw new Error(`what ${agent} keeps to itself was not looked through to its end: ${(brokeOff ?? out.stderr).slice(0, 300)}`);
    held.push(found);
  }
  return held.join("");
}

/** A folder of many thousands of files is gone well inside this; one that is not is stuck. */
const REMOVE_TIMEOUT_MS = 120_000;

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
  for (let at = 0; at < paths.length; at += PATHS_AT_ONCE) {
    await runCommand(["rm", "-rf", "--", ...paths.slice(at, at + PATHS_AT_ONCE)], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs: REMOVE_TIMEOUT_MS, maxOutputBytes: 4096, agent });
  }
}
