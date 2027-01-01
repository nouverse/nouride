/**
 * An artifact's page and editing its words (`routes/artifacts.ts`, `artifact-edit.ts`, `artifact-html.ts`): ids given
 * once and kept, a save that changes exactly the edited words' bytes, words the agent changed meanwhile refused with
 * what the page says now, markup sent as words written as text, `changes.jsonl` and the audit, who may open what, the
 * previews answering only a frame, the edit page's policy and what it takes out, and a picture served from the page's
 * folder. The folder's own rules (what leaves it, each way's policy) are `artifact-policy.test.ts`'s.
 *
 * Run with no helper, where the daemon reads and writes as `get` and `put --under` would (`readUnder`, `writeUnder`):
 * the helper's own walk and its `--if-sha256` are `nouride-run/tests/get_under.rs`'s.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { FOLDER_PATH, mountArtifactFiles } from "@/modules/web/control/artifact-folder.ts";
import { registerArtifactRoutes } from "@/modules/web/control/routes/artifacts.ts";
import { registerPreviewRoutes } from "@/modules/web/control/routes/preview.ts";
import { giveIds, spliceEdits } from "@/modules/web/control/artifact-edit.ts";
import { attr, elements, tree, wordsOf } from "@/modules/web/control/artifact-html.ts";
import { headersFor } from "@/modules/web/server.ts";
import { noteHelperBehind } from "@/service/helper-drift.ts";
import { sha256Text } from "@nouride/runtime";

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
/** A PNG's head as its header says it: the signature, then IHDR with its width and height. */
const pngOf = (width: number, height: number, last = 0) => {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  bytes[32] = last;
  return bytes;
};
const PREVIEW = pngOf(1440, 900);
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

type Role = "admin" | "operator" | "viewer";

/** A page's frame, as these tests name it: the values the dashboard posts to `/artifacts/view`, written as a query. */
const VIEW = "view";

