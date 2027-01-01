/**
 * Ending this process so whatever supervises it starts a new one.
 *
 * One line of code and a file of its own, because it now has two callers and they must
 * not drift: `POST /restart` (the CLI's `nouride restart`, and the dashboard) and the
 * update path, which ends the process on purpose once the new binary is in place.
 *
 * SIGTERM rather than `process.exit()`. The graceful shutdown sequence has to run — a
 * turn in flight dies with unsaved context otherwise, and after an update that is a
 * conversation lost to something the operator asked for.
 */

import { createLogger } from "@nouride/shared";

const log = createLogger("daemon");

/**
 * Set from the first signal on, ours or one from outside. A second SIGTERM means a person has stopped waiting and ends
 * the process at once, so the daemon never sends itself one: two restarts that waited for the same turn did, and the
 * second cut the shutdown off before the database was closed.
 */
let stopping = false;

export function shutdownBegun(): void {
  stopping = true;
}

export function requestRestart(reason: string): void {
  if (stopping) {
    log.info("restart requested while the daemon is already stopping: it goes on", { reason });
    return;
  }
  stopping = true;
  // Before the line in the log: one that cannot be written must not keep the daemon running after what asked for this.
  process.kill(process.pid, "SIGTERM");
  log.info("restart requested", { reason });
}
