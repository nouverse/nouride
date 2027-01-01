/**
 * Which files are an artifact's pages and which page is its first (`web/artifact-pages.ts`), and each place that asks
 * it: the conversation's pointer, who may open a page, its address served as what it is (a PDF framed by this origin's
 * pages, a video by the part a player asks for), what the dashboard is told of a page (`/artifacts/about`), the
 * command's link, and the editing routes, which stay an HTML page's.
 *
 * Run with no helper, where the daemon reads as `get --under` would (`readUnder`).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { sha256Text } from "@nouride/runtime";
import { artifactIn, artifactsOf } from "@/modules/pipeline/active-artifact.ts";
import { artifactOf, firstPage, pageIn, pageKind, pagesWith } from "@/modules/web/artifact-pages.ts";
import { mountArtifactFiles, servedType } from "@/modules/web/control/artifact-folder.ts";
import { FILE_POLICY, PDF_POLICY } from "@/modules/web/control/artifact-policy.ts";
import { csvTable, separatorOf } from "@/modules/web/control/artifact-table.ts";
import { registerArtifactAgentRoutes } from "@/modules/web/control/routes/artifact-agent.ts";
import { registerArtifactRoutes } from "@/modules/web/control/routes/artifacts.ts";

const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const CLIP = new Uint8Array(1000).map((_, i) => i % 251);

let root: string;
let workspace: string;
let own: string;

/** A file of the agent's, written `minutes` ago: which page of a folder was written first is read from that. */
function put(path: string, body: string | Uint8Array, minutes = 0): void {
  mkdirSync(join(own, path, ".."), { recursive: true });
  writeFileSync(join(own, path), body);
  const when = new Date(Date.now() - minutes * 60_000);
  utimesSync(join(own, path), when, when);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "artifact-pages-"));
  workspace = join(root, "workspace");
  own = join(workspace, "private/nova");
  mkdirSync(join(root, "data"));
  // An exam paper as one artifact: its outline, its summary and the paper itself.
  put("artifacts/exam/index.html", "<!doctype html><title>Exam outline</title><h1>Outline</h1>", 30);
  put("artifacts/exam/ringkas.html", "<!doctype html><title>Summary</title><p>short</p>", 20);
  put("artifacts/exam/paper.pdf", PDF, 10);
  put("artifacts/exam/logo.png", "png", 40);
  put("artifacts/exam/preview.png", "png", 5);
  put("artifacts/exam/assets/figure.png", "png", 5);
  put("artifacts/exam/data/marks.csv", "name,mark\nAyu,90\n", 5);
  put("artifacts/exam/notes.txt", "plain", 5);
  // A note, a chart and a clip: artifacts with no HTML page.
  put("artifacts/note/zeta.md", "intro\n\n## Rapat **Senin**\n\nisi", 30);
  put("artifacts/note/index.md", "# Catatan `rapat`\n\nisi", 10);
  put("artifacts/chart/sales.png", "png", 30);
  put("artifacts/chart/preview.png", "png", 30);
  put("artifacts/clip/later.mp4", CLIP, 10);
  put("artifacts/clip/first.webm", CLIP, 50);
  put("artifacts/clip/voice.mp3", CLIP, 20);
  put("artifacts/loose.pdf", PDF, 10);
  put("notes/report.pdf", PDF, 10);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the one function: which files are a page", () => {
  test("what a name is drawn as, and no name outside the kinds a page has", () => {
    const kinds = { "index.html": "html", "old.HTM": "html", "a.md": "markdown", "a.markdown": "markdown", "a.csv": "table", "a.TSV": "table", "a.pdf": "pdf", "a.png": "picture", "a.jpeg": "picture", "a.mp4": "video", "a.mov": "video", "a.mp3": "audio", "a.m4a": "audio" };
    for (const [name, kind] of Object.entries(kinds)) expect(pageKind(name), name).toBe(kind as never);
    // A picture a browser runs as markup, a document no browser draws, plain text and a data file are no page.
    for (const name of ["a.svg", "a.docx", "a.xlsx", "a.pptx", "a.txt", "a.json", "a.zip", "html"]) expect(pageKind(name), name).toBeNull();
  });

  test("every kind of page is a file the folder serves, as a type of its own", () => {
    for (const name of ["a.html", "a.md", "a.markdown", "a.csv", "a.tsv", "a.pdf", "a.png", "a.jpg", "a.jpeg", "a.gif", "a.webp", "a.avif", "a.mp4", "a.m4v", "a.webm", "a.mov", "a.mp3", "a.wav", "a.ogg", "a.oga", "a.opus", "a.m4a"]) {
      expect(pageKind(name), name).not.toBeNull();
      expect(servedType(name), name).toBe(true);
    }
  });

  test("an HTML page anywhere under artifacts/; any other kind loose there or directly in its artifact's folder", () => {
    expect(pageIn(own, "artifacts/exam/index.html")).toBe("html");
    expect(pageIn(own, "artifacts/exam/deep/er/page.html")).toBe("html");
    expect(pageIn(own, "artifacts/exam/paper.pdf")).toBe("pdf");
    expect(pageIn(own, "artifacts/note/index.md")).toBe("markdown");
    expect(pageIn(own, "artifacts/loose.pdf")).toBe("pdf");
    expect(pageIn(own, "artifacts/chart/sales.png")).toBe("picture");
    expect(pageIn(own, "artifacts/clip/later.mp4")).toBe("video");
    expect(pageIn(own, "artifacts/clip/voice.mp3")).toBe("audio");
    // What a page loads is one folder down, and is the page's own; so is the data its figures come from.
    expect(pageIn(own, "artifacts/exam/assets/figure.png")).toBeNull();
    expect(pageIn(own, "artifacts/exam/data/marks.csv")).toBeNull();
    expect(pageIn(own, "artifacts/exam/notes.txt")).toBeNull();
    // Nothing outside `artifacts/`, and no hidden file.
    expect(pageIn(own, "notes/report.pdf")).toBeNull();
    expect(pageIn(own, "artifacts/exam/.draft.pdf")).toBeNull();
    expect(pageIn(own, "artifacts")).toBeNull();
  });

  test("a picture beside an HTML page is what that page shows, and the card's picture is never a page", () => {
    expect(pageIn(own, "artifacts/exam/logo.png")).toBeNull();
    expect(pageIn(own, "artifacts/exam/preview.png")).toBeNull();
    expect(pageIn(own, "artifacts/chart/preview.png")).toBeNull();
    // The same picture in a folder with no HTML page is that artifact's page.
    put("artifacts/poster/logo.png", "png");
    expect(pageIn(own, "artifacts/poster/logo.png")).toBe("picture");
    // A PDF and a markdown file beside an HTML page are pages still: a page shows neither.
    put("artifacts/exam/catatan.md", "# Catatan");
    expect(pageIn(own, "artifacts/exam/catatan.md")).toBe("markdown");
    expect(pageIn(own, "artifacts/exam/paper.pdf")).toBe("pdf");
  });

  test("the conversation's pointer takes a page of any kind, and what is no page it does not", () => {
    expect(artifactIn(workspace, "nova", "artifacts/exam/paper.pdf")).toBe("artifacts/exam/paper.pdf");
    expect(artifactIn(workspace, "nova", join(own, "artifacts/note/index.md"))).toBe("artifacts/note/index.md");
    expect(artifactIn(workspace, "nova", "artifacts/chart/sales.png")).toBe("artifacts/chart/sales.png");
    expect(artifactIn(workspace, "nova", "artifacts/exam/logo.png")).toBeNull();
    expect(artifactIn(workspace, "nova", "artifacts/exam/preview.png")).toBeNull();
    expect(artifactIn(workspace, "nova", "notes/report.pdf")).toBeNull();
    // A page a write is about to make, in a folder not there yet.
    expect(artifactIn(workspace, "nova", "artifacts/baru/laporan.pdf", true)).toBe("artifacts/baru/laporan.pdf");
    expect(artifactsOf(workspace, "nova")).toEqual([
      "artifacts/chart/sales.png",
      "artifacts/clip/first.webm",
      "artifacts/clip/later.mp4",
      "artifacts/clip/voice.mp3",
      "artifacts/exam/index.html",
      "artifacts/exam/paper.pdf",
      "artifacts/exam/ringkas.html",
      "artifacts/loose.pdf",
      "artifacts/note/index.md",
      "artifacts/note/zeta.md",
    ]);
  });
});

