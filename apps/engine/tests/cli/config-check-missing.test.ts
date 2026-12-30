/** `nouride config check <file>` on a path that is not there fails: it used to pass, on whatever config came next. */

import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../cli-harness.ts";

test("a config file that is not there is not said to start", async () => {
  const root = mkdtempSync(join(tmpdir(), "nouride-check-missing-"));
  try {
    const config = join(root, "config.toml");
    writeFileSync(config, `[daemon]\ndata_dir = "${join(root, "data")}"\nagents_dir = "${join(root, "agents")}"\n`);
    const missing = join(root, "confg-new.toml");

    const run = await runCli(["config", "check", missing], { cwd: root, config, env: { LOG_LEVEL: "warn" } });

    expect(run.code).toBe(1);
    expect(run.out + run.err).toContain(`there is no config file at ${missing}`);
    expect(run.out).not.toContain("would start");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