function app(role: Role = "admin", workspaceDir = join(root, "workspace")) {
  const control = new Hono<{ Variables: { principal: unknown } }>();
  /** The one signed-in person: who they are now, and whether their session still stands. */
  const person = { role, signedIn: true };
  const user = () => ({ id: "u-1", username: person.role, role: person.role, displayName: person.role === "admin" ? "Gading" : "Mira" });
  const users = { sessionByHash: (hash: string) => (person.signedIn && hash === sha256Text("s-1") ? { user: user(), device: false } : null) };
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: person.role, role: person.role, user: user() });
    await next();
  });
  const agents: Record<string, { config: { enabled: boolean } }> = { nova: { config: { enabled: true } }, off: { config: { enabled: false } } };
  const deps = {
    registry: { get: (id: string) => agents[id] },
    secrets: { knownValues: () => ({ SHOP_KEY: KEY }) },
    audit: { record: (row: { action: string; details?: unknown }) => void audited.push(row) },
    ctx: { configSource: join(root, "config.toml"), config: { people: [], daemon: { dataDir: join(root, "data"), workspaceDir } } },
    turns: { get: () => null },
    users,
  };
  registerPreviewRoutes(control as never, deps as never);
  registerArtifactRoutes(control as never, deps as never);
  mountArtifactFiles(control as never, () => "");
  /** The address the dashboard is given for the page's frame, asked with the person's session: `VIEW?agent=&path=[&channel=]`. */
  const address = (path: string, cookie = "nouride_session=s-1") => {
    const asked = Object.fromEntries(new URLSearchParams(path.slice(VIEW.length + 1)));
    return control.request("/artifacts/view", { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(asked) });
  };
  /**
   * As the dashboard and its frame go. A page (`VIEW?…`): its address asked for with the session, then that address
   * as the frame gets it, which holds no cookie. Anything else: a request with the session.
   */
  const get = async (path: string, dest = "iframe"): Promise<Response> => {
    if (!path.startsWith(`${VIEW}?`)) return await control.request(path, { headers: { cookie: "nouride_session=s-1", ...(dest ? { "sec-fetch-dest": dest } : {}) } });
    const answer = await address(path);
    return answer.status === 200 ? await control.request(((await answer.json()) as { src: string }).src, { headers: dest ? { "sec-fetch-dest": dest } : {} }) : answer;
  };
  const post = async (path: string, body: unknown) => {
    const res = await control.request(path, { method: "POST", headers: { "content-type": "application/json", cookie: "nouride_session=s-1" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  /** The page for editing as its frame gets it: the address the dashboard is given, then that address as a frame. */
  const edit = async (body: Record<string, unknown> = {}): Promise<Response> => {
    const res = await control.request("/artifacts/edit-view", { method: "POST", headers: { "content-type": "application/json", cookie: "nouride_session=s-1" }, body: JSON.stringify({ ...at, channel: "c".repeat(24), ...body }) });
    return res.status === 200 ? await framed(((await res.json()) as { src: string }).src, "") : res;
  };
  /** A frame's request. */
  const framed = (path: string, cookie = "nouride_session=s-1") => control.request(path, { headers: { "sec-fetch-dest": "iframe", ...(cookie ? { cookie } : {}) } });
  /** The address of a page's frame (`VIEW?…`), as the dashboard is given it; empty where it is refused. */
  const where = async (path: string, cookie?: string) => {
    const answer = await address(path, cookie);
    return answer.status === 200 ? ((await answer.json()) as { src: string }).src : "";
  };
  return { get, post, edit, person, agents, framed, where, raw: (path: string, headers: Record<string, string>) => control.request(path, { headers }) };
}

/** The shop's page as a frame gets it, and the address of its folder, which its policy names. */
async function shopPage(get: (path: string, dest?: string) => Promise<Response>): Promise<{ page: Response; folder: string }> {
  const page = await get(`${VIEW}?agent=nova&path=artifacts/shop/index.html`);
  const folder = /connect-src http:\/\/localhost(\/artifact\/[0-9a-f]{64}\/)/.exec(page.headers.get("content-security-policy") ?? "")?.[1] ?? "";
  return { page, folder };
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
    await app().get(`${VIEW}?agent=nova&path=artifacts/shop/index.html`);
    expect(file()).toBe(PAGE);
  });
});

