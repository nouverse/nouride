/**
 * What a kept file is, written after it was kept. A file whose own words are not read (a picture, a video, a scan) is
 * found by its title and by a line saying what it is, and only an agent keeping a new file could write that line. One
 * put in the folder by hand or added on the dashboard had none; one kept with a wrong line was found by the wrong
 * words; and the only place to put either right was the collection's `knowledge.toml`, by hand.
 *
 * An agent writes or corrects it by the file's id (`memory_write` about knowledge, with `document`), under keeping's
 * rule on who may: at once where the collection's readers are no wider than the chat's people, waiting for an admin's
 * yes where they are. A person writes it on the dashboard (`PATCH /knowledge/:id/documents`, `note`).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Hono } from "hono";
import { join } from "node:path";
import { createMemoryWriteTool } from "@/modules/tools/builtins/memory.ts";
import { registerKnowledgeRoutes } from "@/modules/web/control/routes/knowledge.ts";
import { registerKnowledgeWaitingRoutes } from "@/modules/web/control/routes/knowledge-waiting.ts";
import { GADING_DM, household, SAM_DM, speaker, type Household } from "./fixture.ts";

const open: Household[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.close();
});

/** A JPEG's first bytes and a body: a photo, with no word in it. */
const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, ...new Array(64).fill(7)]);
const ITEM = "knowledge:car/brv-qr.jpg#0";
const LINE = "The QR code a pump attendant scans for subsidised Pertalite: car BG 1891 ZD.";
const BETTER = "The parking permit for the office basement, valid through March.";

async function home() {
  const h = await household();
  open.push(h);
  const workspace = join(h.dir, "workspace");
  mkdirSync(workspace, { recursive: true });
  writeFileSync(join(workspace, "brv-qr.jpg"), PHOTO);
  const ctx = (where: typeof GADING_DM, agentId = "nouva") =>
    ({ agentId, agentDir: join(h.dir, "agents", agentId), sessionId: "s", signal: new AbortController().signal, ...where, senderName: "Gading", workspaceDir: workspace, workspaceRoots: [workspace], readOnlyRoots: [] }) as never;
  const tool = createMemoryWriteTool(h.memory);
  const write = (args: Record<string, unknown>, where = GADING_DM, agentId = "nouva") => tool.execute({ about: "knowledge", ...args }, ctx(where, agentId));
  const found = async (where: typeof GADING_DM, query: string, agentId = "nouva") =>
    (await h.memory.search(speaker(where, agentId), { query, kind: "knowledge" })).map((hit) => (hit.kind === "section" ? hit.section.item : ""));
  /** A collection made by hand, with a photo put in its folder: nothing says what the photo is. */
  const byHand = async (id: string, settings: string, file = "brv-qr.jpg") => {
    mkdirSync(join(h.knowledgeRoot, id), { recursive: true });
    writeFileSync(join(h.knowledgeRoot, id, "knowledge.toml"), settings);
    writeFileSync(join(h.knowledgeRoot, id, file), PHOTO);
    await h.memory.knowledge.sync();
  };
  const settings = (id: string) => readFileSync(join(h.knowledgeRoot, id, "knowledge.toml"), "utf8");
  /** The control routes over this household's memory, as one role; what a chat was told is kept. */
  const routes = (role: { current: string } = { current: "admin" }) => {
    const said: { text: string; note: string }[] = [];
    const audited: unknown[] = [];
    const hono = new Hono<{ Variables: { principal: unknown } }>();
    hono.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: "tester", role: role.current });
      await next();
    });
    const pipeline = { sayInChat: async (_chat: unknown, text: string, note: string) => (said.push({ text, note }), true) };
    registerKnowledgeRoutes(hono as never, { ctx: { config: h.config }, memory: h.memory, registry: { get: () => undefined }, audit: { record: (row: unknown) => audited.push(row) }, pipeline } as never);
    registerKnowledgeWaitingRoutes(hono as never, { ctx: { config: h.config }, memory: h.memory, registry: { get: () => undefined }, audit: { record: (row: unknown) => audited.push(row) }, pipeline } as never);
    const send = (method: string, path: string, body?: unknown) => hono.request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
    return { send, said, audited, role };
  };
  return { h, tool, write, found, byHand, settings, routes };
}

