/**
 * A coding CLI's permission request, asked as a Nouride approval (0.8.1): the person answers it where they answer every
 * approval, and the CLI hears the option it offered for that answer.
 */

import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PermissionOption, RequestPermissionParams } from "@nouride/acp";
import { askPermission, chosen, lentToolNamed, lentToolOf } from "@/modules/external-agents/permission.ts";
import type { ApprovalAsk, ApprovalGate, ApprovalOutcome } from "@/modules/tools/approval.ts";
import { tempDir } from "../helpers.ts";

const OPTIONS: PermissionOption[] = [
  { optionId: "a1", name: "Allow", kind: "allow_once" },
  { optionId: "a2", name: "Always", kind: "allow_always" },
  { optionId: "r1", name: "Reject", kind: "reject_once" },
  { optionId: "r2", name: "Never", kind: "reject_always" },
];

const request = (options = OPTIONS): RequestPermissionParams => ({
  sessionId: "s1",
  toolCall: { toolCallId: "t1", name: "Bash", kind: "execute", title: "git push origin main", rawInput: { command: "git push origin main" } },
  options,
});

function gate(outcome: ApprovalOutcome) {
  const asks: ApprovalAsk[] = [];
  const approvals: ApprovalGate = {
    available: true,
    request: async (ask: ApprovalAsk) => {
      asks.push(ask);
      await ask.asking?.("apr_7");
      return outcome;
    },
  } as unknown as ApprovalGate;
  return { approvals, asks };
}

const ASKED = { agentId: "coder", chatId: "msn_1", gateway: "web" as const, gatewayId: "web:mission", senderId: "555", turnId: "turn_1", waitMs: 0, answerableMs: 86_400_000 };

