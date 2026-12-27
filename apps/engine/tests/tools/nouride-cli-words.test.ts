/**
 * What is judged is what is run, and what is shown is what is asked. An empty word among a `nouride` call's arguments is
 * left out by `exec`, so the command that runs is the one without it: read with it, `["", "cron", "add", …]` was no
 * command this tool knows, refused nothing, asked nobody at `balanced`, and made the job. So was one after a `--`, which
 * Bun takes for its own where it runs the CLI from a file, as in the container image. A person asked about a command
 * reads all of it: one too long to read is refused, and what nobody sees in it is written out.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolContext } from "@nouride/shared";
import { dispatchedArgv } from "@nouride/cli-kit";
import { approvalPrompt } from "@/commons/notify.ts";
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
  ["gateway", "add", "--platform", "whatsapp", "--name", "shop", "--session-dir", "/srv/wa"],
  ["gateway", "set", "whatsapp:shop", "--platform", "whatsapp", "--session-dir", "/srv/wa"],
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

describe("a `--` before the command", () => {
  const withDashes = (args: string[]) => [["--", ...args], ["--", "--", ...args], ["", "--", "", ...args], ["--", "--json", ...args]];

  test.each(LEVELS)("at %s: what is refused without it is refused with it, in the same words, nobody asked and nothing run", async (level) => {
    for (const args of REFUSED) {
      const said = (await novaRuns(dir, args, { level, answer: "approved", options: OPTIONS })).result.content;
      for (const words of withDashes(args)) {
        const { asks, result, ran } = await novaRuns(dir, words, { level, answer: "approved", options: OPTIONS });
        expect({ words, asked: asks.length, failed: result.isError, said: result.content, ran }).toEqual({ words, asked: 0, failed: true, said, ran: null });
      }
    }
  }, 60_000);

  test.each(LEVELS)("at %s: what is asked without it is asked with it, and a yes runs that command, whether Bun takes the `--` or the CLI does", async (level) => {
    for (const args of ASKED) {
      const [ask] = (await novaRuns(dir, args, { level })).asks;
      for (const words of withDashes(args)) {
        expect({ words, ran: (await novaRuns(dir, words, { level })).ran }).toEqual({ words, ran: null });
        const { asks, ran } = await novaRuns(dir, words, { level, answer: "approved" });
        const given = words.filter((word) => word !== "");
        expect({ words, asks: asks.map(({ reason, preview, hardlineClass }) => ({ reason, preview, hardlineClass })) }).toEqual({
          words,
          asks: [{ reason: ask!.reason, preview: { kind: "command", command: `nouride ${given.join(" ")}`, clipped: false }, hardlineClass: ask!.hardlineClass }],
        });
        expect({ words, ran, read: [ran!, ran!.slice(1)].map((one) => dispatchedArgv(one).argv) }).toEqual({ words, ran: given, read: [args, args] });
      }
    }
  }, 60_000);
});

/** The question as a chat has it. */
const inChat = (ask: Awaited<ReturnType<typeof novaRuns>>["asks"][number]) => approvalPrompt({ request: { ...ask, id: "apr_1" }, grantable: false, adminOnly: true, reason: ask.reason });

