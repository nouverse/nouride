/**
 * What a person reads about an agent's folders, one sentence each, the same on the card, from the CLI, in the
 * approval and in what the agent is told (`folders.ts`). Each names the one way on where there is one, and none tells
 * anybody to run sudo or edit a file.
 */

import { basename } from "@nouride/runtime";
import { within } from "./folder-rules.ts";

export type FolderAccess = "write" | "read";

/** "Nouva can read and write /home/peb/projects." */
export function canSentence(name: string, path: string, access: FolderAccess): string {
  return `${name} can ${access === "write" ? "read and write" : "read"} ${path}.`;
}

/**
 * The one question for each folder a call needs: "Nouva asks to read and write /home/peb/projects.", "Nouva asks to
 * read and write /a and /b, and to read /c." What a yes gives is exactly what it names (`tools/folder-ask.ts`).
 */
export function askSentence(name: string, folders: readonly { folder: string; access: FolderAccess }[]): string {
  const named = (access: FolderAccess) => folders.filter((one) => one.access === access).map((one) => one.folder).join(" and ");
  const parts = [named("write") && `to read and write ${named("write")}`, named("read") && `to read ${named("read")}`].filter(Boolean);
  return `${name} asks ${parts.join(", and ")}.`;
}

/** Said before the restart that opens a folder for Nouride's own service: when, and about how long, measured. */
export function opensSentence(path: string, seconds: number | null): string {
  return `Nouride restarts once to open ${path}, when nothing is running${seconds ? ` (about ${seconds} s)` : ""}.`;
}

export const OPENING = "Opens when Nouride restarts.";

/** A folder the helper gave and no line of the agent's settings names: its rights are on it still. */
export function strayedSentence(name: string, path: string): string {
  return `${name} was let into ${path}, which its settings no longer name. Remove takes it back.`;
}

/**
 * What the agent made in a folder and a take-back could not hand to the folder's owner (deeper than the helper goes,
 * or changed while it went): the helper keeps the grant, and Remove walks again.
 */
export function stuckSentence(name: string, path: string, stuck: number): string {
  return `${stuck} ${stuck === 1 ? "thing" : "things"} ${name} made in ${path} could not be handed to the folder's owner, so it is still listed; Remove tries again.`;
}

/**
 * A grant the helper keeps whose folder is no longer where it was given: moved, renamed or deleted. Its rights went with
 * it, so Remove looks for it by what it is (`folder_ident.rs`).
 */
export function movedSentence(name: string, path: string): string {
  return `${path} is not where ${name} was let into it: moved, renamed or deleted. Remove looks for where it went.`;
}

/**
 * A grant whose folder is on a drive not connected now: not found, and never said to be moved or gone, since the drive
 * back would bring the agent's rights back with it. Remove tries again once it is. The card's row and the command's
 * list say it alike; the command line's own flag only in what a command is refused with (`flag`): the card showed
 * `(--drive-gone)` where its button is the way.
 */
export function offlineSentence(name: string, path: string, flag = false): string {
  return `${path} is on a drive that is not connected now, so what ${name} was let into there cannot be taken back yet: connect it, then press Remove again. If that drive is gone for good (it died, or was wiped), say so instead${flag ? " (--drive-gone)" : ""}.`;
}

/** Looked for and not found: nothing changed, and the person says where it is now, or that it was deleted. */
export function notFoundSentence(name: string, path: string): string {
  return `${path}, which ${name} was let into, was moved and is not found: say where it is now (--now-at <path>), or that it was deleted (--gone).`;
}

/** A grant whose answer never came (its time ran out): the helper may have gone on, and its list says. */
export function unknownSentence(name: string, path: string): string {
  return `Letting ${name} into ${path} took too long to be sure of. Its Folders card says whether it is in.`;
}

/** "Nouva is not let into /home/peb/photos.", where each agent is its own user and the helper can let it in. */
export function closedSentence(name: string, path: string): string {
  return `${name} is not let into ${path}.`;
}

/**
 * Where the agents share Nouride's own user, which the folder keeps out: nothing Nouride does lets it in. On Linux the
 * installer is the way to an agent of its own user, which Nouride can let in itself; elsewhere the folder's rights are.
 * One sentence, the way on in it: two read as a lecture beside a folder's row.
 */
export function sharedClosedSentence(user: string, path: string, installer: boolean): string {
  return installer
    ? `Every agent here runs as ${user}, which cannot open ${path} until Nouride is installed with its installer, which lets each agent in as its own user.`
    : `Every agent here runs as ${user}, which cannot open ${path}.`;
}

export function missingSentence(path: string): string {
  return `There is no folder at ${path}.`;
}

/** A folder that is not inside Nouride's container: the one way is a mount when it starts. */
export function containerSentence(path: string): string {
  return `This folder is not inside Nouride's container. Start it with \`-v ${path}:${path}\`, then add it here.`;
}