describe("what a kept file is, written by an agent", () => {
  test("a picture put in the folder by hand is found by the line an agent writes for it, and nothing new is kept", async () => {
    const { h, write, found, byHand, settings } = await home();
    await byHand("car", 'name = "Car"\nreaders = ["gading"]\n');
    expect(h.memory.knowledge.document("car", "brv-qr.jpg")).toMatchObject({ status: "listed", reason: "Nouride does not read the words of this kind of file. It is kept as it is, and found by its title." });
    expect(await found(GADING_DM, "attendant")).toEqual([]);

    const title = h.memory.knowledge.document("car", "brv-qr.jpg")!.title;
    const noted = await write({ document: ITEM, content: LINE });
    expect(noted).toMatchObject({ isError: false, content: `Written beside "${title}" in "Car": the file is found by it now.`, metadata: { about: "knowledge" } });
    expect(settings("car")).toContain(`[notes]\n"brv-qr.jpg" = ${JSON.stringify(LINE)}`);
    expect(await found(GADING_DM, "attendant")).toEqual([ITEM]);
    expect(h.memory.knowledge.document("car", "brv-qr.jpg")).toMatchObject({ status: "listed", reason: "Nouride does not read the words of this kind of file. It is kept as it is, and found by its title and what is written about it." });
    // The file is the one there was: no second one beside it, and not a byte of it changed.
    expect(readdirSync(join(h.knowledgeRoot, "car")).sort()).toEqual(["brv-qr.jpg", "knowledge.toml"]);
    expect(new Uint8Array(readFileSync(join(h.knowledgeRoot, "car", "brv-qr.jpg")))).toEqual(PHOTO);
  });

  test("a line that is wrong is corrected: the file is found by the new words and no longer by the old, by its id with or without a section", async () => {
    const { write, found, settings } = await home();
    expect((await write({ collection: "Car", title: "Fuel subsidy QR code", file: "brv-qr.jpg", content: LINE })).isError).toBe(false);
    expect(await found(GADING_DM, "attendant")).toEqual([ITEM]);
    expect((await write({ document: "knowledge:car/brv-qr.jpg", content: BETTER })).isError).toBe(false);
    expect(await found(GADING_DM, "basement")).toEqual([ITEM]);
    expect(await found(GADING_DM, "attendant")).toEqual([]);
    expect(settings("car")).toContain(`"brv-qr.jpg" = ${JSON.stringify(BETTER)}`);
    expect(settings("car")).not.toContain("attendant");
  });

  test("kept with no line, the agent is told to write one by the kept file's id, not to keep the file again", async () => {
    const { write } = await home();
    const kept = await write({ collection: "Car", title: "Fuel subsidy QR code", file: "brv-qr.jpg" });
    expect(String(kept.content)).toContain(`It is kept as it is, and found by its title. Say what it shows: \`memory_write\` about=knowledge with document="${ITEM}" and \`content\`, and it is found by that too.`);
    expect(String(kept.content)).not.toContain("kept with the same `file`");
  });

  test("refused, and nothing written: a document that is read, one this chat may not read, no words, a file beside the id", async () => {
    const { h, write, byHand, settings } = await home();
    await byHand("car", 'name = "Car"\nreaders = ["gading"]\n');
    writeFileSync(join(h.knowledgeRoot, "car", "tyres.md"), "# Tyres\nFront 33 psi, rear 35.\n");
    await h.memory.knowledge.sync();
    const before = settings("car");

    expect(await write({ document: "knowledge:car/tyres.md#0", content: "Tyre pressures." })).toMatchObject({
      isError: true,
      content: '"Tyres" is read for its own words and found by them. A line is for a file whose words are not read: a picture, a video, a scan.',
    });
    // Another person's chat with another agent: the collection is not one it is answered from, so the file is not there for it.
    expect(await write({ document: ITEM, content: LINE }, SAM_DM, "nix")).toMatchObject({ isError: true, content: `no document "${ITEM}" that this chat may read` });
    expect(await write({ document: "knowledge:car/missing.jpg#0", content: LINE })).toMatchObject({ isError: true, content: 'no document "knowledge:car/missing.jpg#0" that this chat may read' });
    expect(await write({ document: ITEM })).toMatchObject({ isError: true, content: "Give `content`: what the file is and shows, which search finds it by." });
    expect(await write({ document: ITEM, content: "   " })).toMatchObject({ isError: true });
    expect(await write({ document: ITEM, content: LINE, file: "brv-qr.jpg" })).toMatchObject({
      isError: true,
      content: "`document` names a file already kept: give `content` saying what it is, and no `file`. To keep a new file, leave `document` out.",
    });
    expect(settings("car")).toBe(before);
    expect(readdirSync(join(h.knowledgeRoot, "car")).sort()).toEqual(["brv-qr.jpg", "knowledge.toml", "tyres.md"]);
  });

  test("the tool tells a model how: the kept file's id, with what it is as `content`", async () => {
    const { tool } = await home();
    expect(tool.definition.description).toContain(
      "any file whose words are not read is kept as it is: give `content` with it, saying what it shows, which search finds it by. For such a file already kept, `document` (its id from `memory`) with `content` writes or corrects what it is.",
    );
    const properties = (tool.definition.parameters as { properties: Record<string, { description: string }> }).properties;
    expect(properties.document?.description).toBe("For about=knowledge: a file already kept, by its id from `memory`.");
  });
});

