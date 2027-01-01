/**
 * A collection whose `knowledge.toml` was left unreadable, or with one wrong key, by a hand edit: nothing is written over
 * what stands in it. The file is written whole each time, so one title set after a missing bracket put the defaults in
 * the place of every title, line and reader in it, and the note that said it could not be read was gone too.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMemoryWriteTool } from "@/modules/tools/builtins/memory.ts";
import { registerKnowledgeRoutes } from "@/modules/web/control/routes/knowledge.ts";
import { registerKnowledgeWaitingRoutes } from "@/modules/web/control/routes/knowledge-waiting.ts";
import { GADING_DM, household, type Household } from "./fixture.ts";

/** What a person wrote, but for one bracket. */
const CUT = 'name = "House"\nreaders = ["gading"\n\n[titles]\n"wifi.txt" = "Guest wifi network"\n\n[notes]\n"boiler.jpg" = "The boiler, with its serial number"\n';
/** Readable, with one value that is none of its own. */
const WRONG_KEY = CUT.replace('["gading"', '"everyon"');
const WHOLE = CUT.replace('["gading"', '["gading"]');
const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]);
const UNREAD = "Some of this collection's settings could not be read, so nothing was changed. The note on the collection says what to put right first.";

let h: Household;
let workspace: string;
const inHouse = (path: string) => join(h.knowledgeRoot, "house", path);
const settings = (text: string) => writeFileSync(inHouse("knowledge.toml"), text);
const standing = () => readFileSync(inHouse("knowledge.toml"), "utf8");

beforeEach(async () => {
  h = await household();
  workspace = join(h.dir, "workspace");
  mkdirSync(workspace, { recursive: true });
  mkdirSync(join(h.knowledgeRoot, "house"), { recursive: true });
  writeFileSync(inHouse("wifi.txt"), "The guest network is called Tamu.\n");
  writeFileSync(inHouse("boiler.jpg"), PICTURE);
});
afterEach(() => h.close());

/** An agent keeping something from its one admin's own chat, the readers a folder with unreadable settings falls back to. */
const keep = (args: Record<string, unknown>) =>
  createMemoryWriteTool(h.memory).execute(
    { about: "knowledge", collection: "house", ...args },
    { agentId: "nouva", agentDir: join(h.dir, "agents", "nouva"), sessionId: "s", signal: new AbortController().signal, ...GADING_DM, workspaceDir: workspace, workspaceRoots: [workspace], readOnlyRoots: [] } as never,
  );

async function asked(method: string, path: string, body: unknown): Promise<{ status: number; plain: unknown }> {
  const hono = new Hono<{ Variables: { principal: unknown } }>();
  hono.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "tester", role: "admin" });
    await next();
  });
  const deps = { ctx: { config: h.config }, memory: h.memory, registry: { get: () => undefined }, audit: { record: () => {} } } as never;
  registerKnowledgeRoutes(hono as never, deps);
  registerKnowledgeWaitingRoutes(hono as never, deps);
  const response = await hono.request(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  return { status: response.status, plain: ((await response.json()) as { plain?: unknown }).plain };
}

