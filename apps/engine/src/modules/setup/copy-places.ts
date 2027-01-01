/**
 * What may be copied from one agent's private folder into another's (`agent-copies.ts`), read on the names alone: the
 * site and the account of a sign-in, a place in a private folder, and which files go.
 *
 * A copy is what its question named, and nothing that acts by itself as the agent that gets it. Of a browser's profile
 * go its cookies and what sites keep in it, by name: its settings can name a proxy, a start page or an extension, which
 * the browser of the other agent then takes. A sign-in is in one of the two folders the browser skill keeps them in, so
 * no other file goes by that name. Any other copy lands in `copies/`, apart from what the agent's own shell, programs
 * and coding CLI read where they work, and what they read in any folder stays behind.
 */

import { dirname, escapes, isAbsolute, join, relative, resolve } from "@nouride/runtime";
import { privateWorkspace } from "@nouride/persona";

/**
 * What a coding CLI takes for its instructions in any folder it comes to, or for its settings there, which name commands
 * it starts; and what makes a folder a repository with nothing hidden in it. In any writing: macOS tells no two apart.
 */
const OBEYED = /^(?:(?:agents?|claude|codex|crush|gemini|opencode|qwen|warp)(?:\.[\w-]+)?\.md|(?:crush|opencode)\.jsonc?|head)$/i;
/** What is not seen, turns the line or the reading, or looks like the end of the quotes a name stands in. */
const NOT_PLAIN = /["\u02ba\u02dd\u02ee\u05f4\u201c-\u201f\u2033\u2036\u275d\u275e\u2760\u301d-\u301f\uff02\u2800\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/u;
/** The longest name a question shows. */
const MOST_SHOWN = 200;
/** Where the browser skill keeps a sign-in: a profile a person signed in on, or a login saved from a session. */
export const KEPT_LOGINS = ["browser/profiles", "browser/state"];

/** A site by its host name, from an address or a name: `https://www.x.com/login` is `x.com`. Null where it is neither. */
export function siteOf(given: string): string | null {
  const text = given.trim().toLowerCase();
  // An address holds none; one read out of it would name another site than the words did.
  if (/\s/.test(text)) return null;
  try {
    const { hostname, username } = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `https://${text}`);
    const host = hostname.replace(/^www\./, "").replace(/\.$/, "");
    return !username && /^[a-z0-9.-]{1,253}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** Whether two sites are one, or one is a part of the other: `mail.example.com` and `example.com`. */
export function sameSite(a: string, b: string): boolean {
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/**
 * An account as a person knows it: a handle, an address, a name. On one line and of letters, digits and what such names
 * hold, each of them seen, so that it adds no words of its own to the question it is named in.
 */
export function accountOf(given: string): string | null {
  const text = given.trim();
  return !NOT_PLAIN.test(text) && /^(?=.*[\p{L}\p{N}])[\p{L}\p{N}@_+][\p{L}\p{N}@._+-]{0,63}$/u.test(text) ? text : null;
}

/** Whether two names are one account's: `@Nouride_AI` and `nouride_ai`. */
export function sameAccount(a: string, b: string): boolean {
  const plain = (account: string) => account.toLowerCase().replace(/^@/, "");
  return plain(a) === plain(b);
}

/** The agent whose private folder a full path is in, and the path in it; null for any other path. */
export function privatePathOf(workspaceDir: string, path: string): { agentId: string; place: string } | null {
  const parts = isAbsolute(path) ? relative(join(workspaceDir, "private"), resolve(path)).split("/") : [".."];
  return parts[0] === ".." || parts[0] === "" ? null : { agentId: parts[0]!, place: parts.slice(1).join("/") };
}

/** `given` as a place in the agent's private folder, its parts joined with `/`; null where it is none, or is the folder itself. */
export function placeIn(workspaceDir: string, agentId: string, given: string): string | null {
  const root = privateWorkspace(workspaceDir, agentId);
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(given)) return null;
  const place = relative(root, resolve(root, given.trim().replace(/^~\//, "")));
  return place === "" || escapes(place) ? null : place;
}

/** Whether a question can show a place as it is, in quotes: nothing in it that is not seen or ends them, and not too long to read. */
export function saysPlainly(place: string): boolean {
  return place.length <= MOST_SHOWN && !NOT_PLAIN.test(place);
}

/**
 * Whether a path would be run or obeyed by itself wherever a copy of it lands: hidden, or in a hidden folder (a
 * program's settings and its login, a repository that names a command), or by a name that is `OBEYED`.
 */
export function actsByItself(path: string): boolean {
  const parts = path.split("/");
  return parts.some((part) => part.startsWith(".")) || OBEYED.test(parts.at(-1)!);
}

/** What of a folder stays behind for it, a hidden folder once and not by its files. */
export function leftBehind(files: readonly string[]): string[] {
  const kept = files.filter(actsByItself).map((file) => {
    const parts = file.split("/");
    const hidden = parts.findIndex((part) => part.startsWith("."));
    return hidden < 0 ? file : parts.slice(0, hidden + 1).join("/");
  });
  return [...new Set(kept)];
}

/** Where a file or folder of `giver`'s lands with the agent that gets it. */
export const landsAt = (giver: string, place: string): string => `copies/${giver}/${place}`;

/** Whether one place is the other, or holds it. */
export function overlaps(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/**
 * What a sign-in is at a place, by where the browser skill keeps them: a folder right in the one for profiles, a file
 * right in the one for saved logins, under a plain name of its own. Null anywhere else, inside a profile too: what goes
 * by the name of a site is a whole browser or a whole login, never one file of either's own choice.
 */
export function loginKind(place: string): "folder" | "file" | null {
  const kept = KEPT_LOGINS.indexOf(dirname(place));
  return kept < 0 || actsByItself(place) || !saysPlainly(place) ? null : kept === 0 ? "folder" : "file";
}

/** The names a sign-in can go by with an agent that has something else at `place`: that one, then `x-2` to `x-9`, or `x-2.json`. */
export function besides(place: string): string[] {
  const ends = loginKind(place) === "file" ? (/\.\w+$/.exec(place)?.[0] ?? "") : "";
  const stem = place.slice(0, place.length - ends.length);
  return [place, ...Array.from({ length: 8 }, (_, index) => `${stem}-${index + 2}${ends}`)].filter((one) => loginKind(one) !== null);
}

/** Whether a sign-in is at a place, by where the browser skill keeps them: asked for by its site, never as files. */
export function holdsLogins(place: string): boolean {
  return KEPT_LOGINS.some((kept) => overlaps(place, kept));
}

/**
 * What keeps a Chromium signed in: its cookies, and what sites store in it. In `Default`, the profile it opens where
 * nothing else is said.
 */
const SIGNED_IN = /^Default\/(?:(?:Network\/)?Cookies(?:-journal|-wal|-shm)?|Network\/NetworkDataMigrated|(?:Local Storage|IndexedDB|File System|WebStorage)\/.+)$/;
/** Of that: pages a site kept to show again, and the lock of a database its browser has open. */
const MADE_AGAIN = /\/CacheStorage\/|\/LOCK$/;
/**
 * And where the agent has a browser there already, the parts of it these take the place of: all a site keeps there, its
 * open pages' and its worker's with it. The rest of that browser stays its own.
 */
export const SIGN_IN_PARTS = ["Cookies", "Cookies-journal", "Cookies-wal", "Cookies-shm", "Network", "Local Storage", "IndexedDB", "File System", "WebStorage", "Session Storage", "Service Worker"].map((part) => `Default/${part}`);

/**
 * The files of a browser's profile that go to the agent given a copy of the sign-in in it: named, and nothing that is
 * not. What stays is the rest of what that browser is: its settings, extensions and the programs it fetched, the
 * passwords, cards and form fields it saved, its history and its caches. None: no browser was signed in on it.
 */
export function signInFiles(files: readonly string[]): string[] {
  return files.filter((file) => SIGNED_IN.test(file) && !MADE_AGAIN.test(file));
}
