/**
 * How this process reaches a folder, said apart: not there, a file, kept out by its rights, kept out by macOS privacy
 * (a background process refused Documents, Desktop, Downloads or iCloud Drive whatever the rights say), on a mount it
 * may only read, or read and written. Asked of folders an agent works in, where "not there" for a folder behind a home
 * the daemon may not pass was a warning that sent a person looking for a folder that was where they said.
 */

import { accessSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { runCommand } from "./process.ts";

export type FolderReach = "missing" | "file" | "closed" | "privacy" | "read-only-mount" | "readable" | "writable";

const codeOf = (err: unknown): string | undefined => (err && typeof err === "object" && "code" in err ? String(err.code) : undefined);

export function folderReach(path: string): FolderReach {
  try {
    if (!statSync(path).isDirectory()) return "file";
  } catch (err) {
    const code = codeOf(err);
    if (code === "ENOENT" || code === "ENOTDIR") return "missing";
    return code === "EPERM" ? "privacy" : "closed";
  }
  try {
    // Listing is what macOS privacy refuses with EPERM, where the rights would refuse with EACCES.
    readdirSync(path);
  } catch (err) {
    return codeOf(err) === "EPERM" ? "privacy" : "closed";
  }
  try {
    // W_OK | X_OK.
    accessSync(path, 3);
    return "writable";
  } catch (err) {
    return codeOf(err) === "EROFS" ? "read-only-mount" : "readable";
  }
}

/** Whether this process may read the file at `path`, by the account it runs as, its groups and the mount. */
export function isReadable(path: string): boolean {
  try {
    // R_OK.
    accessSync(path, 4);
    return true;
  } catch {
    return false;
  }
}

/** Under a Mac home, the folders macOS keeps from a process in the background, whatever their rights say. */
const PRIVACY_KEPT = ["Desktop", "Documents", "Downloads", "Library/Mobile Documents"];

/** The privacy-kept folder of `home` that `path` is, or is in; null for one outside them. */
export function privacyKept(path: string, home: string | undefined): string | null {
  if (!home) return null;
  const top = PRIVACY_KEPT.map((name) => `${home}/${name}`).find((kept) => path === kept || path.startsWith(`${kept}/`));
  return top ?? null;
}

/**
 * Whether reading `path` would ask macOS first: a privacy-kept folder of this account's, on a Mac. A look the daemon
 * makes for itself (a warning, a check) leaves such a folder alone: macOS's question may wait on the screen with nobody
 * there to answer, and the daemon with it.
 */
export function privacyAsks(path: string): boolean {
  return process.platform === "darwin" && privacyKept(path, homedir()) !== null;
}

/**
 * Whether macOS lets this process read a privacy-kept folder, asked of a short child that lists it, stopped after
 * `timeoutMs`. The first read of Documents by a process in the background asks macOS, which may put a question on the
 * screen and holds the read until somebody answers it: read in the daemon itself, it held the whole daemon, every chat
 * with it, while nobody was at the Mac. The child waits instead, and a wait is a no.
 */
export function privacyLetsIn(top: string, timeoutMs = 2_000): boolean {
  return runShortSync(["/bin/ls", top], timeoutMs).exitCode === 0;
}

/** `privacyLetsIn` without holding anything up while the child waits: for a look a person's question waits on. */
export async function privacyLetsInLater(top: string, timeoutMs = 2_000): Promise<boolean> {
  return (await runCommand(["/bin/ls", top], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, timeoutMs, maxOutputBytes: 64 * 1024 })).exitCode === 0;
}

/**
 * A short program run to its end before anything else runs: the root helper's `look`, which a tool's gate asks before
 * it can put a question to a person, and a gate answers at once (`Tool.gate`, `Tool.fixedList`). For a program that
 * answers in milliseconds alone; anything longer belongs to `runCommand`.
 */
export function runShortSync(argv: string[], timeoutMs: number): { exitCode: number | null; stdout: string; stderr: string } {
  const ran = Bun.spawnSync(argv, { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { PATH: "/usr/bin:/bin" }, cwd: "/", timeout: timeoutMs });
  return { exitCode: ran.exitCode, stdout: ran.stdout.toString(), stderr: ran.stderr.toString() };
}
