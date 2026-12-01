/**
 * A call that leaves something waiting on the Skills page says so (`ToolResult.page`), so a chat in the dashboard
 * offers the way there under the answer and the page under it reads again. The tools that write at once are held
 * where each is tested; these two only queue, and what they queue is found nowhere else in the answer.
 */

import { describe, expect, test } from "bun:test";
import type { ToolContext } from "@nouride/shared";
import type { SkillHub } from "@/modules/skills-hub/index.ts";
import { createSkillHubTools } from "@/modules/tools/builtins/skill-hub.ts";
import { createSkillImproveTool } from "@/modules/tools/builtins/skill-improve.ts";

const ctx = { agentId: "nouva", senderId: "op" } as ToolContext;

describe("a queued skill's page", () => {
  test("skill_improve: the draft it raised waits on Skills", async () => {
    const reflection = { propose: async () => ({ ok: true, draft: { id: "drf_1" } }) };
    const tool = createSkillImproveTool({ reflection: reflection as never });
    const result = await tool.execute({ name: "deploy-checklist", why: "the staging step was missing", body: "## Procedure\n1. tag it\n2. push to staging" }, ctx);
    expect(result.isError).toBe(false);
    expect(result.page).toBe("/skills");
  });

  test("skill_install: what was queued waits on Skills, and a call that queued nothing names no page", async () => {
    const hub = (drafts: unknown[], refused: unknown[]) => ({ install: async () => ({ drafts, refused, notes: [] }) }) as unknown as SkillHub;
    const install = (of: SkillHub) => createSkillHubTools(of).find((tool) => tool.definition.name === "skill_install")!;
    const queued = await install(hub([{ id: "drf_2", name: "pdf", source: "github", warnings: [] }], [])).execute({ ref: "github:anthropics/skills/skills/pdf" }, ctx);
    expect(queued.isError).toBe(false);
    expect(queued.page).toBe("/skills");
    const none = await install(hub([], [{ name: "pdf", reason: "a skill of that name is there already" }])).execute({ ref: "github:anthropics/skills/skills/pdf" }, ctx);
    expect(none.isError).toBe(true);
    expect(none.page).toBeUndefined();
  });
});
