/**
 * No line of an agent's prompt names a tool the agent does not hold. Eight tools followed the daemon once and were
 * named in lines that were always said; each is a name on the agent's own list now, so a person can turn one off, and
 * a line that still told the agent to call it would send its model looking for a call its schema does not carry.
 * For each of the eight turned off in turn: the whole harness and the compact one, in a direct chat and in a room.
 * Then the lines that speak of one without its name: the room's way of tagging another agent, the note that offers a
 * mission, the `/mission` command, and what an agent on a coding CLI is told in its own file and its prompt's header.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILTIN_TOOLS } from "@nouride/persona";
import type { CliConnection } from "@/modules/external-agents/connection.ts";
import { writeInstruction } from "@/modules/external-agents/instruction.ts";
import { promptOf } from "@/modules/external-agents/prompt.ts";
import type { TurnRequest } from "@/modules/llm/executor/types.ts";
import { offersMission, replyNote } from "@/modules/pipeline/budget-nudges.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createPersonaTool } from "@/modules/tools/builtins/persona.ts";
import { createScheduleTool } from "@/modules/tools/builtins/schedule.ts";
import { createWorkTool } from "@/modules/tools/builtins/work.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope, FakeGateway, fakeAgent } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

const EIGHT = ["ask_agent", "attachment_read", "notes", "mission", "work", "schedule", "persona", "skill_root"];
/** Every optional dependency present, so every conditional tool is built. Their values are never called. */
const stub = new Proxy({}, { get: () => () => ({}) });
const everyTool = () =>
  createBuiltinTools({ security: DEFAULT_CONFIG.security, startJob: (() => ({})) as never, memory: stub as never, sendFile: stub as never, askChoice: stub as never, attachmentRead: stub as never, nourideCli: { binary: "/bin/nouride", installDir: "/srv/nouride" } as never, update: stub as never, people: stub as never, sessionStatus: stub as never, runSubagent: stub as never, askAgent: stub as never, harness: stub as never, reflection: stub as never, mcpCatalog: { catalog: stub as never, linkFor: () => null }, notes: stub as never });
const turnGiven = () => ({
  missionTools: { ...createMissionTools(stub as never), work: createWorkTool(stub as never) },
  scheduleTool: createScheduleTool({ chats: () => ({ chats: [], othersGateways: [] }), store: stub as never, timezone: () => "UTC", agentExists: () => true, post: async () => true }),
  personaTool: createPersonaTool({ files: stub as never }),
});

type Sent = { messages: { content: string }[]; tools: { function: { name: string; parameters: { properties: { tool?: { enum: string[] } } } } }[] };

/** One message to an agent whose list is every tool but `off`, on a window of this size: its harness, and the tools it was sent. */
async function promptWithout(off: string, window: number, chatType: "dm" | "group"): Promise<{ harness: string; held: string[] }> {
  const bot = new FakeGateway("telegram:nouva", "telegram");
  const enabled = BUILTIN_TOOLS.filter((name) => name !== off);
  const pack = `[llm]\nprovider = "test"\ncontext_window = ${window}\n\n[tools]\nenabled = ${JSON.stringify(enabled)}\n\n[channels]\n"telegram:nouva" = ["814"]\n`;
  const bench = await pipelineBench({ turns: [{ text: "ok" }], gateway: bot, agents: [{ id: "nouva", configToml: pack }, { id: "nix" }], config: { agents: { mentions_enabled: true } }, deps: turnGiven() as never });
  try {
    bench.pipeline.setTools(everyTool());
    bench.pipeline.attach();
    bot.receive(envelope({ gatewayId: bot.id, chatId: "814", senderId: "814", chatType, mentionsSelf: true, text: "hey", timestamp: Date.now() }));
    await bench.pipeline.idle();
    const request = bench.requests[0] as Sent | undefined;
    if (!request) throw new Error("the provider was sent nothing");
    const harness = request.messages[0]!.content.match(/<<<NOURIDE:HARNESS>>>\n([\s\S]*?)\n<<<NOURIDE:\/HARNESS>>>/)?.[1] ?? "";
    const held = [...request.tools.map((tool) => tool.function.name), ...(request.tools.find((tool) => tool.function.name === "use_tool")?.function.parameters.properties.tool?.enum ?? [])];
    return { harness, held };
  } finally {
    bench.dispose();
  }
}

/** The lines that name the tool as a call: its name in backticks, as every line of the harness writes one. */
const naming = (harness: string, tool: string) => harness.split("\n").filter((line) => line.includes(`\`${tool}\``));