describe("an install that keeps the workspace on another disk", () => {
  test("opens an artifact and saves an edit of it, as any other install does", async () => {
    renameSync(join(root, "workspace"), join(root, "disk"));
    folder = join(root, "disk/private/nova/artifacts/shop");
    const { get, post } = app("viewer", join(root, "disk"));
    expect((await get(`${VIEW}?agent=nova&path=artifacts/shop/index.html`)).status).toBe(200);
    await post("/artifacts/ids", at);
    const h1 = element("h1");
    expect((await post("/artifacts/edit", { ...at, edits: [{ id: h1.id, before: h1.words, after: ["Warm bread"] }] })).status).toBe(200);
    expect(file()).toContain("Warm bread");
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
    // The hash of the page as saved, the one `/artifacts/about` then reads: the page that saved knows the change as its own.
    expect(saved.body.sha256).toBe(sha256Text(file()));
    expect(saved.body.sha256).not.toBe(sha256Text(before));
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
    const { get, post, edit } = app();
    await post("/artifacts/ids", at);
    const secret = element("p", 1);
    const saved = await post("/artifacts/edit", { ...at, edits: [{ id: secret.id, before: secret.words, after: ["Key: none"] }] });
    expect(saved.status).toBe(422);
    expect(file()).toContain(KEY);
    expect(await (await get(`${VIEW}?agent=nova&path=artifacts/shop/index.html`)).text()).not.toContain(KEY);
    const page = await (await edit()).text();
    expect(page).not.toContain(KEY);
    expect(page).toContain(`data-mid="${secret.id}" data-nr-masked`);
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
    expect((await member.get(`${VIEW}?agent=nova&path=artifacts/shop/index.html`)).status).toBe(200);
    expect((await member.get(`${VIEW}?agent=nova&path=notes/report.html`)).status).toBe(403);
    expect((await member.post("/artifacts/ids", { agent: "nova", path: "notes/report.html" })).status).toBe(403);
    expect((await member.get(`${VIEW}?agent=off&path=artifacts/x/index.html`)).status).toBe(403);
    // A link under artifacts/ that leads out of it.
    symlinkSync(join(root, "workspace/private/nova/notes"), join(root, "workspace/private/nova/artifacts/notes"));
    expect((await member.get(`${VIEW}?agent=nova&path=artifacts/notes/report.html`)).status).toBe(403);
    const admin = app("admin");
    expect((await admin.get(`${VIEW}?agent=nova&path=notes/report.html`)).status).toBe(200);
  });

  test("no one opens a file out of the agent's folder, one that is not .html, or one the files listing hides", async () => {
    const admin = app("admin");
    symlinkSync(join(root, "data/secret.txt"), join(folder, "leak.html"));
    for (const path of ["../../../data/secret.txt", "artifacts/shop/leak.html", "artifacts/shop/logo.png", "artifacts/shop/.env.html", "/etc/passwd"]) {
      const answer = await admin.get(`${VIEW}?agent=nova&path=${encodeURIComponent(path)}`);
      expect(answer.status, path).toBeGreaterThanOrEqual(400);
      expect(await answer.text(), path).not.toContain("the daemon's own");
    }
    expect((await admin.get(`${VIEW}?agent=nobody&path=artifacts/shop/index.html`)).status).toBe(404);
  });

  test("a read the helper refused, where boot found the helper behind, says that and the way out, never 'not there'", async () => {
    // A link is what the daemon's own read refuses, as an older helper refuses a `get` it does not know.
    symlinkSync(join(folder, "index.html"), join(folder, "linked.html"));
    const admin = app("admin");
    const path = "artifacts/shop/linked.html";
    expect((await admin.get(`${VIEW}?agent=nova&path=${path}`)).status).toBe(404);
    noteHelperBehind({ serves: 1, asks: 2 });
    try {
      const page = await admin.get(`${VIEW}?agent=nova&path=${path}`);
      expect(page.status).toBe(424);
      expect(await page.text()).toContain("helper on this server is older than Nouride itself");
      const ids = await admin.post("/artifacts/ids", { agent: "nova", path });
      expect(ids.status).toBe(424);
      expect(String(ids.body.plain)).toContain("Whoever runs the server can bring it up to date");
      // A page that is not there is still that.
      expect((await admin.get(`${VIEW}?agent=nova&path=artifacts/shop/gone.html`)).status).toBe(404);
    } finally {
      noteHelperBehind(null);
    }
  });

  test("a viewer opens it but does not edit it", async () => {
    const viewer = app("viewer");
    expect((await viewer.get(`${VIEW}?agent=nova&path=artifacts/shop/index.html`)).status).toBe(200);
    expect((await viewer.edit()).status).toBe(403);
  });
});

