/** `nouride mission accept <id> --outside`: the grammar lets through the flag the command reads. */

import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unreadFlag } from "../../../cli/src/grammar.ts";
import { runCli } from "../cli-harness.ts";

test("mission accept takes --outside", () => {
  expect(unreadFlag("mission", ["accept", "msn_1", "--outside", "merged by hand"])).toBeNull();
});

test("its note may stand behind a `=`: what stops the line is that no daemon runs, not the flag", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mission-outside-"));
  try {
    writeFileSync(join(dir, "config.toml"), "");
    const said = async (...words: string[]) => {
      const { code, err, out } = await runCli(["mission", "accept", "msn_1", ...words], { cwd: dir, config: join(dir, "config.toml") });
      return [code, `${err}${out}`.includes("takes no value")];
    };
    expect(await Promise.all([said("--outside=merged by hand"), said("--outside", "merged by hand")])).toEqual([[1, false], [1, false]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