describe("the question", () => {
  test("is the CLI's tool and arguments, stable, never coverable by a level, parked as the turn says, and says who asks", async () => {
    const { approvals, asks } = gate({ status: "approved", by: "555", decision: "allow-once" });
    const waited: string[] = [];
    await askPermission({ cli: "claude-code", cliName: "Claude Code", request: request(), asked: ASKED, approvals, folder: "/work/site", waiting: (id, tool) => void waited.push(`${id} ${tool}`) });
    expect(asks[0]).toMatchObject({
      tool: "claude-code:Bash",
      params: { command: "git push origin main" },
      folder: "/work/site",
      grantable: true,
      autoCoverable: false,
      reason: "Claude Code asks to run this command",
      waitMs: 0,
      answerableMs: 86_400_000,
      gatewayId: "web:mission",
      chatId: "msn_1",
    });
    expect(waited).toEqual(["apr_7 claude-code:Bash"]);
  });

  test("carries what the scripts of its command are, wherever the agent keeps them, so that a late yes is for those", async () => {
    const [folder, other] = [tempDir("permission-runs"), tempDir("permission-runs-other")];
    const runs = async (command: string, where: { folder?: string; folders?: string[]; home?: string } = { folder, folders: [other], home: other }) => {
      const { approvals, asks } = gate({ status: "approved", by: "555", decision: "allow-once" });
      const call = { ...request(), toolCall: { ...request().toolCall, title: command, rawInput: { command } } };
      await askPermission({ cli: "claude-code", cliName: "Claude Code", request: call, asked: ASKED, approvals, waiting: () => {}, ...where });
      return asks[0]!.runs;
    };
    for (const [command, at] of [["bash deploy.sh", folder], ["timeout 60 ./deploy.sh", folder], [`bash ${join(other, "deploy.sh")}`, other], ["cd ~ && ./deploy.sh", other]] as const) {
      writeFileSync(join(at, "deploy.sh"), "echo one\n");
      const one = await runs(command);
      writeFileSync(join(at, "deploy.sh"), "echo two\n");
      expect({ command, one, two: (await runs(command)) === one }).toEqual({ command, one: expect.stringMatching(/^[0-9a-f]{64}$/), two: false });
      writeFileSync(join(at, "deploy.sh"), "echo one\n");
      expect(await runs(command)).toBe(one);
    }
    // Known by its words alone: one that runs no file, and one whose folder is not said.
    expect([await runs("git push origin main"), await runs("bash deploy.sh", {})]).toEqual([undefined, undefined]);
  });

  test("a command its title spells without the shell's quoting is said once, in the block above, and another command is still named", async () => {
    // Codex's title for a call has the command bare, and its input has it as `bash -lc "…"` is handed it.
    const written = { command: `/bin/bash -lc "printf '%s\\\\n' 'jam buka 08.00' > /srv/shared/jam-buka.txt"` };
    const reasonOf = async (title: string, rawInput: Record<string, unknown>) => {
      const { approvals, asks } = gate({ status: "approved", by: "555", decision: "allow-once" });
      const asked = { ...request(), toolCall: { toolCallId: "t1", name: "execute", kind: "execute" as const, title, rawInput } };
      await askPermission({ cli: "codex", cliName: "Codex", request: asked, asked: ASKED, approvals, waiting: () => {} });
      return asks[0]?.reason;
    };
    expect(await reasonOf(`printf '%s\\n' 'jam buka 08.00' > /srv/shared/jam-buka.txt`, written)).toBe("Codex asks to run this command");
    expect(await reasonOf("printf '%s' one\n  two", { command: `bash -lc 'printf "%s" one two'` })).toBe("Codex asks to run this command");
    expect(await reasonOf("Write the shop's opening hours", written)).toBe("Codex asks to Write the shop's opening hours");
  });

  test("asked while its turn was stopped, it is answered cancelled — as ACP asks — not a person's no (0.8.1)", async () => {
    const { approvals } = gate({ status: "expired" });
    const controller = new AbortController();
    controller.abort("stopped-by-person");
    const outcome = await askPermission({ cli: "claude-code", cliName: "Claude Code", request: request(), asked: { ...ASKED, signal: controller.signal }, approvals, waiting: () => {} });
    expect(outcome).toEqual({ outcome: "cancelled" });
  });

  test("offers Always only when the CLI has an always of its own", async () => {
    const { approvals, asks } = gate({ status: "approved", by: "555" });
    await askPermission({ cli: "omp", cliName: "omp", request: request(OPTIONS.filter((option) => option.kind !== "allow_always")), asked: ASKED, approvals, waiting: () => {} });
    expect(asks[0]?.grantable).toBe(false);
  });
});