describe("a folder stays open only while its opener still may open the page", () => {
  const SHOP = `${VIEW}?agent=nova&path=artifacts/shop/index.html`;
  const opened = (it: ReturnType<typeof app>, path = SHOP, cookie?: string) => it.where(path, cookie);

  test("a sign-out ends it, for the page and for a file beside it, and signing in again does not bring it back", async () => {
    const it = app();
    const page = await opened(it);
    expect(page).toStartWith(`${FOLDER_PATH}/`);
    const logo = page.replace(/index\.html$/, "logo.png");
    expect((await it.framed(page, "")).status).toBe(200);
    expect((await it.framed(logo, "")).status).toBe(200);
    const second = await opened(it);
    it.person.signedIn = false;
    expect((await it.framed(logo, "")).status).toBe(404);
    it.person.signedIn = true;
    expect((await it.framed(page, "")).status).toBe(404);
    expect((await it.framed(logo, "")).status).toBe(404);
    // One they opened and did not ask of while signed out stands: it is asked again of who they are now.
    expect((await it.framed(second, "")).status).toBe(200);
  });

  test("what was opened to edit ends when its opener may edit no more; what they opened to look at goes on", async () => {
    const it = app("operator");
    const edit = (await it.post("/artifacts/edit-view", { ...at, channel: "c".repeat(24) })).body.src as string;
    const look = await opened(it);
    expect((await it.framed(edit, "")).status).toBe(200);
    it.person.role = "viewer";
    expect((await it.framed(edit, "")).status).toBe(404);
    expect((await it.framed(look, "")).status).toBe(200);
  });

  test("an agent turned off ends it for anyone but an admin, and an agent removed for everyone", async () => {
    const member = app("operator");
    const theirs = await opened(member);
    const admin = app();
    const admins = await opened(admin);
    member.agents.nova!.config.enabled = false;
    expect((await member.framed(theirs, "")).status).toBe(404);
    admin.agents.nova!.config.enabled = false;
    expect((await admin.framed(admins, "")).status).toBe(200);
    delete admin.agents.nova;
    expect((await admin.framed(admins, "")).status).toBe(404);
  });

  test("a page taken out of the folder ends it", async () => {
    const it = app("operator");
    const page = await opened(it);
    rmSync(join(folder, "index.html"));
    expect((await it.framed(page.replace(/index\.html$/, "logo.png"), "")).status).toBe(404);
  });

  test("opened with a session nobody can be asked of again, it opens nothing", async () => {
    const it = app();
    for (const cookie of ["", "nouride_session=another"]) {
      const page = await opened(it, SHOP, cookie);
      expect(page, cookie).toStartWith(`${FOLDER_PATH}/`);
      expect((await it.framed(page, "")).status, cookie).toBe(404);
    }
  });
});

describe("only as a frame", () => {
  test("a page has no address a link could send a tab to: its own is a folder's, which answers a frame; the file and turn previews are sent to their page", async () => {
    const { get, post, framed, raw, where } = app();
    const view = await where(`${VIEW}?agent=nova&path=artifacts/shop/index.html`);
    const edit = (await post("/artifacts/edit-view", { ...at, channel: "c".repeat(24) })).body.src as string;
    for (const page of [view, edit]) {
      expect(page).toStartWith(`${FOLDER_PATH}/`);
      // The frame holds no cookie of the dashboard's, and needs none.
      expect((await framed(page, "")).status).toBe(200);
      expect((await raw(page, { "sec-fetch-dest": "document" })).status).toBe(404);
    }
    // The address is given to a POST with the session, never to a GET a page could be sent to.
    expect((await raw("/artifacts/view?agent=nova&path=artifacts/shop/index.html", { cookie: "nouride_session=s-1", "sec-fetch-dest": "iframe" })).status).toBe(404);
    expect((await raw("/preview/artifact?agent=nova&path=artifacts/shop/index.html", { cookie: "nouride_session=s-1", "sec-fetch-dest": "iframe" })).status).toBe(404);
    const fileTab = await get("/preview/file?path=workspace/private/nova/notes/report.html", "empty");
    expect(fileTab.status).toBe(302);
    expect(fileTab.headers.get("location")).toStartWith("/dashboard/view?src=%2Fpreview%2Ffile");
  });

  test("a request that says nothing of where it goes (a plain-http address, where a browser does not say) is served", async () => {
    const { get } = app();
    const answer = await get(`${VIEW}?agent=nova&path=artifacts/shop/index.html`, "");
    expect(answer.status).toBe(200);
  });
});

