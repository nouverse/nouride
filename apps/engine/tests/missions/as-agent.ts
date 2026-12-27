/** A mission's agent's commands in a test, run as whoever runs the tests: real ones, on real folders. */

import { tmpdir } from "node:os";
import { runCommand } from "@nouride/runtime";
import type { AsAgent } from "@/modules/missions/worktree.ts";

export const asAgent: AsAgent = async (argv) => {
  const out = await runCommand(argv, { cwd: "/", env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: tmpdir() }, timeoutMs: 30_000, maxOutputBytes: 1024 * 1024 });
  return { ok: out.exitCode === 0, out: out.exitCode === 0 ? out.stdout : out.stderr || out.stdout };
};
