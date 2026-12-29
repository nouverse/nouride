/**
 * A process with the daemon's real signal handlers and stand-ins for what they stop, for `shutdown-twice.test.ts`: the
 * handlers end the process they run in. What happens to it in the middle of its drain is the first argument.
 */

import { requestRestart } from "@/boot/restart.ts";
import { installShutdown } from "@/boot/shutdown.ts";
import { restartWhenIdle } from "@/modules/update/self-update.ts";
import { sleep } from "../../wait.ts";

const [what, dataDir] = process.argv.slice(2) as [string, string];
const say = (line: string) => process.stdout.write(`${line}\n`);

const gateway = {
  stop: async () => {
    if (what === "restart-mid-drain") requestRestart("asked for");
    if (what === "throw-mid-drain") {
      setTimeout(() => {
        throw new Error("boom");
      });
    }
    if (what === "signal-twice") process.kill(process.pid, "SIGTERM");
    // Long enough for a signal sent above to arrive while this is still being waited on.
    await sleep(300);
    say("GATEWAY-STOPPED");
  },
};

installShutdown(
  { config: { daemon: { shutdownTimeoutMs: 5_000, dataDir } }, status: "ready", backgroundTimers: [], gateways: new Map([["telegram:a", gateway]]) } as never,
  { optimize() {}, close: () => say("DB-CLOSED") } as never,
  { pause() {}, runningTurns: () => [], drain: async () => {} } as never,
  { record() {}, stop() {} } as never,
  { handOver() {}, shutDown() {} } as never,
  { killAll: async () => 0 } as never,
  undefined,
  { release() {} },
  { stop: async () => {} } as never,
  null,
  { stop() {} },
);

if (what === "two-waiting") {
  // An update's restart and a person's, both waiting for the same turn, which then ends.
  let looks = 0;
  const busy = () => (looks += 1) < 4;
  for (const reason of ["update", "asked for"]) restartWhenIdle({ busy, restart: () => requestRestart(reason), beatMs: 5, pollMs: 20 });
} else if (what === "two-at-once") {
  requestRestart("update");
  requestRestart("asked for");
} else {
  process.kill(process.pid, "SIGTERM");
}
// Kept alive until the handlers end it.
setTimeout(() => process.exit(3), 10_000);