describe("the page for editing", () => {
  test("only the engine's script runs, by a nonce, first in the document; meta refresh, base and a link that is no stylesheet of its own taken out", async () => {
    const { post, edit } = app();
    writeFileSync(join(folder, "index.html"), PAGE.replace("<title>", '<link rel="preconnect" href="https://example.com"><link rel="stylesheet" href="https://example.com/x.css"><link rel="stylesheet" href="/dashboard/x.css"><title>'));
    await post("/artifacts/ids", at);
    const channel = "abc123".repeat(4);
    const answer = await edit({ channel });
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
    expect(html.match(/<link[^>]*>/g)).toEqual(['<link rel="stylesheet" href="x.css">']);
    expect(policy).toContain("connect-src 'none'");
    // The page's own script is there, but without the nonce it does not run.
    expect(html).toContain("<script>document.title = 'ran'</script>");
    // A second load is another nonce.
    const second = (await edit({ channel })).headers.get("content-security-policy");
    expect(second).not.toBe(policy);
    // A channel that is not one is refused, and opens nothing.
    for (const bad of ['x";alert(1)//', "", 7, null]) expect((await edit({ channel: bad })).status, String(bad)).toBe(400);
  });

  test("shown as it was drawn when the person left it running: the screen that was left, and only the file's words to edit", async () => {
    const { post, edit } = app();
    await post("/artifacts/ids", at);
    const [title, hours, total] = [element("h1"), element("p", 0), element("p", 2)];
    const before = file();
    // What a browser writes out after the page's script went to its second screen, counted a total, made a row, and
    // copied a heading: the file's page is none of that.
    const drawn = [
      '<!doctype html><html data-nr-scroll="0,340"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://example.com/"><base href="https://example.com/"><title>Shop</title></head><body class="screen-two">',
      `<h1 class="hero" hidden data-mid="${title.id}">Fresh   bread &amp; coffee</h1>`,
      `<p data-mid="${hours.id}">Open <b>daily</b> from 7</p>`,
      `<p data-computed="scripts/total.py" data-mid="${total.id}">Total: 97</p>`,
      '<p data-mid="zzzzzz">A row a script made</p>',
      `<h2 data-mid="${title.id}">Fresh   bread &amp; coffee</h2>`,
      '<canvas data-nr-drawn="data:image/png;base64,AAAA"></canvas>',
      "<script>document.title = 'ran'</script>",
      "</body></html>",
    ].join("\n");
    const answer = await edit({ shown: drawn });
    const html = await answer.text();
    const nonce = /script-src 'nonce-([0-9a-f]{48})'/.exec(answer.headers.get("content-security-policy")!)?.[1];
    expect(html).toStartWith(`<!doctype html>\n<script nonce="${nonce}">`);
    // The screen that was left: what the script hid, the class it set, where it was scrolled to, what a canvas drew.
    expect(html).toContain('<body class="screen-two">');
    expect(html).toContain(`<h1 class="hero" hidden data-mid="${title.id}">`);
    expect(html).toContain('data-nr-scroll="0,340"');
    expect(html).toContain('data-nr-drawn="data:image/png;base64,AAAA"');
    // Treated as the file is: nothing that sends the frame away, and the page's own script with no nonce.
    expect(html).not.toContain("http-equiv");
    expect(html).not.toContain("<base");
    expect(html).toContain("<script>document.title = 'ran'</script>");
    // Words that are the file's can be edited; words a script wrote, an element it made and a second one of an id cannot.
    expect(html).toContain(`<p data-mid="${hours.id}">Open`);
    expect(html).toContain(`data-mid="${total.id}" data-nr-scripted>Total: 97`);
    expect(html).toContain('<p data-mid="zzzzzz" data-nr-scripted>');
    expect(html).toContain(`<h2 data-mid="${title.id}" data-nr-scripted>`);
    // Counted in the page, after the engine's script: its own text names the mark too.
    expect(html.slice(html.indexOf("</script>")).match(/data-nr-scripted/g)).toHaveLength(3);

    // An edit of a word on that screen changes that word in the file as it loads, and nothing a script did.
    const saved = await post("/artifacts/edit", { ...at, edits: [{ id: hours.id, before: hours.words, after: ["Open ", " from 6"] }] });
    expect(saved.status).toBe(200);
    expect(file()).toBe(before.replace("</b> from 7", "</b> from 6"));
    // The words a script wrote are not the file's: an edit that names them is refused, and the file stays.
    const refused = await post("/artifacts/edit", { ...at, edits: [{ id: total.id, before: ["Total: 97"], after: ["Total: 100"] }] });
    expect(refused.status).toBe(409);
    expect(file()).toContain("Total: 42");
    expect(file()).not.toContain("screen-two");
  });

  test("a drawn page is one page's, an opener's newest, and never past a page's size", async () => {
    const { post, edit, framed } = app();
    writeFileSync(join(folder, "second.html"), "<!doctype html><p>the second page</p>");
    const first = (await post("/artifacts/edit-view", { ...at, channel: "c".repeat(24), shown: "<!doctype html><p>drawn once</p>" })).body.src as string;
    expect(await (await framed(first, "")).text()).toContain("drawn once");
    // Another page of the folder through the same address is the file's own.
    expect(await (await framed(first.replace(/index\.html$/, "second.html"), "")).text()).toContain("the second page");
    // Opened again, the older drawing is let go of: its address shows the file.
    expect(await (await edit({ shown: "<!doctype html><p>drawn twice</p>" })).text()).toContain("drawn twice");
    const again = await (await framed(first, "")).text();
    expect(again).not.toContain("drawn once");
    expect(again).toContain("Fresh   bread");
    expect((await edit({ shown: "x".repeat(2 * 1024 * 1024 + 1) })).status).toBe(413);
    expect((await edit({ shown: { html: "<p>x</p>" } })).status).toBe(400);
    expect((await edit({ path: "artifacts/shop/missing.html" })).status).toBe(404);
  });
});

