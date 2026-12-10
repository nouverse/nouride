/**
 * Files put into the workspace from Files (`routes/system-upload.ts`, `upload-place.ts`, `writeUnder`): where they may
 * land, judged on the written and the real path; a credential's name refused before a byte is written; a name there
 * never replaced without asking; the size, the disk and an aborted body; an admin's alone; a row in the audit.
 *
 * Here the daemon writes, as it does where agents' commands run as its own user. Through the helper the same rules are
 * `put --under`'s at the moment of the write, tested against the real binary in `nouride-run/tests/put_under.rs`.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import type { SystemFolderListing } from "@nouride/wire";
import { runAgentCommandsThrough, writeUnder } from "@nouride/runtime";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { registerSystemRoutes } from "@/modules/web/control/routes/system.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";

const ACCOUNTS = {
  admin: { kind: "user", actor: "gading", role: "admin", user: { id: "u1", username: "gading", displayName: "", role: "admin" } },
  operator: { kind: "user", actor: "rina", role: "operator", user: { id: "u2", username: "rina", displayName: "", role: "operator" } },
} as const;

let top: string;
let root: string;
let app: Hono;
let as: keyof typeof ACCOUNTS = "admin";
const audited: { action: string; details?: Record<string, unknown> }[] = [];

const put = (path: string, content = "x") => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};
const upload = async (folder: string, name: string, bytes: string | Uint8Array, query = "") => {
  const body = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  const res = await app.request(`/system/files/upload?path=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}${query}`, { method: "POST", headers: { "content-length": String(body.byteLength), "content-type": "application/octet-stream" }, body });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const read = (path: string) => readFileSync(join(root, path), "utf8");
const names = (path: string) => readdirSync(join(root, path)).sort();

beforeAll(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "nr-upload-")));
  root = join(top, ".nouride");
  put("data/nouride.db", "the database");
  put("workspace/shared/reports/old.txt", "old");
  put("workspace/private/nix/notes.md", "mine");
  mkdirSync(join(root, "workspace/private/ghost"), { recursive: true });
  symlinkSync("../../data", join(root, "workspace/shared/x"));
  symlinkSync("../private/nix", join(root, "workspace/shared/into-nix"));
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = join(root, "data");
  config.daemon.workspaceDir = join(root, "workspace");
  const control = new Hono();
  control.use("*", async (c, next) => {
    (c as unknown as { set(key: string, value: unknown): void }).set("principal", ACCOUNTS[as]);
    await next();
  });
  registerSystemRoutes(control as unknown as ControlApp, {
    ctx: { config, configSource: join(root, "config.toml"), startedAt: Date.now() },
    secrets: { knownValues: () => ({}) },
    registry: { all: () => [{ config: { id: "nix" } }], everyId: () => new Set(["nix"]) },
    missions: { running: () => [] },
    jobs: { list: () => [] },
    audit: { record: (entry: (typeof audited)[number]) => audited.push(entry) },
  } as unknown as ControlDeps);
  app = control;
});
afterAll(() => rmSync(top, { recursive: true, force: true }));
beforeEach(() => {
  as = "admin";
  audited.length = 0;
});
afterEach(() => runAgentCommandsThrough(null));

describe("where a file may land", () => {
  test("in shared/ and a folder there, and in an agent's own folder: as given, a person's name kept whole", async () => {
    // A strict umask, so a mode left to it is told apart from the one asked for.
    const umask = process.umask(0o077);
    expect(await upload("workspace/shared", "laporan Q4 – final.pdf", "%PDF")).toEqual({ status: 201, body: { ok: true, path: "workspace/shared/laporan Q4 – final.pdf", bytes: 4, replaced: false } });
    expect(read("workspace/shared/laporan Q4 – final.pdf")).toBe("%PDF");
    expect((await upload("workspace/shared/reports", "q4.csv", "a,b")).status).toBe(201);
    expect((await upload("workspace/private/nix", "brief.md", "# brief")).status).toBe(201);
    // `0664` whatever the daemon's umask, so every agent reads and edits it in shared/.
    expect(statSync(join(root, "workspace/shared/reports/q4.csv")).mode & 0o777).toBe(0o664);
    process.umask(umask);
    expect(audited).toEqual([
      { action: "system_file_uploaded", actor: "gading", details: { path: "workspace/shared/laporan Q4 – final.pdf", bytes: 4, replaced: false } },
      { action: "system_file_uploaded", actor: "gading", details: { path: "workspace/shared/reports/q4.csv", bytes: 3, replaced: false } },
      { action: "system_file_uploaded", actor: "gading", details: { path: "workspace/private/nix/brief.md", bytes: 7, replaced: false } },
    ] as never);
  });

  test("never in workspace/ or private/ themselves, a private/<name> of no agent, a link out or across, or by ..", async () => {
    const before = names("workspace/private/nix");
    for (const folder of ["workspace", "workspace/private", "workspace/private/ghost", "workspace/shared/x", "workspace/shared/into-nix", "workspace/shared/../../data", "data", ""]) {
      expect([folder, (await upload(folder, "a.txt", "escaped")).status]).toEqual([folder, 403]);
    }
    expect(names("data")).toEqual(["nouride.db"]);
    expect(existsSync(join(root, "workspace/a.txt"))).toBe(false);
    expect(names("workspace/private/nix")).toEqual(before);
    expect(audited).toEqual([]);
  });

  test("the folder's listing says whether files may go in, and why not", async () => {
    const listed = async (path: string) => ((await (await app.request(`/system/files?path=${path}`)).json()) as SystemFolderListing).upload;
    expect(await listed("workspace/shared")).toEqual({ ok: true });
    expect(await listed("workspace/private/nix")).toEqual({ ok: true });
    expect(await listed("workspace")).toEqual({ ok: false, why: "Files go into shared/ or an agent's own folder in private/, or a folder in either." });
    expect(await listed("workspace/private")).toEqual({ ok: false, why: "Files go into shared/ or an agent's own folder in private/, or a folder in either." });
  });
});

describe("what is refused before a byte is written", () => {
  test("a credential's name, with the secret store named", async () => {
    for (const name of [".env", ".npmrc", "deploy.pem", "id_rsa"]) {
      const answer = await upload("workspace/shared", name, "SECRET=1");
      expect([name, answer.status, answer.body.reason]).toEqual([name, 422, "credential"]);
      expect(answer.body.plain).toContain("Keep it in the secret store");
      expect(existsSync(join(root, "workspace/shared", name))).toBe(false);
    }
  });

  test("a name that is no file's, one over the size, and an operator", async () => {
    for (const name of ["a/b", "..", "", "bad\u0001name"]) expect((await upload("workspace/shared", name, "x")).status).toBe(400);
    expect((await upload("workspace/shared", "huge.bin", new Uint8Array(100 * 1024 * 1024 + 1))).status).toBe(413);
    expect(existsSync(join(root, "workspace/shared/huge.bin"))).toBe(false);
    as = "operator";
    expect((await upload("workspace/shared", "op.txt", "x")).status).toBe(403);
    expect(existsSync(join(root, "workspace/shared/op.txt"))).toBe(false);
  });
});

describe("a name already there", () => {
  test("is not replaced without asking (409, nothing written), and is when asked", async () => {
    expect(await upload("workspace/shared/reports", "old.txt", "new")).toMatchObject({ status: 409, body: { reason: "exists", exists: ["old.txt"] } });
    expect(read("workspace/shared/reports/old.txt")).toBe("old");
    expect(await upload("workspace/shared/reports", "old.txt", "new", "&replace=1")).toMatchObject({ status: 201, body: { replaced: true } });
    expect(read("workspace/shared/reports/old.txt")).toBe("new");
    // A folder or a link at the name is never replaced, asked or not.
    expect((await upload("workspace/shared", "x", "over the link", "&replace=1")).status).toBe(409);
    expect(names("data")).toEqual(["nouride.db"]);
  });
});

describe("a name that appears while the file is still arriving", () => {
  test("is kept: the write itself refuses it, not only the check before", async () => {
    const target = join(root, "workspace/shared/reports/late.txt");
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("mine"));
      },
      pull(controller) {
        // After the check, before the file is put in place: somebody else's file of that name.
        writeFileSync(target, "theirs");
        controller.close();
      },
    });
    const answer = await writeUnder(null, { under: join(root, "workspace"), at: "shared/reports", name: "late.txt", mode: 0o664, replace: false, maxBytes: 1024 }, body);
    expect(answer).toEqual({ exists: true });
    expect(readFileSync(target, "utf8")).toBe("theirs");
    expect(names("workspace/shared/reports").filter((name) => name.includes("late.txt.put-"))).toEqual([]);
  });
});

describe("a body that ends badly", () => {
  test("leaves no file and no temp, through the daemon's own write", async () => {
    const folder = join(root, "workspace/shared/reports");
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("half of it"));
        controller.error(new Error("the connection dropped"));
      },
    });
    const answer = await writeUnder(null, { under: join(root, "workspace"), at: "shared/reports", name: "half.txt", mode: 0o664, replace: false, maxBytes: 1024 }, broken);
    expect(answer).toEqual({ refused: "the connection dropped" });
    expect(names("workspace/shared/reports").filter((name) => name.includes("half"))).toEqual([]);
    expect(existsSync(join(folder, "half.txt"))).toBe(false);
  });

  test("through the helper, kills its `put` before its stdin closes, so what it read is never put in place", async () => {
    // A stand-in `put` that, as the real one, puts the file in place only when its stdin ends.
    const into = join(root, "workspace/shared/reports/through.txt");
    runAgentCommandsThrough({ prefix: () => [], put: () => [], putUnder: () => ["/bin/sh", "-c", 'cat > "$0.part" && mv "$0.part" "$0"', into], getUnder: () => [] });
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("half of it"));
        setTimeout(() => controller.error(new Error("the connection dropped")), 50);
      },
    });
    const answer = await writeUnder(null, { under: "/x", at: "", name: "through.txt", mode: 0o664, replace: false, maxBytes: 1024 }, broken);
    expect("refused" in answer).toBe(true);
    expect(existsSync(into)).toBe(false);
    // Whole, the same stand-in puts it in place.
    const whole = await writeUnder(null, { under: "/x", at: "", name: "through.txt", mode: 0o664, replace: false, maxBytes: 1024 }, new Blob(["all of it"]).stream());
    expect(whole).toEqual({ written: true, bytes: 9 });
    expect(readFileSync(into, "utf8")).toBe("all of it");
  });
});
