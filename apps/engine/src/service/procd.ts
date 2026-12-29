/**
 * The OpenWrt service — procd's init script — written the way `unit.ts` writes systemd's.
 *
 * A box made by the Box flasher on OpenWrt ran an init script of the flasher's own that set HOST and HOME and
 * nothing else. So the daemon read its supervisor as `none` — nothing restarts it on exit — and refused every update
 * as "a stop", silently on a box. And it ran no update guard: had it updated, a build
 * that crashed at start would have used up procd's five respawns and stayed down, with no way back.
 *
 * Here, so the guard and the marker cannot drift from the systemd unit's: the same `guardScript`, run before every
 * start procd makes, and `NOURIDE_SERVICE_KIND=procd`, which `detectSupervisor` reads as a supervisor that brings the
 * daemon back. Root, like the privileged unit: OpenWrt has no service accounts to speak of, and the box is the agent's.
 *
 * And brought to this version after an update has confirmed itself, as the privileged systemd unit is
 * (`service/drift.ts`): an update replaced the binary and never the script, so a box kept the guard, the respawn
 * limits and the stop timeout of the release that flashed it, whatever later releases wrote here.
 */

import { join, readTextFileIfExists, writeTextFileAtomic } from "@nouride/runtime";
import { guardScript } from "@/service/update-guard.ts";

export interface ProcdParams {
  /** The command that starts the daemon, `<dir>/nouride start`. */
  execStart: string;
  /** Directory containing `.nouride/`. procd has no working-directory parameter, so the command changes into it. */
  workingDir: string;
  /** Extra environment, e.g. `PORT`. Credentials stay in `.env`, which `nouride start` reads itself. */
  env?: Record<string, string>;
}

/** Where procd looks, and what `nouride service install --kind procd` writes beside the install. */
export const PROCD_SCRIPT = "/etc/init.d/nouride";
export const PROCD_FILE = "nouride.init";

/**
 * The init script.
 *
 * The guard runs in a subshell, `( … )`, and that is load-bearing: it ends with `exit 0` whenever no update is
 * pending, which in the same shell would exit before the daemon started — every boot, not only an update's. A guard
 * that fails is passed over (`;`), as the unit's `ExecStartPre=-` is: it must never be what keeps the daemon down.
 *
 * `respawn 3600 5 5`: a daemon that exits sooner than an hour after starting is a crash, five of them in a row and
 * procd stops — after the guard has had its four starts to put the previous version back. `term_timeout 45` is the
 * unit's `TimeoutStopSec`: the daemon saves in-flight turns on SIGTERM, and procd's own default kills it after five
 * seconds.
 */
export function procdInitScript(params: ProcdParams): string {
  const dir = params.workingDir.replace(/(?<!\/)\/+$/, "");
  const env = {
    // The agents' HOME, inside `.nouride/` with the rest of what they keep — as in the systemd unit.
    HOME: `${dir}/.nouride/home`,
    ...params.env,
    // Ours, so `detectSupervisor` knows exiting brings the daemon back, and an update is not a stop.
    NOURIDE_SERVICE_KIND: "procd",
  };
  const command = `(${guardScript(dir)}); cd ${dir} && exec ${params.execStart}`;
  return `#!/bin/sh /etc/rc.common
# Nouride, written by \`nouride service install --kind procd\`. procd keeps it running, as systemd does
# on other boards. Root, like the privileged systemd unit: what gates the agent is its approval level in
# config.toml (\`[security] approvals\`) over the fixed list of what always asks (\`nouride policy\`).
START=99
STOP=10
USE_PROCD=1

start_service() {
	procd_open_instance
	# The update guard first, on every start: while an update is unconfirmed it counts the starts and, on the
	# fourth, puts the previous version back (modules/update/confirm.ts). Then the daemon itself, exec'd so
	# procd supervises it rather than the shell.
	procd_set_param command /bin/sh -c '${command}'
	procd_set_param env ${Object.entries(env).map(([key, value]) => `${key}=${value}`).join(" ")}
	procd_set_param respawn 3600 5 5
	procd_set_param term_timeout 45
	procd_set_param stdout 1
	procd_set_param stderr 1
	procd_close_instance
}
`;
}

/** What a script of ours was written with, read back from it; null for one that is not ours. Pure. */
export function installedProcdParams(text: string): ProcdParams | null {
  const command = /^\tprocd_set_param command \/bin\/sh -c '([^']*)'$/m.exec(text)?.[1];
  const pairs = /^\tprocd_set_param env (.*)$/m.exec(text)?.[1]?.split(" ") ?? [];
  // Ours declares its supervisor; an init script somebody wrote for it does not, and is theirs to keep.
  if (!command || !pairs.includes("NOURIDE_SERVICE_KIND=procd")) return null;
  const started = /; cd (\S+) && exec (.+)$/.exec(command);
  if (!started) return null;
  const env: Record<string, string> = {};
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    // These the template writes itself.
    if (at > 0 && pair.slice(0, at) !== "HOME" && pair.slice(0, at) !== "NOURIDE_SERVICE_KIND") env[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return { execStart: started[2]!, workingDir: started[1]!, ...(Object.keys(env).length > 0 ? { env } : {}) };
}

/**
 * The script this version writes for what an installed one was written with, where they differ: null for a script
 * that is current, is not ours, or is not there. Pure.
 */
export function procdScriptDue(installed: string | null): { expected: string; workingDir: string } | null {
  const params = installed === null ? null : installedProcdParams(installed);
  if (!params) return null;
  const expected = procdInitScript(params);
  return expected === installed ? null : { expected, workingDir: params.workingDir };
}

/** What procd reads a rewritten script at: said wherever the script is said to be behind or rewritten. */
export const PROCD_READS = `procd reads it at the next boot, or at \`${PROCD_SCRIPT} restart\`: a daemon it brings back before then starts as it was registered`;

/**
 * As root, write the init script this version would, once an update has confirmed itself, and answer whether it did.
 *
 * After the confirmation, never before, as the unit is: the new binary has then proved it runs under the old script.
 * The one it replaces is kept beside the install, as `nouride.init.previous`: not in `/etc/init.d`, where every file is
 * a service to OpenWrt. Nothing is restarted for it, which would cut every turn.
 */
export async function refreshProcdScript(log: { info(message: string, data: Record<string, unknown>): void }, at: { script?: string; root?: boolean } = {}): Promise<boolean> {
  if (!(at.root ?? process.getuid?.() === 0)) return false;
  const script = at.script ?? PROCD_SCRIPT;
  const installed = await readTextFileIfExists(script).catch(() => null);
  const due = procdScriptDue(installed);
  if (!due || installed === null) return false;
  await writeTextFileAtomic(join(due.workingDir, `${PROCD_FILE}.previous`), installed, { mode: 0o644 });
  await writeTextFileAtomic(script, due.expected, { mode: 0o755 });
  log.info("the init script was rewritten for this version", { script, previous: join(due.workingDir, `${PROCD_FILE}.previous`), hint: PROCD_READS });
  return true;
}
