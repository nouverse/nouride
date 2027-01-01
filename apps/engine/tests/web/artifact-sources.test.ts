/**
 * An artifact's sources for its panel (`routes/artifact-sources.ts`, `artifact-sources.ts`, `artifact-table.ts`):
 * `sources.json` beside the page with each thing wrong said in words, who may read it, the first rows of a listed data
 * file with the file's own count, a CSV's quotes, a file not listed or climbing out refused, a stored secret hidden,
 * and the findings `nouride artifact check` gains.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { registerArtifactAgentRoutes } from "@/modules/web/control/routes/artifact-agent.ts";
import { registerArtifactSourcesRoutes } from "@/modules/web/control/routes/artifact-sources.ts";

const PAGE = '<!doctype html><meta name="viewport" content="width=device-width"><h1>Report</h1><strong data-source="revenue">Rp 600</strong>';
const SECRET = "tok_live_abcdefghijklmnop123456";

const GOOD = {
  files: [{ path: "data/orders.csv", rows: 3, columns: ["receipt", "item", "total"] }],
  calculations: [
    { id: "revenue", name: "Revenue", from: "data/orders.csv", rows: 3, result: "Rp 600", how: "SELECT SUM(total) FROM orders" },
    { id: "average", name: "Average", uses: ["revenue"], result: "Rp 200", how: "600 ÷ 3" },
  ],
};
const ORDERS = 'receipt,item,total\nK-1,"Kopi, susu",100\nK-2,"Say ""hi""",200\nK-3,"two\nlines",300\n';

let root: string;
let nova: string;
let menu: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "artifact-sources-"));
  nova = join(root, "workspace/private/nova");
  menu = join(nova, "artifacts/menu");
  mkdirSync(join(menu, "data"), { recursive: true });
  mkdirSync(join(root, "workspace/private/rex/artifacts/x"), { recursive: true });
  mkdirSync(join(root, "data"));
  writeFileSync(join(menu, "index.html"), PAGE);
  writeFileSync(join(menu, "data/orders.csv"), ORDERS);
  writeFileSync(join(nova, "outside.html"), "<p>x</p>");
  writeFileSync(join(menu, "sources.json"), JSON.stringify(GOOD));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const PAGE_PATH = "artifacts/menu/index.html";

function app(role: "admin" | "viewer" = "admin") {
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role });
    await next();
  });
  const agents: Record<string, { config: { enabled: boolean } }> = { nova: { config: { enabled: true } }, rex: { config: { enabled: true } } };
  const deps = {
    registry: { get: (id: string) => agents[id] },
    secrets: { knownValues: () => ({ API_TOKEN: SECRET }) },
    audit: { record: () => {} },
    ctx: { configSource: join(root, "config.toml"), config: { people: [], dashboard: { publicUrl: "" }, daemon: { dataDir: join(root, "data"), workspaceDir: join(root, "workspace") } } },
  } as never;
  registerArtifactSourcesRoutes(control as never, deps);
  registerArtifactAgentRoutes(control as never, deps);
  const get = async (route: string, query: Record<string, string>) => {
    const res = await control.request(`/artifacts/${route}?${new URLSearchParams(query)}`);
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  return {
    sources: (path = PAGE_PATH, agent = "nova") => get("sources", { agent, path }),
    rows: (file: string, path = PAGE_PATH) => get("sources/rows", { agent: "nova", path, file }),
    check: () => get("check", { agent: "nova", path: PAGE_PATH }),
  };
}

const write = (value: unknown) => writeFileSync(join(menu, "sources.json"), typeof value === "string" ? value : JSON.stringify(value));

describe("sources.json", () => {
  test("a good one is answered as it is written, with each file's size and presence from the file itself", async () => {
    const { status, body } = await app().sources();
    expect(status).toBe(200);
    expect(body.problems).toEqual([]);
    expect(body.files).toEqual([{ path: "data/orders.csv", rows: 3, columns: ["receipt", "item", "total"], bytes: ORDERS.length, there: true }]);
    expect(body.calculations).toEqual(GOOD.calculations);
  });

  test("none beside the page: 404 and one plain line", async () => {
    rmSync(join(menu, "sources.json"));
    expect(await app().sources()).toMatchObject({ status: 404, body: { plain: "This artifact names no sources." } });
  });

  test("not JSON, or the wrong shape: said, with nothing drawn", async () => {
    write("{ not json");
    expect((await app().sources()).body).toEqual({ files: [], calculations: [], problems: ["sources.json is not valid JSON."] });
    write({ files: [] });
    const shape = (await app().sources()).body;
    expect(shape.files).toEqual([]);
    expect(shape.problems[0]).toContain('"files" list and a "calculations" list');
  });

  test("a file named that is not in the folder is said, and listed as not there", async () => {
    write({ files: [{ path: "data/gone.csv", rows: 5, columns: ["a"] }], calculations: [] });
    const { body } = await app().sources();
    expect(body.files).toEqual([{ path: "data/gone.csv", rows: 5, columns: ["a"], bytes: 0, there: false }]);
    expect(body.problems).toEqual(["data/gone.csv is named, but it is not in the artifact's folder."]);
  });

  test("a calculation from a file not listed, and one that uses an id that is not there, are each said", async () => {
    write({
      files: GOOD.files,
      calculations: [
        { id: "a", name: "A", from: "data/other.csv", result: "1", how: "x" },
        { id: "b", name: "B", uses: ["nope"], result: "2", how: "y" },
      ],
    });
    expect((await app().sources()).body.problems).toEqual([
      "The calculation a is from data/other.csv, which is not in the files listed.",
      "The calculation b uses nope, which is not one of the calculations.",
    ]);
  });

  test("a path outside data/, one that climbs, and a file that is neither CSV nor JSON are each said and left out", async () => {
    write({
      files: [
        { path: "orders.csv", rows: 1, columns: [] },
        { path: "data/../index.html", rows: 1, columns: [] },
        { path: "data/notes.txt", rows: 1, columns: [] },
      ],
      calculations: [],
    });
    const { body } = await app().sources();
    expect(body.files).toEqual([]);
    expect(body.problems).toEqual([
      "orders.csv is not in data/ beside the page: a data file is a CSV or JSON file under data/.",
      "data/../index.html is not a plain path inside data/: a data file is a CSV or JSON file under data/.",
      "data/notes.txt is not a CSV or JSON file: a data file is a CSV or JSON file under data/.",
    ]);
  });

  test("a missing field, a duplicate id and a file listed twice are said", async () => {
    write({
      files: [...GOOD.files, ...GOOD.files, { path: "data/b.csv", columns: [] }],
      calculations: [{ id: "x", name: "X", result: "1", how: "h" }, { id: "x", name: "X2", result: "2", how: "h" }, { id: "y", name: "Y" }],
    });
    const { body } = await app().sources();
    expect(body.problems).toContain("data/orders.csv is listed twice.");
    expect(body.problems).toContain("data/b.csv says no number of rows.");
    expect(body.problems).toContain("Two calculations are called x.");
    expect(body.problems).toContain("The calculation y has no result.");
    expect(body.problems).toContain("The calculation y says no how.");
  });

  test("larger than 1 MB: not read, and said", async () => {
    write(JSON.stringify({ files: [], calculations: [], pad: "x".repeat(1024 * 1024) }));
    expect((await app().sources()).body.problems).toEqual(["sources.json is larger than 1 MB: it lists figures, so it is not read."]);
  });

  test("a stored secret in a name, a result, a how or a column is hidden", async () => {
    write({ files: [{ path: "data/orders.csv", rows: 3, columns: [SECRET] }], calculations: [{ id: "k", name: SECRET, result: SECRET, how: `use ${SECRET}` }] });
    const text = JSON.stringify((await app().sources()).body);
    expect(text).not.toContain(SECRET);
    expect(text).toContain("[REDACTED:API_TOKEN]");
  });
});

describe("who may read it", () => {
  test("a viewer reads the sources and the rows of an artifact under artifacts/", async () => {
    const viewer = app("viewer");
    expect((await viewer.sources()).status).toBe(200);
    expect((await viewer.rows("data/orders.csv")).status).toBe(200);
  });

  test("a page of an agent's folder outside artifacts/ is an admin's alone, and it is a folder of that one page: nothing beside it is its sources", async () => {
    writeFileSync(join(nova, "sources.json"), JSON.stringify({ files: [], calculations: [] }));
    expect((await app("viewer").sources("outside.html")).status).toBe(403);
    expect(await app("admin").sources("outside.html")).toMatchObject({ status: 404, body: { plain: "This artifact names no sources." } });
  });

  test("a page that is not there, or an agent that is not: 404", async () => {
    expect((await app().sources("artifacts/menu/gone.html")).status).toBe(404);
    expect((await app().sources(PAGE_PATH, "ghost")).status).toBe(404);
  });
});

describe("the first rows of a data file", () => {
  test("a CSV's quotes: a comma, a doubled quote and a line break inside quotes stay in their field", async () => {
    const { status, body } = await app().rows("data/orders.csv");
    expect(status).toBe(200);
    expect(body).toEqual({
      columns: ["receipt", "item", "total"],
      rows: [["K-1", "Kopi, susu", "100"], ["K-2", 'Say "hi"', "200"], ["K-3", "two\nlines", "300"]],
      total: 3,
      shown: 3,
    });
  });

  test("a CRLF file with a BOM and no final newline reads the same", async () => {
    writeFileSync(join(menu, "data/orders.csv"), "﻿a,b\r\n1,2\r\n3,4");
    expect((await app().rows("data/orders.csv")).body).toEqual({ columns: ["a", "b"], rows: [["1", "2"], ["3", "4"]], total: 2, shown: 2 });
  });

  test("capped at 200 rows with the true total", async () => {
    writeFileSync(join(menu, "data/orders.csv"), `n\n${Array.from({ length: 1234 }, (_, i) => i).join("\n")}\n`);
    const { body } = await app().rows("data/orders.csv");
    expect(body.rows).toHaveLength(200);
    expect(body.shown).toBe(200);
    expect(body.total).toBe(1234);
    expect(body.rows[199]).toEqual(["199"]);
  });

  test("a JSON file: a list of objects, or an object holding one list; values as text", async () => {
    write({ files: [{ path: "data/a.json", rows: 2, columns: ["name", "price"] }, { path: "data/b.json", rows: 1, columns: [] }, { path: "data/c.json", rows: 1, columns: [] }], calculations: [] });
    writeFileSync(join(menu, "data/a.json"), JSON.stringify([{ name: "Mie", price: 15000 }, { name: "Teh", price: null, tag: { a: 1 } }]));
    writeFileSync(join(menu, "data/b.json"), JSON.stringify({ menu: [{ name: "Es" }] }));
    writeFileSync(join(menu, "data/c.json"), JSON.stringify([1, 2]));
    expect((await app().rows("data/a.json")).body).toEqual({ columns: ["name", "price", "tag"], rows: [["Mie", "15000", ""], ["Teh", "", '{"a":1}']], total: 2, shown: 2 });
    expect((await app().rows("data/b.json")).body).toMatchObject({ columns: ["name"], total: 1 });
    expect(await app().rows("data/c.json")).toMatchObject({ status: 422 });
  });

  test("a file that sources.json does not list is refused, though it is in the folder", async () => {
    writeFileSync(join(menu, "data/secret.csv"), "a\n1\n");
    expect((await app().rows("data/secret.csv")).status).toBe(403);
    expect((await app().rows("index.html")).status).toBe(403);
  });

  test("a path that climbs out is refused, listed or not", async () => {
    write({ files: [{ path: "data/../../rex/artifacts/x/index.html", rows: 1, columns: [] }, ...GOOD.files], calculations: [] });
    expect((await app().rows("data/../../rex/artifacts/x/index.html")).status).toBe(403);
    expect((await app().rows("../sources.json")).status).toBe(403);
  });

  test("a listed file that is a link out of the folder is not read", async () => {
    writeFileSync(join(root, "workspace/private/rex/artifacts/x/leak.csv"), "a\nsecret\n");
    symlinkSync(join(root, "workspace/private/rex/artifacts/x/leak.csv"), join(menu, "data/leak.csv"));
    write({ files: [{ path: "data/leak.csv", rows: 1, columns: ["a"] }], calculations: [] });
    expect((await app().rows("data/leak.csv")).status).toBe(404);
  });

  test("a listed file that is not in the folder: 404; no sources.json: 404", async () => {
    write({ files: [{ path: "data/gone.csv", rows: 1, columns: [] }], calculations: [] });
    expect((await app().rows("data/gone.csv")).status).toBe(404);
    rmSync(join(menu, "sources.json"));
    expect((await app().rows("data/orders.csv")).status).toBe(404);
  });

  test("a stored secret in a cell or a column is hidden", async () => {
    writeFileSync(join(menu, "data/orders.csv"), `receipt,${SECRET}\nK-1,${SECRET}\n`);
    const text = JSON.stringify((await app().rows("data/orders.csv")).body);
    expect(text).not.toContain(SECRET);
    expect(text).toContain("[REDACTED:API_TOKEN]");
  });
});

describe("the check", () => {
  test("a sources.json that names what is not there is a finding of nouride artifact check; a good one adds none", async () => {
    expect((await app().check()).body.findings).toEqual([]);
    write({ files: [{ path: "data/gone.csv", rows: 5, columns: ["a"] }], calculations: [] });
    expect((await app().check()).body.findings).toEqual(["data/gone.csv is named, but it is not in the artifact's folder."]);
  });

  test("no sources.json adds no finding", async () => {
    rmSync(join(menu, "sources.json"));
    expect((await app().check()).body.findings).toEqual([]);
  });
});
