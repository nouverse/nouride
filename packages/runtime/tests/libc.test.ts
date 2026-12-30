/** Which C library this machine's programs are built for (`host.ts`), which decides the build an update fetches. */

import { describe, expect, test } from "bun:test";
import { platform } from "node:os";
import { runningLibc } from "../src/host.ts";

const GLIBC_MAPS = "7f00-7f01 r-xp 00000000 08:01 12 /usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2\n";
const MUSL_MAPS = "7f00-7f01 r-xp 00000000 08:01 12 /lib/ld-musl-x86_64.so.1\n";

/** What is read off a machine: this process's maps, and its two loader folders. */
const machine = (maps: string | null, lib: string[], lib64: string[] = []) => ({ maps: () => maps, names: (dir: string) => (dir === "/lib" ? lib : lib64) });

describe.skipIf(platform() !== "linux")("the C library of this machine", () => {
  test("is the one this process runs on, whatever other loader is installed", () => {
    expect(runningLibc(machine(GLIBC_MAPS, ["ld-musl-x86_64.so.1"], ["ld-linux-x86-64.so.2"]))).toBe("glibc");
    expect(runningLibc(machine(MUSL_MAPS, ["ld-musl-x86_64.so.1", "ld-linux-x86-64.so.2"]))).toBe("musl");
  });

  test("where that cannot be read, is musl only where no glibc loader is beside musl's", () => {
    expect(runningLibc(machine(null, ["ld-musl-x86_64.so.1"]))).toBe("musl");
    expect(runningLibc(machine(null, ["ld-musl-x86_64.so.1"], ["ld-linux-x86-64.so.2"]))).toBe("glibc");
    expect(runningLibc(machine(null, ["ld-musl-aarch64.so.1", "ld-linux-aarch64.so.1"]))).toBe("glibc");
    expect(runningLibc(machine(null, []))).toBe("glibc");
  });
});
