/**
 * A credential in a call stands in its question while a person has to judge it, and is gone from the question's row once
 * it is over: from the arguments, from what the question showed of them, and from the grant `always` writes.
 *
 * The row is kept for months, and read by the Approvals page, `nouride approvals`, a mission's history and the agent's
 * own `work` tool. An answer nobody was waiting for still has to find its call there after a restart.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { buildApprovalPreview, type ApprovalPreview, type ApprovalRequest } from "@nouride/shared";
import { openAndMigrate } from "@/db/index.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { SqliteApprovalGate, type ApprovalNotice } from "@/modules/tools/approvals.store.ts";
import { GrantStore } from "@/modules/tools/grants.store.ts";
import { tempDir } from "../helpers.ts";

/** Made here, so that no file of the repository has a word that looks like a credential. */
const TOKEN = ["gh", "p_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("");
const HEADER = `Authorization: Bearer ${TOKEN}`;
const COMMAND = ["curl", "-H", HEADER, "https://api.example.com/orders"];

let dir: string;
let db: SqliteDb;
const gates: SqliteApprovalGate[] = [];

beforeEach(async () => {
  dir = tempDir("approval-credentials");
  db = await openAndMigrate(join(dir, "test.db"));
});
afterEach(() => {
  for (const created of gates.splice(0)) created.shutDown();
  db.close();
  removePath(dir);
});

/** As the executor asks: the call's own preview made of its arguments, unless its tool has one of its own. */
function ask(params: Record<string, unknown> = { command: COMMAND, cwd: "/srv" }, over: Partial<ApprovalAsk> = {}): ApprovalAsk {
  return {
    agentId: "nova",
    chatId: "chat-1",
    gateway: "telegram",
    gatewayId: "telegram:nova",
    senderId: "ana",
    turnId: "turn_1",
    tool: "exec",
    params,
    grantable: true,
    autoCoverable: false,
    reason: "sends something out",
    preview: buildApprovalPreview("exec", params, { statFile: () => null }),
    grant: { grantKey: "gk_curl", agentId: "nova", argv: COMMAND, cwd: "/srv", policy: {} },
    waitMs: 1,
    ...over,
  };
}

function gate(options: { grants?: GrantStore; now?: () => number } = {}) {
  const notices: ApprovalNotice[] = [];
  const late: ApprovalRequest[] = [];
  const settled: ApprovalRequest[] = [];
  const created = new SqliteApprovalGate({
    db,
    timeoutMs: 300_000,
    onRequest: (notice) => void notices.push(notice),
    onLateAnswer: (request) => void late.push(request),
    onSettled: (request) => void settled.push(request),
    ...options,
  });
  gates.push(created);
  return { gate: created, notices, late, settled };
}

/** A question asked, its turn gone: open, and nobody waits on it. */
async function open(g: SqliteApprovalGate, asked = ask()): Promise<string> {
  expect(await g.request(asked)).toEqual({ status: "expired", stillAnswerable: true });
  return g.pending().at(-1)!.id;
}

/** Everything the database has of a question. */
const row = (id: string) => JSON.stringify(db.prepare("SELECT * FROM approvals WHERE id = ?").get(id));
const previewAfter = (id: string) => gates.at(-1)!.previewOf(id);

describe("a credential in a call", () => {
  test("is in its question while that waits, for the person who judges the call", async () => {
    const { gate: g, notices } = gate();
    const id = await open(g);
    expect(notices[0]!.request.params).toEqual({ command: COMMAND, cwd: "/srv" });
    expect(g.get(id)!.params).toEqual({ command: COMMAND, cwd: "/srv" });
    expect(g.previewOf(id)).toMatchObject({ kind: "command", command: COMMAND.join(" ") });
  });

  const ends: [string, (g: SqliteApprovalGate, id: string) => unknown][] = [
    ["a yes", (g, id) => g.resolve(id, "allow-once", "ana")],
    ["a yes for good", (g, id) => g.resolve(id, "allow-always", "ana")],
    ["a no", (g, id) => g.resolve(id, "deny", "ana")],
    ["a reset", (g) => g.expireAll("nova")],
  ];
  test.each(ends)("is nowhere on its row after %s, and the rest of the call still is", async (_how, end) => {
    const { gate: g, settled } = gate({ grants: new GrantStore(db) });
    const id = await open(g);
    expect(row(id).split(TOKEN)).toHaveLength(4);
    end(g, id);
    expect(row(id)).not.toContain(TOKEN);
    expect(g.get(id)!.params).toEqual({ command: ["curl", "-H", expect.stringMatching(/^Authorization: Bearer \[redacted:.+\]$/), "https://api.example.com/orders"], cwd: "/srv" });
    expect(previewAfter(id)).toMatchObject({ kind: "command", cwd: "/srv", clipped: false, command: expect.stringMatching(/^curl -H Authorization: Bearer \[redacted:.+\] https:\/\/api\.example\.com\/orders$/) });
    // Nor in what the chat's prompt is rewritten to, which is made of this.
    expect(JSON.stringify(settled)).not.toContain(TOKEN);
  });

  test("is gone where nobody answered in time, and where a restart found too little time left", async () => {
    let now = 1_000_000;
    const first = gate({ now: () => now });
    const id = await open(first.gate);
    now += 299_000;
    const second = gate({ now: () => now });
    expect(second.gate.carryOver().lapsed.map((request) => request.id)).toEqual([id]);
    expect(row(id)).not.toContain(TOKEN);
  });

  test("does not cost the yes for good its command", async () => {
    const grants = new GrantStore(db);
    const { gate: g } = gate({ grants });
    g.resolve(await open(g), "allow-always", "ana");
    expect(grants.liveKeys("nova").has("gk_curl")).toBe(true);
    expect(grants.list({ agentId: "nova" })[0]!.argv).toEqual(COMMAND);
  });
});

describe("what the question showed, once it is over", () => {
  /** The preview of a question about these arguments, after its yes. */
  async function after(params: Record<string, unknown>, preview?: ApprovalPreview): Promise<ApprovalPreview> {
    const { gate: g } = gate();
    const id = await open(g, ask(params, preview ? { preview } : {}));
    g.resolve(id, "allow-once", "ana");
    expect(row(id)).not.toContain(TOKEN.slice(0, 12));
    return previewAfter(id)!;
  }

  test("a command cut in the middle of a credential has no half of it", async () => {
    const before = `echo ${"some words ".repeat(24)}`;
    const shown = await after({ command: `${before}${TOKEN} && echo ${"and more ".repeat(9)}` });
    expect(shown).toMatchObject({ kind: "command", clipped: true, command: expect.stringContaining(before) });
    expect(shown.kind === "command" && shown.command).toHaveLength(300);
  });

  test("nor has a call's JSON", async () => {
    const shown = await after({ url: "https://api.example.com", note: "some words ".repeat(20), token: TOKEN, more: "and more ".repeat(9) });
    expect(shown).toMatchObject({ kind: "params", clipped: true, json: expect.stringContaining("api.example.com") });
    expect(shown.kind === "params" && shown.json).toHaveLength(300);
  });

  test("a command longer without its credential than with it is not cut for that", async () => {
    const shown = await after({ command: `env API_TOKEN=${TOKEN.slice(4, 20)} deploy --to production` });
    expect(shown).toMatchObject({ kind: "command", clipped: false, command: expect.stringMatching(/ deploy --to production$/) });
  });

  test("a private key in a changed file goes whole, and the lines around it stay", async () => {
    const body = Array.from({ length: 3 }, (_, i) => `${"MIIEvQIBADANBgkqhkiG9w0BAQEFAASC".slice(i)}${"Zm9vYmFyYmF6cXV4".repeat(2)}`);
    const key = [`-----BEGIN ${"PRIVATE"} KEY-----`, ...body];
    const { gate: g } = gate();
    const params = { path: "deploy/id_test", old_string: "# none yet", new_string: ["# the key", ...key].join("\n") };
    const id = await open(g, ask(params));
    g.resolve(id, "allow-once", "ana");
    for (const line of body) expect(row(id)).not.toContain(line);
    expect(previewAfter(id)).toMatchObject({
      kind: "edit",
      path: "deploy/id_test",
      hunk: [{ sign: "-", text: "# none yet" }, { sign: "+", text: "# the key" }, { sign: "+", text: "[redacted:private-key]" }],
    });
  });

  test("a command that its tool wrote out itself, and files named by an address with a credential in it", async () => {
    expect(await after({ args: ["secret", "set", TOKEN] }, { kind: "command", command: `nouride secret set ${TOKEN}`, clipped: false })).toMatchObject({ command: expect.stringMatching(/^nouride secret set \[redacted:/) });
    expect(await after({ paths: [`notes/${TOKEN}.txt`, "notes/a.txt"] })).toMatchObject({ kind: "files", paths: [expect.stringContaining("[redacted:"), "notes/a.txt"] });
    expect(await after({ path: `notes/${TOKEN}.txt`, content: "one\n" })).toMatchObject({ kind: "new_file", lines: 1, path: expect.stringContaining("[redacted:") });
  });

  test("the digest a persona change is checked by, and its lines, stay as they were", async () => {
    const hunk = [{ sign: " " as const, text: "# Agents" }, { sign: "-" as const, text: "Be short." }, { sign: "+" as const, text: "Be brief." }, { sign: " " as const, text: "" }];
    const preview: ApprovalPreview = { kind: "edit", path: "AGENTS.md", added: 1, removed: 1, hunk, clipped: false, against: "0123456789abcdef".repeat(4) };
    const { gate: g } = gate();
    const id = await open(g, ask({ file: "AGENTS.md", content: "# Agents\nBe brief.\n" }, { tool: "persona", preview }));
    g.resolve(id, "allow-once", "ana");
    expect(previewAfter(id)).toEqual(preview);
  });
});

describe("an answer nobody was waiting for", () => {
  test("is told to the agent with its call as it was asked, so it can be run word for word", async () => {
    const { gate: g, late } = gate();
    const id = await open(g);
    g.resolve(id, "allow-once", "ana");
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ id, status: "approved", decision: "allow-once", resolvedBy: "ana", params: { command: COMMAND }, preview: { command: COMMAND.join(" ") } });
  });

  test("is still the answer to that call after a restart, once, and to no other", async () => {
    const first = gate();
    const id = await open(first.gate);
    first.gate.resolve(id, "allow-once", "ana");
    first.gate.shutDown();

    const second = gate();
    const [left] = second.gate.leftUnclaimed();
    expect(left).toMatchObject({ by: "ana", request: { id, status: "approved" } });
    expect(JSON.stringify(left)).not.toContain(TOKEN);
    // The same command with another credential in it reads the same on the row, and is another call.
    const other = COMMAND.map((word) => word.replace("a1B2", "z9Y8"));
    await open(second.gate, ask({ command: other, cwd: "/srv" }));
    expect(await second.gate.request(ask())).toMatchObject({ status: "approved", id });
    // Taken: nothing of the call is left on the row, its digest neither.
    expect(row(id)).not.toMatch(/unclaimed|"call|\\"call/);
    await open(second.gate);
    expect(second.gate.pending()).toHaveLength(2);
  });

  test("left by the release before, with its arguments whole and no digest, is the answer to its call too", async () => {
    const first = gate();
    const id = await open(first.gate);
    first.gate.resolve(id, "allow-once", "ana");
    first.gate.shutDown();
    db.prepare("UPDATE approvals SET params = ?, extras_json = json_remove(extras_json, '$.call') WHERE id = ?").run(JSON.stringify({ command: COMMAND, cwd: "/srv" }), id);

    const second = gate();
    expect(second.gate.leftUnclaimed()).toHaveLength(1);
    expect(await second.gate.request(ask())).toMatchObject({ status: "approved", id });
  });

  test("goes with a reset, its digest too", async () => {
    const { gate: g } = gate();
    const id = await open(g);
    g.resolve(id, "allow-once", "ana");
    expect(row(id)).toMatch(/unclaimed/);
    g.expireAll("nova");
    expect(row(id)).not.toMatch(/unclaimed|"call|\\"call/);
    await open(g);
  });
});
