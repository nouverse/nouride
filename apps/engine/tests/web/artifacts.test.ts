/**
 * An artifact's page and editing its words (`routes/artifacts.ts`, `artifact-edit.ts`, `artifact-html.ts`): ids given
 * once and kept, a save that changes exactly the edited words' bytes, words the agent changed meanwhile refused with
 * what the page says now, markup sent as words written as text, `changes.jsonl` and the audit, who may open what, the
 * previews answering only a frame, the edit page's policy and what it takes out, and pictures put in as `data:`.
 *
 * Run with no helper, where the daemon reads and writes as `get` and `put --under` would (`readUnder`, `writeUnder`):
 * the helper's own walk and its `--if-sha256` are `nouride-run/tests/get_under.rs`'s.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { registerArtifactRoutes } from "@/modules/web/control/routes/artifacts.ts";
import { registerPreviewRoutes } from "@/modules/web/control/routes/preview.ts";
import { giveIds, spliceEdits } from "@/modules/web/control/artifact-edit.ts";
import { attr, elements, tree, wordsOf } from "@/modules/web/control/artifact-html.ts";
import { headersFor } from "@/modules/web/server.ts";

const KEY = "sk-live-0123456789abcdef";
const PAGE = [
  "<!doctype html>",
  '<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://example.com/"><base href="https://example.com/"><link rel="stylesheet" href="x.css"><title>Shop</title></head>',
  "<body>",
  "  <!-- the agent's own comment -->",
  '  <h1 class="hero">Fresh   bread &amp; coffee</h1>',
  "  <p>Open <b>daily</b> from 7</p>",
  "  <ul><li>Croissant<li>Bagel</ul>",
  `  <p>Key: ${KEY}</p>`,
  '  <p data-computed="scripts/total.py">Total: 42</p>',
  '  <svg viewBox="0 0 100 20"><text x="1" y="15">Sales</text></svg>',
  '  <img src="logo.png" alt=""><img src="../../../secret.png"><img src="pic.svg">',
  "  <script>document.title = 'ran'</script>",
  "</body></html>",
].join("\n");
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>';

let root: string;
let folder: string;
let audited: { action: string; details?: unknown }[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "artifacts-"));
  folder = join(root, "workspace/private/nova/artifacts/shop");
  mkdirSync(folder, { recursive: true });
  mkdirSync(join(root, "workspace/private/nova/notes"), { recursive: true });
  mkdirSync(join(root, "workspace/private/off/artifacts/x"), { recursive: true });
  mkdirSync(join(root, "data"));
  writeFileSync(join(folder, "index.html"), PAGE);
  writeFileSync(join(folder, "logo.png"), PNG);
  writeFileSync(join(folder, "pic.svg"), SVG);
  writeFileSync(join(root, "workspace/private/nova/notes/report.html"), "<p>a report</p>");
  writeFileSync(join(root, "workspace/private/off/artifacts/x/index.html"), "<p>off</p>");
  writeFileSync(join(root, "data/secret.txt"), "the daemon's own");
  audited = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function app(role: "admin" | "operator" | "viewer" = "admin") {
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role, user: { id: `u-${role}`, username: role, displayName: role === "admin" ? "Gading" : "Mira" } });
    await next();
  });
  const agents: Record<string, { config: { enabled: boolean } }> = { nova: { config: { enabled: true } }, off: { config: { enabled: false } } };
  const deps = {
    registry: { get: (id: string) => agents[id] },
    secrets: { knownValues: () => ({ SHOP_KEY: KEY }) },
    audit: { record: (row: { action: string; details?: unknown }) => void audited.push(row) },
    ctx: { configSource: join(root, "config.toml"), config: { people: [], daemon: { dataDir: join(root, "data") } } },
    turns: { get: () => null },
  };
  registerPreviewRoutes(control as never, deps as never);
  registerArtifactRoutes(control as never, deps as never);
  const get = (path: string, dest = "iframe") => control.request(path, { headers: dest ? { "sec-fetch-dest": dest } : {} });
  const post = async (path: string, body: unknown) => {
    const res = await control.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { get, post };
}

const file = () => readFileSync(join(folder, "index.html"), "utf8");
const at = { agent: "nova", path: "artifacts/shop/index.html" };
/** The id and words of the first element of that tag in the page as it is now. */
function element(tag: string, nth = 0) {
  const html = file();
  const el = elements(tree(html)).filter((one) => one.tag.name === tag)[nth]!;
  return { id: attr(el.tag, "data-mid")!, words: wordsOf(html, el)! };
}

