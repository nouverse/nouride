/**
 * A program installed for every agent, as `nouride tools run` installs one: this user, the install's shared
 * HOME, every installer pointed at the shared folders, then what it installed made every agent's to run. The daemon
 * runs a coding CLI's install and update the same way, so the command and the daemon share this one.
 */

import { dirname, ensureDir, join, runCommand } from "@nouride/runtime";
import { composePath, pythonEnvDir, toolchainEnv } from "./env.ts";
import { personsHome } from "./facts.ts";
import { shareTools, sharedToolDirs } from "./shared-tools.ts";

/** As long as an install of a whole toolchain takes, and no longer. */
const RUN_TIMEOUT_MS = 30 * 60_000;

/**
 * The proxy settings an installer reads, passed on from where it was started. The environment here is otherwise made
 * from nothing, and a hosted pod reaches npm only through its egress proxy: an install there found no way out.
 */
const PROXY_NAMES = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "ALL_PROXY", "all_proxy"] as const;

/** What a shared install came to: `shared` is null where it did not finish, and nothing was shared. */
export interface SharedRun {
  exitCode: number | null;
  shared: { ok: boolean; problem?: string } | null;
}

export interface SharedRunOptions {
  /** What it prints, as it prints it. */
  onOutput?: (stream: "stdout" | "stderr", text: string) => void;
  /** Where the proxy settings, HOME and PATH are read from: the process's own environment unless a test says otherwise. */
  from?: Readonly<Record<string, string | undefined>>;
}

/** The system's directories, and all a service's install looks in. */
const SYSTEM_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/**
 * What an installer is looked up in. For a service, the system's directories. On a person's own machine, also the PATH
 * this process has, which on a Mac holds Homebrew's, and what their version managers answer for.
 *
 * First there is the folder of the Node.js that runs, asked of `node` itself in their home: a version manager's `npm`
 * looks for its settings under HOME, and the install's HOME is not theirs.
 */
async function installPath(nouride: string, from: Readonly<Record<string, string | undefined>>): Promise<string> {
  const person = personsHome(nouride, from.HOME);
  if (!person) return SYSTEM_PATH;
  const path = composePath({ bin: "", startup: `${from.PATH ?? ""}:${SYSTEM_PATH}`, person });
  const asked = await runCommand(["node", "-p", "process.execPath"], { cwd: person, env: { HOME: person, PATH: path }, timeoutMs: 15_000, maxOutputBytes: 4096 }).catch(() => null);
  const node = asked?.exitCode === 0 ? asked.stdout.trim() : "";
  return node.startsWith("/") ? `${dirname(node)}:${path}` : path;
}

/** `command` run for every agent of the install at `nouride` (the folder holding `data`, `bin` and `home`). */
export async function runShared(nouride: string, command: readonly string[], options: SharedRunOptions = {}): Promise<SharedRun> {
  const home = join(nouride, "home");
  const bin = join(nouride, "bin");
  const from = options.from ?? process.env;
  const path = composePath({ bin, python: pythonEnvDir(nouride), startup: await installPath(nouride, from), home });
  const proxies = Object.fromEntries(PROXY_NAMES.flatMap((name) => (from[name] ? [[name, from[name]]] : [])));
  const env = { ...proxies, ...toolchainEnv(nouride), HOME: home, PATH: path, NOURIDE_BIN: bin, NOURIDE_PATH: path, LANG: from.LANG ?? "C.UTF-8" };
  // The service's install makes it (install.sh) and its boot too; a plain `nouride start` in a person's own home makes
  // neither, and an install run in a folder that is not there failed as a missing `setsid` (the e2e VM, 0.8.24).
  ensureDir(home);
  const ran = await runCommand([...command], {
    cwd: home,
    env,
    timeoutMs: RUN_TIMEOUT_MS,
    maxOutputBytes: 1024 * 1024,
    ...(options.onOutput ? { onOutput: options.onOutput } : {}),
  });
  if (ran.exitCode !== 0) return { exitCode: ran.exitCode, shared: null };
  return { exitCode: ran.exitCode, shared: await shareTools(sharedToolDirs(nouride, home)) };
}
