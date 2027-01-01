/**
 * A markdown page's own text (`routes/artifact-text.ts`): read by whoever may open the page, with a stored credential
 * hidden, and saved by a member over the bytes that were read, the changed lines kept for the agent in `changes.jsonl`.
 *
 * Run with no helper, where the daemon reads and writes as the helper would (`readUnder`, `writeUnder`).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { changedLines, registerArtifactTextRoutes } from "@/modules/web/control/routes/artifact-text.ts";

const NOTE = "# Catatan rapat\n\nSenin jam 9.\nRuang A.\n\nSelesai.\n";
const KEY = "sk-live-4f9a8b7c6d5e4f3a2b1c";

let root: string;
let own: string;
let audited: Record<string, unknown>[];

const put = (path: string, body: string) => {
  mkdirSync(join(own, path, ".."), { recursive: true });
  writeFileSync(join(own, path), body);
};
const onDisk = (path: string) => readFileSync(join(own, path), "utf8");
const hash = (words: string) => createHash("sha256").update(words).digest("hex");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "artifact-text-"));
  own = join(root, "workspace/private/nova");
  mkdirSync(join(root, "data"));
  audited = [];
  put("artifacts/note/index.md", NOTE);
  put("artifacts/note/rows.csv", "nama;harga\nroti;12,5\n");
  put("artifacts/note/paper.pdf", "%PDF-1.4\n");
  put("artifacts/page/index.html", "<!doctype html><title>Page</title><p>halo</p>");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function app(role: "admin" | "operator" | "viewer" = "operator") {
  const control = new Hono<{ Variables: { principal: unknown } }>();
  const user = { id: "u-1", username: role, role, displayName: "Mira" };
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role, user });
    await next();
  });
  const deps = {
    registry: { get: (id: string) => (id === "nova" ? { config: { enabled: true } } : undefined) },
    secrets: { knownValues: () => ({ shop_key: KEY }) },
    audit: { record: (row: Record<string, unknown>) => audited.push(row) },
    ctx: { configSource: join(root, "config.toml"), config: { people: [], daemon: { dataDir: join(root, "data"), workspaceDir: join(root, "workspace") }, dashboard: {} } },
  };
  registerArtifactTextRoutes(control as never, deps as never);
  const post = async (body: unknown) => {
    const answer = await control.request("/artifacts/text", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: answer.status, body: (await answer.json()) as Record<string, any> };
  };
  const get = async (path: string) => {
    const answer = await control.request(`/artifacts/text?agent=nova&path=${encodeURIComponent(path)}`);
    return { status: answer.status, body: (await answer.json()) as Record<string, any> };
  };
  return { post, get };
}

describe("the lines a save changed", () => {
  test("one run from the first line that differs to the last, by its line's number", () => {
    expect(changedLines("a\nb\nc\nd", "a\nB\nc\nd")).toEqual({ line: 2, before: ["b"], after: ["B"] });
    expect(changedLines("a\nb\nc\nd", "a\nB\nx\nC\nd")).toEqual({ line: 2, before: ["b", "c"], after: ["B", "x", "C"] });
    // A line added and a line taken out are a run with nothing on one side.
    expect(changedLines("a\nb", "a\nnew\nb")).toEqual({ line: 2, before: [], after: ["new"] });
    expect(changedLines("a\nb\nc", "a\nc")).toEqual({ line: 2, before: ["b"], after: [] });
    // The same line repeated: the end is not counted into the beginning.
    expect(changedLines("x\nx", "x\nx\nx")).toEqual({ line: 3, before: [], after: ["x"] });
    expect(changedLines("same\ntext", "same\ntext")).toBeNull();
  });
});

describe("a markdown page's text, read", () => {
  test("the file's text and the hash of its bytes, for whoever may open the page; a table's too", async () => {
    const it = app("viewer");
    expect(await it.get("artifacts/note/index.md")).toEqual({ status: 200, body: { ok: true, text: NOTE, sha256: hash(NOTE), masked: false } });
    expect((await it.get("artifacts/note/rows.csv")).body).toMatchObject({ ok: true, text: "nama;harga\nroti;12,5\n" });
  });

  test("a stored credential in it is hidden, and said to be", async () => {
    const words = `# Kunci\n\ntoko: ${KEY}\n`;
    put("artifacts/note/index.md", words);
    const read = await app().get("artifacts/note/index.md");
    expect(read.body.masked).toBe(true);
    expect(String(read.body.text)).not.toContain(KEY);
    expect(String(read.body.text)).toContain("# Kunci");
    // The hash is the file's own, hidden or not: what a save names.
    expect(read.body.sha256).toBe(hash(words));
  });

  test("a page of another kind is not read as text, nor a file outside an artifact, nor one too large", async () => {
    const it = app("admin");
    expect((await it.get("artifacts/note/paper.pdf")).status).toBe(400);
    expect((await it.get("artifacts/page/index.html")).status).toBe(400);
    put("notes/loose.md", "# loose");
    expect((await it.get("notes/loose.md")).status).toBe(400);
    expect((await it.get("artifacts/note/gone.md")).status).toBe(404);
    put("artifacts/note/big.md", "x".repeat(2 * 1024 * 1024 + 1));
    const big = await it.get("artifacts/note/big.md");
    expect(big.status).toBe(413);
    expect(big.body.plain).toBe("This file is too large to show here. Download it to read it.");
  });
});

describe("a markdown page's text, saved", () => {
  const EDITED = NOTE.replace("Senin jam 9.\nRuang A.", "Selasa jam 10.\nRuang B.\nBawa laptop.");

  test("a member's save writes the file and leaves the changed lines in changes.jsonl, with who and when", async () => {
    const saved = await app().post({ agent: "nova", path: "artifacts/note/index.md", text: EDITED, sha256: hash(NOTE) });
    expect(saved).toMatchObject({ status: 200, body: { ok: true, sha256: hash(EDITED), logged: true, note: "3 lines from line 3", plain: "Saved." } });
    expect(onDisk("artifacts/note/index.md")).toBe(EDITED);
    const lines = onDisk("artifacts/note/changes.jsonl").trim().split("\n").map((line) => JSON.parse(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ file: "index.md", line: 3, before: ["Senin jam 9.", "Ruang A."], after: ["Selasa jam 10.", "Ruang B.", "Bawa laptop."], who: "Mira" });
    expect(Number.isNaN(Date.parse(lines[0].when))).toBe(false);
    expect(audited).toEqual([{ action: "artifact_edited", actor: "operator", details: { agent: "nova", path: "artifacts/note/index.md", line: 3, logged: true } }]);
    const one = EDITED.replace("Ruang B.", "Ruang C.");
    expect((await app().post({ agent: "nova", path: "artifacts/note/index.md", text: one, sha256: hash(EDITED) })).body.note).toBe("1 line from line 4");
  });

  test("a second save adds its line under the first, and one that changes nothing writes nothing", async () => {
    const it = app();
    await it.post({ agent: "nova", path: "artifacts/note/index.md", text: EDITED, sha256: hash(NOTE) });
    const again = EDITED.replace("Selesai.", "Selesai, terima kasih.");
    expect((await it.post({ agent: "nova", path: "artifacts/note/index.md", text: again, sha256: hash(EDITED) })).status).toBe(200);
    const lines = onDisk("artifacts/note/changes.jsonl").trim().split("\n").map((line) => JSON.parse(line));
    expect(lines.map((line) => line.line)).toEqual([3, 7]);
    const same = await it.post({ agent: "nova", path: "artifacts/note/index.md", text: again, sha256: hash(again) });
    expect(same.body).toMatchObject({ ok: true, sha256: hash(again), plain: "Nothing changed." });
    expect(onDisk("artifacts/note/changes.jsonl").trim().split("\n")).toHaveLength(2);
    expect(audited).toHaveLength(2);
  });

  test("the agent wrote the page meanwhile: the save is refused and the agent's text is kept", async () => {
    const agents = NOTE.replace("Selesai.", "Belum selesai.");
    put("artifacts/note/index.md", agents);
    const saved = await app().post({ agent: "nova", path: "artifacts/note/index.md", text: EDITED, sha256: hash(NOTE) });
    expect(saved.status).toBe(409);
    expect(saved.body.plain).toBe("The agent changed this page meanwhile. Nothing was saved: discard to see what it says now.");
    expect(onDisk("artifacts/note/index.md")).toBe(agents);
    expect(existsSync(join(own, "artifacts/note/changes.jsonl"))).toBe(false);
  });

  test("a file that holds a hidden credential is not saved from here: the person edited the hidden form", async () => {
    const words = `# Kunci\n\ntoko: ${KEY}\n`;
    put("artifacts/note/index.md", words);
    const it = app();
    const read = await it.get("artifacts/note/index.md");
    const saved = await it.post({ agent: "nova", path: "artifacts/note/index.md", text: `${read.body.text}\nbaris baru\n`, sha256: read.body.sha256 });
    expect(saved.status).toBe(422);
    expect(onDisk("artifacts/note/index.md")).toBe(words);
  });

  test("a file written with two-character line breaks keeps them, and only the edited line is a change", async () => {
    const windows = "# Judul\r\n\r\nsatu\r\ndua\r\n";
    put("artifacts/note/index.md", windows);
    const saved = await app().post({ agent: "nova", path: "artifacts/note/index.md", text: "# Judul\n\nsatu\ntiga\n", sha256: hash(windows) });
    expect(saved.status).toBe(200);
    expect(onDisk("artifacts/note/index.md")).toBe("# Judul\r\n\r\nsatu\r\ntiga\r\n");
    expect(JSON.parse(onDisk("artifacts/note/changes.jsonl").trim())).toMatchObject({ line: 4, before: ["dua\r"], after: ["tiga\r"] });
  });

  test("who only reads saves nothing; a table and an HTML page are not saved this way; a body with no hash is refused", async () => {
    expect((await app("viewer").post({ agent: "nova", path: "artifacts/note/index.md", text: "x", sha256: hash(NOTE) })).status).toBe(403);
    const it = app();
    expect((await it.post({ agent: "nova", path: "artifacts/note/rows.csv", text: "a;b\n", sha256: hash("nama;harga\nroti;12,5\n") })).status).toBe(400);
    expect((await it.post({ agent: "nova", path: "artifacts/page/index.html", text: "x", sha256: hash(NOTE) })).status).toBe(400);
    expect((await it.post({ agent: "nova", path: "artifacts/note/index.md", text: "x" })).status).toBe(400);
    expect((await it.post({ agent: "nova", path: "artifacts/note/index.md", text: "x", sha256: "not-a-hash" })).status).toBe(400);
    expect((await it.post({ agent: "nova", path: "artifacts/note/index.md", text: "x".repeat(2 * 1024 * 1024 + 1), sha256: hash(NOTE) })).status).toBe(413);
    expect(onDisk("artifacts/note/index.md")).toBe(NOTE);
    expect(onDisk("artifacts/note/rows.csv")).toBe("nama;harga\nroti;12,5\n");
    expect(audited).toEqual([]);
  });
});
