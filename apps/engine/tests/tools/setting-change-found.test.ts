/**
 * What an agent asked for a change of a setting reads until it has the command, in the order it meets it, and that the
 * manual shows a person the question as it is asked. A model that finds no command edits the file by hand, or says it
 * cannot.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { settingCommand, usageFor } from "@nouride/cli-kit";
import { skipsApproval } from "@nouride/policy";
import { ToolError, type GateDecision, type HardlineClass, type ToolContext } from "@nouride/shared";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { editTool } from "@/modules/tools/builtins/files.ts";
import { createAgentConfigureTool } from "@/modules/tools/builtins/harness.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { rulesWith } from "@/modules/tools/builtins/nouride-rules.ts";
import { INSTALL, settingsBench, type SettingsBench } from "../config/settings-bench.ts";

const REPO = join(import.meta.dir, "../../../..");
const read = (file: string) => readFileSync(join(REPO, file), "utf8");
/** The text with its lines joined, for a sentence that a page breaks where its lines are full. */
const flowed = (text: string) => text.replace(/\n(?:> )?/g, " ");

let bench: SettingsBench;
beforeAll(async () => {
  bench = await settingsBench();
});

/** An agent's own `nouride` tool over the bench. Nothing here starts a command. */
const ownTool = () => createNourideCliTool({ exec: createExecTool({ timeoutMs: 1_000, maxOutputBytes: 1_000, blocked: [], policy: { blocked: [] } }), installDir: bench.dir, command: "nouride", settings: bench.keys });