describe("the page as it runs, with the dashboard's channel", () => {
  const SHOP = `${VIEW}?agent=nova&path=artifacts/shop/index.html`;

  test("the engine's script is first in it, with the channel and the page's own path; with no channel there is none", async () => {
    const { get, framed, where } = app();
    const channel = "abc123".repeat(4);
    const page = await get(`${SHOP}&channel=${channel}`);
    const html = await page.text();
    expect(html).toStartWith(`<!doctype html>\n<script>(function(){var CH="${channel}",PG="index.html",MAX=${2 * 1024 * 1024};`);
    expect(page.headers.get("content-security-policy")).toContain("script-src 'unsafe-inline'");
    // The page after it, whole.
    expect(html).toContain("</script>\n\n<html><head>");
    expect(html).toContain("<title>Shop</title>");
    expect(await (await get(SHOP)).text()).not.toContain("var CH=");
    for (const bad of ["x", 'x";alert(1)//', ""]) expect((await get(`${SHOP}&channel=${encodeURIComponent(bad)}`)).status, bad).toBe(400);

    // Another page of the folder, reached by a link: its own path, written so that no name ends the script.
    mkdirSync(join(folder, "more"));
    writeFileSync(join(folder, "more", 'a<b"c.html'), "<p>deep</p>");
    const to = await where(`${SHOP}&channel=${channel}`);
    const deep = await (await framed(to.replace(/index\.html$/, `more/${encodeURIComponent('a<b"c.html')}`), "")).text();
    expect(deep).toContain(String.raw`PG="more/a\u003cb\"c.html"`);
  });

  test("the server's table leaves a folder's answers their own policy and gives every preview the preview's", () => {
    expect(headersFor(`${FOLDER_PATH}/${"a".repeat(64)}/index.html`)["Content-Security-Policy"]).toBeUndefined();
    expect(headersFor(`${FOLDER_PATH}/${"a".repeat(64)}/index.html`)["X-Content-Type-Options"]).toBe("nosniff");
    expect(headersFor("/api/control/preview/file")["Content-Security-Policy"]).toStartWith("sandbox allow-scripts;");
  });
});