describe("the one function: which page is the first", () => {
  test("index.html, else index.md, else the first written", () => {
    const of = (...names: string[]) => firstPage(names.map((name) => `artifacts/x/${name}`));
    expect(of("paper.pdf", "index.md", "index.html")).toBe("artifacts/x/index.html");
    expect(of("paper.pdf", "index.md", "other.html")).toBe("artifacts/x/index.md");
    expect(of("paper.pdf", "chart.png")).toBe("artifacts/x/paper.pdf");
    // An `index.html` deeper in the folder is not the artifact's own.
    expect(of("paper.pdf", "old/index.html")).toBe("artifacts/x/paper.pdf");
    expect(firstPage([])).toBeNull();
    expect(artifactOf("artifacts/x/old/index.html")).toBe("artifacts/x");
    expect(artifactOf("artifacts/loose.pdf")).toBe("artifacts/loose.pdf");
  });

  test("an artifact's pages: its first page first, then the rest by name; a loose page is alone", () => {
    const paths = (page: string) => pagesWith(own, page).map((one) => `${one.path} ${one.kind}`);
    expect(paths("artifacts/exam/paper.pdf")).toEqual(["artifacts/exam/index.html html", "artifacts/exam/paper.pdf pdf", "artifacts/exam/ringkas.html html"]);
    expect(paths("artifacts/note/zeta.md")).toEqual(["artifacts/note/index.md markdown", "artifacts/note/zeta.md markdown"]);
    // No index: the one written first, whatever its name.
    expect(paths("artifacts/clip/later.mp4")).toEqual(["artifacts/clip/first.webm video", "artifacts/clip/later.mp4 video", "artifacts/clip/voice.mp3 audio"]);
    expect(paths("artifacts/loose.pdf")).toEqual(["artifacts/loose.pdf pdf"]);
    expect(paths("artifacts/gone.pdf")).toEqual([]);
  });
});

