/**
 * What an agent a coding CLI runs is told of what runs it: the CLI's own version and its connector's, read from the
 * files installed, and how that is updated. Asked "can you update Claude Code here", one read the version of another
 * copy of the CLI on its PATH, named that, and proposed the CLI's own updater, which changes nothing an agent runs on.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { partsNamed, type CliPart, type CliRow } from "@nouride/acp";
import type { runCommand } from "@nouride/runtime";
import type { CliConnection } from "@/modules/external-agents/connection.ts";
import { NOURIDE_TOOL, ORCHESTRATORS_TOOL, whatRuns, writeInstruction } from "@/modules/external-agents/instruction.ts";
import { KeptParts } from "@/modules/external-agents/parts.ts";
import { fakeAgent } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const parts = (own: string, connector: string): CliPart[] => [
  { kind: "cli", name: "Claude Code", package: "@anthropic-ai/claude-agent-sdk", version: own },
  { kind: "connector", name: "@agentclientprotocol/claude-agent-acp", package: "@agentclientprotocol/claude-agent-acp", version: connector },
  { kind: "runtime", name: "Node.js", version: "24.15.0", needs: ">=22", tooOld: false },
];
const connection = (read?: CliPart[]) => ({ row: { id: "claude-code", name: "Claude Code", instructionFile: "CLAUDE.md" }, launch: {}, ...(read ? { parts: Promise.resolve(read) } : { parts: Promise.resolve([]) }) }) as unknown as CliConnection;

async function written(read?: CliPart[], can: { admin?: boolean; nouride?: boolean; ask?: boolean } = { ask: true }): Promise<{ text: string; fingerprint: string }> {
  const folder = mkdtempSync(join(tmpdir(), "what-runs-"));
  dirs.push(folder);
  const fingerprint = await writeInstruction(fakeAgent(), connection(read), folder, can);
  return { text: readFileSync(join(folder, "CLAUDE.md"), "utf8"), fingerprint };
}

const LINE =
  "What runs you: Claude Code 2.1.323, in claude-agent-acp 0.107.0, read from the files installed. It is updated for every agent on it at once with `nouride agents update claude-code`, " +
  "which the orchestrator runs on a person's word: ask it with `ask_agent`, or tell the person to. Its own updater, and any other copy of it on your PATH, change nothing that runs you. " +
  "Whether a newer version is out is the orchestrator's `nouride agents scan` to say.";

describe("what an agent is told runs it", () => {
  test("the words: the CLI's own version in its connector, who updates it and with what, and what does not", () => {
    expect(partsNamed(parts("2.1.323", "0.107.0"))).toBe("Claude Code 2.1.323, in claude-agent-acp 0.107.0");
    expect(whatRuns("Claude Code 2.1.323, in claude-agent-acp 0.107.0", "claude-code")).toBe(LINE);
  });

  test("an agent that may ask no other agent is not sent to `ask_agent` for it: the orchestrator is the person's to ask", async () => {
    const line = whatRuns("Claude Code 2.1.323, in claude-agent-acp 0.107.0", "claude-code", false, false);
    expect(line).toContain("which the orchestrator runs on a person's word: tell the person to ask it. Its own updater,");
    expect(line).not.toContain("ask_agent");
    // In the file of an agent lent no `ask_agent`, none of Nouride's own lines names the tool.
    const { text } = await written(parts("2.1.323", "0.107.0"), {});
    expect(text.slice(0, text.indexOf("# IDENTITY"))).not.toContain("ask_agent");
    expect(text).toContain(line);
  });

  test("in Nouride's block of the CLI's instruction file, once, before the agent's own files", async () => {
    const { text } = await written(parts("2.1.323", "0.107.0"));
    expect(text.split(LINE)).toHaveLength(2);
    expect(text.indexOf(LINE)).toBeGreaterThan(text.indexOf("<!-- nouride:begin"));
    expect(text.indexOf(LINE)).toBeLessThan(text.indexOf("<!-- nouride:end -->"));
  });

  test("nothing where the files said nothing: no version is made up, and the connector's is never called the CLI's", async () => {
    expect((await written()).text).not.toContain("What runs you");
    expect((await written([{ kind: "connector", name: "x-acp", package: "x-acp", version: "1.2.3" }])).text).toContain("What runs you: x-acp 1.2.3, read from the files installed.");
    // The CLI's own version not read: said as that, with the connector's still its connector's.
    expect((await written([{ kind: "cli", name: "Claude Code" }, { kind: "connector", name: "x-acp", package: "x-acp", version: "1.2.3" }])).text).toContain("What runs you: Claude Code (version not read), in x-acp 1.2.3,");
  });

  test("the orchestrator, which holds the `nouride` tool, is told the update is its own to start and waits for its turn to end; and of the tool itself", async () => {
    const mine = whatRuns("Claude Code 2.1.323, in claude-agent-acp 0.107.0", "claude-code", true);
    expect(mine).toBe(
      "What runs you: Claude Code 2.1.323, in claude-agent-acp 0.107.0, read from the files installed. It is updated for every agent on it at once with `nouride agents update claude-code`, " +
        "which is yours to start on a person's word, with the `nouride` tool: it stops this CLI too, so it waits for your turn to end, and you are told how it went. " +
        "Its own updater, and any other copy of it on your PATH, change nothing that runs you. Whether a newer version is out is `nouride agents scan`'s to say.",
    );
    // The words that carry the rules: what the tool is for, that changes ask an admin, and that a restart waits for the turn.
    expect(ORCHESTRATORS_TOOL).toBe(
      "You are the orchestrator, and hold the `nouride` tool: Nouride's own command line, for what a person asks you to do to this install " +
        "(its agents, connections, people, access, skills, secrets, the coding CLIs every agent runs: `agents install|update <cli>`). `help` lists every command. " +
        "The other agents come to you for a program they all run: `tools run -- <the install command>`. What changes the install asks an admin first. " +
        "A restart or an update of Nouride waits for your turn to end: say with `--then` what to check when it is back.",
    );
    const orchestrator = await written(parts("2.1.323", "0.107.0"), { admin: true });
    expect([orchestrator.text.includes(mine), orchestrator.text.includes(ORCHESTRATORS_TOOL), orchestrator.text.includes("ask it with `ask_agent`")]).toEqual([true, true, false]);
    expect(orchestrator.text.indexOf(ORCHESTRATORS_TOOL)).toBeGreaterThan(orchestrator.text.indexOf(mine));
    // Any other agent is told neither, and a session is not let go for the difference: a job's turn holds other tools.
    const other = await written(parts("2.1.323", "0.107.0"));
    expect([other.text.includes(LINE), other.text.includes("You are the orchestrator")]).toEqual([true, false]);
    expect(orchestrator.fingerprint).toBe(other.fingerprint);
  });

  test("any other agent that holds the `nouride` tool is told the same of the update, and of the tool less the programs every agent runs", async () => {
    // The words that carry the rules: what the tool is for, whose the shared programs are and how to ask, that a change
    // asks a person, and that a restart waits for the turn.
    expect(NOURIDE_TOOL).toBe(
      "You hold the `nouride` tool: Nouride's own command line, for what a person asks you to do to this install " +
        "(its agents, connections, people, access, skills, secrets). `help` lists every command. " +
        "A program every agent runs is the orchestrator's to install (`tools run`, `agents install|uninstall <cli>`): ask it with `ask_agent`. What changes the install asks a person first. " +
        "A restart or an update of Nouride waits for your turn to end: say with `--then` what to check when it is back.",
    );
    const mine = whatRuns("Claude Code 2.1.323, in claude-agent-acp 0.107.0", "claude-code", true);
    const holder = await written(parts("2.1.323", "0.107.0"), { nouride: true });
    expect([holder.text.includes(mine), holder.text.includes(NOURIDE_TOOL), holder.text.includes("You are the orchestrator"), holder.text.includes("or tell the person to")]).toEqual([true, true, false, false]);
    expect(holder.text.indexOf(NOURIDE_TOOL)).toBeGreaterThan(holder.text.indexOf(mine));
    // The orchestrator is told its own lines and not these beside them.
    expect((await written(parts("2.1.323", "0.107.0"), { admin: true, nouride: true })).text.includes(NOURIDE_TOOL)).toBe(false);
    // No session is let go for it: a job's turn holds other tools than a chat's.
    expect(holder.fingerprint).toBe((await written(parts("2.1.323", "0.107.0"))).fingerprint);
  });

  test("an agent that holds the `nouride` tool is told to send a page's link from it in a chat app, with its pictures", async () => {
    const holds = await written(undefined, { nouride: true });
    expect(holds.text).toContain("no card is drawn: send its pictures, a desktop's and a phone's, with `send_file`, and its link from `nouride artifact link <its path>`.");
    // The daemon's own link under a reply is said only to an agent that can make none.
    expect(holds.text).not.toContain("not yours to make");
    expect((await written(undefined, {})).text).toContain("with `send_file`. Its link is not yours to make: the daemon adds it under your reply");
    // Switched on or off on its Tools tab, the line follows the tool and the session is kept.
    expect((await written(undefined, {})).fingerprint).toBe(holds.fingerprint);
  });

  test("an update changes the file and not what a session is compared by: no conversation loses its session to it", async () => {
    const before = await written(parts("2.1.316", "0.100.0"));
    const after = await written(parts("2.1.323", "0.107.0"));
    expect(before.text).toContain("Claude Code 2.1.316, in claude-agent-acp 0.100.0");
    expect(after.text).toContain("Claude Code 2.1.323, in claude-agent-acp 0.107.0");
    expect(after.fingerprint).toBe(before.fingerprint);
    expect((await written()).fingerprint).toBe(before.fingerprint);
  });
});

describe("the parts kept as a CLI starts", () => {
  const row = { id: "claude-code", name: "Claude Code", command: "no-such-acp-anywhere", args: [], install: "", package: "@x/acp", versionArgs: ["--version"], instructionFile: "CLAUDE.md" } as CliRow;
  const never = (async () => {
    throw new Error("nothing is run for a command that is not there");
  }) as unknown as typeof runCommand;

  test("read once per CLI: a second agent's start is handed what the first read", async () => {
    const kept = new KeptParts();
    kept.note([{ id: "claude-code", parts: parts("2.1.323", "0.107.0") }]);
    expect(await kept.started(row, {}, never)).toEqual(parts("2.1.323", "0.107.0"));
    expect(kept.ownVersion("claude-code")).toBe("2.1.323");
  });

  test("a CLI whose files are not found has none, and its start goes on", async () => {
    const kept = new KeptParts();
    expect(await kept.started(row, { PATH: "/nonexistent" }, never)).toEqual([]);
    expect(kept.ownVersion("claude-code")).toBeUndefined();
  });

  test("a read that fails is no parts, never a rejection nobody is waiting for", async () => {
    // The start does not wait for it: a rejection here would be the daemon's uncaught one.
    const failing = (async () => {
      throw new Error("the disk went away");
    }) as never;
    expect(await new KeptParts().started(row, {}, never, failing)).toEqual([]);
  });
});