describe("in a collection wider than the chat, the line waits for an admin's yes", () => {
  const HOUSE = 'name = "House"\nreaders = "everyone"\n';

  test("not written while it waits, and shown as what it is; a second one takes the first's place; approved, the file is found by it and the chat is told", async () => {
    const { h, write, found, byHand, settings, routes } = await home();
    await byHand("house", HOUSE, "gate.jpg");
    const title = h.memory.knowledge.document("house", "gate.jpg")!.title;
    const waiting = await write({ document: "knowledge:house/gate.jpg#0", content: LINE });
    expect(waiting).toMatchObject({
      isError: false,
      content: `"House" is open to more people than this chat, so what you wrote about "${title}" waits for an admin's yes on the dashboard before the file is found by it. Tell them so.`,
      metadata: { about: "knowledge", waiting: true },
    });
    await h.memory.knowledge.sync();
    expect(settings("house")).toBe(HOUSE);
    expect(await found(GADING_DM, "attendant")).toEqual([]);
    expect(h.memory.knowledge.pending("house")).toEqual([
      expect.objectContaining({ title, noteFor: "gate.jpg", note: LINE, agent: "nouva", from: "Gading, in a one-to-one chat with nouva", chat: { agentId: "nouva", gatewayId: GADING_DM.gatewayId, chatId: GADING_DM.chatId, chatType: "dm" } }),
    ]);

    // Corrected before anybody answered: one line waits for the file, the last one written.
    expect((await write({ document: "knowledge:house/gate.jpg#0", content: BETTER })).isError).toBe(false);
    const [one, ...more] = h.memory.knowledge.pending("house");
    expect(more).toEqual([]);
    expect(one).toMatchObject({ noteFor: "gate.jpg", note: BETTER });

    const { send, said, audited, role } = routes({ current: "operator" });
    expect(((await (await send("GET", "/knowledge/house/pending")).json()) as { pending: unknown[] }).pending).toEqual([expect.objectContaining({ path: one!.path, title, noteFor: "gate.jpg", note: BETTER })]);
    expect((await send("POST", "/knowledge/house/pending/approve", { path: one!.path })).status).toBe(403);
    role.current = "admin";
    const approved = await send("POST", "/knowledge/house/pending/approve", { path: one!.path });
    expect(approved.status).toBe(200);
    // The file it is about is the answer: nothing joined the collection.
    expect(await approved.json()).toEqual({ saved: { path: "gate.jpg", status: "listed", reason: "Nouride does not read the words of this kind of file. It is kept as it is, and found by its title and what is written about it." } });
    expect(settings("house")).toContain(`[notes]\n"gate.jpg" = ${JSON.stringify(BETTER)}`);
    expect(readdirSync(join(h.knowledgeRoot, "house")).filter((name) => !name.startsWith(".")).sort()).toEqual(["gate.jpg", "knowledge.toml"]);
    expect(readdirSync(join(h.knowledgeRoot, "house", ".pending"))).toEqual([]);
    // Everyone is answered from it: another person's chat with another agent finds the file by the line.
    expect(await found(SAM_DM, "basement", "nix")).toEqual(["knowledge:house/gate.jpg#0"]);
    expect(said).toEqual([
      {
        text: `An admin said yes to what was written about "${title}" in House, so your agents can find it by that now.`,
        note: `An admin answered about what you wrote about "${title}" in House, which waited for a yes. The line below was posted in this chat.`,
      },
    ]);
    expect(audited).toEqual([{ action: "knowledge_document_approved", actor: "tester", details: { collection: "house", document: "gate.jpg", line: true } }]);
  });

  test("declined, the file is as it was, and the chat is told so", async () => {
    const { h, write, found, byHand, settings, routes } = await home();
    await byHand("house", `${HOUSE}\n[notes]\n"gate.jpg" = ${JSON.stringify(LINE)}\n`, "gate.jpg");
    const title = h.memory.knowledge.document("house", "gate.jpg")!.title;
    const before = settings("house");
    expect((await write({ document: "knowledge:house/gate.jpg#0", content: BETTER })).isError).toBe(false);
    const [one] = h.memory.knowledge.pending("house");
    const { send, said } = routes();
    expect((await send("POST", "/knowledge/house/pending/decline", { path: one!.path })).status).toBe(200);
    expect(h.memory.knowledge.pending("house")).toEqual([]);
    expect(settings("house")).toBe(before);
    expect(await found(GADING_DM, "attendant")).toEqual(["knowledge:house/gate.jpg#0"]);
    expect(await found(GADING_DM, "basement")).toEqual([]);
    expect(said.map((line) => line.text)).toEqual([`An admin said no to what was written about "${title}" in House, so it was not kept. The file is as it was.`]);
  });

  test("a picture kept there with a line: approved, the line joins with it, where it joined with nothing to be found by", async () => {
    const { h, write, found, settings, routes } = await home();
    mkdirSync(join(h.knowledgeRoot, "house"), { recursive: true });
    writeFileSync(join(h.knowledgeRoot, "house", "knowledge.toml"), HOUSE);
    expect(String((await write({ collection: "House", title: "Fuel subsidy QR code", file: "brv-qr.jpg", content: LINE })).content)).toContain("waits for an admin's yes");
    expect(h.memory.knowledge.pending("house")).toEqual([expect.objectContaining({ path: "brv-qr.jpg", title: "Fuel subsidy QR code", note: LINE })]);
    expect(h.memory.knowledge.pending("house")[0]).not.toHaveProperty("noteFor");
    const { send, said } = routes();
    expect((await send("POST", "/knowledge/house/pending/approve", { path: "brv-qr.jpg" })).status).toBe(200);
    expect(settings("house")).toContain(`[notes]\n"brv-qr.jpg" = ${JSON.stringify(LINE)}`);
    expect(await found(GADING_DM, "attendant")).toEqual(["knowledge:house/brv-qr.jpg#0"]);
    // A document that joined is told as one, in the words it always had.
    expect(said.map((line) => line.text)).toEqual(['An admin added "Fuel subsidy QR code" to House, so your agents can find it now.']);
  });

  test("a file removed takes the line that waited for it; one whose file is gone from the folder cannot be approved, and is declined", async () => {
    const { h, write, byHand, routes } = await home();
    await byHand("house", HOUSE, "gate.jpg");
    writeFileSync(join(h.knowledgeRoot, "house", "door.jpg"), PHOTO);
    await h.memory.knowledge.sync();
    await write({ document: "knowledge:house/gate.jpg#0", content: LINE });
    await write({ document: "knowledge:house/door.jpg#0", content: BETTER });
    // Both may be saved in one millisecond, and then they are listed by name (knowledge-pending-order.test.ts).
    expect(h.memory.knowledge.pending("house").map((waiting) => waiting.noteFor).toSorted()).toEqual(["door.jpg", "gate.jpg"]);
    // What says a waiting line is one must be words: a file written by hand that says otherwise is nothing that waits.
    writeFileSync(join(h.knowledgeRoot, "house", ".pending", "odd.txt"), "odd\n");
    writeFileSync(join(h.knowledgeRoot, "house", ".pending", "odd.txt.why.json"), JSON.stringify({ title: "Odd", savedAt: 1, agent: "nouva", from: "Gading", noteFor: 7 }));
    expect(h.memory.knowledge.pending("house").map((waiting) => waiting.path)).not.toContain("odd.txt");
    rmSync(join(h.knowledgeRoot, "house", ".pending", "odd.txt"));
    rmSync(join(h.knowledgeRoot, "house", ".pending", "odd.txt.why.json"));
    expect(await h.memory.knowledge.remove("house", "gate.jpg")).toBe(true);
    expect(h.memory.knowledge.pending("house").map((waiting) => waiting.noteFor)).toEqual(["door.jpg"]);
    // Deleted from the folder by hand, behind the page: there is no file to write the line beside.
    rmSync(join(h.knowledgeRoot, "house", "door.jpg"));
    const [door] = h.memory.knowledge.pending("house");
    const { send } = routes();
    const refused = await send("POST", "/knowledge/house/pending/approve", { path: door!.path });
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({
      error: 'There is no document "door.jpg" in "house".',
      plain: "The file this is about is not in the collection any more. Decline it, and it is off this list.",
    });
    expect(h.memory.knowledge.pending("house")).toHaveLength(1);
    expect((await send("POST", "/knowledge/house/pending/decline", { path: door!.path })).status).toBe(200);
    expect(existsSync(join(h.knowledgeRoot, "house", ".pending", door!.path))).toBe(false);
  });
});

