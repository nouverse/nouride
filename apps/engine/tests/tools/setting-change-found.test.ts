/**
 * What an agent asked for a change of a setting reads until it has the command, in the order it meets it, and that the
 * manual shows a person the question as it is asked. A model that finds no command edits the file by hand, or says it
 * cannot.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { settingCommand, usageFor } from "@nouride/cli-kit";
import type { ToolContext } from "@nouride/shared";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { rulesWith } from "@/modules/tools/builtins/nouride-rules.ts";
import { settingsBench, type SettingsBench } from "../config/settings-bench.ts";

const REPO = join(import.meta.dir, "../../../..");
const read = (file: string) => readFileSync(join(REPO, file), "utf8");
/** The text with its lines joined, for a sentence that a page breaks where its lines are full. */
const flowed = (text: string) => text.replace(/\n(?:> )?/g, " ");

let bench: SettingsBench;
beforeAll(async () => {
  bench = await settingsBench();
});

describe("an agent asked to let nix run four missions finds the command", () => {
  test("from the tool's own words to `help`, whose lines say it asks a person", () => {
    const tool = createNourideCliTool({ exec: createExecTool({ timeoutMs: 1_000, maxOutputBytes: 1_000, blocked: [], policy: { blocked: [] } }), installDir: bench.dir, command: "nouride", settings: bench.keys });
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
});

test("the manual quotes the question as it is asked, in both languages", () => {
  const verdict = bench.keys.verdict("nouva", { action: "set", key: "missions.per_agent", value: "4", agent: "nix" });
  if (verdict.action !== "ask") throw new Error(`not asked: ${JSON.stringify(verdict)}`);
  for (const language of ["en", "id"]) expect({ language, quoted: flowed(read(`apps/site/src/content/docs/${language}/docs/manual/approvals.md`)).includes(verdict.reason) }).toEqual({ language, quoted: true });
});