describe("pictures", () => {
  test("the page is served as it is written, and a picture beside it from its folder, as the type its name says", async () => {
    const { get } = app();
    const answer = await shopPage(get);
    expect(await answer.page.text()).toContain('<img src="logo.png" alt=""><img src="../../../secret.png"><img src="pic.svg">');
    const picture = await get(`${answer.folder}logo.png`, "image");
    expect(picture.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PNG);
    const svg = await get(`${answer.folder}pic.svg`, "image");
    expect(svg.headers.get("content-type")).toBe("image/svg+xml");
    // Opened by itself an SVG is nobody and runs nothing.
    expect(svg.headers.get("content-security-policy")).toStartWith("sandbox;");
  });
});

describe("the picture on the page's card", () => {
  test("preview.png beside the page, as the agent reads it, a PNG by its first bytes, sent as one and never as a page", async () => {
    writeFileSync(join(folder, "preview.png"), PREVIEW);
    const answer = await app("viewer").get("/artifacts/picture?agent=nova&path=artifacts/shop/index.html", "image");
    expect(answer.status).toBe(200);
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(PREVIEW);
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    expect(answer.headers.get("content-type")).toBe("image/png");
    // Under the dashboard's own headers: read as the type it is sent as, never sniffed as another.
    expect(headersFor("/api/control/artifacts/picture", "image/png")["X-Content-Type-Options"]).toBe("nosniff");
    // A small file whose header says 30000 by 30000 decodes to gigabytes in the tab that draws the card: refused.
    writeFileSync(join(folder, "preview.png"), pngOf(30000, 30000));
    expect((await app().get("/artifacts/picture?agent=nova&path=artifacts/shop/index.html", "image")).status).toBe(404);
    writeFileSync(join(folder, "preview.png"), pngOf(2400, 6000));
    expect((await app().get("/artifacts/picture?agent=nova&path=artifacts/shop/index.html", "image")).status).toBe(200);
    // HTML or an SVG named preview.png is not served from the dashboard's address: it could run there.
    for (const words of ["<!doctype html><script>alert(1)</script>", SVG]) {
      writeFileSync(join(folder, "preview.png"), words);
      expect((await app().get("/artifacts/picture?agent=nova&path=artifacts/shop/index.html", "image")).status).toBe(404);
    }
  });

  test("none where there is none, none for a page that is not in a folder of its own under artifacts/, none led out by a link", async () => {
    expect((await app().get("/artifacts/picture?agent=nova&path=artifacts/shop/index.html", "image")).status).toBe(404);
    writeFileSync(join(root, "workspace/private/nova/notes/preview.png"), PREVIEW);
    expect((await app("admin").get("/artifacts/picture?agent=nova&path=notes/report.html", "image")).status).toBe(404);
    writeFileSync(join(root, "workspace/private/secret.png"), PREVIEW);
    symlinkSync(join(root, "workspace/private/secret.png"), join(folder, "preview.png"));
    expect((await app().get("/artifacts/picture?agent=nova&path=artifacts/shop/index.html", "image")).status).toBe(404);
  });

  test("held as the page is: a member opens an enabled agent's artifacts only", async () => {
    writeFileSync(join(root, "workspace/private/off/artifacts/x/preview.png"), PREVIEW);
    expect((await app("operator").get("/artifacts/picture?agent=off&path=artifacts/x/index.html", "image")).status).toBe(403);
    expect((await app("operator").get("/artifacts/picture?agent=nova&path=../off/artifacts/x/index.html", "image")).status).toBeGreaterThanOrEqual(400);
  });
});

describe("the splice itself", () => {
  test("an entity the scanner does not know leaves the element with no id; a pre keeps its first newline", () => {
    const html = "<p>a &weird; b</p><pre>\nline</pre>";
    const ids = giveIds(html);
    expect(ids.given).toBe(1);
    // Nor is a tag or an entity known whose name every object has by itself.
    expect(elements(tree("<div><constructor><p>a</p></constructor></div>")).map((el) => el.tag.name)).toContain("p");
    expect(giveIds("<p>a &constructor; b</p>").given).toBe(0);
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
