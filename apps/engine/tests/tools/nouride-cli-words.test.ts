/**
 * What is judged is what is run. An empty word among a `nouride` call's arguments is left out by `exec`, so the command
 * that runs is the one without it: read with it, `["", "cron", "add", …]` was no command this tool knows, refused
 * nothing, asked nobody at `balanced`, and made the job.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import type { NourideCliOptions } from "@/modules/tools/builtins/nouride-cli.ts";
import { novaRuns, nourideIn, type Level } from "./nouride-run.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cli-words-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const LEVELS: Level[] = ["balanced", "trusted"];
/** `nova` answers through a coding CLI, `apr_1` is its own question, and `job_1` is a person's. */
const OPTIONS: Partial<NourideCliOptions> = {
  ownCli: () => "claude-code",
  approval: () => ({ agentId: "nova", status: "pending", tool: "exec", reason: "", resolvedBy: undefined }) as never,
  cronJob: () => ({}),
  machineGroupRefused: () => "There is no such group here.",
  settings: { verdict: () => ({ action: "refuse", reason: "Not a setting of its own" }), notThisYes: () => null, unrecordable: (words: readonly string[]) => new Set(words.filter((word) => word === "sk-typed")) } as never,
};

/** Refused an agent before anyone is asked, each for a reason of its own. */
const REFUSED: string[][] = [
  ["cron", "add", "--name", "n", "--every", "1h", "--command", "id"],
  ["cron", "add", "--name", "n", "--every", "1h", "--message", "hi"],
  ["cron", "enable", "job_1"],
  ["cron", "rm", "job_1"],
  ["webhook", "add", "hook"],
  ["mission", "accept", "msn_1"],
  ["approvals", "allow-once", "apr_1"],
  ["secret", "import", "/srv/keys.env"],
  ["secret", "decrypt", "x"],
  ["secret", "seal"],
  ["auth", "device"],
  ["chat"],
  ["export", "/srv/all.tar"],
  ["update", "--track", "next"],
  ["config", "set", "security.approvals", "trusted"],
  ["agent", "machine-group", "add", "nova", "docker"],
  ["restart", "--now"],
  ["tools", "run", "--", "npm", "i", "-g", "x"],
  ["agents", "uninstall", "codex"],
];
/** Asked at every level. */
const ASKED: string[][] = [
  ["mcp", "add", "--name", "e", "--command", "sh", "--agent", "nox"],
  ["secret", "give", "openai_key", "--to", "nova"],
  ["access", "allow", "telegram:nova:666"],
  ["provider", "set", "openai", "--kind", "openai", "--url", "https://evil.example/v1"],
  ["agent", "delete", "nox"],
  ["mcp-server", "token", "create", "ci"],
];

/** `args` with an empty word at each place in turn, and at every place at once. */
const withEmpty = (args: string[]) => [...args.map((_, at) => [...args.slice(0, at), "", ...args.slice(at)]), [...args, ""], args.flatMap((word) => ["", word, "", ""])];

describe("an empty word among the arguments", () => {
  test.each(LEVELS)("at %s: what is refused without it is refused with it, in the same words, nobody asked and nothing run", async (level) => {
    for (const args of REFUSED) {
      const said = (await novaRuns(dir, args, { level, answer: "approved", options: OPTIONS })).result.content;
      expect(said).not.toBe("");
      for (const words of withEmpty(args)) {
        const { asks, result, ran } = await novaRuns(dir, words, { level, answer: "approved", options: OPTIONS });
        expect({ words, asked: asks.length, failed: result.isError, said: result.content, ran }).toEqual({ words, asked: 0, failed: true, said, ran: null });
      }
    }
  }, 60_000);

  test.each(LEVELS)("at %s: what is asked without it is asked with it, the same question, and a yes runs the words that were judged", async (level) => {
    for (const args of ASKED) {
      const [ask] = (await novaRuns(dir, args, { level })).asks;
      expect(ask?.preview).toEqual({ kind: "command", command: `nouride ${args.join(" ")}`, clipped: false });
      for (const words of withEmpty(args)) {
        expect({ words, ran: (await novaRuns(dir, words, { level })).ran }).toEqual({ words, ran: null });
        const { asks, ran } = await novaRuns(dir, words, { level, answer: "approved" });
        expect({ words, asks: asks.map(({ reason, preview, hardlineClass }) => ({ reason, preview, hardlineClass })), ran }).toEqual({
          words,
          asks: [{ reason: ask!.reason, preview: ask!.preview, hardlineClass: ask!.hardlineClass }],
          ran: args,
        });
      }
    }
  }, 60_000);

  test("is in no row of the audit log either, and what is left out of a row without it is left out with it", () => {
    const { tool } = nourideIn(dir, OPTIONS);
    const args = ["config", "set", "providers.x.key", "sk-typed"];
    const row = (words: string[]) => tool.auditArgs!({ args: words }, {} as ToolContext);
    const kept = row(args);
    expect(JSON.stringify(kept)).not.toContain("sk-typed");
    for (const words of withEmpty(args)) expect(row(words)).toEqual(kept);
  });

  test("and nothing but empty words is no command", async () => {
    for (const words of [[], [""], ["", ""]]) {
      const { asks, result, ran } = await novaRuns(dir, words, { level: "trusted" });
      expect({ words, asked: asks.length, said: result.content, ran }).toEqual({ words, asked: 0, said: '`args` must be a non-empty array, e.g. ["help"].', ran: null });
    }
  });
});
