/** A conversation saved into memory by something that is no chat: an app over MCP, or a mission's own record. */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { rememberMission } from "@/boot/mission-record.ts";
import { createMemoryTool } from "@/modules/tools/builtins/memory-search.ts";
import { GADING_DM, household, scripted, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => void (h = await household()));
afterEach(() => h.close());

const saves = (person: string, session: string, said: string) =>
  h.memory.saveConversation({ person, agentId: "nouva", label: "zed", session, turns: [{ role: "user", text: said }, { role: "assistant", text: "Noted." }] });
const raw = () => h.memory.episodes({ statuses: ["raw"] }, 10);
const memory = async (args: Record<string, unknown>, who: { senderId: string } = GADING_DM) =>
  (await createMemoryTool(h.memory as never).execute(args, { agentId: "nouva", ...GADING_DM, ...who, chatId: "815" } as never)).content;

test("its person is named as they are, to the night's model and to an agent that reads it back", async () => {
  await saves("gading", "today", "Paint the shed green.");
  const [kept] = raw();
  expect(await memory({ id: kept!.id })).toMatch(/\d\d:\d\d · Gading.*\nPaint the shed green\./);
  const model = scripted([]);
  await h.memory.pass(model.ask);
  expect(model.asked[0]!.user).toMatch(/\d\d:\d\d · Gading.*\nPaint the shed green\./);
  expect(await memory({ query: "shed" })).toMatch(/\d\d:\d\d · Gading.*: Paint the shed green\./);
});

test("two people's apps of one name keep their own of a session they both call the same", async () => {
  await saves("gading", "today", "Gading's plan for the garden.");
  expect(await saves("sam", "today", "Sam's plan for the kitchen.")).toMatchObject({ replaced: 0 });
  expect(await saves("gading", "today", "Gading's second plan for the garden.")).toMatchObject({ replaced: 1 });
  const kept = raw().map((episode) => [episode.participants, episode.preview]);
  expect(kept).toHaveLength(2);
  expect(kept).toContainEqual([["gading"], "Gading's second plan for the garden."]);
  expect(kept).toContainEqual([["sam"], "Sam's plan for the kitchen."]);
});

test("a mission of somebody People does not know is found again from their own chat", async () => {
  const mission = { id: "msn_0123456789", agentId: "nouva", gatewayId: "telegram:nouva", startedBy: "9009", goal: "Move the photos to the NAS.", status: "done", reason: null, report: "Moved 4,000 photos.", byApp: null };
  await rememberMission(h.memory, h.config.people, mission as never);
  expect(raw()).toMatchObject([{ participants: ["telegram:9009"], agents: ["nouva"] }]);
  expect(await memory({ query: "photos" }, { senderId: "9009" })).toContain("Move the photos to the NAS.");
  expect(await memory({ query: "photos" })).toContain("Nothing found");
});
