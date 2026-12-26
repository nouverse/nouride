/**
 * `/sessions/:id/live` while a side question is answered beside a running turn.
 *
 * The answer is written as a finished turn record that starts after the running one (`TurnStore.note`). Read as "the
 * newest turn", it took the running turn's place on the dashboard: the steps, the text and the Stop went, and the
 * question and its answer were drawn as an ordinary exchange where the work had been.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase, removePath, type SqliteDb } from "@nouride/runtime";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { turnStore } from "../helpers.ts";
import { eventually } from "../wait.ts";

const TOKEN = "control-token-for-tests-0000000000";
const WHERE = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" };
const SESSION = "ses_nouva:web:dashboard:web-1";
let dir = "";
let db: SqliteDb;
let app: Hono;
let turns: ReturnType<typeof turnStore>;
/** The conversations the pipeline says a side question is being answered in. */
const answering = new Set<string>();

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "live-side-"));
  db = openDatabase(join(dir, "t.db"));
  await migrate(db);
  turns = turnStore(db);
  app = new Hono();
  mountControlRoutes(app, {
    ctx: { config: structuredClone(DEFAULT_CONFIG), db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 1, providerErrors: new Map() },
    token: TOKEN,
    audit: new AuditLog(db),
    users: new UserStore({ db }),
    files: {},
    turns,
    sessions: { find: () => null },
    pipeline: { waitedIn: () => [], messagesWaiting: () => [], messagesFolded: () => ({}), asideIn: (sessionId: string) => answering.has(sessionId) },
  } as unknown as ControlDeps);
  answering.clear();
});
afterEach(() => {
  db.close();
  removePath(dir);
});

async function live(session = SESSION): Promise<{ turn: { id: string; status: string; steps: { text: string }[] } | null; newer?: string; aside?: boolean }> {
  const res = await app.request(`/api/control/sessions/${encodeURIComponent(session)}/live`, { headers: { "x-nouride-token": TOKEN } }, { clientAddress: "203.0.113.10" });
  return (await res.json()) as Awaited<ReturnType<typeof live>>;
}

describe("a side question answered while a turn runs", () => {
  test("the live read stays on the running turn and names the answer's turn apart", async () => {
    const running = turns.begin({ sessionId: SESSION, ...WHERE, prompt: "build the release" });
    turns.step(running, "reasoning", "checking the build");
    const began = Date.now();
    await eventually(() => Date.now() > began, 100, "the clock to move");
    const note = turns.note({ sessionId: SESSION, ...WHERE, prompt: "/btw how long left?", reply: "btw: about ten minutes" });

    const body = await live();
    expect(body.turn?.id).toBe(running);
    expect(body.turn?.status).toBe("running");
    expect(body.turn?.steps.map((step) => step.text)).toEqual(["checking the build"]);
    expect(body.newer).toBe(note);
  });

  test("with nothing running the newest turn is the answer, as before, and names no other", async () => {
    const earlier = turns.begin({ sessionId: SESSION, ...WHERE, prompt: "hello" });
    turns.finish(earlier, { status: "done", reply: "hi" });
    const began = Date.now();
    await eventually(() => Date.now() > began, 100, "the clock to move");
    const note = turns.note({ sessionId: SESSION, ...WHERE, prompt: "/btw a question", reply: "btw: an answer" });

    const body = await live();
    expect(body.turn?.id).toBe(note);
    expect(body.newer).toBeUndefined();
  });
});

describe("a side question still being answered", () => {
  // No turn record says the daemon is at it until the answer is written: the live read says so itself, or the page
  // that sent it reads half a minute without a turn as nothing started.
  test("is said in the live read while it is: beside a running turn, after an ended one, and before the conversation has a turn at all", async () => {
    expect((await live()).aside).toBeUndefined();
    answering.add(SESSION);
    // A conversation's first message: no turn and no session yet.
    expect(await live()).toMatchObject({ turn: null, aside: true });

    const running = turns.begin({ sessionId: SESSION, ...WHERE, prompt: "build the release" });
    expect(await live()).toMatchObject({ turn: { id: running, status: "running" }, aside: true });
    // The turn at work ends first, the answer still on its way: the case that drew the false notice.
    turns.finish(running, { status: "done", reply: "built" });
    expect(await live()).toMatchObject({ turn: { id: running, status: "done" }, aside: true });

    // Answered: the record is the sign now, and nothing is said of one in flight.
    answering.delete(SESSION);
    const began = Date.now();
    await eventually(() => Date.now() > began, 100, "the clock to move");
    const note = turns.note({ sessionId: SESSION, ...WHERE, prompt: "/btw how long left?", reply: "btw: about ten minutes" });
    const after = await live();
    expect(after.turn?.id).toBe(note);
    expect("aside" in after).toBe(false);
  });

  test("is said of its own conversation only", async () => {
    answering.add("ses_nouva:web:dashboard:web-2");
    const running = turns.begin({ sessionId: SESSION, ...WHERE, prompt: "build the release" });
    const here = await live();
    expect(here.turn?.id).toBe(running);
    expect("aside" in here).toBe(false);
    expect((await live("ses_nouva:web:dashboard:web-2")).aside).toBe(true);
  });
});