describe("ids", () => {
  test("given by a POST to every text element, once; kept on the next; new ones only for new elements; a duplicate given again", async () => {
    const { post } = app();
    expect((await post("/artifacts/ids", at)).body.given).toBe(8);
    const first = file();
    expect(first.replace(/ data-mid="[0-9a-z]{6}"/g, "")).toBe(PAGE);
    expect((await post("/artifacts/ids", at)).body.given).toBe(0);
    expect(file()).toBe(first);
    // The agent adds an element and copies another with its id.
    const h1 = element("h1");
    writeFileSync(join(folder, "index.html"), first.replace("</body>", `<p>New line</p><h2 data-mid="${h1.id}">Copy</h2></body>`));
    expect((await post("/artifacts/ids", at)).body.given).toBe(2);
    expect(element("h1").id).toBe(h1.id);
    expect(element("h2").id).not.toBe(h1.id);
  });

  test("a GET gives none: opening a page writes nothing", async () => {
    await app().get("/preview/artifact?agent=nova&path=artifacts/shop/index.html");
    expect(file()).toBe(PAGE);
  });
});

describe("a save", () => {
  test("changes exactly the edited words' bytes, appends to changes.jsonl as the person, and audits ids without words", async () => {
    const { post } = app();
    await post("/artifacts/ids", at);
    const before = file();
    const h1 = element("h1");
    const p = element("p");
    const saved = await post("/artifacts/edit", { ...at, edits: [{ id: h1.id, before: h1.words, after: ["Warm bread & tea"] }, { id: p.id, before: p.words, after: ["Opened ", " from 8"] }] });
    expect(saved.status).toBe(200);
    expect(file()).toBe(before.replace("Fresh   bread &amp; coffee", "Warm bread &amp; tea").replace("Open <b", "Opened <b").replace("</b> from 7", "</b> from 8"));
    const lines = readFileSync(join(folder, "changes.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(lines).toMatchObject([
      { file: "index.html", id: h1.id, before: "Fresh   bread & coffee", after: "Warm bread & tea", who: "Gading", computed: false },
      { file: "index.html", id: p.id, before: "Open … from 7", after: "Opened … from 8", who: "Gading", computed: false },
    ]);
    expect(audited).toEqual([{ action: "artifact_edited", actor: "admin", details: { agent: "nova", path: at.path, ids: [h1.id, p.id], logged: true } } as never]);
    expect(JSON.stringify(audited)).not.toContain("bread");
    // A second save appends.
    const again = element("h1");
    await post("/artifacts/edit", { ...at, edits: [{ id: again.id, before: again.words, after: ["Bread"] }] });
    expect(readFileSync(join(folder, "changes.jsonl"), "utf8").trim().split("\n")).toHaveLength(3);
  });

  test("markup sent as words is written as text, and control characters are dropped", async () => {
    const { post } = app();
    await post("/artifacts/ids", at);
    const h1 = element("h1");
    await post("/artifacts/edit", { ...at, edits: [{ id: h1.id, before: h1.words, after: ['<img src=x onerror="alert(1)"> & \u0000\u0007done'] }] });
    expect(file()).toContain('>&lt;img src=x onerror="alert(1)"&gt; &amp; done</h1>');
    expect(elements(tree(file())).filter((el) => el.tag.name === "img")).toHaveLength(3);
  });

  test("words the agent changed meanwhile: 409 with what the page says now, nothing written", async () => {
    const { post } = app();
    await post("/artifacts/ids", at);
    const h1 = element("h1");
    writeFileSync(join(folder, "index.html"), file().replace("Fresh   bread", "Agent's bread"));
    const mid = file();
    const saved = await post("/artifacts/edit", { ...at, edits: [{ id: h1.id, before: h1.words, after: ["Mine"] }] });
    expect(saved.status).toBe(409);
    expect(saved.body.conflicts).toEqual([{ id: h1.id, now: ["Agent's bread & coffee"] }]);
    expect(file()).toBe(mid);
    // An id that is no element's now.
    const gone = await post("/artifacts/edit", { ...at, edits: [{ id: "zzzzzz", before: ["x"], after: ["y"] }] });
    expect(gone.status).toBe(409);
  });

  test("an element holding a stored secret is not edited, and the page shows it hidden", async () => {
    const { get, post } = app();
    await post("/artifacts/ids", at);
    const secret = element("p", 1);
    const saved = await post("/artifacts/edit", { ...at, edits: [{ id: secret.id, before: secret.words, after: ["Key: none"] }] });
    expect(saved.status).toBe(422);
    expect(file()).toContain(KEY);
    expect(await (await get("/preview/artifact?agent=nova&path=artifacts/shop/index.html")).text()).not.toContain(KEY);
    const channel = "c".repeat(24);
    const edit = await (await get(`/preview/artifact/edit?agent=nova&path=artifacts/shop/index.html&channel=${channel}`)).text();
    expect(edit).not.toContain(KEY);
    expect(edit).toContain(`data-mid="${secret.id}" data-nr-masked`);
  });

  test("a computed element's change is marked computed", async () => {
    const { post } = app();
    await post("/artifacts/ids", at);
    const total = element("p", 2);
    await post("/artifacts/edit", { ...at, edits: [{ id: total.id, before: total.words, after: ["Total: 40"] }] });
    expect(JSON.parse(readFileSync(join(folder, "changes.jsonl"), "utf8"))).toMatchObject({ computed: true, after: "Total: 40" });
  });

  test("a change of the parts around the words is refused (422), and so is a malformed save (400)", async () => {
    const { post } = app();
    await post("/artifacts/ids", at);
    const p = element("p");
    expect((await post("/artifacts/edit", { ...at, edits: [{ id: p.id, before: p.words, after: ["Open daily from 7"] }] })).status).toBe(422);
    expect((await post("/artifacts/edit", { ...at, edits: [{ id: "BAD", before: [], after: [] }] })).status).toBe(400);
    expect((await post("/artifacts/edit", { ...at, edits: [] })).status).toBe(400);
  });
});

