/**
 * A file sent to an agent a coding CLI answers, put inside that agent's own folder, where the CLI works.
 *
 * The store keeps every file under `.nouride/attachments/<agent>/`, beside the workspace and outside the folder a CLI
 * is started in. A CLI that guards what it reads outside its workspace asked for each file there, or refused it: an
 * agent on Antigravity could not open a PDF sent to it, and answered with Antigravity's own advice to add an allow
 * rule to its settings. A rule is one CLI's, in a form that CLI may change; a file inside the folder is one every
 * CLI opens unasked.
 *
 * A copy, not a link. A symbolic link is followed before a CLI decides whether a path is inside its workspace, so it
 * would still be outside; a hard link needs the store and the workspace on one filesystem, which a person's own
 * `[daemon] workspace_dir` need not be. The store's file stays what the conversation's index, `attachment_read`'s
 * refs, the dashboard and other agents' copies name; only what the agent is told to open is the copy. Written as the
 * agent where each agent is its own user, so the copy is its own file, and swept on the store's own window.
 */

import { agentCommandsHaveOwnUsers, agentReadableMode, basename, copyFileAtomic, dirname, ensureDir, join, linkTarget, listDir, readFileBytes, removeAsAgent, setFileMode, sha256InPieces, statFile, writeFileAsAgent } from "@nouride/runtime";
import { createLogger } from "@nouride/shared";
import { isStored, type AttachmentOutcome, type KeptFile } from "./store.ts";

const log = createLogger("attachments");

/** The folder inside an agent's own that holds what was sent to it, one folder a day as the store has them. */
export const RECEIVED_FOLDER = "attachments";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Where `localPath`, a file of the store, is inside the agent's folder `own`: `attachments/<the store's day>/<its
 * name>`, its copy made there when it is not there already. The day is the one the store filed it under, so both are
 * swept together. Null when no copy could be made: the agent is then told the store's path, as before.
 */
async function placeInFolder(own: string, agentId: string, localPath: string, now: Date = new Date()): Promise<string | null> {
  const filed = basename(dirname(localPath));
  const to = join(own, RECEIVED_FOLDER, DAY.test(filed) ? filed : now.toISOString().slice(0, 10), basename(localPath));
  const there = statFile(to);
  const from = statFile(localPath);
  if (!from) return null;
  if (there && there.size === from.size) return to;
  try {
    if (agentCommandsHaveOwnUsers()) {
      await writeFileAsAgent(agentId, to, await readFileBytes(localPath));
    } else {
      ensureDir(dirname(to));
      copyFileAtomic(localPath, to);
      setFileMode(to, agentReadableMode());
    }
    return to;
  } catch (err) {
    log.warn("a file sent to an agent could not be put in its folder", { agent_id: agentId, error: String(err) });
    return null;
  }
}

/** Each stored file with the path the agent's CLI opens it at inside `own`; the store's, where no copy could be made. */
export async function placedIn(own: string, agentId: string, outcomes: readonly AttachmentOutcome[]): Promise<AttachmentOutcome[]> {
  return await Promise.all(
    outcomes.map(async (outcome) => {
      if (!isStored(outcome)) return outcome;
      const openAt = await placeInFolder(own, agentId, outcome.localPath);
      return openAt ? { ...outcome, openAt } : outcome;
    }),
  );
}

/** Whether the file at `copy` is a file of its own and still byte for byte what `path` holds. */
async function unchanged(copy: string, path: string): Promise<boolean> {
  const [there, sent] = [statFile(copy), statFile(path)];
  if (!there || !sent || there.isDirectory || there.size !== sent.size || linkTarget(copy) !== null) return false;
  const [one, other] = await Promise.all([sha256InPieces(copy, there.size), sha256InPieces(path, sent.size)]);
  return one !== null && one === other;
}

/**
 * The copies of these files of the store that lie in their agents' own folders, removed as those agents: each only while
 * it is still what was sent. One its agent wrote in since, a link it put there, and whatever else it keeps in that
 * folder is its own work.
 */
export async function removeCopies(files: readonly KeptFile[], ownFolder: (agentId: string) => string): Promise<void> {
  const copies = new Map<string, string[]>();
  for (const { agentId, path } of files) {
    const copy = join(ownFolder(agentId), RECEIVED_FOLDER, basename(dirname(path)), basename(path));
    if (await unchanged(copy, path)) copies.set(agentId, [...(copies.get(agentId) ?? []), copy]);
  }
  for (const [agentId, paths] of copies) {
    await removeAsAgent(agentId, ...paths).catch((err: unknown) => log.warn("the copies of a deleted conversation's files stay in the agent's folder", { agent_id: agentId, files: paths.length, error: String(err) }));
  }
}

/**
 * The day folders of `attachments/` in each agent's own folder older than `retentionDays`, removed as that agent: the
 * same window as the store's (`AttachmentStore.sweep`), by the folder's name and not its files' times. Only a folder
 * named as a day is touched; anything else the agent keeps there is its own.
 *
 * `keptOn` names what stays of a day: the copies of a conversation the store's own sweep passes over, whose agent still
 * opens them where it was told they are. A day with one of them loses the rest of its files; any other goes whole.
 */
export async function sweepFolders(
  folders: readonly { agentId: string; own: string }[],
  retentionDays: number,
  keptOn: (agentId: string, day: string) => readonly string[],
  now: Date = new Date(),
): Promise<number> {
  if (retentionDays <= 0) return 0;
  const cutoff = new Date(now.getTime());
  cutoff.setUTCDate(cutoff.getUTCDate() - retentionDays);
  const cutoffDay = cutoff.toISOString().slice(0, 10);
  let removed = 0;
  for (const { agentId, own } of folders) {
    const received = join(own, RECEIVED_FOLDER);
    for (const day of listDir(received).filter((entry) => entry.isDirectory && DAY.test(entry.name) && entry.name < cutoffDay)) {
      const path = join(received, day.name);
      const kept = new Set(keptOn(agentId, day.name));
      const files = listDir(path);
      const gone = files.some((file) => kept.has(file.name)) ? files.filter((file) => !kept.has(file.name)).map((file) => join(path, file.name)) : [path];
      for (const one of gone) await removeAsAgent(agentId, one);
      if (statFile(path) === null) removed += 1;
    }
  }
  return removed;
}
