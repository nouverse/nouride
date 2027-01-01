/**
 * An agent's side of its artifacts (`routes/artifact-agent.ts`, `artifact-check.ts`, `cli/commands/artifact.ts`): the
 * link from the dashboard's one builder, or the page's path where there is no public address; the ids given, so the
 * first open writes nothing; the path held to the agent's own folder on the real path; and the engine's check, whose
 * findings never refuse the page.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { COMMAND_ALIASES } from "@nouride/cli-kit";
import { registerArtifactAgentRoutes } from "@/modules/web/control/routes/artifact-agent.ts";
import { checkArtifact } from "@/modules/web/control/artifact-check.ts";
import { artifact } from "../../../cli/src/commands/artifact.ts";
import { GRAMMAR } from "../../../cli/src/grammar.ts";

const PAGE = '<!doctype html><meta name="viewport" content="width=device-width"><h1>Menu</h1><p data-computed="scripts/count.py">Items: 2</p>';

let root: string;
let nova: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "artifact-agent-"));
  nova = join(root, "disk/workspace/private/nova");
  mkdirSync(join(nova, "artifacts/menu/scripts"), { recursive: true });
  mkdirSync(join(root, "disk/workspace/private/rex/artifacts/x"), { recursive: true });
  mkdirSync(join(root, "data"));
  writeFileSync(join(nova, "artifacts/menu/index.html"), PAGE);
  writeFileSync(join(nova, "artifacts/menu/scripts/count.py"), "print(2)\n");
  writeFileSync(join(root, "disk/workspace/private/rex/artifacts/x/index.html"), "<p>rex</p>");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function app(publicUrl = "https://agents.example.com") {
  const control = new Hono<{ Variables: { principal: unknown } }>();
  // The command line's token: the admin's principal; the agent is named in the body, from the `nouride` tool.
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "token", actor: "cli", role: "admin" });
    await next();
  });
  const agents: Record<string, { config: { enabled: boolean } }> = { nova: { config: { enabled: true } }, rex: { config: { enabled: true } } };
  registerArtifactAgentRoutes(control as never, {
    registry: { get: (id: string) => agents[id] },
    secrets: { knownValues: () => ({}) },
    audit: { record: () => {} },
    ctx: { configSource: join(root, "config.toml"), config: { people: [], dashboard: { publicUrl }, daemon: { dataDir: join(root, "data"), workspaceDir: join(root, "disk/workspace") } } },
  } as never);
  const post = async (body: unknown) => {
    const res = await control.request("/artifacts/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const get = async (query: Record<string, string>, route = "check") => {
    const res = await control.request(`/artifacts/${route}?${new URLSearchParams(query)}`);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { post, get };
}

describe("artifact link", () => {
  test("the page's link from the one builder, the ids given so its first open writes nothing, and what the check found", async () => {
    const done = await app().post({ agent: "nova", path: "artifacts/menu/index.html" });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ link: "https://agents.example.com/dashboard/artifacts/nova/artifacts/menu/index.html", page: "/artifacts/nova/artifacts/menu/index.html", agent: "nova", path: "artifacts/menu/index.html", given: 2, textElements: 2, findings: [] });
    expect(readFileSync(join(nova, "artifacts/menu/index.html"), "utf8")).toMatch(/<h1 data-mid="[0-9a-z]{6}">Menu<\/h1>/);
    expect((await app().post({ agent: "nova", path: "artifacts/menu/index.html" })).body.given).toBe(0);
  });

  test("with no public address: no link, said so, and the page's path", async () => {
    const done = await app("").post({ agent: "nova", path: "artifacts/menu/index.html" });
    expect(done.body.link).toBeNull();
    expect(done.body.page).toBe("/artifacts/nova/artifacts/menu/index.html");
    expect(String(done.body.plain)).toContain("no public address is set, so there is no link to send");
  });

  test("held to the agent's own folder: another agent's page, a way up, and a link out are refused", async () => {
    const { post } = app();
    expect((await post({ agent: "nova", path: join(root, "disk/workspace/private/rex/artifacts/x/index.html") })).status).toBe(403);
    expect((await post({ agent: "nova", path: "../rex/artifacts/x/index.html" })).status).toBe(400);
    symlinkSync(join(root, "disk/workspace/private/rex/artifacts/x"), join(nova, "artifacts/rex"));
    const out = await post({ agent: "nova", path: "artifacts/rex/index.html" });
    expect(out.status).toBe(403);
    expect(readFileSync(join(root, "disk/workspace/private/rex/artifacts/x/index.html"), "utf8")).toBe("<p>rex</p>");
  });

  test("from a terminal, with no agent named: a whole path in an agent's folder names the agent; a relative one is refused", async () => {
    const { post } = app();
    expect((await post({ path: join(nova, "artifacts/menu/index.html") })).body).toMatchObject({ agent: "nova", path: "artifacts/menu/index.html" });
    expect((await post({ path: "artifacts/menu/index.html" })).status).toBe(400);
  });
});

describe("what a page is called, and whether it changed", () => {
  test("its title as words, and a hash of its bytes that changes with a write and with nothing else", async () => {
    writeFileSync(join(nova, "artifacts/menu/index.html"), "<!doctype html><title>Pempek  Cek &amp; Ayu</title><h1>Menu</h1>");
    const first = await app().get({ agent: "nova", path: "artifacts/menu/index.html" }, "about");
    expect(first).toMatchObject({ status: 200, body: { title: "Pempek Cek & Ayu" } });
    expect((await app().get({ agent: "nova", path: "artifacts/menu/index.html" }, "about")).body.sha256).toBe(first.body.sha256);
    writeFileSync(join(nova, "artifacts/menu/index.html"), "<!doctype html><title>Pempek Cek Ayu</title><h1>Menu, pedas</h1>");
    expect((await app().get({ agent: "nova", path: "artifacts/menu/index.html" }, "about")).body.sha256).not.toBe(first.body.sha256);
    // A document's is its first heading, without what closes it.
    writeFileSync(join(nova, "artifacts/menu/index.md"), "Intro.\n\n## **C#** for cooks ##\n\nWords.\n");
    expect((await app().get({ agent: "nova", path: "artifacts/menu/index.md" }, "about")).body.title).toBe("C# for cooks");
    rmSync(join(nova, "artifacts/menu/index.md"));
    // A page with no title of its own is named by its folder on the card.
    writeFileSync(join(nova, "artifacts/menu/index.html"), "<h1>Menu</h1>");
    expect((await app().get({ agent: "nova", path: "artifacts/menu/index.html" }, "about")).body.title).toBeNull();
  });

  test("a hash of the picture its skill drew beside it, which changes with the picture; none where none is or it is no PNG", async () => {
    const about = async () => (await app().get({ agent: "nova", path: "artifacts/menu/index.html" }, "about")).body.picture;
    expect(await about()).toBeNull();
    const png = (last: number) => {
      const bytes = new Uint8Array(33);
      bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
      new DataView(bytes.buffer).setUint32(16, 1440);
      new DataView(bytes.buffer).setUint32(20, 900);
      bytes[32] = last;
      return bytes;
    };
    writeFileSync(join(nova, "artifacts/menu/preview.png"), png(1));
    const first = await about();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(nova, "artifacts/menu/preview.png"), png(2));
    expect(await about()).not.toBe(first);
    writeFileSync(join(nova, "artifacts/menu/preview.png"), "<svg onload='x'/>");
    expect(await about()).toBeNull();
  });

  test("held as every read of a page is: another agent's, a way up, a page that is not there", async () => {
    expect((await app().get({ agent: "nova", path: "../rex/artifacts/x/index.html" }, "about")).status).not.toBe(200);
    expect((await app().get({ agent: "nova", path: "artifacts/gone/index.html" }, "about")).status).toBe(404);
  });
});

describe("the engine's check", () => {
  test("what a page's policy will refuse is each found, and the page still opens: another host, the address's root, out of the folder, a socket", () => {
    const html = [
      '<script src="https://cdn.example.com/chart.js"></script><link rel="stylesheet" href="//cdn.example.com/x.css"><img src="/dashboard/logo.png"><img src="../other/pic.png">',
      "<h1>Sales</h1><canvas></canvas><div id=\"list\"></div>",
      "<script>fetch('https://api.example.com/x');fetch('/api/control/users');new WebSocket('wss://x')</script>",
      '<p data-computed="scripts/gone.py">42</p>',
    ].join("");
    const check = checkArtifact(html, "artifacts/sales");
    expect(check.textElements).toBe(2);
    expect(check.findings).toEqual([
      "<script> loads https://cdn.example.com/chart.js: nothing from another host is loaded on an artifact's page. Keep the file in the artifact's folder (a library in lib/) and name it by its path there.",
      "<link> loads //cdn.example.com/x.css: nothing from another host is loaded on an artifact's page. Keep the file in the artifact's folder (a library in lib/) and name it by its path there.",
      "<img> loads /dashboard/logo.png: a page loads only the files of its own folder. Name it by its path there.",
      "<img> loads ../other/pic.png: a page loads only the files of its own folder. Name it by its path there.",
      "A script asks another host or opens a socket: nothing but the page's own folder answers, so what it asks for never comes. Keep the data in the folder (data/orders.json) and fetch it from there.",
      "A script fetches from the address's root (a path that starts with /): a page reads only the files of its own folder. Name the file by its path there, as in fetch('data/orders.json').",
    ]);
    expect(check.computed).toEqual([{ named: "scripts/gone.py", paths: ["artifacts/sales/scripts/gone.py", "scripts/gone.py"] }]);
  });

  test("a mini app is nothing to find: a library, a stylesheet and a picture of its folder, a fetch of its own data, a canvas, an element a script fills", () => {
    const html = [
      '<link rel="stylesheet" href="lib/site.css"><script src="lib/chart.umd.min.js?v=2"></script><link rel="preconnect" href="https://example.com">',
      '<h1>Sales</h1><canvas id="chart"></canvas><div id="list"></div><img src="./pics/my%20logo.png"><img src="data:image/png;base64,AA"><a href="second.html">next</a>',
      "<script>fetch('data/orders.json').then(r=>r.json()).then(d=>{document.getElementById('list').textContent=d})</script>",
    ].join("");
    const check = checkArtifact(html, "artifacts/sales");
    expect(check.findings).toEqual([]);
    expect(check.loads).toEqual([
      { named: "lib/site.css", path: "artifacts/sales/lib/site.css" },
      { named: "lib/chart.umd.min.js?v=2", path: "artifacts/sales/lib/chart.umd.min.js" },
      { named: "./pics/my%20logo.png", path: "artifacts/sales/pics/my logo.png" },
    ]);
  });

  test("a page drawn wholly by its script has no words of its own; a plain page has nothing to say", () => {
    expect(checkArtifact('<div id="app"></div><script>render()</script>', "").findings).toContain("The page has no words of its own to edit: its content is all drawn by its scripts, or there is none.");
    expect(checkArtifact('<h1>Hi</h1><a href="https://example.com">out</a><img src="data:image/png;base64,AA">', "").findings).toEqual([]);
  });

  test("a file the page loads is looked for in its folder, as the agent: there, nothing said; not there, said by the name the page gave it", async () => {
    const { get } = app();
    const page = join(nova, "artifacts/menu/index.html");
    writeFileSync(page, `${readFileSync(page, "utf8")}<script src="lib/chart.js"></script><link rel="stylesheet" href="lib/site.css">`);
    mkdirSync(join(nova, "artifacts/menu/lib"), { recursive: true });
    writeFileSync(join(nova, "artifacts/menu/lib/chart.js"), "var chart=1");
    expect((await get({ agent: "nova", path: "artifacts/menu/index.html" })).body.findings).toEqual(["The page loads lib/site.css, which is not in its folder: nothing is loaded there."]);
    writeFileSync(join(nova, "artifacts/menu/lib/site.css"), "p{}");
    expect((await get({ agent: "nova", path: "artifacts/menu/index.html" })).body.findings).toEqual([]);
  });

  test("a file that is there and of a kind a page is not given is said: the folder's address would answer it as not there", async () => {
    const { get } = app();
    const page = join(nova, "artifacts/menu/index.html");
    writeFileSync(page, `${readFileSync(page, "utf8")}<script src="lib/tool.exe"></script><img src="pic.webp">`);
    mkdirSync(join(nova, "artifacts/menu/lib"), { recursive: true });
    writeFileSync(join(nova, "artifacts/menu/lib/tool.exe"), "MZ");
    writeFileSync(join(nova, "artifacts/menu/pic.webp"), "RIFF");
    expect((await get({ agent: "nova", path: "artifacts/menu/index.html" })).body.findings).toEqual(["lib/tool.exe is a kind of file a page is not given (its name says no type a page uses): it is not loaded."]);
  });

  test("a file whose name says a credential is kept in it is said: it is there, and its address answers it as not there", async () => {
    const { get } = app();
    const page = join(nova, "artifacts/menu/index.html");
    writeFileSync(page, `${readFileSync(page, "utf8")}<link rel="stylesheet" href="lib/design-tokens.css"><script src="lib/api-keys.js"></script>`);
    mkdirSync(join(nova, "artifacts/menu/lib"), { recursive: true });
    writeFileSync(join(nova, "artifacts/menu/lib/design-tokens.css"), ":root{--ink:#111}");
    writeFileSync(join(nova, "artifacts/menu/lib/api-keys.js"), "export {}");
    // A design's colours are no such file: the page is given them, and nothing is said.
    expect((await get({ agent: "nova", path: "artifacts/menu/index.html" })).body.findings).toEqual([
      "lib/api-keys.js is never given to a page: its name says a key, a password or a token is kept in it. Give the file another name, and load it by that.",
    ]);
  });

  test("a computed figure's script looked for in the folder, as the agent: there, nothing said; gone, said", async () => {
    const { get } = app();
    expect((await get({ agent: "nova", path: "artifacts/menu/index.html" })).body.findings).toEqual([]);
    rmSync(join(nova, "artifacts/menu/scripts/count.py"));
    expect((await get({ agent: "nova", path: "artifacts/menu/index.html" })).body.findings).toEqual(["data-computed names scripts/count.py, which is not in the folder."]);
  });
});

describe("the command", () => {
  test("names the agent from the nouride tool's variable and has no flag for another", async () => {
    const sent: { path: string; body: unknown }[] = [];
    const client = { post: async (path: string, body: unknown) => (sent.push({ path, body }), { link: "https://x/dashboard/artifacts/nova/a/index.html", page: "/artifacts/nova/a/index.html", agent: "nova", path: "a/index.html", given: 0, textElements: 1, findings: [] }) };
    const was = process.env.NOURIDE_AGENT_ID;
    process.env.NOURIDE_AGENT_ID = "nova";
    const log = console.log;
    console.log = () => {};
    try {
      await artifact(client as never, ["link", "a/index.html"]);
    } finally {
      console.log = log;
      if (was === undefined) delete process.env.NOURIDE_AGENT_ID;
      else process.env.NOURIDE_AGENT_ID = was;
    }
    expect(sent).toEqual([{ path: "/artifacts/link", body: { path: "a/index.html", agent: "nova" } }]);
    // No flag at all: not `--agent`, not `--chat`, as `cron` and `update` have.
    expect(GRAMMAR.artifact).toEqual({ forms: { "": [], link: [], check: [] } });
    expect(COMMAND_ALIASES.artifacts).toBe("artifact");
  });
});