describe("who may open what", () => {
  test("a member: an enabled agent's artifacts only, on the real path; an admin any .html of the agent's", async () => {
    const member = app("operator");
    expect((await member.get("/preview/artifact?agent=nova&path=artifacts/shop/index.html")).status).toBe(200);
    expect((await member.get("/preview/artifact?agent=nova&path=notes/report.html")).status).toBe(403);
    expect((await member.post("/artifacts/ids", { agent: "nova", path: "notes/report.html" })).status).toBe(403);
    expect((await member.get("/preview/artifact?agent=off&path=artifacts/x/index.html")).status).toBe(403);
    // A link under artifacts/ that leads out of it.
    symlinkSync(join(root, "workspace/private/nova/notes"), join(root, "workspace/private/nova/artifacts/notes"));
    expect((await member.get("/preview/artifact?agent=nova&path=artifacts/notes/report.html")).status).toBe(403);
    const admin = app("admin");
    expect((await admin.get("/preview/artifact?agent=nova&path=notes/report.html")).status).toBe(200);
  });

  test("no one opens a file out of the agent's folder, one that is not .html, or one the files listing hides", async () => {
    const admin = app("admin");
    symlinkSync(join(root, "data/secret.txt"), join(folder, "leak.html"));
    for (const path of ["../../../data/secret.txt", "artifacts/shop/leak.html", "artifacts/shop/logo.png", "artifacts/shop/.env.html", "/etc/passwd"]) {
      const answer = await admin.get(`/preview/artifact?agent=nova&path=${encodeURIComponent(path)}`);
      expect(answer.status, path).toBeGreaterThanOrEqual(400);
      expect(await answer.text(), path).not.toContain("the daemon's own");
    }
    expect((await admin.get("/preview/artifact?agent=nobody&path=artifacts/shop/index.html")).status).toBe(404);
  });

  test("a viewer opens it but does not edit it", async () => {
    const viewer = app("viewer");
    expect((await viewer.get("/preview/artifact?agent=nova&path=artifacts/shop/index.html")).status).toBe(200);
    expect((await viewer.get(`/preview/artifact/edit?agent=nova&path=artifacts/shop/index.html&channel=${"c".repeat(24)}`)).status).toBe(403);
  });
});

describe("only as a frame", () => {
  test("Sec-Fetch-Dest: document gets 302 to the artifact's page; iframe gets the page; the file and turn previews too", async () => {
    const { get } = app();
    const tab = await get("/preview/artifact?agent=nova&path=artifacts/shop/index.html", "document");
    expect(tab.status).toBe(302);
    expect(tab.headers.get("location")).toBe("/dashboard/artifacts/nova/artifacts/shop/index.html");
    expect((await get("/preview/artifact?agent=nova&path=artifacts/shop/index.html")).status).toBe(200);
    const edit = await get(`/preview/artifact/edit?agent=nova&path=artifacts/shop/index.html&channel=${"c".repeat(24)}`, "document");
    expect(edit.status).toBe(302);
    const fileTab = await get("/preview/file?path=workspace/private/nova/notes/report.html", "empty");
    expect(fileTab.status).toBe(302);
    expect(fileTab.headers.get("location")).toStartWith("/dashboard/view?src=%2Fpreview%2Ffile");
  });

  test("a request that says nothing of where it goes (a plain-http address, where a browser does not say) is served", async () => {
    const { get } = app();
    const answer = await get("/preview/artifact?agent=nova&path=artifacts/shop/index.html", "");
    expect(answer.status).toBe(200);
  });
});

