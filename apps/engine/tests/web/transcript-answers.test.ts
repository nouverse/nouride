/**
 * The chat's routes hand each turn the answers of the agents it asked (`ChatTurn.answers`): the transcript for every
 * finished turn, the live view for the one at work. Where each answer belongs is the pipeline's test
 * (`pipeline/ask-answers.test.ts`); this one holds that both routes carry them, and that a turn that asked nobody has
 * no field at all.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import { childSessionId, sessionIdFor } from "@nouride/shared";
import type { LiveTurn, Transcript } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { tempDir, turnStore } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

async function mount() {
  const dataDir = tempDir("answers");
  cleanup.push(() => removePath(dataDir));
  const db = await openAndMigrate(join(dataDir, "test.db"));
  cleanup.push(() => db.close());
  const sessions = new SessionStore(db);
  const turns = turnStore(db);
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "u0", username: "admin" } });
    await next();
  });
  registerChatRoutes(app as never, { local: { id: "web:dashboard" }, sessions, turns, audit: { record: () => undefined }, ctx: { config: { daemon: {}, people: [] } } } as never);
  const get = async <T>(path: string) => (await (await app.request(path)).json()) as T;
  return { get, turns, sessions };
}

const WHERE = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" };
const SESSION = sessionIdFor(WHERE);

test("the transcript and the live view carry what the asked agents answered, and a turn that asked nobody nothing", async () => {
  const h = await mount();
  const plain = h.turns.begin({ sessionId: SESSION, ...WHERE, prompt: "hello" });
  h.turns.finish(plain, { status: "done", reply: "hi" });
  const asking = h.turns.begin({ sessionId: SESSION, ...WHERE, prompt: "why did the build fail?" });
  // Nox's answer, kept as its own turn under the asking one (`keepAnswer`).
  const nox = h.turns.begin({ sessionId: childSessionId(SESSION, "peer"), agentId: "nox", gatewayId: WHERE.gatewayId, chatId: WHERE.chatId, prompt: "Which step failed?", cause: { via: "ask_agent", parent: asking } });
  h.turns.finish(nox, { status: "done", reply: "Lint: an unused import." });
  h.sessions.save(WHERE, [{ role: "user", content: "hello" }], 10);

  // At work: the live view has it already.
  const live = await h.get<{ turn: LiveTurn }>(`/sessions/${encodeURIComponent(SESSION)}/live`);
  expect(live.turn.id).toBe(asking);
  expect(live.turn.answers).toEqual([{ turnId: nox, agentId: "nox", task: "Which step failed?", text: "Lint: an unused import.", status: "done", endedAt: expect.any(Number) }]);

  h.turns.finish(asking, { status: "done", reply: "Nox says lint." });
  const transcript = await h.get<Transcript>(`/sessions/${encodeURIComponent(SESSION)}/turns`);
  expect(transcript.turns.map((turn) => [turn.id, turn.answers?.map((answer) => answer.text)])).toEqual([
    [plain, undefined],
    [asking, ["Lint: an unused import."]],
  ]);
  expect("answers" in transcript.turns[0]!).toBe(false);
});