type Role = "admin" | "operator";

function app(role: Role = "operator") {
  const control = new Hono<{ Variables: { principal: unknown } }>();
  const user = { id: "u-1", username: role, role, displayName: "Mira" };
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role, user });
    await next();
  });
  const deps = {
    registry: { get: (id: string) => (id === "nova" ? { config: { enabled: true } } : undefined) },
    secrets: { knownValues: () => ({}) },
    audit: { record: () => {} },
    users: { sessionByHash: (hash: string) => (hash === sha256Text("s-1") ? { user, device: false } : null) },
    ctx: { configSource: join(root, "config.toml"), config: { people: [], daemon: { dataDir: join(root, "data"), workspaceDir: join(root, "workspace") }, dashboard: { publicUrl: "https://agents.example.com" } } },
  };
  registerArtifactRoutes(control as never, deps as never);
  registerArtifactAgentRoutes(control as never, deps as never);
  mountArtifactFiles(control as never, () => "");
  const post = async (path: string, body: unknown) => {
    const answer = await control.request(path, { method: "POST", headers: { "content-type": "application/json", cookie: "nouride_session=s-1" }, body: JSON.stringify(body) });
    return { status: answer.status, body: (await answer.json()) as Record<string, any> };
  };
  const get = async (path: string) => {
    const answer = await control.request(path);
    return { status: answer.status, body: (await answer.json()) as Record<string, any> };
  };
  /** A page's own address, as the dashboard is given it, then asked as what draws it would. */
  const shown = async (path: string, headers: Record<string, string> = {}) => {
    const view = await post("/artifacts/view", { agent: "nova", path });
    return view.status === 200 ? control.request(String(view.body.src), { headers }) : new Response(null, { status: view.status });
  };
  return { control, post, get, shown };
}