describe("the page for editing", () => {
  test("only the engine's script runs, by a nonce, first in the document; meta refresh, base and link taken out", async () => {
    const { get, post } = app();
    await post("/artifacts/ids", at);
    const channel = "abc123".repeat(4);
    const answer = await get(`/preview/artifact/edit?agent=nova&path=artifacts/shop/index.html&channel=${channel}`);
    const html = await answer.text();
    const policy = answer.headers.get("content-security-policy")!;
    const nonce = /script-src 'nonce-([0-9a-f]{48})'/.exec(policy)?.[1];
    expect(nonce).toBeDefined();
    expect(policy).toStartWith("sandbox allow-scripts;");
    expect(policy).not.toContain("unsafe-inline'; style");
    expect(policy).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups|allow-forms|allow-downloads/);
    expect(answer.headers.get("cache-control")).toContain("no-store");
    expect(html).toStartWith(`<!doctype html>\n<script nonce="${nonce}">(function(){var CH="${channel}";`);
    expect(html).not.toContain("http-equiv");
    expect(html).not.toContain("<base");
    expect(html).not.toContain("<link");
    // The page's own script is there, but without the nonce it does not run.
    expect(html).toContain("<script>document.title = 'ran'</script>");
    // A second load is another nonce.
    const second = (await get(`/preview/artifact/edit?agent=nova&path=artifacts/shop/index.html&channel=${channel}`)).headers.get("content-security-policy");
    expect(second).not.toBe(policy);
    // A channel that is not one is refused, under the preview's policy still.
    const bad = await get('/preview/artifact/edit?agent=nova&path=artifacts/shop/index.html&channel=x";alert(1)//');
    expect(bad.status).toBe(400);
    expect(bad.headers.get("content-security-policy")).toStartWith("sandbox allow-scripts;");
  });

  test("the server's table leaves the edit page its own policy and gives every other preview the preview's", () => {
    expect(headersFor("/api/control/preview/artifact/edit")["Content-Security-Policy"]).toBeUndefined();
    expect(headersFor("/api/control/preview/artifact")["Content-Security-Policy"]).toStartWith("sandbox allow-scripts;");
  });
});

describe("pictures", () => {
  test("a picture beside the page is put in as data:, by its first bytes; an SVG only as a picture; none out of the folder", async () => {
    writeFileSync(join(root, "workspace/private/secret.png"), PNG);
    const html = await (await app().get("/preview/artifact?agent=nova&path=artifacts/shop/index.html")).text();
    expect(html).toContain(`src="data:image/png;base64,${Buffer.from(PNG).toString("base64")}"`);
    expect(html).toContain(`src="data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}"`);
    expect(html).toContain('<img src="../../../secret.png">');
  });
});

describe("the splice itself", () => {
  test("an entity the scanner does not know leaves the element with no id; a pre keeps its first newline", () => {
    const html = "<p>a &weird; b</p><pre>\nline</pre>";
    const ids = giveIds(html);
    expect(ids.given).toBe(1);
    const pre = elements(tree(ids.html)).find((el) => el.tag.name === "pre")!;
    const done = spliceEdits(ids.html, [{ id: attr(pre.tag, "data-mid")!, before: ["line"], after: ["row"] }], () => false);
    expect(done.ok && done.html.endsWith("<pre data-mid=\"" + attr(pre.tag, "data-mid") + "\">\nrow</pre>")).toBe(true);
  });

  test("words a browser would read back otherwise are refused, not saved: a pre's new first newline", () => {
    const ids = giveIds("<pre>line</pre>");
    const pre = elements(tree(ids.html)).find((el) => el.tag.name === "pre")!;
    const done = spliceEdits(ids.html, [{ id: attr(pre.tag, "data-mid")!, before: ["line"], after: ["\nrow"] }], () => false);
    expect(done).toEqual({ ok: false, refused: "That edit would change more of the page than its words, so nothing was saved." });
  });

  test("nothing in a script, style, textarea, title or template is an element to edit", () => {
    const html = "<script>var a='<p>x</p>'</script><style>p{}</style><textarea>t</textarea><template><p>in</p></template><title>T</title><p>out</p>";
    expect(giveIds(html).given).toBe(1);
  });
});
