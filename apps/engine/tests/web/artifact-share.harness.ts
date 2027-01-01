/**
 * What the tests of a guest link share (`artifact-share*.test.ts`): an install with one agent's artifact, the routes
 * that make and end a link, the server a guest reaches, a clock, and what was written to the audit.
 *
 * Run with no helper, where the daemon reads an agent's files as `get --under` would (`readUnder`).
 */

import { afterEach, beforeEach } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { hashPassword, openDatabase, type SqliteDb } from "@nouride/runtime";
import type { SecretStore } from "@nouride/secrets";
import { migrate } from "@/db/index.ts";
import { GUEST_PATH } from "@/modules/web/artifact-guest-page.ts";
import { mountArtifactGuest } from "@/modules/web/artifact-guest.ts";
import { startShares } from "@/modules/web/control/artifact-share-start.ts";
import { ArtifactShareStore, type SHARE_CAPS } from "@/modules/web/control/artifact-share.store.ts";
import { registerArtifactShareRoutes } from "@/modules/web/control/routes/artifact-shares.ts";

export const KEY = "sk-live-0123456789abcdef";
export const PAGE = '<!doctype html>\n<html><head><meta charset="utf-8"><title>Shop &amp; "till"</title><link rel="stylesheet" href="lib/site.css"></head>\n<body><h1>Fresh bread</h1><script src="lib/app.js"></script></body></html>';
export const DAY = 24 * 60 * 60 * 1000;
export const PUBLIC = "https://box.example.com";

export let root: string;
export let folder: string;
export let db: SqliteDb;
export let clock: number;
export let audited: { action: string; details?: Record<string, unknown> }[];
export let timers: ReturnType<typeof setInterval>[];

/** The clock moved on. */
export const tick = (ms: number): void => {
  clock += ms;
};

/** Each test of the file that calls this begins with the shop's artifact in a new install, and leaves nothing. */
export function shop(): void {
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "shares-"));
    folder = join(root, "workspace/private/nova/artifacts/shop");
    mkdirSync(join(folder, "lib"), { recursive: true });
    mkdirSync(join(folder, "data"));
    mkdirSync(join(folder, ".git"));
    mkdirSync(join(root, "data"));
    writeFileSync(join(folder, "index.html"), PAGE);
    writeFileSync(join(folder, "second.html"), "<!doctype html><title>Second</title><p>the second page</p>");
    writeFileSync(join(folder, "lib/app.js"), "window.ran = 1");
    writeFileSync(join(folder, "lib/site.css"), "h1{color:red}");
    writeFileSync(join(folder, "data/orders.csv"), "item,total\nbread,3\n");
    writeFileSync(join(folder, "changes.jsonl"), '{"who":"Mira"}\n');
    writeFileSync(join(folder, ".git/config"), "[core]");
    writeFileSync(join(folder, ".draft.html"), "<p>hidden</p>");
    writeFileSync(join(folder, "tool.exe"), "MZ");
    writeFileSync(join(root, "data/secret.txt"), "the daemon's own");
    symlinkSync(join(root, "data/secret.txt"), join(folder, "linked.txt"));
    db = openDatabase(join(root, "data/test.db"));
    await migrate(db);
    clock = Date.UTC(2026, 11, 16, 9, 0, 0);
    audited = [];
    timers = [];
  });
  afterEach(() => {
    for (const timer of timers) clearInterval(timer);
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
}

type Role = "admin" | "operator" | "viewer";

export function setup(options: { publicUrl?: string; known?: Record<string, string>; secrets?: SecretStore; caps?: Partial<typeof SHARE_CAPS>; hash?: (password: string) => Promise<string>; heldMost?: number } = {}) {
  const agents: Record<string, { config: { enabled: boolean } }> = { nova: { config: { enabled: true } } };
  const record = (row: { action: string; details?: Record<string, unknown> }) => void audited.push(row);
  const how = { db, dataDir: join(root, "data"), now: () => clock, hash: options.hash ?? ((password: string) => hashPassword(password, { memoryCost: 1024, timeCost: 1 })), ...(options.caps ? { caps: options.caps } : {}) };
  // With a secret store, as boot starts them: its values are looked for in the live copies now, and each one it comes to hold after.
  const shares = options.secrets ? startShares(how, { agentsThere: () => new Set(Object.keys(agents)), timers, secrets: options.secrets, audit: { record } }) : new ArtifactShareStore(how);
  const waited: number[] = [];
  const person: { role: Role } = { role: "admin" };
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: person.role, role: person.role, user: { id: "u-1", username: person.role === "admin" ? "gading" : "mira", displayName: "x" } });
    await next();
  });
  const config = { people: [], daemon: { dataDir: join(root, "data"), workspaceDir: join(root, "workspace") }, dashboard: { publicUrl: options.publicUrl ?? PUBLIC } };
  const deps = {
    registry: { get: (id: string) => agents[id] },
    secrets: options.secrets ?? { knownValues: () => options.known ?? {} },
    audit: { record },
    ctx: { configSource: join(root, "config.toml"), config },
    shares,
  };
  registerArtifactShareRoutes(control as never, deps as never);
  const guest = new Hono();
  mountArtifactGuest(guest, { shares, publicUrl: () => config.dashboard.publicUrl, agentThere: (id) => agents[id] !== undefined, now: () => clock, wait: async (ms) => void waited.push(ms), ...(options.heldMost === undefined ? {} : { heldMost: options.heldMost }) });

  const at = { agent: "nova", path: "artifacts/shop/index.html" };
  const post = async (path: string, body: unknown) => {
    const res = await control.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  const listed = async (query = "agent=nova&path=artifacts/shop/index.html") => {
    const res = await control.request(`/artifacts/shares?${query}`);
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  /** A link made, by its id. */
  const made = async (more: Record<string, unknown> = {}) => (await post("/artifacts/shares", { ...at, days: 7, ...more })).body.link.id as string;
  const open = (path: string, headers: Record<string, string> = {}) => guest.request(`http://box.example.com${path}`, { headers });
  const give = (id: string, password: string, headers: Record<string, string> = {}) =>
    guest.request(`http://box.example.com${GUEST_PATH}/${id}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams({ password }).toString() });
  /** The address of the artifact's page in the visit a guest's page frames. */
  const frameOf = (html: string) => /<iframe[^>]* src="([^"]+)"/.exec(html)?.[1] ?? "";
  return { agents, shares, control, guest, person, waited, config, at, post, listed, made, open, give, frameOf };
}
