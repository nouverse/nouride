/**
 * Which folders an agent is never given, read on the path as written, for every kind of install. Where each agent is
 * its own user the root helper decides again on what the path resolves to, as root (`folder_rules.rs`), and its word is
 * the one that counts; on a Mac, in a container, or wherever the agents share Nouride's own user, this is the check.
 * The sentences are the helper's, so a person reads the same refusal whichever said it.
 */

import { basename, dirname, escapes, join, relative, resolve } from "@nouride/runtime";

/** The system's own folders, and everything in them. */
const SYSTEM = ["/bin", "/boot", "/dev", "/etc", "/lib", "/lib32", "/lib64", "/libx32", "/lost+found", "/proc", "/root", "/run", "/sbin", "/snap", "/sys", "/tmp", "/usr", "/var/lib/nouride-run", "/var/tmp", "/System", "/Library", "/private", "/Applications", "/cores"];
/** Folders that hold everyone's: refused themselves, a folder inside one is given. */
const SHARED = ["/home", "/media", "/mnt", "/opt", "/srv", "/var", "/var/lib", "/Users", "/Volumes"];
/** Credential folders, by their names. */
const KEYS = [[".ssh"], [".gnupg"], [".aws"], [".kube"], [".docker"], [".password-store"], [".config", "gh"], [".local", "share", "keyrings"], ["Library", "Keychains"]];

/** `path` is `dir` or inside it. */
export function within(path: string, dir: string): boolean {
  return !escapes(relative(dir, path));
}

/** The credential folder `path` is or is in, as its names: `.ssh`, `.config/gh`. */
function keyIn(path: string): string | null {
  const names = path.split("/").filter(Boolean);
  for (const key of KEYS) {
    for (let at = 0; at + key.length <= names.length; at++) {
      if (key.every((name, i) => names[at + i] === name)) return key.join("/");
    }
  }
  return null;
}

/** A person's home by where homes are kept: `/home/<name>`, `/Users/<name>`, `/root`, and this account's own. */
function homeOf(path: string, ownHome: string | undefined): string | null {
  if (path === "/root") return "root";
  if ((dirname(path) === "/home" || dirname(path) === "/Users") && basename(path) !== "Shared") return basename(path);
  return ownHome && path === resolve(ownHome) ? basename(path) : null;
}

/** What the rules are read against: this account's home, and Nouride's own folder. */
export interface FolderRuleFacts {
  ownHome?: string;
  /** `.nouride`, which no agent is given. */
  nouride: string;
  /** The agent's own folders: `shared/` and `private/<agent>`. */
  own: readonly string[];
}

/**
 * Why no other agent is let into an agent's private folder, and where what they work on together goes. Said before the
 * root helper is asked, which knows only that the folder is Nouride's own: an agent told no more than that gave up, or
 * asked the person to open it.
 */
export function privateRefused(path: string, name: string, workspaceDir: string): string {
  return `${path} is in ${name}'s private folder, which no other agent is let into. What agents work on together goes in ${join(workspaceDir, "shared")}, which each of them reads and writes.`;
}

/** Why `path` is never given to an agent, in the helper's sentence; null where nothing here stands in the way. */
export function folderRefused(path: string, facts: FolderRuleFacts): string | null {
  if (path === "/") return "/ is the whole machine: name the folder the agent needs.";
  const home = homeOf(path, facts.ownHome);
  if (home) return `${path} is ${home}'s whole home: name the folder inside it the agent needs.`;
  if (SYSTEM.some((dir) => within(path, dir))) return `${path} is the system's own: no agent is given it.`;
  if (SHARED.includes(path)) return `${path} holds everyone's folders: name the folder inside it the agent needs.`;
  if (facts.own.some((dir) => within(path, dir))) return `${path} is already the agent's own.`;
  if (within(path, facts.nouride)) return `${path} is Nouride's own: no agent is given it.`;
  if (within(facts.nouride, path)) return `${path} holds Nouride's own folder: name a folder inside it that does not.`;
  if (facts.ownHome && path !== resolve(facts.ownHome) && within(resolve(facts.ownHome), path)) return `${path} holds ${basename(facts.ownHome)}'s home: name a folder inside it.`;
  const key = keyIn(path);
  if (key) return `${path} holds keys (${key}): no agent is given a credential folder.`;
  // A home's hidden folders and its `bin` hold what runs as its person: settings, hooks, what is on their PATH.
  const top = facts.ownHome && within(path, resolve(facts.ownHome)) ? path.slice(resolve(facts.ownHome).length + 1).split("/")[0] : undefined;
  if (top?.startsWith(".") || top === "bin") return `${path} holds what runs as ${basename(facts.ownHome!)} (${top}): no agent is given it. Name a project folder.`;
  return null;
}
