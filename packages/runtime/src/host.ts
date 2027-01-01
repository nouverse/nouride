/**
 * The platform and architecture this process is running on, asked of the operating system when it is called.
 *
 * Not `process.platform` / `process.arch`: `bun build --compile --target=…` folds those two into string literals of the
 * target it compiled for, so code lifted out of one compiled binary and compiled again for another target keeps
 * believing it is the first. A darwin-arm64 binary made that way from the linux-x64 release's code said `linux/x64` in
 * `nouride update --check` and would have installed the Linux build over itself (finding 3 of issue #7 on
 * nouride-releases). `os.platform()` and `os.arch()` are calls, which no compile folds — the answer is the machine's.
 */

import { arch, hostname, platform } from "node:os";
import { listDir } from "./fs.ts";
import { readTextFileSync } from "./read-at-once.ts";

export interface RunningPlatform {
  /** `linux`, `darwin`, … — what `uname` would say, in Node's spelling. */
  platform: string;
  /** `x64`, `arm64`, … */
  arch: string;
}

export function runningPlatform(): RunningPlatform {
  return { platform: platform(), arch: arch() };
}

/** What `runningLibc` reads off the machine. */
export interface LibcEvidence {
  /** The files mapped into this very process, or null where that cannot be read. */
  maps: () => string | null;
  /** The names in a folder, none where there is no such folder. */
  names: (dir: string) => string[];
}

const OWN_MACHINE: LibcEvidence = {
  maps: () => {
    try {
      return readTextFileSync("/proc/self/maps");
    } catch {
      return null;
    }
  },
  names: (dir) => listDir(dir).map((entry) => entry.name),
};

/**
 * The C library programs here are built for; Linux only, null elsewhere. Asked of the loader this process runs on: a
 * glibc machine may hold musl's too (Debian's `musl` package), and a musl build fetched for it does not start. Without
 * that answer, musl's loader counts only where glibc's is not beside it.
 */
export function runningLibc(evidence: LibcEvidence = OWN_MACHINE): "glibc" | "musl" | null {
  if (platform() !== "linux") return null;
  const maps = evidence.maps();
  if (maps !== null) return maps.includes("/ld-musl-") ? "musl" : "glibc";
  const loaders = [...evidence.names("/lib"), ...evidence.names("/lib64")];
  return loaders.some((name) => name.startsWith("ld-musl-")) && !loaders.some((name) => name.startsWith("ld-linux")) ? "musl" : "glibc";
}

/** What this machine is called on its network (`vps-01`, `Living-Room.local`), as a person would know it by. */
export function machineName(): string {
  return hostname();
}