describe("a page that is not HTML, opened on the dashboard", () => {
  test("a PDF is given at its own address as a PDF, framed by this origin's pages alone and in no sandbox", async () => {
    const it = app();
    const pdf = await it.shown("artifacts/exam/paper.pdf", { "sec-fetch-dest": "iframe" });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("content-security-policy")).toBe(PDF_POLICY);
    expect(PDF_POLICY).toContain("frame-ancestors 'self'");
    expect(PDF_POLICY).not.toContain("sandbox");
    expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(PDF);
    // Any other file of a folder is still nobody's frame.
    const picture = await it.shown("artifacts/chart/sales.png");
    expect(picture.headers.get("content-type")).toBe("image/png");
    expect(picture.headers.get("content-security-policy")).toBe(FILE_POLICY);
    const words = await it.shown("artifacts/note/index.md");
    expect(words.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await words.text()).toBe("# Catatan `rapat`\n\nisi");
  });

  test("a video answers the part a player asks for, and says it gives parts", async () => {
    const it = app();
    const whole = await it.shown("artifacts/clip/later.mp4");
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect((await whole.arrayBuffer()).byteLength).toBe(1000);
    const part = await it.shown("artifacts/clip/later.mp4", { range: "bytes=100-199" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 100-199/1000");
    expect(part.headers.get("content-type")).toBe("video/mp4");
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(CLIP.subarray(100, 200));
    const end = await it.shown("artifacts/clip/later.mp4", { range: "bytes=-10" });
    expect(end.headers.get("content-range")).toBe("bytes 990-999/1000");
    const past = await it.shown("artifacts/clip/later.mp4", { range: "bytes=5000-" });
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe("bytes */1000");
  });

  test("what is no page is not opened as one: a picture a page shows, the card's picture, a file outside artifacts/", async () => {
    const it = app("admin");
    for (const path of ["artifacts/exam/logo.png", "artifacts/exam/preview.png", "artifacts/exam/assets/figure.png", "artifacts/exam/notes.txt", "notes/report.pdf"]) {
      const view = await it.post("/artifacts/view", { agent: "nova", path });
      expect(view.status, path).toBe(400);
      expect(String(view.body.plain), path).toContain("An artifact's page is");
    }
    expect((await it.post("/artifacts/view", { agent: "nova", path: "artifacts/exam/gone.pdf" })).status).toBe(404);
  });

  test("the dashboard is told what a page is drawn as and the pages of its artifact, the first page first", async () => {
    const it = app();
    const pdf = await it.get("/artifacts/about?agent=nova&path=artifacts/exam/paper.pdf");
    expect(pdf.status).toBe(200);
    expect(pdf.body).toMatchObject({ ok: true, title: null, kind: "pdf", bytes: PDF.length });
    expect(pdf.body.pages).toEqual([
      { path: "artifacts/exam/index.html", kind: "html" },
      { path: "artifacts/exam/paper.pdf", kind: "pdf" },
      { path: "artifacts/exam/ringkas.html", kind: "html" },
    ]);
    const html = await it.get("/artifacts/about?agent=nova&path=artifacts/exam/index.html");
    expect(html.body).toMatchObject({ title: "Exam outline", kind: "html" });
    expect(html.body.pages).toEqual(pdf.body.pages);
    // A markdown file is named by its first heading, its marks left out.
    const note = await it.get("/artifacts/about?agent=nova&path=artifacts/note/index.md");
    expect(note.body).toMatchObject({ title: "Catatan rapat", kind: "markdown" });
    expect((await it.get("/artifacts/about?agent=nova&path=artifacts/note/zeta.md")).body.title).toBe("Rapat Senin");
    expect((await it.get("/artifacts/about?agent=nova&path=artifacts/chart/sales.png")).body).toMatchObject({ kind: "picture", pages: [{ path: "artifacts/chart/sales.png", kind: "picture" }] });
  });

  test("a page that is not read whole still says when it was written again", async () => {
    const it = app();
    const before = (await it.get("/artifacts/about?agent=nova&path=artifacts/clip/later.mp4")).body;
    expect(before).toMatchObject({ kind: "video", bytes: 1000 });
    expect((await it.get("/artifacts/about?agent=nova&path=artifacts/clip/later.mp4")).body.sha256).toBe(before.sha256);
    put("artifacts/clip/later.mp4", CLIP.subarray(0, 900));
    const after = (await it.get("/artifacts/about?agent=nova&path=artifacts/clip/later.mp4")).body;
    expect(after.bytes).toBe(900);
    expect(after.sha256).not.toBe(before.sha256);
    // Written again at the same size, a moment later.
    put("artifacts/clip/later.mp4", CLIP.subarray(100, 1000), -1);
    expect((await it.get("/artifacts/about?agent=nova&path=artifacts/clip/later.mp4")).body.sha256).not.toBe(after.sha256);
  });

  test("giving ids, the edit frame and a save are an HTML page's: a PDF or a note is refused in words, and left as it is", async () => {
    const it = app();
    for (const path of ["artifacts/exam/paper.pdf", "artifacts/note/index.md"]) {
      for (const [route, body] of [
        ["/artifacts/ids", {}],
        ["/artifacts/edit-view", { channel: "c".repeat(24) }],
        ["/artifacts/edit", { edits: [{ id: "abc123", before: ["a"], after: ["b"] }] }],
      ] as const) {
        const answer = await it.post(route, { agent: "nova", path, ...body });
        expect(answer.status, `${route} ${path}`).toBe(400);
        expect(String(answer.body.plain), `${route} ${path}`).toContain("Only an HTML page's words are edited on the page");
      }
    }
    expect((await it.shown("artifacts/note/index.md")).text()).resolves.toBe("# Catatan `rapat`\n\nisi");
  });

  test("`nouride artifact link` and its check answer for a PDF: its link, no ids, nothing to load", async () => {
    const it = app("admin");
    const link = await it.post("/artifacts/link", { agent: "nova", path: "artifacts/exam/paper.pdf" });
    expect(link.status).toBe(200);
    expect(link.body).toMatchObject({ ok: true, link: "https://agents.example.com/dashboard/artifacts/nova/artifacts/exam/paper.pdf", path: "artifacts/exam/paper.pdf", given: 0, textElements: 0, findings: [] });
    expect(String(link.body.plain)).toContain("a page that is not HTML loads no file");
    expect((await it.post("/artifacts/link", { agent: "nova", path: "artifacts/exam/gone.pdf" })).status).toBe(404);
    // A note that holds markup is a note still: no element of it is given an id, and its file is not written.
    const note = "# Catatan\n\n<p>halo</p>\n";
    put("artifacts/note/index.md", note);
    expect((await it.post("/artifacts/link", { agent: "nova", path: "artifacts/note/index.md" })).body).toMatchObject({ ok: true, given: 0, textElements: 0 });
    expect(readFileSync(join(own, "artifacts/note/index.md"), "utf8")).toBe(note);
    const check = await it.get("/artifacts/check?agent=nova&path=artifacts/exam/paper.pdf");
    expect(check.body).toMatchObject({ ok: true, textElements: 0, findings: [] });
  });
});

describe("a table file's separator, read from its first line", () => {
  test("a comma, a semicolon or a tab, whichever the first line holds most of outside its quotes", () => {
    expect(separatorOf("a,b,c\n1;2;3")).toBe(",");
    expect(separatorOf("nama;harga;jumlah\nroti;12,5;3")).toBe(";");
    expect(separatorOf("a\tb\tc\n1,2,3")).toBe("\t");
    expect(separatorOf('"a,b,c";d;e\n')).toBe(";");
    expect(separatorOf('"first\nline,with,commas";b\n')).toBe(";");
    expect(separatorOf("﻿a;b\n")).toBe(";");
    expect(separatorOf("alone\n1\n")).toBe(",");
  });

  test("the reader splits on it, and keeps one inside quotes", () => {
    expect(csvTable('nama;harga\n"roti; tawar";12,5\n', ";")).toEqual({ columns: ["nama", "harga"], rows: [["roti; tawar", "12,5"]] });
    expect(csvTable("a\tb\n1\t2\n", "\t")).toEqual({ columns: ["a", "b"], rows: [["1", "2"]] });
    expect(csvTable("a,b\n1,2\n")).toEqual({ columns: ["a", "b"], rows: [["1", "2"]] });
  });
});
