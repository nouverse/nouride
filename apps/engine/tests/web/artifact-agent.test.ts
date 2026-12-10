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
import { registerArtifactAgentRoutes } from "@/modules/web/control/routes/artifact-agent.ts";
import { checkArtifact } from "@/modules/web/control/artifact-check.ts";
import { artifact } from "../../../cli/src/commands/artifact.ts";
import { COMMAND_ALIASES, GRAMMAR } from "../../../cli/src/grammar.ts";

const PAGE = '<!doctype html><meta name="viewport" content="width=device-width"><h1>Menu</h1><p data-computed="scripts/count.py">Items: 2</p>';

let root: string;
let nova: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "artifact-agent-"));
  nova = join(root, "workspace/private/nova");
  mkdirSync(join(nova, "artifacts/menu/scripts"), { recursive: true });
  mkdirSync(join(root, "workspace/private/rex/artifacts/x"), { recursive: true });
  mkdirSync(join(root, "data"));
  writeFileSync(join(nova, "artifacts/menu/index.html"), PAGE);
  writeFileSync(join(nova, "artifacts/menu/scripts/count.py"), "print(2)\n");
  writeFileSync(join(root, "workspace/private/rex/artifacts/x/index.html"), "<p>rex</p>");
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
    ctx: { configSource: join(root, "config.toml"), config: { people: [], dashboard: { publicUrl }, daemon: { dataDir: join(root, "data") } } },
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
    expect((await post({ agent: "nova", path: join(root, "workspace/private/rex/artifacts/x/index.html") })).status).toBe(403);
    expect((await post({ agent: "nova", path: "../rex/artifacts/x/index.html" })).status).toBe(400);
    symlinkSync(join(root, "workspace/private/rex/artifacts/x"), join(nova, "artifacts/rex"));
    const out = await post({ agent: "nova", path: "artifacts/rex/index.html" });
    expect(out.status).toBe(403);
    expect(readFileSync(join(root, "workspace/private/rex/artifacts/x/index.html"), "utf8")).toBe("<p>rex</p>");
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
    // A page with no title of its own is named by its folder on the card.
    writeFileSync(join(nova, "artifacts/menu/index.html"), "<h1>Menu</h1>");
    expect((await app().get({ agent: "nova", path: "artifacts/menu/index.html" }, "about")).body.title).toBeNull();
  });

  test("held as every read of a page is: another agent's, a way up, a page that is not there", async () => {
    expect((await app().get({ agent: "nova", path: "../rex/artifacts/x/index.html" }, "about")).status).not.toBe(200);
    expect((await app().get({ agent: "nova", path: "artifacts/gone/index.html" }, "about")).status).toBe(404);
  });
});

describe("the engine's check", () => {
  test("a page that is not one file with its words its own: each thing found, and the page still opens", () => {
    const html = [
      '<script src="https://cdn.example.com/chart.js"></script><link rel="stylesheet" href="style.css"><script src="app.js"></script>',
      "<h1>Sales</h1><canvas></canvas><div id=\"list\"></div>",
      "<script>fetch('/data.json').then(r=>r.json()).then(d=>{document.getElementById('list').textContent=d})</script>",
      '<p data-computed="scripts/gone.py">42</p>',
    ].join("");
    const check = checkArtifact(html, "artifacts/sales");
    expect(check.textElements).toBe(2);
    expect(check.findings.join("\n")).toContain("<script> loads https://cdn.example.com/chart.js: nothing from another host is fetched");
    expect(check.findings.join("\n")).toContain("<link> loads style.css beside the file");
    expect(check.findings.join("\n")).toContain("<script> loads app.js beside the file");
    expect(check.findings.join("\n")).toContain("A script fetches when the page loads");
    expect(check.findings.join("\n")).toContain("A <canvas> is drawn by a script");
    expect(check.findings.join("\n")).toContain("#list is empty until a script fills it");
    expect(check.computed).toEqual([{ named: "scripts/gone.py", paths: ["artifacts/sales/scripts/gone.py", "scripts/gone.py"] }]);
  });

  test("a page drawn wholly by its script has no words of its own; a plain page has nothing to say", () => {
    expect(checkArtifact('<div id="app"></div><script>render()</script>', "").findings).toContain("The page has no words of its own to edit: its content is all drawn by its scripts, or there is none.");
    expect(checkArtifact('<h1>Hi</h1><a href="https://example.com">out</a><img src="data:image/png;base64,AA">', "").findings).toEqual([]);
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
