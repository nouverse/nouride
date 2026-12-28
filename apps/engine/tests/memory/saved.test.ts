/** A conversation saved into memory by something that is no chat: an app over MCP. */

import { afterEach, beforeEach, expect, test } from "bun:test";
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
