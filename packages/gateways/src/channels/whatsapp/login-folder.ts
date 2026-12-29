/**
 * The folder a WhatsApp number keeps its login in: what in it is the login's, the login removed for good with its
 * connection, and an old one taken out of the way for a new link (`WhatsAppGateway.linkAgain`).
 *
 * The folder may be one somebody named (`session_dir`), and what it is can change after that: filled later, or reached
 * through a link that now points elsewhere. It was removed whole with whatever was in it, so with other things in it
 * only what is the login's goes.
 *
 * ## An old login, for a new link
 *
 * Moved beside itself first, then removed: a folder removed part of the way (a file it may not delete) left a login
 * neither old nor new. Its name is taken without a slash at its end, since a `session_dir` written with one named a
 * place inside itself to move to. A folder that cannot be moved (a mount of its own, or one with what a volume has at
 * its root, which nobody may see into), or that is a link to the login's real place (moving the link would leave the
 * login where it points, and the new one off that volume), is emptied where it is, as a login always was before, its
 * credentials first. Emptied part of the way, the old login is broken all
 * the same, and the link goes on from there, what was left said; nothing removed at all is said, and nothing more is done.
 */

import { join, linkTarget, listDir, removeEmptyDir, removePath, renamePath, statFile } from "@nouride/runtime";

/** What became of the old login: gone, or `left` where something of it could not be removed; or why it is still whole. */
export type LoginCleared = { ok: true; left?: string } | { ok: false; reason: string };

/**
 * What the bridge keeps in a login's folder, by the names it writes it under (`packages/wa-bridge`): the login and its
 * keys, a name for each kind Baileys has (`KEY_KINDS`); what this number sent; the client's version; and in two folders
 * of its own what it holds for the daemon to fetch, and what the daemon fetched. The test has the bridge write each.
 */
const OF_THE_LOGIN = /^(?:(?:creds|(?:pre-key|session|sender-key|app-state-sync-key|app-state-sync-version|lid-mapping|device-list|tctoken|identity-key)-.+)\.enc(?:\.tmp)?|sent-ids|client-version\.json)$/;
const IN_ITS_FOLDERS: ReadonlyMap<string, RegExp> = new Map([
  ["held", /-[0-9a-f]{8}\.enc(?:\.tmp)?$/],
  ["media", /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.\w+$/],
]);

/** What a volume of its own has at its root, made with its file system: nobody's, while nothing can be seen in it. */
const OF_THE_VOLUME = "lost+found";

/**
 * The paths in `folder` that are a login's, its credentials first: with them gone it is broken whatever else stays. And
 * those of whatever else is in it, a link among them: what it points at is not in here.
 */
function readLogin(folder: string): { ours: string[]; others: string[] } {
  const ours: string[] = [];
  const others: string[] = [];
  for (const { name, isFile, isDirectory } of listDir(folder)) {
    if (isDirectory && name === OF_THE_VOLUME && listDir(join(folder, name)).length === 0) continue;
    const inside = isDirectory ? IN_ITS_FOLDERS.get(name) : undefined;
    if (inside) for (const one of listDir(join(folder, name))) (one.isFile && inside.test(one.name) ? ours : others).push(join(name, one.name));
    else (isFile && OF_THE_LOGIN.test(name) ? ours : others).push(name);
  }
  ours.sort((a, b) => Number(b === "creds.enc") - Number(a === "creds.enc"));
  return { ours, others };
}

/** Whether `folder` holds anything that is not a WhatsApp login's: no place to keep one in. */
export function holdsMoreThanLogin(folder: string): boolean {
  return readLogin(folder).others.length > 0;
}

/**
 * A login removed for good, with its connection: what is its own by name, and each folder only once it is empty, so
 * nothing else goes, whatever the folder is by now. `left`: how many other things stay in it.
 */
export function removeWhatsAppLogin(folder: string): { left: number } {
  const { ours, others } = readLogin(folder);
  for (const one of ours) removePath(join(folder, one));
  for (const name of IN_ITS_FOLDERS.keys()) removeEmptyDir(join(folder, name));
  if (linkTarget(folder) === null) removeEmptyDir(folder);
  // A link to where the login was: the link, never what it points at.
  else if (others.length === 0) removePath(folder);
  return { left: others.length };
}

export function clearLogin(sessionDir: string, now = Date.now()): LoginCleared {
  const folder = sessionDir.replace(/(?<![\\/])[\\/]+$/, "") || sessionDir;
  if (!statFile(folder)) return { ok: true };
  const { ours, others } = readLogin(folder);
  if (linkTarget(folder) === null && others.length === 0 && !statFile(join(folder, OF_THE_VOLUME))) {
    const aside = `${folder}.logged-out-${now}`;
    let moved = false;
    try {
      renamePath(folder, aside);
      moved = true;
    } catch {
      // Not movable: emptied where it is, below.
    }
    if (moved) {
      try {
        removePath(aside);
        return { ok: true };
      } catch {
        return { ok: true, left: aside };
      }
    }
  }
  let removed = 0;
  for (const one of ours) {
    try {
      removePath(join(folder, one));
      removed += 1;
    } catch (err) {
      if (removed === 0) return { ok: false, reason: `its old login could not be removed: ${err instanceof Error ? err.message : String(err)}` };
      return { ok: true, left: folder };
    }
  }
  for (const name of IN_ITS_FOLDERS.keys()) removeEmptyDir(join(folder, name));
  return { ok: true };
}
