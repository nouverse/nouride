/**
 * A mission's brief has no length limit. It is a file in the mission's folder; each turn's page names its path and the
 * reviewer is handed the goal, so a long one costs a file and a read, not a refusal. These put a 200,000-character brief
 * through every way one is made, changed and read: an agent's draft and edit, a person's start and edit, the file sent to
 * the chat, the page the dashboard reads, and the turn's own page.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { ToolContext } from "@nouride/shared";
import { readOwnBrief } from "@/boot/missions.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

const LENGTH = 200_000;
/** English prose of exactly `LENGTH` characters ending on a full stop (an edit trims), told apart by its tag so an edit is seen to replace it. */
const longBrief = (tag: string) => `# ${tag}\n\n${"The work is done when the report names every file it changed and why. ".repeat(Math.ceil(LENGTH / 68))}`.slice(0, LENGTH - 1) + ".";

const agent = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", senderId: "8142" } as ToolContext;

async function setup() {
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
  const tools = createMissionTools(h.missions, { audit: { record: () => {} } });
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "gading", role: "operator", user: { id: "usr_1", username: "gading" } });
    await next();
  });
  registerMissionRoutes(control as never, { ctx: STARTERS_CTX, missions: h.missions, notes: h.notes, approvals: NO_APPROVALS, audit: { record: () => {} } } as never);
  const post = async (path: string, body: unknown) => (await control.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<Record<string, any>>;
  const page = async (id: string) => (await (await control.request(`/missions/${id}`)).json()) as Record<string, any>;
  return { h, tools, post, page };
}

describe("a brief has no length limit", () => {
  test("an agent drafts one of 200,000 characters, edits it, and reads it back whole, sent whole and named by path on the turn's page", async () => {
    const { h, tools, page } = await setup();
    const first = longBrief("first");
    const answer = await tools.chat.execute({ action: "start", title: "A long brief", goal: "Do what the brief says", checks: ["test -s RFC.md"], brief: first }, agent);
    await h.settle();
    expect(answer.isError).not.toBe(true);
    const mission = h.store.open().at(-1)!;
    expect(h.briefs.get(mission.id)).toBe(first);
    expect(h.briefsSent.at(-1)!.text).toBe(first);

    const second = longBrief("second");
    const edited = await tools.chat.execute({ action: "edit", id: mission.id, brief: second }, agent);
    await h.settle();
    expect(edited.isError).not.toBe(true);
    expect(h.briefs.get(mission.id)).toBe(second);
    expect(h.briefsSent.at(-1)!.text).toBe(second);
    expect(h.missions.brief(h.store.get(mission.id)!)?.text).toBe(second);
    expect((await page(mission.id)).brief).toBe(second);

    h.missions.accept(mission.id, "Gading");
    await h.settle();
    const turn = h.turn(h.store.get(mission.id)!)!.text;
    expect(turn).toContain(`/missions/${mission.id}/BRIEF.md`);
    expect(turn).not.toContain(second.slice(100, 400));
    expect(turn.length).toBeLessThan(10_000);
  });

  test("a person starts one on the dashboard, edits it there, and the page returns it whole", async () => {
    const { h, post, page } = await setup();
    const first = longBrief("person-first");
    const made = await post("/missions", { agent: "nova", goal: "Do what the brief says", draft: true, brief: first });
    await h.settle();
    expect(made.briefFailed).toBeUndefined();
    const id = made.mission.id as string;
    expect((await page(id)).brief).toBe(first);

    const second = longBrief("person-second");
    const edited = await post(`/missions/${id}/edit`, { brief: second });
    expect(edited.changed).toEqual(["the brief"]);
    expect((await page(id)).brief).toBe(second);
  });

  test("the daemon reads its own BRIEF.md whole at any length, and still reads nothing but a plain file", () => {
    const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "brief-long-"));
    try {
      writeFileSync(join(dir, "BRIEF.md"), longBrief("file"));
      expect(readOwnBrief(join(dir, "BRIEF.md"))).toBe(longBrief("file"));
      expect(readOwnBrief(dir)).toBeNull();
      expect(readOwnBrief(join(dir, "missing.md"))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