/**
 * macOS keeps a background process out of a person's Documents, Desktop, Downloads and iCloud Drive whatever the
 * folder's rights say. Named by the folder it is in, and the one switch, then Check (`check`: how to look again).
 */
export function privacySentence(path: string, home: string | undefined, check = "press Check"): string {
  const place = home && within(path, `${home}/Library/Mobile Documents`) ? "iCloud Drive" : home ? (basename(path.slice(home.length + 1).split("/")[0] ?? "") || "this folder") : "this folder";
  return `macOS keeps ${place} from apps in the background. System Settings → Privacy & Security → Full Disk Access → turn on Nouride, then ${check}.`;
}

/** The helper an earlier release installed does not know how to let an agent in. */
export const OLD_HELPER =
  "The part of Nouride that lets an agent into a folder was installed by an earlier release. Running the installer again brings it up to date.";

/** What a refusal of a folder was, read back from its sentence: the helper's and `folder-rules.ts`'s say the same. */
export type FolderRefusalKind =
  | "machine" | "home" | "system" | "shared" | "own" | "private" | "nouride" | "holds-nouride" | "holds-home" | "keys" | "missing" | "file"
  | "settings" | "no-acl" | "read-only" | "nested" | "around" | "unit" | "shared-closed" | "closed" | "late" | "container" | "path" | "old" | "stuck"
  | "not-found" | "not-it" | "offline" | "other";

const KINDS: readonly [FolderRefusalKind, RegExp][] = [
  ["machine", /^\/ is the whole machine/],
  ["home", /^(?<path>.+) is (?<name>[^ ]+)'s whole home:/],
  ["system", /^(?<path>.+) is the system's own:/],
  ["shared", /^(?<path>.+) holds everyone's folders:/],
  ["own", /^(?<path>.+) is already the agent's own\.$/],
  ["private", /^(?<path>.+) is in (?<name>.+)'s private folder, which no other agent is let into\./],
  ["nouride", /^(?<path>.+) is Nouride's own:/],
  ["holds-nouride", /^(?<path>.+) holds Nouride's own folder:/],
  ["holds-home", /^(?<path>.+) holds (?<name>[^ ]+)'s home:/],
  ["keys", /^(?<path>.+) holds keys \((?<name>[^)]+)\):/],
  ["settings", /^(?<path>.+) holds what runs as (?<name>[^ ]+) \([^)]+\):/],
  ["missing", /^There is no folder at (?<path>.+)\.$/],
  ["file", /^(?<path>.+) is a file: name the folder it is in\.$/],
  ["no-acl", /^The filesystem at (?<path>.+) keeps no ACLs/],
  ["read-only", /^(?<path>.+) is on a read-only filesystem\.$/],
  ["nested", /^The agent already has (?<name>.+), which holds (?<path>.+)\.$/],
  ["around", /^The agent can write (?<name>.+), inside (?<path>.+): take that one away first/],
  ["unit", /^(?<path>.+) cannot be opened for writing where Nouride runs:/],
  ["shared-closed", /^Every agent here runs as (?<name>[^ ]+), which cannot open (?<path>.+?) until Nouride is installed with its installer,/],
  ["closed", /^Every agent here runs as (?<name>[^ ]+), which cannot open (?<path>.+)\.$/],
  ["late", /^Letting (?<name>.+?) into (?<path>.+) took too long to be sure of\./],
  ["container", /^This folder is not inside Nouride's container\. Start it with `-v (?<path>[^:]+):/],
  ["path", /^"(?<path>.+)" is not a full path:/],
  ["old", /^The part of Nouride that lets an agent into a folder was installed by an earlier release\./],
  ["stuck", /^(?<name>\d+ things?) .+? made in (?<path>.+) could not be handed to the folder's owner,/],
  ["not-found", /^(?<path>.+), which (?<name>.+?) was let into, was moved and is not found:/],
  ["not-it", /^(?<path>.+) is not the folder the agent was let into as (?<name>.+)\.$/],
  ["offline", /^(?<path>.+) is on a drive that is not connected now,/],
];

/** Longer than any of them: a folder's path has 4,096 characters at most. */
const LONGEST_REFUSAL = 5_000;

/** The kind of a folder's refusal, its folder, and the name it holds (a home's owner, a folder of keys, a grant). */
export function refusalOf(sentence: string, fallback: string): { kind: FolderRefusalKind; path: string; name: string } {
  for (const [kind, pattern] of sentence.length > LONGEST_REFUSAL ? [] : KINDS) {
    const found = pattern.exec(sentence);
    if (found) return { kind, path: found.groups?.path ?? fallback, name: found.groups?.name ?? "" };
  }
  return { kind: "other", path: fallback, name: "" };
}
