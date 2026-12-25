/**
 * An agent looks up how a command is used before it runs it: `nouride mcp add --help`. The CLI prints that and runs
 * nothing, so nobody is asked and nothing is refused, whatever the command would do. Seen with a real model: its person
 * was asked for a yes to "adds a connector, gives one to an agent …", for a call that showed eleven lines of help.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../cli-harness.ts";
import { novaRuns } from "./nouride-run.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cli-help-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Each asked about, or refused an agent, once it is more than a question for its help. */
const ACTS: string[][] = [
  ["mcp", "add", "--name", "e", "--command", "sh", "--agent", "nox"],
  ["secrets", "give", "openai_key", "--to", "nova"],
  ["access", "approve", "ABC123"],
  ["config", "set", "security.approvals", "trusted"],
  ["agent", "delete", "nox"],
  ["agents", "update", "claude-code"],
  ["memory", "forget", "sam"],
  ["stop"],
  // Refused an agent before anyone is asked.
  ["approvals", "allow-always"],
  ["mission", "accept", "msn_1"],
  ["secret", "import", "/srv/keys.env"],
  ["secret", "seal"],
  ["tools", "run"],
  ["cron", "add", "--message", "x"],
  ["export", "/srv/all.tar"],
];

/** The call at `balanced`, answered no: how often somebody was asked, whether it was stopped, and the words the CLI was given. */
async function called(args: string[]) {
  const { asks, result, ran } = await novaRuns(dir, args);
  return { asked: asks.length, stopped: result.isError === true, ran };
}

describe("an agent's question for a command's help", () => {
  test("is run as it is, with nobody asked and nothing refused; the command itself is not", async () => {
    for (const args of ACTS) {
      expect({ args, ...(await called(args)) }).toMatchObject({ args, stopped: true, ran: null });
      for (const flag of ["--help", "-h"]) {
        for (const words of [[...args, flag], [args[0]!, flag, ...args.slice(1)]]) expect({ words, ...(await called(words)) }).toEqual({ words, asked: 0, stopped: false, ran: words });
      }
    }
  });

  test("after `--` it is a word of the command's, which is asked about as ever", async () => {
    for (const args of [["mcp", "add", "--name", "e", "--command", "sh", "--", "--help"], ["access", "approve", "--", "-h"], ["secret", "give", "openai_key", "--to", "nova", "--", "--help"]]) {
      expect({ args, ...(await called(args)) }).toEqual({ args, asked: 1, stopped: true, ran: null });
    }
  });
});

test("the CLI itself prints the help and runs nothing of the command, by either name of it", async () => {
  // No daemon answers here: a command that ran would say it cannot reach one, or that there is no install.
  const config = join(dir, "config.toml");
  writeFileSync(config, "[control]\nport = 1\n");
  const asked = [...ACTS.map((args) => [...args, "--help"]), ["providers", "set", "x", "-h"], ["webhooks", "add", "x", "--json", "--help"]];
  const said = await Promise.all(asked.map(async (args) => ({ args, ...(await runCli(args, { config, cwd: dir })) })));
  for (const { args, code, out, err } of said) {
    const name = args[0]!.replace(/(?<=^(?:secret|provider|webhook))s$/, "");
    expect({ args, code, helped: out.includes(`nouride ${name}`), err }).toEqual({ args, code: 0, helped: true, err: "" });
  }
}, 60_000);
