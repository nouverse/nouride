/**
 * Files put into the workspace from Files (`routes/system-upload.ts`, `upload-place.ts`, `writeUnder`): where they may
 * land, judged on the written and the real path; a credential's name refused before a byte is written; a name there
 * never replaced without asking; the size, the disk and an aborted body; an admin's alone; a row in the audit. And a
 * folder's files, each with the folders it is in (`sub`): made where missing, never through a link or by `..`.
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
import { noteHelperBehind } from "@/service/helper-drift.ts";

const ACCOUNTS = {
  admin: { kind: "user", actor: "gading", role: "admin", user: { id: "u1", username: "gading", displayName: "", role: "admin" } },
  operator: { kind: "user", actor: "rina", role: "operator", user: { id: "u2", username: "rina", displayName: "", role: "operator" } },
} as const;

let top: string;
let root: string;
let app: Hono;
let as: keyof typeof ACCOUNTS = "admin";
const audited: { action: string; details?: Record<string, unknown> }[] = [];
const ROOMY = 64 * 1024 ** 3;
/** What the route is told is free on the disk; a test sets it, and every test starts with room. */
let freeBytes: number | null = ROOMY;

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
    // The test's own disk: the machine's is a 1 GB tmpfs where the daemon runs its commands, and every upload was
    // refused there as leaving too little free, for a reason that was never the test's.
    freeDisk: () => freeBytes,
  } as unknown as ControlDeps);
  app = control;
});
afterAll(() => rmSync(top, { recursive: true, force: true }));
beforeEach(() => {
  as = "admin";
  freeBytes = ROOMY;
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

  test("a credential's name by where the folder really is: written with a `.` in it, or reached by a link", async () => {
    mkdirSync(join(root, "workspace/shared/.kube"));
    symlinkSync(".kube", join(root, "workspace/shared/kube"));
    for (const folder of ["workspace/shared/.kube/.", "workspace/shared/./.kube", "workspace/shared/kube"]) {
      const answer = await upload(folder, "config", "token: x");
      expect([folder, answer.status, answer.body.reason]).toEqual([folder, 422, "credential"]);
    }
    expect(readdirSync(join(root, "workspace/shared/.kube"))).toEqual([]);
    // A file beside it that is no credential's still goes where the link leads.
    expect((await upload("workspace/shared/kube", "notes.txt", "x")).status).toBe(201);
  });

  test("a name that is no file's, one over the size, and an operator", async () => {
    for (const name of ["a/b", "..", "", "bad\u0001name"]) expect((await upload("workspace/shared", name, "x")).status).toBe(400);
    expect((await upload("workspace/shared", "huge.bin", new Uint8Array(100 * 1024 * 1024 + 1))).status).toBe(413);
    expect(existsSync(join(root, "workspace/shared/huge.bin"))).toBe(false);
    as = "operator";
    expect((await upload("workspace/shared", "op.txt", "x")).status).toBe(403);
    expect(existsSync(join(root, "workspace/shared/op.txt"))).toBe(false);
  });

  test("a disk that would be left with under 1 GB free refuses the file (507) and writes nothing; one that cannot be measured is not held against it", async () => {
    freeBytes = 1024 ** 3 + 2;
    const refused = await upload("workspace/shared/reports", "big.txt", "abc");
    expect(refused).toEqual({ status: 507, body: { error: "disk nearly full", reason: "disk", plain: "The disk is nearly full: this file would leave less than 1 GB free." } });
    expect(names("workspace/shared/reports")).not.toContain("big.txt");
    // The file's own size counts: one byte fewer fits.
    expect((await upload("workspace/shared/reports", "fits.txt", "ab")).status).toBe(201);
    freeBytes = null;
    expect((await upload("workspace/shared/reports", "unmeasured.txt", "abc")).status).toBe(201);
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

  test("refused by a helper older than this daemon, says that and the way out, never a try again that cannot work", async () => {
    // An older helper knows no `put --under`: it prints its usage and ends with 2.
    runAgentCommandsThrough({ prefix: () => [], put: () => [], putUnder: () => ["/bin/sh", "-c", "echo usage: nouride-run serve >&2; exit 2"], getUnder: () => [] });
    expect((await upload("workspace/shared/reports", "old-helper.txt", "x")).body.plain).toContain("Try again");
    noteHelperBehind({ serves: 1, asks: 2 });
    try {
      const answer = await upload("workspace/shared/reports", "old-helper.txt", "x");
      expect(answer.status).toBe(424);
      expect(String(answer.body.plain)).toContain("helper on this server is older than Nouride itself");
      expect(String(answer.body.error)).toContain("Run the installer once as root.");
      // A write that helper knows and could not do is the write's own failure: not every refusal on such a server
      // is the helper's age, and the installer run again would change nothing of this one.
      runAgentCommandsThrough({ prefix: () => [], put: () => [], putUnder: () => ["/bin/sh", "-c", "echo nouride-run: put --under: no space left on device >&2; exit 1"], getUnder: () => [] });
      const ordinary = await upload("workspace/shared/reports", "old-helper.txt", "x");
      expect([ordinary.status, ordinary.body.error]).toEqual([400, "no space left on device"]);
      expect(String(ordinary.body.plain)).toContain("Try again");
    } finally {
      noteHelperBehind(null);
    }
  });
});

describe("a folder uploaded: each file with the folders it is in", () => {
  const sub = (folders: string) => `&sub=${encodeURIComponent(folders)}`;

  test("lands whole in shared/ and in an agent's folder: the folders made where missing, one below the other", async () => {
    const umask = process.umask(0o077);
    expect(await upload("workspace/shared", "readme.md", "# top", sub("proj"))).toEqual({ status: 201, body: { ok: true, path: "workspace/shared/proj/readme.md", bytes: 5, replaced: false } });
    expect((await upload("workspace/shared", "main.ts", "code", sub("proj/src/deep"))).status).toBe(201);
    expect((await upload("workspace/shared", "util.ts", "more", sub("proj/src"))).status).toBe(201);
    expect((await upload("workspace/private/nix", "a.txt", "mine", sub("drop/one/two"))).status).toBe(201);
    process.umask(umask);
    expect(names("workspace/shared/proj")).toEqual(["readme.md", "src"]);
    expect(names("workspace/shared/proj/src")).toEqual(["deep", "util.ts"]);
    expect(read("workspace/shared/proj/src/deep/main.ts")).toBe("code");
    expect(read("workspace/private/nix/drop/one/two/a.txt")).toBe("mine");
    // A folder every agent can put a file in, whatever the daemon's umask: the file's mode with search added.
    for (const made of ["workspace/shared/proj", "workspace/shared/proj/src", "workspace/shared/proj/src/deep"]) expect([made, statSync(join(root, made)).mode & 0o777]).toEqual([made, 0o775]);
    expect(audited.map((entry) => entry.details?.path)).toEqual(["workspace/shared/proj/readme.md", "workspace/shared/proj/src/deep/main.ts", "workspace/shared/proj/src/util.ts", "workspace/private/nix/drop/one/two/a.txt"]);
    // A name there in a folder there is asked about as beside it, and replaced when asked.
    expect(await upload("workspace/shared", "util.ts", "newer", sub("proj/src"))).toMatchObject({ status: 409, body: { reason: "exists", exists: ["util.ts"] } });
    expect(read("workspace/shared/proj/src/util.ts")).toBe("more");
    expect((await upload("workspace/shared", "util.ts", "newer", `${sub("proj/src")}&replace=1`)).status).toBe(201);
    expect(read("workspace/shared/proj/src/util.ts")).toBe("newer");
    // A merge sends every file to replace: one that has nothing of its name there lands as a new one, its folders made.
    expect(await upload("workspace/shared", "new.ts", "fresh", `${sub("proj/src/added")}&replace=1`)).toMatchObject({ status: 201, body: { path: "workspace/shared/proj/src/added/new.ts" } });
    expect(read("workspace/shared/proj/src/added/new.ts")).toBe("fresh");
  });

  test("nothing leaves the folder it was dropped on: a .., an absolute path, an empty part, a link or a file at a name", async () => {
    const before = names("workspace/shared");
    const deep = Array.from({ length: 33 }, (_, i) => `d${i}`).join("/");
    for (const folders of ["..", "../private/nix", "esc/../..", "esc/..", "/etc", "/esc/low", "esc//low", "esc/", "esc/./low", "esc\\low", "esc/bad\u0001", deep]) {
      const answer = await upload("workspace/shared", "new.txt", "escaped", sub(folders));
      expect([folders, answer.status, answer.body.reason]).toEqual([folders, 400, "name"]);
    }
    expect((await upload("workspace/shared", "new.txt", "escaped", sub(deep))).body.plain).toBe("A folder is uploaded 32 folders deep at most.");
    // A link out of the workspace, a link into an agent's folder, a folder below a link, a file at a folder's name.
    for (const folders of ["x", "x/deeper", "into-nix", "into-nix/deeper", "reports/old.txt", "reports/old.txt/deeper"]) {
      const answer = await upload("workspace/shared", "new.txt", "escaped", `${sub(folders)}&replace=1`);
      expect([folders, answer.status, answer.body.reason]).toEqual([folders, 409, "blocked"]);
      expect(String(answer.body.plain)).toContain("a file, a link or another user's folder");
    }
    expect(names("data")).toEqual(["nouride.db"]);
    expect(names("workspace/private/nix")).not.toContain("new.txt");
    expect(names("workspace/private/nix")).not.toContain("deeper");
    // The write holds it too, asked past the route: as the helper's does, where the daemon is the one that writes.
    const ask = { under: join(root, "workspace"), at: "shared", name: "new.txt", mode: 0o664, replace: true, maxBytes: 1024 };
    for (const make of ["..", "esc/../..", "/etc", "esc//low", "esc\\low", deep]) expect([make, "refused" in (await writeUnder(null, { ...ask, make }, new Blob(["escaped"]).stream()))]).toEqual([make, true]);
    for (const make of ["x", "into-nix/deeper", "reports/old.txt"]) expect([make, await writeUnder(null, { ...ask, make }, new Blob(["escaped"]).stream())]).toEqual([make, { blocked: true }]);
    expect(names("data")).toEqual(["nouride.db"]);
    expect(names("workspace/private/nix")).not.toContain("new.txt");
    expect(names("workspace/shared")).toEqual(before);
    expect(read("workspace/shared/reports/old.txt")).not.toBe("escaped");
    expect(existsSync(join(root, "workspace/esc"))).toBe(false);
    expect(existsSync(join(root, "workspace/new.txt"))).toBe(false);
    expect(audited).toEqual([]);
  });

  test("a credential's name in it is refused by its name, as beside it, and no folder is made for it", async () => {
    // By the file's name, and by a folder's it is in: `.ssh/config` is a credential where `config` beside it is not.
    for (const [folders, name] of [["site/config", ".env"], ["site", "deploy.pem"], ["site/.ssh", "config"], ["site/.aws", "credentials"]] as const) {
      const answer = await upload("workspace/shared", name, "SECRET=1", sub(folders));
      expect([name, answer.status, answer.body.reason]).toEqual([name, 422, "credential"]);
      expect(answer.body.plain).toContain("Keep it in the secret store");
    }
    expect(existsSync(join(root, "workspace/shared/site"))).toBe(false);
    // The file beside it lands, in the folder the credential would have been in.
    expect((await upload("workspace/shared", "index.html", "<p>", sub("site/config"))).status).toBe(201);
    expect(names("workspace/shared/site/config")).toEqual(["index.html"]);
  });

  test("a file that does not land takes the folders made for it away again, and no folder that was there", async () => {
    const broken = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("half of it"));
          controller.error(new Error("the connection dropped"));
        },
      });
    const ask = { under: join(root, "workspace"), at: "shared", name: "half.txt", mode: 0o664, replace: false, maxBytes: 1024 };
    expect(await writeUnder(null, { ...ask, make: "gone/a/b" }, broken())).toEqual({ refused: "the connection dropped" });
    expect(existsSync(join(root, "workspace/shared/gone"))).toBe(false);
    expect(await writeUnder(null, { ...ask, make: "reports/new/deep" }, broken())).toEqual({ refused: "the connection dropped" });
    expect(names("workspace/shared/reports")).not.toContain("new");
    expect(existsSync(join(root, "workspace/shared/reports"))).toBe(true);
    // Past its size, the same.
    expect(await writeUnder(null, { ...ask, make: "big/a", maxBytes: 4 }, new Blob(["12345"]).stream())).toEqual({ refused: "it is larger than an upload may be" });
    expect(existsSync(join(root, "workspace/shared/big"))).toBe(false);
  });

  test("through the helper the folders are the helper's to make: `--make` on its command, and its refusal of a name said as it is", async () => {
    const seen = join(top, "put-args.txt");
    // A stand-in `put` that keeps its arguments and ends as the real one does for a link at a name in `--make` (19).
    runAgentCommandsThrough({ prefix: () => [], put: () => [], putUnder: (_agent, args) => ["/bin/sh", "-c", 'printf "%s\\n" "$@" > "$0"; cat > /dev/null; exit 19', seen, ...args], getUnder: () => [] });
    const answer = await upload("workspace/shared", "a.txt", "x", sub("proj two/src"));
    expect([answer.status, answer.body.reason]).toEqual([409, "blocked"]);
    const args = readFileSync(seen, "utf8").trim().split("\n");
    expect(args.slice(args.indexOf("--make"), args.indexOf("--make") + 2)).toEqual(["--make", "proj two/src"]);
    expect(args.slice(args.indexOf("--at"), args.indexOf("--at") + 2)).toEqual(["--at", "shared"]);
    // A file beside the folder asks for none.
    await upload("workspace/shared", "b.txt", "x");
    expect(readFileSync(seen, "utf8").split("\n")).not.toContain("--make");
  });
});