describe("an agent asked to let nix run four missions finds the command", () => {
  test("from the tool's own words to `help`, whose lines say it asks a person", () => {
    const tool = ownTool();
    expect(tool.definition.description).toMatch(/\bconfig\b/);
    expect(tool.definition.description).toContain("`help`");
    const lines = usageFor("config")!.split("\n");
    for (const form of ["nouride config get <key>", "nouride config set <key> <value>", "nouride config reset <key>"]) expect(lines.some((line) => line.trimStart().startsWith(form))).toBe(true);
    expect(lines[lines.findIndex((line) => line.includes("nouride config set <key> <value>")) + 1]).toContain("from an agent it asks a person first");
  });

  test("the first answer of a `config` command says how a setting is changed, before what holds for a file", () => {
    const said = rulesWith(["config", "get", "missions"], { turnId: "turn_found" } as ToolContext);
    const [how, file] = [said.indexOf("`config set <key> <value>`"), said.indexOf("before writing it into a file yourself")];
    expect(how).toBeGreaterThan(0);
    expect(file).toBeGreaterThan(how);
    expect(said).toContain("The call itself asks a person, every time, with the value now and the new one");
  });

  test("the skill's steps are commands the tool takes, and the one it is about is asked as it says", () => {
    const section = /## Changing a setting\n([\s\S]*?)\n## /.exec(read("content/skills/nouride/SKILL.md"))![1]!;
    const commands = [...section.matchAll(/`(config (?:get|set|reset) [^`]+)`/g)].map((match) => match[1]!.split(" "));
    expect(commands.length).toBeGreaterThan(4);
    for (const words of commands) expect({ words, command: settingCommand(words) }).toMatchObject({ words, command: { action: words[1] } });
    expect(bench.keys.verdict("nix", { action: "get", key: "missions", agent: "nix" })).toEqual({ action: "run" });
  });

  test("one that goes to its file by hand is refused as before, and told the command that asks a person", async () => {
    const before = bench.pack("nix");
    const ctx = { agentId: "nix", agentDir: dirname(bench.packPath("nix")), workspaceDir: bench.dir, workspaceRoots: [bench.dir] } as unknown as ToolContext;
    const refused = await editTool.execute({ path: bench.packPath("nix"), old_string: before, new_string: `${before}\n` }, ctx).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ToolError);
    expect(bench.pack("nix")).toBe(before);
    const told = (refused as ToolError).userMessage;
    const command = /`nouride (config set [^`]+)`[^.]*, which asks a person\./.exec(told)?.[1]?.replace("<your id>", "nix").split(" ") ?? [];
    expect(settingCommand(command)).toMatchObject({ action: "set", agent: "nix" });
  });
});

test("the manual quotes the question as it is asked, in both languages", async () => {
  // On a machine with room for the four it is about, and no number of its own.
  const { keys } = await settingsBench({ install: INSTALL.replace(/max_running = 3.*/, "") });
  const verdict = keys.verdict("nouva", { action: "set", key: "missions.per_agent", value: "4", agent: "nix" });
  if (verdict.action !== "ask") throw new Error(`not asked: ${JSON.stringify(verdict)}`);
  for (const language of ["en", "id"]) expect({ language, quoted: flowed(read(`apps/site/src/content/docs/${language}/docs/manual/approvals.md`)).includes(verdict.reason) }).toEqual({ language, quoted: true });
});

test("what changes a setting without its key asks where the manual says it does, in both languages", () => {
  const ctx = { agentId: "nouva", workspaceRoots: [bench.dir] } as unknown as ToolContext;
  const asked = (line: string) => (ownTool().gate!({ args: line.split(" ") }, ctx) as Extract<GateDecision, { action: "ask" }>).hardlineClass;
  const classes: Record<string, HardlineClass | undefined> = {
    folder: asked("agent folder add nix /srv/photos"),
    "machine group": asked("agent machine-group add nix docker"),
    connection: asked("gateway add telegram main"),
    "pairing mode": asked("access mode pair"),
    "MCP server": asked("mcp-server on"),
    "one person let in": asked("access allow telegram:main:5"),
    connector: asked("mcp enable crm --agent nix"),
    "saved secret": asked("secret give github --to nix"),
    "provider's address": asked("provider set main --url https://x.example"),
    "provider taken away": asked("provider rm main"),
    "agent switched off": asked("agent disable nix"),
    "coding CLI": asked("agent external nix claude-code"),
    "own model": createAgentConfigureTool({} as never).fixedList!({ model: "m-2" }, ctx)?.class,
  };
  const at = (level: "balanced" | "trusted") => Object.keys(classes).filter((what) => !skipsApproval(level, classes[what]));
  expect({ balanced: at("balanced"), trusted: at("trusted") }).toEqual({
    balanced: Object.keys(classes),
    trusted: ["folder", "machine group", "pairing mode", "MCP server", "one person let in", "connector", "saved secret", "provider's address"],
  });
  const said = {
    en: ["at every level, but for a connection, a provider taken away, an agent switched on or off, and which coding CLI answers an agent, which `trusted` does not ask about", "`agent_configure`. It asks at `careful` and `balanced`, and not at `trusted`"],
    id: ["di semua tingkat, kecuali koneksi, provider yang dihapus, agent yang dinyalakan atau dimatikan, dan coding CLI mana yang menjawab sebuah agent, yang gak ditanyakan di `trusted`", "`agent_configure`. Tool itu bertanya di `careful` dan `balanced`, tapi gak di `trusted`"],
  };
  for (const [language, sentences] of Object.entries(said)) {
    const lines = read(`apps/site/src/content/docs/${language}/docs/manual/approvals.md`);
    for (const command of ["`nouride access mode pair`", "`nouride mcp-server on`", "`nouride access allow`", "`nouride mcp add`", "`nouride mcp enable`", "`nouride mcp header`", "`nouride secret give`", "`nouride secret take`", "`nouride provider add`", "`nouride provider set`", "`nouride memory set`", "`nouride setup`"]) expect({ language, command, in: lines.split("\n").filter((line) => line.startsWith("| `") && line.includes(command)).map((line) => line.split("`")[1]) }).toEqual({ language, command, in: ["admin-setting"] });
    const page = lines.replace(/\n\s*/g, " ");
    for (const sentence of sentences) expect({ language, sentence, there: page.includes(sentence) }).toEqual({ language, sentence, there: true });
  }
});