describe("what a kept file is, written on the dashboard", () => {
  test("the line is saved beside the file and the file found by it at once; each document is listed with its line; emptied, it is taken off", async () => {
    const { h, found, byHand, settings, routes } = await home();
    await byHand("car", 'name = "Car"\nreaders = ["gading"]\n');
    const { send, audited } = routes({ current: "operator" });
    const path = "/knowledge/car/documents?path=brv-qr.jpg";
    const saved = await send("PATCH", path, { note: `  ${LINE}  ` });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ document: { path: "brv-qr.jpg", status: "listed", note: LINE } });
    expect(settings("car")).toContain(`[notes]\n"brv-qr.jpg" = ${JSON.stringify(LINE)}`);
    expect(await found(GADING_DM, "attendant")).toEqual([ITEM]);
    const listed = (await (await send("GET", "/knowledge/car/documents")).json()) as { documents: { path: string; note?: string }[] };
    expect(listed.documents.map((document) => [document.path, document.note])).toEqual([["brv-qr.jpg", LINE]]);

    for (const empty of ["", null]) {
      await send("PATCH", path, { note: LINE });
      const cleared = await send("PATCH", path, { note: empty });
      expect(cleared.status).toBe(200);
      expect(((await cleared.json()) as { document: Record<string, unknown> }).document).not.toHaveProperty("note");
      expect(settings("car")).not.toContain("[notes]");
      expect(await found(GADING_DM, "attendant")).toEqual([]);
    }
    expect(((await (await send("GET", "/knowledge/car/documents")).json()) as { documents: Record<string, unknown>[] }).documents[0]).not.toHaveProperty("note");
    expect(audited[0]).toEqual({ action: "knowledge_document_noted", actor: "tester", details: { collection: "car", document: "brv-qr.jpg", noted: true } });
    expect(audited.at(-1)).toEqual({ action: "knowledge_document_noted", actor: "tester", details: { collection: "car", document: "brv-qr.jpg", noted: false } });
    // The title's own change still goes the way it went.
    expect((await send("PATCH", path, { title: "Fuel subsidy QR code" })).status).toBe(200);
    expect(h.memory.knowledge.document("car", "brv-qr.jpg")?.title).toBe("Fuel subsidy QR code");
  });

  test("refused in the page's own words: too long, a document that is read, one that is not there; and never a viewer's to write", async () => {
    const { h, byHand, settings, routes } = await home();
    await byHand("car", 'name = "Car"\nreaders = ["gading"]\n');
    writeFileSync(join(h.knowledgeRoot, "car", "tyres.md"), "# Tyres\nFront 33 psi, rear 35.\n");
    await h.memory.knowledge.sync();
    const before = settings("car");
    const { send, audited, role } = routes({ current: "operator" });
    const answer = async (path: string, body: unknown) => {
      const reply = await send("PATCH", path, body);
      return { status: reply.status, ...((await reply.json()) as { error?: string; plain?: string }) };
    };
    expect(await answer("/knowledge/car/documents?path=brv-qr.jpg", { note: "x".repeat(601) })).toEqual({ status: 400, error: "note is at most 600 characters", plain: "Nothing was saved. Check what it is, and try again." });
    expect((await send("PATCH", "/knowledge/car/documents?path=brv-qr.jpg", { note: "x".repeat(600) })).status).toBe(200);
    await send("PATCH", "/knowledge/car/documents?path=brv-qr.jpg", { note: null });
    expect(await answer("/knowledge/car/documents?path=tyres.md", { note: "Tyre pressures." })).toEqual({
      status: 400,
      error: '"Tyres" is read for its own words and found by them.',
      plain: "Nouride reads this document's own words, so it is found by them. It needs no line.",
    });
    expect(await answer("/knowledge/car/documents?path=missing.jpg", { note: LINE })).toMatchObject({ status: 404, plain: "That collection is not there any more. Reload the page." });
    expect(await answer("/knowledge/car/documents?path=brv-qr.jpg", { note: 7 })).toMatchObject({ status: 400, error: "note is a line of words, or null to take it off" });
    role.current = "viewer";
    expect((await send("PATCH", "/knowledge/car/documents?path=brv-qr.jpg", { note: LINE })).status).toBe(403);
    expect(settings("car")).toBe(before);
    expect(audited.filter((row) => (row as { details: { noted: boolean } }).details.noted)).toHaveLength(1);
  });
});
