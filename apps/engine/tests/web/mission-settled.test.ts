/**
 * What a mission's agent asked a yes for on the way, on the mission's page once it no longer waits: read from the
 * approvals' own record (the real gate on a real database), newest first, with how each ended and who answered it.
 *
 * An answered one left the page the moment it was answered: only the ones that wait were sent.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import type { MissionDetail } from "@nouride/wire";
import { Hono } from "hono";
import { openAndMigrate } from "@/db/index.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { tempDir } from "../helpers.ts";
import { missionsHarness, STARTERS_CTX } from "../missions/harness.ts";
import { eventually } from "../wait.ts";

let dir: string;
let db: SqliteDb;
const gates: SqliteApprovalGate[] = [];

beforeEach(async () => {
  dir = tempDir("mission-settled");
  db = await openAndMigrate(join(dir, "test.db"));
});
afterEach(() => {
  // Before the database closes: a gate left with a request holds a timer that writes to it.
  for (const gate of gates.splice(0)) gate.shutDown();
  db.close();
  removePath(dir);
});

/** The reader's account, which People knows by a name of its own, one it does not know, and one named as the gate's own word is. */
const ACCOUNTS = [
  { id: "usr_operator", username: "operator", displayName: "" },
  { id: "usr_rina", username: "rina", displayName: "Rina" },
  { id: "usr_timeout", username: "timeout", displayName: "Tim" },
];

async function page() {
  const h = await missionsHarness();
  const gate = (timeoutMs: number) => {
    const made = new SqliteApprovalGate({ db, timeoutMs });
    gates.push(made);
    return made;
  };
  const approvals = gate(60_000);
  const mission = await h.start("restart the shop");
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "operator", role: "operator", user: { id: "usr_operator", username: "operator" } });
    await next();
  });
  registerMissionRoutes(control as never, { ctx: STARTERS_CTX, missions: h.missions, sessions: { openerOfChat: () => "telegram:8142" }, notes: h.notes, approvals, users: { byUsername: (name: string) => ACCOUNTS.find((one) => one.username === name) ?? null }, audit: { record: () => {} } } as never);
  const read = async () => (await (await control.request(`/missions/${mission.id}`)).json()) as MissionDetail;
  const ask = (more: Partial<ApprovalAsk> = {}): ApprovalAsk => ({ agentId: mission.agentId, chatId: mission.id, gateway: "web", gatewayId: MISSION_GATEWAY_ID, senderId: "nouride:system", tool: "exec", params: { command: ["systemctl", "restart", "shop"] }, reason: "first time this agent has run this command", grantable: false, autoCoverable: false, ...more });
  /** Asked, and answered by whoever's id a gate is given for them. */
  const settle = async (by: string, decision: "allow-once" | "allow-always" | "deny" = "allow-once", more: Partial<ApprovalAsk> = {}) => {
    const before = approvals.pending().length;
    const asked = approvals.request(ask(more));
    await eventually(() => approvals.pending().length > before);
    const { id } = approvals.pending().at(-1)!;
    approvals.resolve(id, decision, by);
    await asked;
    return id;
  };
  return { h, mission, gate, approvals, read, ask, settle };
}

test("who answered is a name, and the reader where it was them: on the dashboard, in the chat it was asked in, or neither", async () => {
  const { settle, read } = await page();
  // The reader's account, their own Telegram account by People, somebody else's in that chat, another account, the terminal.
  const answered: string[] = [];
  for (const by of ["operator", "8142", "99", "rina", "cli"]) answered.push(await settle(by));
  const { settled } = await read();
  const said = answered.map((id) => settled.find((one) => one.id === id)!);
  expect(said.map(({ by, mine }) => [by, mine])).toEqual([
    ["Starter", true],
    ["Starter", true],
    // Only the chat's own id is known of them, which is no name.
    [undefined, undefined],
    ["Rina", undefined],
    ["cli", undefined],
  ]);
});

test("how each ended: once, for good where that was on offer, no, and nobody at all", async () => {
  const { settle, read, gate, ask } = await page();
  await settle("operator", "deny");
  await settle("operator", "allow-always", { grantable: true });
  // Pressed where it was not on offer: it ran once, and is not said to be for good.
  await settle("operator", "allow-always", { grantable: false });
  await gate(1).request(ask());
  const { settled } = await read();
  expect(settled.map((one) => one.answer).sort()).toEqual(["always", "nobody", "no", "once"].sort() as never);
  expect(settled.find((one) => one.answer === "nobody")).not.toHaveProperty("by");
});

test("each says what it was about on one line and why it was asked, never the whole call; one that waits is not among them, nor another mission's", async () => {
  const { settle, read, approvals, ask, mission } = await page();
  const preview = { kind: "command", command: "systemctl restart shop", clipped: false } as const;
  const id = await settle("operator", "allow-once", { preview, reason: "it stops a service", hardlineClass: "service-stop" as never });
  const file = await settle("operator", "deny", { tool: "claude-code:Write", preview: { kind: "new_file", path: "notes.md", lines: 2, bytes: 40 }, reason: "" });
  await settle("operator", "allow-once", { chatId: "msn_another" });
  void approvals.request(ask({ tool: "write" }));
  await eventually(() => approvals.pending().length > 0);
  const detail = await read();
  expect(detail.parked.map((one) => one.tool)).toEqual(["write"]);
  expect(detail.settled.find((one) => one.id === file)).toEqual({ id: file, tool: "claude-code:Write", about: "notes.md · new file · 2 lines, 40B", kind: "new_file", askedAt: expect.any(Number), at: expect.any(Number), answer: "no", by: "Starter", mine: true } as never);
  expect(detail.settled.filter((one) => one.id !== file)).toEqual([
    { id, tool: "exec", about: "systemctl restart shop", kind: "command", reason: "it stops a service", hardlineClass: "service-stop", askedAt: expect.any(Number), at: expect.any(Number), answer: "once", by: "Starter", mine: true },
  ] as never);
  expect(JSON.stringify(detail.settled)).not.toContain("params");
  expect(mission.gatewayId.startsWith("telegram")).toBe(true);
});

test("the newest fifty are sent: more of them would be read again every few seconds", async () => {
  const { settle, read } = await page();
  for (let round = 0; round < 52; round += 1) await settle("operator");
  expect((await read()).settled).toHaveLength(50);
}, 20_000);
