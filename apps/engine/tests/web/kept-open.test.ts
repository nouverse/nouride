/**
 * The routes that work longer than the server keeps a silent connection (`web/control/kept-open.ts`): each asks for its
 * own to be kept. Without a body it was cut after a minute while it worked, and its caller told Nouride did not answer.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase, removePath, type SqliteDb } from "@nouride/runtime";
import { AuditLog } from "@/commons/audit.store.ts";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";

const TOKEN = "control-token-for-tests-0000000000";
let dir: string;
let db: SqliteDb;
let app: Hono;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "kept-open-"));
  db = openDatabase(join(dir, "t.db"));
  await migrate(db);
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  app = new Hono();
  mountControlRoutes(app, {
    ctx: { config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 1, providerErrors: new Map() },
    token: TOKEN,
    audit: new AuditLog(db),
    users: new UserStore({ db }),
    files: {},
  } as unknown as ControlDeps);
});
afterEach(() => {
  db.close();
  removePath(dir);
});

/** How long each ask kept the connection of a request open, 0 for as long as it takes. */
async function kept(method: string, path: string): Promise<number[]> {
  const asked: number[] = [];
  await app.request(`/api/control${path}`, { method, headers: { "x-nouride-token": TOKEN } }, { clientAddress: "203.0.113.10", keepOpen: (seconds: number) => void asked.push(seconds) });
  return asked;
}

test.each([
  ["the size of an export counted, every file of the install and its folders", "GET", "/transfer/plan"],
  ["what an agent's delete would take, each of its folders weighed", "GET", "/agents/nova/delete"],
  ["a folder taken away from an agent, the right to it taken off every file", "DELETE", "/agents/nova/folders?path=/srv/shop"],
  ["an ended mission deleted, with its copy of the project", "DELETE", "/missions/msn_1"],
  ["a collection deleted, behind the file another is reading in", "DELETE", "/knowledge/house"],
  ["a document deleted, behind the file another is reading in", "DELETE", "/knowledge/house/documents?path=router.md"],
])("%s: its connection is kept for as long as it takes", async (_what, method, path) => {
  expect(await kept(method, path)).toEqual([0]);
});

test("a short read asks for nothing: its connection is the server's to close", async () => {
  expect(await kept("GET", "/agents")).toEqual([]);
});