describe("a knowledge.toml that cannot be read", () => {
  test("a title, a line and the settings' own form are refused, and the file stays as it was written", async () => {
    settings(CUT);
    await h.memory.knowledge.sync();
    expect(await h.memory.knowledge.retitle("house", "wifi.txt", "Guest network")).toMatchObject({ why: "unread" });
    expect(await h.memory.knowledge.renote("house", "boiler.jpg", "The new boiler")).toMatchObject({ why: "unread" });
    expect(await asked("PATCH", "/knowledge/house/documents?path=wifi.txt", { title: "Guest network" })).toEqual({ status: 409, plain: UNREAD });
    expect(await asked("PATCH", "/knowledge/house/documents?path=boiler.jpg", { note: "The new boiler" })).toEqual({ status: 409, plain: UNREAD });
    expect(await asked("PATCH", "/knowledge/house", { description: "Around the house" })).toEqual({ status: 409, plain: UNREAD });
    expect(standing()).toBe(CUT);

    settings(WHOLE);
    expect(await asked("PATCH", "/knowledge/house", { description: "Around the house" })).toMatchObject({ status: 200 });
    expect(h.memory.knowledge.collection("house")!.settings).toMatchObject({ description: "Around the house", readers: { kind: "people", people: ["gading"] }, titles: { "wifi.txt": "Guest wifi network" } });
  });

  test("a file an agent keeps there is refused before it goes in; a page that says its title itself is kept", async () => {
    settings(CUT);
    writeFileSync(join(workspace, "lease.txt"), "The lease ends in June.\n");
    const refused = await keep({ title: "Lease of the house", file: "lease.txt" });
    expect(refused).toMatchObject({ isError: true });
    expect(refused.content).toContain('The settings of "house" are not all readable, so nothing was written over them');
    expect(existsSync(inHouse("lease.txt"))).toBe(false);
    expect(await keep({ title: "Bin days", content: "Paper goes out on Tuesday.\n" })).toMatchObject({ isError: false });
    expect(existsSync(inHouse("Bin days.md"))).toBe(true);
    expect(standing()).toBe(CUT);
  });

  test("what waits for a yes goes on waiting: it would have joined without its title and its line", async () => {
    settings('name = "House"\nreaders = "everyone"\n');
    await h.memory.knowledge.sync();
    writeFileSync(join(workspace, "meter.jpg"), PICTURE);
    expect(await keep({ title: "Water meter", file: "meter.jpg", content: "The water meter behind the garage" })).toMatchObject({ metadata: { waiting: true } });
    expect(await keep({ document: "knowledge:house/boiler.jpg#0", content: "The boiler in the cellar" })).toMatchObject({ metadata: { waiting: true } });
    const waiting = h.memory.knowledge.pending("house").map((one) => one.path);
    expect(waiting).toHaveLength(2);

    settings(CUT);
    for (const path of waiting) expect(await asked("POST", "/knowledge/house/pending/approve", { path })).toEqual({ status: 409, plain: UNREAD });
    expect(h.memory.knowledge.pending("house").map((one) => one.path)).toEqual(waiting);
    expect(existsSync(inHouse("meter.jpg"))).toBe(false);

    settings(WHOLE);
    for (const path of waiting) expect(await asked("POST", "/knowledge/house/pending/approve", { path })).toMatchObject({ status: 200 });
    expect(h.memory.knowledge.collection("house")!.settings).toMatchObject({
      titles: { "wifi.txt": "Guest wifi network", "meter.jpg": "Water meter" },
      notes: { "meter.jpg": "The water meter behind the garage", "boiler.jpg": "The boiler in the cellar" },
    });
  });
});

test("with one wrong key, a title waits for it, and the form that shows every key puts it right", async () => {
  settings(WRONG_KEY);
  await h.memory.knowledge.sync();
  expect(await asked("PATCH", "/knowledge/house/documents?path=wifi.txt", { title: "Guest network" })).toEqual({ status: 409, plain: UNREAD });
  expect(await asked("PATCH", "/knowledge/house/documents?path=boiler.jpg", { note: "The new boiler" })).toEqual({ status: 409, plain: UNREAD });
  expect(standing()).toBe(WRONG_KEY);
  expect(await asked("PATCH", "/knowledge/house", { readers: { kind: "everyone" } })).toMatchObject({ status: 200 });
  expect(h.memory.knowledge.collection("house")).toMatchObject({ settings: { readers: { kind: "everyone" }, titles: { "wifi.txt": "Guest wifi network" } } });
  expect(await asked("PATCH", "/knowledge/house/documents?path=wifi.txt", { title: "Guest network" })).toMatchObject({ status: 200 });
});
