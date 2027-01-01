/**
 * A transcript says which of its steps' pages are not there any more (`TurnStep.pageGone`), so a chat's card of an
 * artifact deleted since asks nothing about it. Read from the agent's folder as the transcript is read: a file that
 * is there, one deleted, one of an agent that was removed, and a page that is no artifact's.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import { sessionIdFor } from "@nouride/shared";
import type { Transcript } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { tempDir, turnStore } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

async function mount() {
  const root = tempDir("gone-pages");
  cleanup.push(() => removePath(root));
  const dataDir = join(root, "data");
  mkdirSync(dataDir, { recursive: true });
  const db = await openAndMigrate(join(dataDir, "test.db"));
  cleanup.push(() => db.close());
  const sessions = new SessionStore(db);
  const turns = turnStore(db);
  const agents = new Set(["nouva", "nadine"]);
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "u0", username: "admin" } });
    await next();
  });
  registerChatRoutes(app as never, {
    local: { id: "web:dashboard" },
    sessions,
    turns,
    audit: { record: () => undefined },
    registry: { get: (id: string) => (agents.has(id) ? { config: { id } } : undefined) },
    // The agents' folders stand on another disk than the config file, as the settings let an install keep them.
    ctx: { configSource: join(root, "config.toml"), config: { daemon: { dataDir, workspaceDir: join(root, "disk", "workspace") }, people: [] } },
  } as never);
  const folder = (agent: string) => join(root, "disk", "workspace", "private", agent);
  const write = (agent: string, path: string) => {
    mkdirSync(join(folder(agent), path, ".."), { recursive: true });
    writeFileSync(join(folder(agent), path), "<h1>page</h1>");
  };
  const transcript = async () => (await (await app.request(`/sessions/${encodeURIComponent(SESSION)}/turns`)).json()) as Transcript;
  return { turns, sessions, agents, write, remove: (agent: string, path: string) => rmSync(join(folder(agent), path)), transcript };
}

const WHERE = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" };
const SESSION = sessionIdFor(WHERE);
const MENU = "artifacts/menu/index.html";
const NOTES = "artifacts/menu/notes.html";
const DECK = "artifacts/deck/index.html";
const page = (agent: string, path: string) => `/artifacts/${agent}/${path}`;

/** What each step that carries a page says of it, in the transcript's order. */
const pagesOf = (transcript: Transcript) => transcript.turns.flatMap((turn) => turn.steps.filter((step) => step.page !== undefined).map((step) => [step.page, step.pageGone ?? false]));

test("a step's page is marked gone once its file is deleted, or its agent is; one that is there is not, and no other step is touched", async () => {
  const h = await mount();
  h.write("nouva", MENU);
  h.write("nouva", NOTES);
  h.write("nadine", DECK);
  let call = 0;
  const wrote = (turn: string, at: string) => {
    call += 1;
    h.turns.step(turn, "tool", "write", { callId: `c${call}`, name: "write" });
    h.turns.step(turn, "tool_done", "write ok", { callId: `c${call}`, name: "write", error: false, page: at });
  };
  const first = h.turns.begin({ sessionId: SESSION, ...WHERE, prompt: "make the menu" });
  wrote(first, page("nouva", MENU));
  wrote(first, page("nouva", NOTES));
  h.turns.finish(first, { status: "done", reply: "Made." });
  const second = h.turns.begin({ sessionId: SESSION, ...WHERE, prompt: "and the deck, and a schedule" });
  wrote(second, page("nadine", DECK));
  // The same page again, and a page that is no artifact's: a schedule's.
  wrote(second, page("nouva", MENU));
  wrote(second, "/automations/job_1");
  h.turns.finish(second, { status: "done", reply: "Done." });
  h.sessions.save(WHERE, [{ role: "user", content: "make the menu" }], 10);

  // Everything there: no step says otherwise, and none carries the field.
  const whole = await h.transcript();
  expect(pagesOf(whole)).toEqual([[page("nouva", MENU), false], [page("nouva", NOTES), false], [page("nadine", DECK), false], [page("nouva", MENU), false], ["/automations/job_1", false]]);
  expect(whole.turns.flatMap((turn) => turn.steps).some((step) => "pageGone" in step)).toBe(false);

  // One page of the menu deleted: each step that names it says so, the page beside it does not.
  h.remove("nouva", MENU);
  expect(pagesOf(await h.transcript())).toEqual([[page("nouva", MENU), true], [page("nouva", NOTES), false], [page("nadine", DECK), false], [page("nouva", MENU), true], ["/automations/job_1", false]]);

  // The other agent removed: its page is gone with it, its file still on the disk or not.
  h.agents.delete("nadine");
  expect(pagesOf(await h.transcript())).toEqual([[page("nouva", MENU), true], [page("nouva", NOTES), false], [page("nadine", DECK), true], [page("nouva", MENU), true], ["/automations/job_1", false]]);

  // Written again, it is there again.
  h.write("nouva", MENU);
  expect(pagesOf(await h.transcript()).slice(0, 2)).toEqual([[page("nouva", MENU), false], [page("nouva", NOTES), false]]);
});
