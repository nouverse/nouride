/**
 * What an editor's agent is told from `/status` (`apps/cli/src/acp/control.ts`), over the route itself: the folders that
 * are an agent's own, so a file in them is not sent along, and the address the install is opened at, for its links.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { AgentRegistry } from "@nouride/persona";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { cheapPasswords, writeAgentPack } from "../helpers.ts";

const TOKEN = "control-token-for-tests-0000000000";
/** Whatever `/status` asks for that this test does not look at. */
const anything: unknown = new Proxy(function () {}, { get: (_target, key) => (key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : anything), apply: () => anything });
const config = structuredClone(DEFAULT_CONFIG);
let dir = "";
let db: SqliteDb;
let app: Hono;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "status-editor-"));
  config.daemon.workspaceDir = join(dir, "workspace");
  for (const id of ["nouva", "nero"]) await writeAgentPack(join(dir, "agents"), { id });
  db = openDatabase(join(dir, "t.db"));
  await migrate(db);
  const registry = await AgentRegistry.create({ agentsDir: join(dir, "agents"), llmDefaults: config.llm.defaults, orchestrator: () => "nouva" });
  app = new Hono();
  const ctx = { config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 2, providerErrors: new Map() };
  mountControlRoutes(app, { ctx, token: TOKEN, audit: new AuditLog(db), users: new UserStore({ db, passwords: cheapPasswords }), files: {}, registry, pipeline: anything, providers: anything, approvals: anything } as unknown as ControlDeps);
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const status = async () =>
  (await (await app.request("/api/control/status", { headers: { "x-nouride-token": TOKEN } }, { clientAddress: "127.0.0.1" })).json()) as { publicUrl: unknown; agents: { id: string; ownFolders: string[] }[] };

test("an agent's own folders: the one all share, and the one that is its alone", async () => {
  const shared = join(dir, "workspace", "shared");
  expect((await status()).agents.map(({ id, ownFolders }) => [id, ownFolders])).toEqual([
    ["nouva", [shared, join(dir, "workspace", "private", "nouva")]],
    ["nero", [shared, join(dir, "workspace", "private", "nero")]],
  ]);
});

test("the address the install is opened at, ready for a path after it; none where none is set", async () => {
  for (const [set, told] of [["", null], [" https://nouride.example/ ", "https://nouride.example"], ["http://192.168.0.7:18254", "http://192.168.0.7:18254"]] as const) {
    config.dashboard.publicUrl = set;
    expect((await status()).publicUrl).toBe(told);
  }
});