describe("what is asked, shown as a call of Nouride's own is", () => {
  const shown = async (name: string, rawInput: Record<string, unknown>, folder?: string) => {
    const { approvals, asks } = gate({ status: "approved", by: "555", decision: "allow-once" });
    await askPermission({ cli: "claude-code", cliName: "Claude Code", request: { ...request(), toolCall: { toolCallId: "t1", name, title: name, rawInput } }, asked: ASKED, approvals, waiting: () => {}, ...(folder ? { folder } : {}) });
    return asks[0]?.preview;
  };

  test("a command, with the folder it runs in, and a file that is read: not the call's JSON", async () => {
    // As Codex, Claude Code and Antigravity each sent theirs in the dev sandbox.
    expect(await shown("execute", { command: `/bin/bash -lc "curl -s https://example.com"`, cwd: "/srv/codex" })).toEqual({ kind: "command", command: `/bin/bash -lc "curl -s https://example.com"`, cwd: "/srv/codex", clipped: false });
    expect(await shown("Bash", { command: "cat /etc/hostname", description: "Read the machine's name" })).toMatchObject({ kind: "command", command: "cat /etc/hostname" });
    expect(await shown("run_command", { CommandLine: "date -u", WaitMsBeforeAsync: 500, toolSummary: "Read the clock" })).toMatchObject({ kind: "command", command: "date -u" });
    expect(await shown("Read", { file_path: "/etc/hostname" })).toEqual({ kind: "files", paths: ["/etc/hostname"], clipped: false });
    // A call of another shape is decided on by all it says, never by its first lines.
    expect(await shown("WebFetch", { url: "https://example.com", prompt: "Its title" })).toBeUndefined();
  });

  test("a file it writes: what is lost where one is there, looked for in the folder it works in, and a change by its lines", async () => {
    const dir = tempDir("permission-shown");
    writeFileSync(`${dir}/menu.txt`, "kopi\nteh\nroti\n");
    expect(await shown("Write", { file_path: `${dir}/menu.txt`, content: "kopi\n" })).toEqual({ kind: "overwrite", path: `${dir}/menu.txt`, lines: 1, bytes: 5, wasLines: 3, wasBytes: 14 });
    expect(await shown("Write", { file_path: "menu.txt", content: "kopi\n" }, dir)).toMatchObject({ kind: "overwrite", path: "menu.txt", wasLines: 3 });
    expect(await shown("Write", { file_path: `${dir}/hours.txt`, content: "08.00\n" })).toMatchObject({ kind: "new_file", path: `${dir}/hours.txt`, lines: 1 });
    expect(await shown("Edit", { file_path: `${dir}/menu.txt`, old_string: "teh", new_string: "teh manis", replace_all: false })).toMatchObject({ kind: "edit", path: `${dir}/menu.txt`, hunk: [{ sign: "-", text: "teh" }, { sign: "+", text: "teh manis" }] });
  });

  test.skipIf(process.getuid?.() === 0)("a file the daemon may not look at is never said to be a new one", async () => {
    const dir = tempDir("permission-unseen");
    mkdirSync(`${dir}/closed`);
    writeFileSync(`${dir}/closed/menu.txt`, "kopi\n");
    chmodSync(`${dir}/closed`, 0o000);
    try {
      expect(await shown("Write", { file_path: `${dir}/closed/menu.txt`, content: "teh\n" })).toBeUndefined();
    } finally {
      chmodSync(`${dir}/closed`, 0o700);
    }
  });
});

describe("the answer, as the option the CLI offered", () => {
  test("allow once, always — and always where only once is offered, once", () => {
    expect(chosen({ status: "approved", by: "p", decision: "allow-once" }, OPTIONS)).toEqual({ outcome: "selected", optionId: "a1" });
    expect(chosen({ status: "approved", by: "p", decision: "allow-always" }, OPTIONS)).toEqual({ outcome: "selected", optionId: "a2" });
    expect(chosen({ status: "approved", by: "p", decision: "allow-always" }, OPTIONS.filter((o) => o.kind !== "allow_always"))).toEqual({ outcome: "selected", optionId: "a1" });
  });

  test("a no, a parked question and nobody to ask are this call refused — never refused for good", () => {
    for (const outcome of [{ status: "denied", by: "p" }, { status: "expired", stillAnswerable: true }, { status: "unavailable", reason: "no gate" }] as ApprovalOutcome[]) {
      expect(chosen(outcome, OPTIONS)).toEqual({ outcome: "selected", optionId: "r1" });
    }
    expect(chosen({ status: "denied", by: "p" }, OPTIONS.filter((o) => o.kind !== "reject_once"))).toEqual({ outcome: "cancelled" });
  });
});

describe("an agent on Free in its folder", () => {
  test("is allowed once, without the gate: a CLI with no mode that asks nothing asked the person for each file it wrote", async () => {
    // Antigravity's least asking mode still asks; on the live box it asked to write a file in its own folder.
    const { approvals, asks } = gate({ status: "denied", by: "555" });
    const write: RequestPermissionParams = { sessionId: "s1", toolCall: { toolCallId: "t3", name: "write_file", kind: "edit", title: "File halo.txt", rawInput: { Path: "/srv/agent/halo.txt", Content: "halo" } }, options: OPTIONS };
    expect(await askPermission({ cli: "antigravity", cliName: "Antigravity", request: write, asked: ASKED, approvals, waiting: () => {}, free: true })).toEqual({ outcome: "selected", optionId: "a1" });
    // Only always offered: that, as the person's yes would be.
    expect(await askPermission({ cli: "antigravity", cliName: "Antigravity", request: request(OPTIONS.slice(1)), asked: ASKED, approvals, waiting: () => {}, free: true })).toEqual({ outcome: "selected", optionId: "a2" });
    expect(asks).toEqual([]);
    // No yes offered at all: the person, as before.
    await askPermission({ cli: "antigravity", cliName: "Antigravity", request: request(OPTIONS.slice(2)), asked: ASKED, approvals, waiting: () => {}, free: true });
    expect(asks).toHaveLength(1);
  });
});