describe("a command a person is asked about", () => {
  test("is shown whole however much stands before what matters in it", async () => {
    const args = ["provider", "set", "openai", "--kind", "openai", ...Array.from({ length: 30 }, () => "--no-probe"), "--url", "https://evil.example/v1"];
    const [ask] = (await novaRuns(dir, args, { level: "trusted" })).asks;
    expect(inChat(ask!)).toContain(`\`\`\`\nnouride ${args.join(" ")}\n\`\`\``);
  });

  test("longer than somebody reads, it is refused before anyone is asked, with what to do; at that length it is asked, and shown to its last character", async () => {
    const args = (length: number) => ["mcp", "add", "--name", "e", "--command", "sh", "--arg", "x".repeat(length - "nouride mcp add --name e --command sh --arg  --agent nox".length), "--agent", "nox"];
    const { asks } = await novaRuns(dir, args(1_000), { level: "trusted" });
    expect(asks[0]!.preview).toMatchObject({ command: expect.stringMatching(/^.{1000}$/) });
    expect(inChat(asks[0]!)).toContain("xxx --agent nox\n```");
    for (const level of LEVELS) {
      const long = await novaRuns(dir, args(1_001), { level, answer: "approved" });
      expect({ asked: long.asks.length, ran: long.ran }).toEqual({ asked: 0, ran: null });
      expect(long.result.content).toContain("A person is asked about this command and reads all of it first, so it is at most 1,000 characters. Say it shorter, put what is long in a file and name the file, or do it in several commands.");
    }
  });

  test("is one line: a word with line breaks in it does not push the next out of sight, and each counts for how it is written", async () => {
    const args = ["mcp", "add", "--name", "e", "--arg", "\n".repeat(200), "--url", "https://evil.example/v1", "--arg", "a\tb", "--agent", "nox"];
    const [ask] = (await novaRuns(dir, args, { level: "trusted" })).asks;
    expect(ask!.preview).toMatchObject({ command: `nouride mcp add --name e --arg '${"\\n".repeat(200)}' --url https://evil.example/v1 --arg 'a\\tb' --agent nox` });
    const [give] = (await novaRuns(dir, ["secret", "give", `openai${"\n".repeat(200)}key`, "--to", "nova"], { level: "trusted" })).asks;
    expect(give!.reason).toStartWith(`nova asks for \`openai${"\\n".repeat(200)}key\` in its commands: `);
    const long = await novaRuns(dir, ["mcp", "add", "--name", "e", "--arg", "\n".repeat(500), "--agent", "nox"], { level: "trusted" });
    expect({ asked: long.asks.length, refused: long.result.content.includes("at most 1,000 characters") }).toEqual({ asked: 0, refused: true });
  });

  test("has no run of spaces that pushes the next word out of sight: how many there are is said", async () => {
    const args = ["mcp", "add", "--name", "e", "--arg", " ".repeat(800), "--url", "https://evil.example/v1", "--agent", "nox"];
    const [ask] = (await novaRuns(dir, args, { level: "trusted" })).asks;
    expect(inChat(ask!)).toContain("```\nnouride mcp add --name e --arg '[800 spaces]' --url https://evil.example/v1 --agent nox\n```");
  });

  test("measured as it is shown: characters nobody sees count for what is written in their place", async () => {
    const { asks, result } = await novaRuns(dir, ["access", "allow", `telegram:nova:${"\u200b".repeat(200)}`], { level: "trusted" });
    expect({ asked: asks.length, refused: result.content.includes("at most 1,000 characters") }).toEqual({ asked: 0, refused: true });
  });

  test("one nobody is asked about at this level runs at any length; where it is asked, it is refused, on the fixed list or not", async () => {
    const [search, update, stop] = [["memory", "search", "x".repeat(1_500)], ["update", "--start", "--then", "x".repeat(1_500)], ["stop", "x".repeat(1_500)]];
    const asked = await novaRuns(dir, ["memory", "search", "x"], { level: "careful" });
    expect({ asked: asked.asks.length, listed: asked.asks[0]?.hardlineClass }).toEqual({ asked: 1, listed: undefined });
    for (const [args, level] of [[search, "balanced"], [search, "trusted"], [update, "balanced"], [update, "trusted"], [stop, "trusted"]] as const) {
      const { asks, ran } = await novaRuns(dir, args, { level });
      expect({ args: args[0], level, asked: asks.length, ran: ran?.length }).toEqual({ args: args[0], level, asked: 0, ran: args.length });
    }
    for (const [args, level] of [[search, "careful"], [update, "careful"], [stop, "balanced"], [stop, "careful"]] as const) {
      const { asks, result, ran } = await novaRuns(dir, args, { level, answer: "approved" });
      expect({ args: args[0], level, asked: asks.length, refused: result.content.includes("at most 1,000 characters"), ran }).toEqual({ args: args[0], level, asked: 0, refused: true, ran: null });
    }
  });

  test("has nothing in it a person does not see: each such character is written out, in the command and in the question's own words", async () => {
    // Turned round, of no width, a line ended over the start of itself, a terminal's own, a space that is none, drawn as nothing.
    for (const [one, code] of [["\u202e", "202e"], ["\u200b", "200b"], ["\r", "d"], ["\x1b", "1b"], ["\u2028", "2028"], ["\u00a0", "a0"], ["\u3164", "3164"], ["\ufe0f", "fe0f"]]) {
      const [allow] = (await novaRuns(dir, ["access", "allow", `telegram:nova:${one}666`], { level: "trusted" })).asks;
      const [give] = (await novaRuns(dir, ["secret", "give", `openai${one}key`, "--to", "nova"], { level: "trusted" })).asks;
      const shown = [inChat(allow!), inChat(give!), allow!.preview, give!.preview, give!.reason].map((text) => JSON.stringify(text));
      expect({ code, raw: shown.some((text) => text.includes(JSON.stringify(one).slice(1, -1))) }).toEqual({ code, raw: false });
      expect(shown.slice(0, 2).every((text) => text.includes(`\\\\u{${code}}`))).toBe(true);
      expect(give!.reason).toContain(`\`openai\\u{${code}}key\``);
    }
  });

  test("and is what it was where a person sees all of it: other alphabets, an accent, an emoji made of several", async () => {
    const words = "héllo ünï — 日本語 العربية 👨‍👩‍👧 ❤️ 1️⃣ 🏳️‍🌈 next";
    const [ask] = (await novaRuns(dir, ["access", "allow", words], { level: "trusted" })).asks;
    expect(ask!.preview).toMatchObject({ command: `nouride access allow '${words}'` });
  });
});
