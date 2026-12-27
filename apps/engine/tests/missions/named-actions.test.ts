/**
 * An action a text names for an agent is one the tool it names has.
 *
 * Starting, stopping and answering its own missions moved from an agent's `work` to its `mission`, and the texts that
 * send it there did not all follow: the answer to a draft, the reminder of another mission in the same repository, the
 * line a chat keeps while its mission waits, and what a refused read of the config says. An agent that did as told
 * was refused by `work`, which has none of them.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Tool, ToolContext } from "@nouride/shared";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createWorkTool } from "@/modules/tools/builtins/work.ts";
import { missionsHarness } from "./harness.ts";

const ROOT = join(import.meta.dir, "../../../..");
const ctx = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId: "8142" } as ToolContext;
const actionsOf = (tool: Tool) => (tool.definition.parameters as { properties: { action: { enum: string[] } } }).properties.action.enum;

async function tools() {
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, sourceRepository: () => "/repo" });
  const { chat, inside } = createMissionTools(h.missions);
  const work = createWorkTool({ now: () => 0, jobs: {}, approvals: {}, status: () => undefined } as unknown as Parameters<typeof createWorkTool>[0]);
  return { h, chat, has: { mission: new Set([...actionsOf(chat), ...actionsOf(inside)]), work: new Set(actionsOf(work)) } };
}

/** The actions that are also what a sentence calls a thing. */
const NOUNS = new Set(["job", "jobs", "approval", "approvals", "status"]);

/** Every `"x"` a text calls an action, whichever tool it is said by. */
const named = (text: string) => [...text.matchAll(/action "([a-z_]+)"/g)].map((match) => match[1]!);

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx|md)$/.test(entry.name) && !entry.parentPath.includes("node_modules"))
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("the actions a text names", () => {
  test("a draft's answer, with another mission in its repository: each is one of the tool's that says it", async () => {
    const { h, chat, has } = await tools();
    await h.start("part one", { workdir: "/repo", byAgent: "nova" });
    const answer = await chat.execute({ action: "start", title: "Part two", goal: "part two", workdir: "/repo" }, ctx);
    expect(answer.content).toContain('their "go" passed on with action "run"');
    expect(answer.content).toContain('stop this one (action "stop")');
    expect(named(answer.content)).toEqual(["run", "edit", "stop"]);
    for (const action of named(answer.content)) expect(has.mission.has(action)).toBe(true);
    expect(answer.content).not.toContain("`work`");
  });

  test("the line a chat keeps while its mission waits names the tool that answers it", async () => {
    const { h } = await tools();
    const mission = await h.start("the sheet", { byAgent: "nova" });
    h.turn(mission, {}, () => void h.missions.ask(mission.id, { question: "Which tab?" }));
    await h.settle();
    const line = h.notes.tasks({ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142" }).map((task) => task.body).join("\n");
    expect(line).toContain('`mission` action "answer"');
    expect(line).not.toContain("`work`");
  });

  test("and no text anywhere sends an agent to `work` for a mission's action, or to `mission` for one of `work`'s", async () => {
    const { has } = await tools();
    const every = new Set([...has.mission, ...has.work]);
    const wrong: string[] = [];
    let read = 0;
    for (const file of ["apps/engine/src", "apps/cli/src", "packages", "content/skills"].flatMap(sources)) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/`(mission|work)\\?`,?\s*\(?((?:action\s+)?["'`\\]*)([a-z_]+)/g)) {
        const [said, tool, as, action] = match;
        // Quoted, or called an action, it is one; bare, only as a verb: "a `mission` job" is a kind of job.
        if (!every.has(action!) || (as === "" && NOUNS.has(action!))) continue;
        read += 1;
        if (!has[tool as "mission" | "work"].has(action!)) wrong.push(`${file.slice(ROOT.length + 1)}: ${said}`);
      }
    }
    // The scan reads what it is meant to: there are texts that name such an action.
    expect(read).toBeGreaterThan(10);
    expect(wrong).toEqual([]);
  });
});