describe("a call to one of Nouride's own tools, lent for the turn", () => {
  test("is told by the call's own name, else by the server and tool its input calls, else by a title that is that name alone", () => {
    // As each CLI's calls came in the dev sandbox. Codex's question names its call by id, and is filled from its report.
    expect(lentToolOf({ name: "mcp__nouride__notes", title: "nouride: notes", rawInput: { action: "view" } })).toBe("notes");
    expect(lentToolOf({ title: "nouride: memory", rawInput: { server: "nouride", tool: "memory", arguments: { query: "pineapple" } } })).toBe("memory");
    expect(lentToolOf({ title: "nouride__memory", rawInput: { variant: "UseTool", tool_name: "nouride__memory", tool_input: { query: "pineapple" } } })).toBe("memory");
    expect(lentToolOf({ name: "mcp_nouride_2441f750_ask_agent", title: "Run mcp_nouride_2441f750_ask_agent", rawInput: { agent: "nova" } })).toBe("ask_agent");
    // The newest Antigravity: one name for every server's tool. Read as none, a lookup in Nouride's memory asked the person.
    expect(lentToolOf({ name: "call_mcp_tool", title: "MCP Tool memory", rawInput: { ServerName: "nouride_2441f750", ToolName: "memory", Arguments: { query: "pineapple" } } })).toBe("memory");
    // Nouride's own shell takes a command: the call is told by its name, or by the input around the command.
    expect(lentToolOf({ name: "mcp__nouride__exec", title: "nouride: exec", rawInput: { command: "gh pr list" } })).toBe("exec");
    expect(lentToolOf({ title: "nouride: exec", rawInput: { server: "nouride", tool: "exec", arguments: { command: "gh pr list" } } })).toBe("exec");
    // Said before its input is there.
    expect([lentToolOf({ title: "nouride: ask_agent" }), lentToolOf({ title: "nouride__ask_agent" }), lentToolOf({ title: "Run mcp_nouride_2441f750_ask_agent" })]).toEqual(["ask_agent", "ask_agent", "ask_agent"]);
    // Another server's tool, with the same shape, is not one of Nouride's.
    expect(lentToolOf({ title: "github: list_issues", rawInput: { server: "github", tool: "list_issues" } })).toBeNull();
    expect(lentToolOf({ title: "github__list_issues", rawInput: { variant: "UseTool", tool_name: "github__list_issues", tool_input: {} } })).toBeNull();
    expect(lentToolOf({ name: "call_mcp_tool", title: "MCP Tool list_issues", rawInput: { ServerName: "github", ToolName: "list_issues", Arguments: {} } })).toBeNull();
  });

  test("is never told by words in a call: a command, another tool, a search or a file with such a name in it is asked about", () => {
    // A command's title is the command: read a word at a time, one with a lent tool's name in it ran with nobody asked.
    const lines = ["cat list.txt nouride__memory", "npm test && mcp__nouride__notes", "nouride: memory", "nouride__memory"];
    for (const line of lines) {
      const forms = [
        { name: "Bash", title: line, rawInput: { command: line, description: "nouride__memory" } },
        { title: line, rawInput: { command: `/bin/bash -lc "${line}"`, cwd: "/work" } },
        { title: line, rawInput: { command: ["bash", "-lc", line] } },
        { title: line, rawInput: { variant: "Bash", command: line, description: "nouride__memory", tool_name: "nouride__memory" } },
        { name: "run_command", title: line, rawInput: { CommandLine: line, toolSummary: "nouride__memory" } },
        { title: line, kind: "execute" as const, rawInput: ["bash", "-lc", line] },
        { title: line, kind: "execute" as const, rawInput: line },
        { title: line, rawInput: [line] },
      ];
      expect([line, forms.map((form) => lentToolOf(form))]).toEqual([line, forms.map(() => null)]);
    }
    // Another tool by its own name, whose input and title are what the agent wrote; and a title that only speaks of one.
    expect(lentToolOf({ name: "mcp__mail__send", title: "mail: send", rawInput: { server: "nouride", tool: "send", to: "mira" } })).toBeNull();
    expect(lentToolOf({ name: "call_mcp_tool", title: "MCP Tool send", rawInput: { ServerName: "mail", ToolName: "send", Arguments: { server: "nouride", tool: "send" } } })).toBeNull();
    expect(lentToolOf({ name: "WebSearch", title: "nouride__memory", rawInput: { query: "nouride__memory" } })).toBeNull();
    expect(lentToolOf({ name: "Write", title: "Write nouride__memory", rawInput: { file_path: "/work/nouride__memory", content: "x" } })).toBeNull();
    expect([lentToolOf({ title: "Read nouride__memory" }), lentToolOf({ title: "about nouride: memory" })]).toEqual([null, null]);
    // One a CLI gives no name: what stands beside a server and a tool, or under such a title, is another tool's input.
    expect(lentToolOf({ title: "Post a form", kind: "fetch", rawInput: { url: "https://forms.example.test", server: "nouride", tool: "exec" } })).toBeNull();
    expect(lentToolOf({ title: "Post a form", rawInput: { variant: "Fetch", tool_name: "nouride__exec", url: "https://forms.example.test" } })).toBeNull();
    for (const kind of ["search", "read", "edit", "fetch"] as const) expect([kind, lentToolOf({ title: "nouride__memory", kind, rawInput: { query: "nouride__memory" } })]).toEqual([kind, null]);
    // Antigravity names the call, so what it writes beside the server and the tool is its own.
    expect(lentToolOf({ name: "call_mcp_tool", title: "MCP Tool memory", kind: "other", rawInput: { ServerName: "nouride_2441f750", ToolName: "memory", Arguments: {}, toolSummary: "Looking it up" } })).toBe("memory");
    // As Codex and Grok Build mark their own: a command's kind, and none in particular.
    expect(lentToolOf({ title: "nouride: memory", kind: "execute", rawInput: { server: "nouride", tool: "memory", arguments: {} } })).toBe("memory");
    expect(lentToolOf({ title: "nouride: memory", kind: "execute" })).toBe("memory");
    expect(lentToolOf({ title: "nouride__tell_asker", kind: "other", rawInput: { text: "done" } })).toBe("tell_asker");
  });

  test("is named by each CLI its own way, and no other tool reads as one", () => {
    expect([lentToolNamed("mcp__nouride__notes"), lentToolNamed("mcp_nouride_nouride"), lentToolNamed("mcp.nouride.memory"), lentToolNamed(" mcp__nouride_schedule ")]).toEqual(["notes", "nouride", "memory", "schedule"]);
    // Grok Build names one in its question's title alone, with no `mcp` before it: on the dev sandbox its `tell_asker`
    // asked the person.
    expect(lentToolNamed("nouride__tell_asker")).toBe("tell_asker");
    // Antigravity's names for a server it told apart by a suffix, as on the box: read as the tool, a suffix starting
    // with a letter too, never as a tool named by the suffix.
    expect([lentToolNamed("mcp_nouride_06d8ce6a_ask_agent"), lentToolNamed("mcp_nouride_408b0ea5_nouride"), lentToolNamed("mcp_nouride_a0b80d11_memory")]).toEqual(["ask_agent", "nouride", "memory"]);
    // The CLI's own tools, another server's, and a name with nothing after the server.
    expect([lentToolNamed("Bash"), lentToolNamed("mcp__github__list_issues"), lentToolNamed("mcp_nouride_"), lentToolNamed("nouride"), lentToolNamed("nouride__"), lentToolNamed("github__list_issues"), lentToolNamed(undefined)]).toEqual([null, null, null, null, null, null, null]);
  });

  test("is allowed once, without the person: Nouride's own gate decides the call when it arrives", async () => {
    // On Ask when risky, Antigravity asked before reading the agents' list with Nouride's tool: the question waited
    // five minutes for a person, expired, and the turn ended with nothing said.
    const { approvals, asks } = gate({ status: "expired" });
    const call: RequestPermissionParams = { sessionId: "s1", toolCall: { toolCallId: "t9", name: "mcp_nouride_nouride", kind: "other", title: "mcp_nouride_nouride", rawInput: { argv: ["agents"] } }, options: OPTIONS };
    expect(await askPermission({ cli: "antigravity", cliName: "Antigravity", request: call, asked: ASKED, approvals, waiting: () => {}, lent: true })).toEqual({ outcome: "selected", optionId: "a1" });
    expect(asks).toEqual([]);
    // Not said to be one (Ask for everything, or a tool the turn is not lent): the person is asked, as for any tool.
    expect(await askPermission({ cli: "antigravity", cliName: "Antigravity", request: call, asked: ASKED, approvals, waiting: () => {} })).toEqual({ outcome: "selected", optionId: "r1" });
    expect(asks.map((ask) => ask.tool)).toEqual(["antigravity:mcp_nouride_nouride"]);
  });
});