describe("an agent with one of the eight off", () => {
  for (const off of EIGHT) {
    test(`\`${off}\`: not in what it is sent, and no line of either harness names it, in a direct chat or a room`, async () => {
      for (const window of [200_000, 32_000]) {
        for (const chatType of ["dm", "group"] as const) {
          const { harness, held } = await promptWithout(off, window, chatType);
          expect(held, `${off} ${window} ${chatType}`).not.toContain(off);
          expect(naming(harness, off), `${off} ${window} ${chatType}`).toEqual([]);
          expect(harness.length).toBeGreaterThan(3_000);
        }
      }
    });
  }

  test("with all eight on, the lines are there: the test reads a harness that would name them", async () => {
    const { harness, held } = await promptWithout("none-of-them", 200_000, "group");
    expect(EIGHT.filter((name) => name !== "skill_root" && !held.includes(name))).toEqual([]);
    expect(EIGHT.filter((name) => naming(harness, name).length > 0).sort()).toEqual(expect.arrayContaining(["ask_agent", "mission", "notes"]));
  });
});

describe("the lines that speak of one without its name", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test("a room: with `ask_agent` on, the agent is taught the token that hands work over; with it off, who is there and that it hands none", async () => {
    const on = (await promptWithout("none-of-them", 200_000, "group")).harness;
    expect(on).toContain("- You share this chat with: nix (write @nix).");
    expect(on).toContain("- A mention hands the work over");
    const off = (await promptWithout("ask_agent", 200_000, "group")).harness;
    expect(off).toContain("- You share this chat with: nix.");
    expect(off).toContain("- You hand no work to them: a tag you write wakes nobody.");
    expect(off).not.toContain("write @nix");
    expect(off).not.toContain("A mention hands the work over");
  });

  test("the note in a long reply offers a mission only where the turn may hand one over", () => {
    expect(replyNote(600_000, true)).toContain("hand it to a mission (`mission`, action start)");
    expect(replyNote(600_000, false)).not.toContain("mission");
    const lists = (enabled: string[]) => ({ config: { tools: { enabled } } });
    expect(offersMission(lists(["read", "mission"]), true, false)).toBe(true);
    // Its list leaves `mission` out, whatever else it names; a mission's own turn; a daemon that runs none.
    expect(offersMission(lists(["read", "exec"]), true, false)).toBe(false);
    expect(offersMission(lists(["mission"]), true, true)).toBe(false);
    expect(offersMission(lists(["mission"]), false, false)).toBe(false);
  });

  test("an agent on a coding CLI: its own file names `ask_agent`, schedules, the notes and `attachment_read` only where it is lent each", async () => {
    const written = async (can: Record<string, boolean>) => {
      const folder = mkdtempSync(join(tmpdir(), "nr-held-tools-"));
      dirs.push(folder);
      await writeInstruction(fakeAgent(), { row: { name: "Claude Code", instructionFile: "CLAUDE.md" }, launch: {} } as unknown as CliConnection, folder, can);
      return readFileSync(join(folder, "CLAUDE.md"), "utf8");
    };
    const all = await written({ ask: true, notes: true, schedule: true, attachments: true });
    expect(all).toContain('the agents `ask_agent` reaches from there, as "[telegram · DM · ask_agent: nouva, nox]"');
    expect(all).toContain("other agents (`ask_agent`), what the household remembers, this conversation's plan and notes, schedules, sending a message or a file, a file sent earlier in this conversation (`attachment_read`), keeping a credential sent in chat (`secret_save`)");
    const none = await written({});
    expect(none).toContain('where it came from (the platform, and DM or a group, as "[telegram · DM]")');
    expect(none).toContain("Nouride's own tools are the `nouride` MCP server's: what the household remembers, this conversation's plan, sending a message or a file, keeping a credential sent in chat (`secret_save`)");
    for (const word of ["ask_agent", "attachment_read", "schedules", "plan and notes"]) expect(none, word).not.toContain(word);
    // One off, the others said.
    const noSchedule = await written({ ask: true, notes: true, attachments: true });
    expect(noSchedule).toContain("this conversation's plan and notes, sending a message or a file, a file sent earlier in this conversation (`attachment_read`)");
  });

  test("and its prompt's header names the agents `ask_agent` reaches only where the turn holds the tool", async () => {
    const req = (holds: boolean) => ({ toolset: { definitions: [], get: (name: string) => (holds && name === "ask_agent" ? {} : undefined) }, gateway: "telegram", gatewayId: "telegram:coder", chatId: "555", chatType: "dm", otherAgents: { names: ["nouva", "nox"] } }) as unknown as TurnRequest;
    const opened = async (holds: boolean) => ((await promptOf({ role: "user", content: "hello" }, req(holds), "", { image: false, audio: false }))[0] as { text: string }).text;
    expect(await opened(true)).toStartWith("[telegram · DM · ask_agent: nouva, nox] hello");
    expect(await opened(false)).toStartWith("[telegram · DM] hello");
  });
});