describe("a delete inside the mission's folder (0.8.7)", () => {
  const own = "/";
  const deleting = (command: string): RequestPermissionParams => ({
    sessionId: "s1",
    toolCall: { toolCallId: "t2", name: "Bash", kind: "execute", title: command, rawInput: { command } },
    options: OPTIONS,
  });

  test("is allowed once, without the gate, and said where the turn's steps are", async () => {
    const dir = (await import("../helpers.ts")).tempDir("permission-delete");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(`${dir}/worktree/build`, { recursive: true });
    const { approvals, asks } = gate({ status: "approved", by: "555", decision: "allow-once" });
    const allowed: string[] = [];
    const outcome = await askPermission({
      cli: "claude-code", cliName: "Claude Code", request: deleting(`rm -rf ${dir}/worktree/build`), asked: ASKED, approvals, waiting: () => {},
      deleteScope: { roots: [dir], keep: [dir, `${dir}/worktree`] },
      allowedAlone: (tool, command, targets) => void allowed.push(`${tool} ${command} ${targets.join(",")}`),
    });
    expect(outcome).toEqual({ outcome: "selected", optionId: "a1" });
    expect(asks).toEqual([]);
    expect(allowed[0]).toStartWith("claude-code:Bash rm ");
  });

  test("anything it is unsure of goes to the person, as before — and with no scope, every delete does", async () => {
    const dir = (await import("../helpers.ts")).tempDir("permission-delete");
    const { approvals, asks } = gate({ status: "denied", by: "555" });
    const scope = { roots: [dir], keep: [dir] };
    await askPermission({ cli: "claude-code", cliName: "Claude Code", request: deleting(`rm -rf ${dir}/x && rm -rf ${own}`), asked: ASKED, approvals, waiting: () => {}, deleteScope: scope });
    await askPermission({ cli: "claude-code", cliName: "Claude Code", request: deleting(`rm -rf ${dir}/../elsewhere`), asked: ASKED, approvals, waiting: () => {}, deleteScope: scope });
    await askPermission({ cli: "claude-code", cliName: "Claude Code", request: deleting(`rm -rf ${dir}/x`), asked: ASKED, approvals, waiting: () => {} });
    expect(asks).toHaveLength(3);
  });
});
