/**
 * An agent's folders from its Folders card and `nouride agent folder add|rm|list` (`setup/folders.ts`): let in by the
 * root helper where each agent is its own user, then written into its pack as the Files tab writes it; named and said
 * on a Mac, in a container, or where the agents share Nouride's own user. Every refusal is one sentence, said before
 * the helper is asked where the path alone decides it, and the pack as it was. Over a real registry, file writer and
 * audit log; the helper is a stand-in that records what it was asked and answers as the real one prints.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { AgentRegistry } from "@nouride/persona";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { FileService } from "@/modules/setup/files.ts";
import { Folders, type FolderHelper, type FolderHost } from "@/modules/setup/folders.ts";
import { folderRefused } from "@/modules/setup/folder-rules.ts";
import { privacySentence } from "@/modules/setup/folder-words.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { cheapPasswords, tempDir } from "../helpers.ts";

const TOKEN = "control-token-for-tests-0000000000";
const PACK = '[llm]\nprovider = "test"\n';

let dir = "";
let db: SqliteDb;
let registry: AgentRegistry;
let audit: AuditLog;
let files: FileService;
let config: typeof DEFAULT_CONFIG;
let users: UserStore;
let project = "";
let asked: string[] = [];
let restarts: { by: string; agentId: string; folder: string }[] = [];

/** What the stand-in helper answers next, by operation: as the real one prints, read by `@nouride/isolation`. */
let answer: { grant: Awaited<ReturnType<FolderHelper["grant"]>>; revoke: Awaited<ReturnType<FolderHelper["revoke"]>>; reaches: boolean; list: Awaited<ReturnType<FolderHelper["list"]>> };

const helper: FolderHelper = {
  grant: async (agentId, path, readOnly) => {
    asked.push(`grant ${agentId} ${path}${readOnly ? " read" : ""}`);
    return answer.grant;
  },
  revoke: async (agentId, path, now) => {
    asked.push(`revoke ${agentId} ${path}${!now ? "" : "at" in now ? ` now-at ${now.at}` : "driveGone" in now ? " drive-gone" : " gone"}`);
    return answer.revoke;
  },
  look: async () => ({ how: "folder", folder: project, has: null }),
  reaches: async () => answer.reaches,
  list: async () => answer.list,
};

function appFor(host: FolderHost): Hono {
  const app = new Hono();
  const folders = new Folders({
    registry,
    files,
    host,
    places: { nouride: join(dir, "install", ".nouride"), workspaceDir: join(dir, "install", ".nouride", "workspace"), ownHome: join(dir, "home", "me") },
    restart: (input) => {
      restarts.push({ by: input.by, agentId: input.agentId, folder: input.folder });
      return { ok: true, note: "restarting as soon as nothing is running" };
    },
    restartSeconds: () => 12,
  });
  mountControlRoutes(app, {
    ctx: { config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 1, providerErrors: new Map() },
    token: TOKEN,
    audit,
    users,
    registry,
    folders,
    // The New Agent form's agent, made at once: the folder is what is under test.
    setup: { createAgent: async () => ({ ok: true, id: "nix", provider: "test" }) },
  } as unknown as ControlDeps);
  return app;
}

let app: Hono;

/**
 * The one folder every path of a test is under. No agent is given a folder of the system's own, and `/tmp` is one:
 * where the temporary folder is there, each folder a test asks for would be refused for where the test stands. So
 * there the test's folder is made under this account's cache folder; `afterEach` removes it. Not in the checkout: a
 * path inside a repository is asked for as that repository.
 */
function ownDir(): string {
  if (folderRefused(join(tmpdir(), "x"), { nouride: "/nowhere/.nouride", own: [] }) === null) return tempDir("folders-route");
  const base = join(homedir(), ".cache", "nouride-tests");
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, "folders-route-"));
}

beforeEach(async () => {
  dir = ownDir();
  const agentsDir = join(dir, "agents");
  mkdirSync(join(agentsDir, "nix"), { recursive: true });
  writeFileSync(join(agentsDir, "nix", "IDENTITY.md"), "# IDENTITY\n- Name: Nix\n");
  writeFileSync(join(agentsDir, "nix", "config.toml"), PACK);
  project = join(dir, "home", "peb", "projects");
  mkdirSync(join(project, "app"), { recursive: true });
  db = openDatabase(join(dir, "t.db"));
  await migrate(db);
  users = new UserStore({ db, passwords: cheapPasswords });
  await users.create({ username: "oli", password: "operator-password-1", role: "operator", createdBy: "test" });
  audit = new AuditLog(db);
  registry = await AgentRegistry.create({ agentsDir, llmDefaults: { provider: "test", model: "m", maxTokens: 1000, temperature: 0.5 }, knownProviders: ["test"] });
  config = structuredClone(DEFAULT_CONFIG);
  files = new FileService({ agentsDir, configPath: join(dir, "config.toml"), registry, config, audit });
  asked = [];
  restarts = [];
  answer = { grant: { how: "given", folder: project, replaced: [] }, revoke: { how: "revoked", stuck: 0 }, reaches: true, list: [] };
  app = appFor({ kind: "users", helper });
});
afterEach(() => {
  chmodSync(dir, 0o700);
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (method: string, path: string, body?: unknown, cookie?: string) =>
  app.request(
    `/api/control${path}`,
    {
      method,
      headers: { ...(cookie ? { cookie } : { "x-nouride-token": TOKEN }), "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { clientAddress: "203.0.113.10" },
  );
const packText = () => readFileSync(join(dir, "agents", "nix", "config.toml"), "utf8");
const add = (path: string, access: "write" | "read" = "write") => call("POST", "/agents/nix/folders", { path, access });
const remove = (path: string) => call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(path)}`);
const list = async () => ((await (await call("GET", "/agents/nix/folders")).json()) as { folders: { path: string; access: string; state: string; said: string | null; fix: string | null }[]; kind: string; editable: boolean });

describe("where each agent is its own user, the helper lets it in, then its pack names the folder", () => {
  test("added: the helper asked first, the folder written where the loader reads it, said in one sentence", async () => {
    const res = await add(`${project}/`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, path: project, access: "write", said: `Nix can read and write ${project}.`, opens: false, replaced: [] });
    expect(asked).toEqual([`grant nix ${project}`]);
    expect(packText()).toContain(`[workspace]\nroots = ["${project}"]`);
    expect(registry.get("nix")?.config.workspaceRoots).toEqual([project]);
    expect((await list()).folders).toEqual([{ path: project, access: "write", state: "ready", said: null, fix: null }]);
    expect(audit.ofActions(["agent_file_edited"]).at(0)?.details).toMatchObject({ via: "folders", added: project, access: "write" });
  });

  test("read only goes in its own list, and given again with more moves it", async () => {
    await add(project, "read");
    expect(asked).toEqual([`grant nix ${project} read`]);
    expect(packText()).toContain(`read_only_roots = ["${project}"]`);
    expect(registry.get("nix")?.config.workspaceReadOnlyRoots).toEqual([project]);
    expect(((await (await add(project, "write")).json()) as { said: string }).said).toBe(`Nix can read and write ${project}.`);
    expect(packText()).not.toContain("read_only_roots");
    expect(registry.get("nix")?.config.workspaceRoots).toEqual([project]);
  });

  test("a folder that holds one the agent had takes it in: one line, the inner one gone", async () => {
    answer.grant = { how: "given", folder: join(project, "app"), replaced: [] };
    await add(join(project, "app"));
    answer.grant = { how: "given", folder: project, replaced: [join(project, "app")] };
    const res = (await (await add(project)).json()) as { replaced: string[] };
    expect(res.replaced).toEqual([join(project, "app")]);
    expect(registry.get("nix")?.config.workspaceRoots).toEqual([project]);
  });

  test("the helper's refusal is said as it is, nothing is written; an older helper says how to bring it up to date", async () => {
    answer.grant = { how: "refused", why: `${project} holds keys (.ssh): no agent is given a credential folder.` };
    const refused = await add(project);
    expect(refused.status).toBe(400);
    // The helper's sentence for the CLI, and the page's own words for it beside it.
    expect(await refused.json()).toEqual({ error: `${project} holds keys (.ssh): no agent is given a credential folder.`, plain: `${project} holds keys (.ssh): no agent is given a folder of keys.` });
    answer.grant = { how: "old" };
    const old = await add(project);
    expect(old.status).toBe(409);
    expect(((await old.json()) as { plain: string }).plain).toContain("Running the installer again brings it up to date.");
    expect(packText()).toBe(PACK);
  });

  test("what the path alone decides is refused before the helper is asked, in the helper's own words", async () => {
    const cases: [string, string][] = [
      ["/", "/ is the whole machine: name the folder the agent needs."],
      ["/etc", "/etc is the system's own: no agent is given it."],
      ["/home", "/home holds everyone's folders: name the folder inside it the agent needs."],
      ["/home/peb", "/home/peb is peb's whole home: name the folder inside it the agent needs."],
      ["/home/peb/.ssh", "/home/peb/.ssh holds keys (.ssh): no agent is given a folder of keys."],
      [join(dir, "home", "me", ".config"), `${join(dir, "home", "me", ".config")} holds what runs as me: no agent is given it. Name a project folder.`],
      [join(dir, "home", "me", "bin"), `${join(dir, "home", "me", "bin")} holds what runs as me: no agent is given it. Name a project folder.`],
      [join(dir, "install", ".nouride", "data"), `${join(dir, "install", ".nouride", "data")} is Nouride's own: no agent is given it.`],
      [join(dir, "install", ".nouride", "..kept"), `${join(dir, "install", ".nouride", "..kept")} is Nouride's own: no agent is given it.`],
      [join(dir, "install", ".nouride", "workspace", "private", "nouva", "notes"), `${join(dir, "install", ".nouride", "workspace", "private", "nouva", "notes")} is in nouva's private folder, which no other agent is let into. What agents work on together goes in the shared folder, which each of them reads and writes.`],
      [join(dir, "install"), `${join(dir, "install")} holds Nouride's own folder: name a folder inside it that does not.`],
      ["relative/path", "Name the folder by its full path, starting with /."],
    ];
    for (const [path, sentence] of cases) {
      const res = await add(path);
      expect({ path, status: res.status, plain: ((await res.json()) as { plain: string }).plain }).toEqual({ path, status: 400, plain: sentence });
    }
    expect(asked).toEqual([]);
    expect(packText()).toBe(PACK);
  });

  test("a folder the service sees read-only: the restart asked for, said with how long, and the row says it waits", async () => {
    answer.grant = { how: "opens", folder: "/srv/data", replaced: [] };
    const res = (await (await add("/srv/data")).json()) as { said: string; opens: boolean };
    expect(res).toMatchObject({ opens: true, said: "Nouride restarts once to open /srv/data, when nothing is running (about 12 s)." });
    expect(restarts).toEqual([{ by: "cli", agentId: "nix", folder: "/srv/data" }]);
    expect((await list()).folders).toEqual([{ path: "/srv/data", access: "write", state: "opening", said: "Opens when Nouride restarts.", fix: null }]);
  });

  test("one its user does not reach says so and offers Fix, which is the same grant", async () => {
    await add(project);
    answer.reaches = false;
    expect((await list()).folders).toEqual([{ path: project, access: "write", state: "closed", said: `Nix is not let into ${project}.`, fix: "grant" }]);
    asked = [];
    await add(project);
    expect(asked).toEqual([`grant nix ${project}`]);
  });

  test("taken away: its rights taken back first, then its line; one it does not have is said as such", async () => {
    await add(project);
    const res = await remove(project);
    expect(((await res.json()) as { said: string }).said).toBe(`Nix no longer works in ${project}.`);
    expect(asked).toEqual([`grant nix ${project}`, `revoke nix ${project}`]);
    expect(packText()).toBe(PACK);
    answer.revoke = { how: "absent" };
    expect((await remove(project)).status).toBe(404);
  });

  test("what the helper gave and no line names is on the card, and Remove takes it back with no line to take", async () => {
    answer.list = [{ path: "/srv/old", access: "read", stuck: 0, moved: false, offline: false }];
    expect((await list()).folders).toEqual([{ path: "/srv/old", access: "read", state: "stray", said: "Nix was let into /srv/old, which its settings no longer name. Remove takes it back.", fix: null }]);
    const res = await remove("/srv/old");
    expect(res.status).toBe(200);
    expect(asked).toEqual(["revoke nix /srv/old"]);
    expect(packText()).toBe(PACK);
  });

  test("what the agent made that could not be handed over keeps the folder on its card, said once, until Remove hands it over", async () => {
    await add(project);
    answer.revoke = { how: "revoked", stuck: 3 };
    const res = await remove(project);
    expect(res.status).toBe(409);
    const said = `3 things Nix made in ${project} could not be handed to the folder's owner, so it is still listed; Remove tries again.`;
    expect(((await res.json()) as { error: string; plain: string }).error).toBe(said);
    // Off its settings, as asked, and on its card for what is left: the helper keeps the grant.
    expect(packText()).toBe(PACK);
    answer.list = [{ path: project, access: "write", stuck: 3, moved: false, offline: false }];
    expect((await list()).folders).toEqual([{ path: project, access: "write", state: "stuck", said, fix: null }]);
    answer.revoke = { how: "revoked", stuck: 0 };
    answer.list = [];
    expect((await remove(project)).status).toBe(200);
    expect((await list()).folders).toEqual([]);
  });

  test("a folder on a drive not connected is said so, and Remove keeps it until the drive is back", async () => {
    await add(project);
    answer.list = [{ path: project, access: "write", stuck: 0, moved: false, offline: true }];
    // The card's row in its own words, with no flag of the command line's: its button is the way.
    const said = `${project} is on a drive that is not connected now, so what Nix was let into there cannot be taken back yet: connect it, then press Remove again. If that drive is gone for good (it died, or was wiped), say so instead.`;
    expect((await list()).folders).toEqual([{ path: project, access: "write", state: "offline", said, fix: null }]);
    answer.revoke = { how: "offline" };
    const kept = await remove(project);
    expect(kept.status).toBe(409);
    const body = (await kept.json()) as { error: string; plain: string };
    expect(body.error).toBe(`${said.slice(0, -1)} (--drive-gone).`);
    expect(body.plain).toBe(`${project} is on a drive that is not connected now. Connect it, then press Remove again.`);
    expect(packText()).toContain(project);
  });

  test("a folder moved since it was given is said so, taken back where it is found, and asked where it is when it is not", async () => {
    await add(project);
    answer.list = [{ path: project, access: "write", stuck: 0, moved: true, offline: false }];
    const said = `${project} is not where Nix was let into it: moved, renamed or deleted. Remove looks for where it went.`;
    expect((await list()).folders).toEqual([{ path: project, access: "write", state: "moved", said, fix: null }]);
    // Not found: nothing changed, the line kept, and the person asked where it is now.
    answer.revoke = { how: "moved" };
    const lost = await remove(project);
    expect(lost.status).toBe(409);
    const body = (await lost.json()) as { error: string; plain: string };
    expect(body.error).toBe(`${project}, which Nix was let into, was moved and is not found: say where it is now (--now-at <path>), or that it was deleted (--gone).`);
    expect(body.plain).toBe(`${project} was moved since Nix was let into it, and is not found. Say where it is now, or that it was deleted.`);
    expect(packText()).toContain(project);
    // Where the person says it is: only that very folder is taken back there, the helper's word.
    answer.revoke = { how: "refused", why: `/srv/elsewhere is not the folder the agent was let into as ${project}.` };
    const wrong = await call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(project)}&now-at=${encodeURIComponent("/srv/elsewhere")}`);
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { plain: string }).plain).toBe(`/srv/elsewhere is not the folder the agent was let into as ${project}.`);
    answer.revoke = { how: "revoked", stuck: 0, at: "/srv/projects-2026" };
    const found = await call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(project)}&now-at=${encodeURIComponent("/srv/projects-2026/")}`);
    expect(found.status).toBe(200);
    expect(((await found.json()) as { said: string }).said).toBe(`Nix no longer works in ${project}, found moved to /srv/projects-2026.`);
    expect(packText()).toBe(PACK);
    expect(asked.slice(1)).toEqual([`revoke nix ${project}`, `revoke nix ${project} now-at /srv/elsewhere`, `revoke nix ${project} now-at /srv/projects-2026`]);
    // Gone, said so; both at once, or a place that is not a full path, are no request.
    await add(project);
    answer.revoke = { how: "revoked", stuck: 0 };
    expect((await call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(project)}&gone=1`)).status).toBe(200);
    expect(asked.at(-1)).toBe(`revoke nix ${project} gone`);
    expect((await call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(project)}&gone=1&now-at=%2Fsrv`)).status).toBe(400);
    // A drive gone for good, said so: passed on as that; with another of them, no request.
    await add(project);
    expect((await call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(project)}&drive-gone=1`)).status).toBe(200);
    expect(asked.at(-1)).toBe(`revoke nix ${project} drive-gone`);
    expect((await call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(project)}&drive-gone=1&gone=1`)).status).toBe(400);
    expect((await call("DELETE", `/agents/nix/folders?path=${encodeURIComponent(project)}&now-at=srv`)).status).toBe(400);
  });

  test("a grant whose answer never came is not named as given; one whose line cannot be written is taken back", async () => {
    answer.grant = { how: "unknown" };
    const late = await add(project);
    expect(late.status).toBe(400);
    expect(((await late.json()) as { plain: string }).plain).toBe(`Letting Nix into ${project} took too long to be sure of. Its Folders card says whether it is in.`);
    expect(packText()).toBe(PACK);
    answer.grant = { how: "given", folder: project, replaced: [] };
    asked = [];
    writeFileSync(join(dir, "agents", "nix", "config.toml"), "[llm\nbroken = \n");
    const unsaved = await add(project);
    expect(unsaved.status).toBeGreaterThanOrEqual(400);
    expect(asked).toEqual([`grant nix ${project}`, `revoke nix ${project}`]);
  });

  test("only an admin changes them; anyone signed in reads them", async () => {
    const login = await app.request("/api/control/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "oli", password: "operator-password-1" }) }, { clientAddress: "203.0.113.10" });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
    expect((await call("POST", "/agents/nix/folders", { path: project }, cookie)).status).toBe(403);
    expect((await call("DELETE", `/agents/nix/folders?path=${project}`, undefined, cookie)).status).toBe(403);
    const read = await call("GET", "/agents/nix/folders", undefined, cookie);
    expect(read.status).toBe(200);
    expect(((await read.json()) as { editable: boolean }).editable).toBe(false);
    expect((await call("GET", "/folders/browse?path=/", undefined, cookie)).status).toBe(403);
  });
});

describe("a new agent's project folder, from the New Agent form", () => {
  test("given as the card gives one, said beside the agent made; the agent is made whatever the folder's answer", async () => {
    const made = (await (await call("POST", "/setup/agent", { id: "nix", display_name: "Nix", model: "m", folder: { path: project, access: "read" } })).json()) as Record<string, unknown>;
    expect(made).toMatchObject({ ok: true, id: "nix", folder: { ok: true, said: `Nix can read ${project}.` } });
    expect(asked).toEqual([`grant nix ${project} read`]);
    answer.grant = { how: "refused", why: "/home/peb is peb's whole home: name the folder inside it the agent needs." };
    const refused = (await (await call("POST", "/setup/agent", { id: "nix", display_name: "Nix", model: "m", folder: { path: project } })).json()) as Record<string, unknown>;
    expect(refused).toMatchObject({ ok: true, folder: { ok: false, plain: "/home/peb is peb's whole home: name the folder inside it the agent needs." } });
    const none = (await (await call("POST", "/setup/agent", { id: "nix", display_name: "Nix", model: "m" })).json()) as Record<string, unknown>;
    expect(none.folder).toBeUndefined();
  });
});

describe("where the agents share Nouride's own user, the folder is named and what stands in the way said", () => {
  test("on a machine without the helper: added where it is, said where it is not, and where Nouride's user is kept out", async () => {
    app = appFor({ kind: "shared", user: "nouride" });
    const missing = await add(join(dir, "nowhere"));
    expect(((await missing.json()) as { plain: string }).plain).toBe(`There is no folder at ${join(dir, "nowhere")}.`);
    expect(((await (await add(project)).json()) as { said: string }).said).toBe(`Nix can read and write ${project}.`);
    const closed = join(dir, "closed");
    mkdirSync(join(closed, "inside"), { recursive: true });
    await add(join(closed, "inside"));
    if (process.getuid?.() !== 0) {
      chmodSync(closed, 0o000);
      const rows = (await list()).folders;
      chmodSync(closed, 0o700);
      const installer = "until Nouride is installed with its installer, which lets each agent in as its own user.";
      expect(rows.find((row) => row.path === join(closed, "inside"))).toEqual({ path: join(closed, "inside"), access: "write", state: "closed", said: `Every agent here runs as nouride, which cannot open ${join(closed, "inside")} ${installer}`, fix: null });
      // One Nouride's user cannot reach is not given at all: nothing here could let the agent in, so it is said, not named.
      const shut = join(dir, "shut");
      mkdirSync(shut, { mode: 0o500 });
      const refused = await add(shut);
      chmodSync(shut, 0o700);
      expect(refused.status).toBe(400);
      expect(((await refused.json()) as { plain: string }).plain).toBe(`Every agent here runs as nouride, which cannot open ${shut} ${installer}`);
      expect(registry.get("nix")?.config.workspaceRoots).not.toContain(shut);
    }
    expect(asked).toEqual([]);
  });

  test("the folder to ask for is the repository a path is in, else the nearest folder that is there", async () => {
    const folders = new Folders({ registry, files, host: { kind: "shared", user: "nouride" }, places: { nouride: join(dir, "install", ".nouride"), workspaceDir: join(dir, "install", ".nouride", "workspace") } });
    mkdirSync(join(project, "app", ".git"), { recursive: true });
    expect(await folders.look("nix", join(project, "app", "src", "not-yet.ts"))).toEqual({ folder: join(project, "app"), has: null });
    expect(await folders.look("nix", join(project, "notes", "new", "x.md"))).toEqual({ folder: project, has: null });
    const before = process.cpuUsage();
    expect(await folders.look("nix", join(project, "notes", "a/".repeat(20_000), "x.md"))).toEqual({ folder: project, has: null });
    expect(process.cpuUsage(before).user / 1000).toBeLessThan(300);
    if (process.getuid?.() === 0) return;
    // One Nouride's own user cannot reach as asked is refused before anyone is asked: here a yes would give nothing.
    const shut = join(dir, "shut-look");
    mkdirSync(shut, { mode: 0o500 });
    expect(await folders.look("nix", join(shut, "x.md"), "write")).toEqual({ refused: "refused", error: `Every agent here runs as nouride, which cannot open ${shut} until Nouride is installed with its installer, which lets each agent in as its own user.` });
    expect(await folders.look("nix", join(shut, "x.md"), "read")).toEqual({ folder: shut, has: null });
    chmodSync(shut, 0o700);
  });

  test("in a container: a folder not mounted says the one line that mounts it", async () => {
    app = appFor({ kind: "container", user: "nouride" });
    const res = await add("/srv/data-not-mounted");
    expect(await res.json()).toEqual({
      error: "This folder is not inside Nouride's container. Start it with `-v /srv/data-not-mounted:/srv/data-not-mounted`, then add it here.",
      plain: "This folder is not inside Nouride's container. Start it with -v /srv/data-not-mounted:/srv/data-not-mounted, then add it here.",
    });
  });

  // As root a folder's rights shut nobody out, so the stand-in for macOS's refusal is not one.
  test.skipIf(process.getuid?.() === 0)("on a Mac, a folder macOS keeps is looked at by a child first, never by the daemon, and said with the one switch", async () => {
    app = appFor({ kind: "mac", user: "me" });
    // Documents the child cannot list, as macOS refuses it: the daemon itself never opens it.
    const documents = join(dir, "home", "me", "Documents");
    mkdirSync(join(documents, "notes"), { recursive: true });
    chmodSync(documents, 0o000);
    const added = await add(join(documents, "notes"));
    const rows = (await list()).folders;
    const browsed = (await (await call("GET", `/folders/browse?path=${encodeURIComponent(documents)}`)).json()) as { said: string };
    chmodSync(documents, 0o700);
    const switchLine = "macOS keeps Documents from apps in the background. System Settings → Privacy & Security → Full Disk Access → turn on Nouride, then press Check.";
    expect(((await added.json()) as { said: string }).said).toBe(switchLine);
    expect(rows).toEqual([{ path: join(documents, "notes"), access: "write", state: "privacy", said: switchLine, fix: "check" }]);
    expect(browsed.said).toBe(`Nouride cannot look inside ${documents}. Paste the path of the folder in it instead.`);
    // Let in, the folder is read as any other.
    expect((await list()).folders[0]?.state).toBe("ready");
  });

  test("on a Mac, a folder macOS keeps from a background process is named by where it is, with the one switch", () => {
    expect(privacySentence("/Users/p/Documents/notes", "/Users/p")).toBe(
      "macOS keeps Documents from apps in the background. System Settings → Privacy & Security → Full Disk Access → turn on Nouride, then press Check.",
    );
    expect(privacySentence("/Users/p/Library/Mobile Documents/com~apple~CloudDocs/x", "/Users/p")).toContain("macOS keeps iCloud Drive from apps");
  });
});

describe("the host's folders for the add sheet's browser, as Nouride's own user sees them", () => {
  test("its folders listed, none hidden ones, and where it cannot look, said", async () => {
    mkdirSync(join(dir, "home", "peb", ".cache"), { recursive: true });
    writeFileSync(join(dir, "home", "peb", "file.txt"), "x");
    const res = (await (await call("GET", `/folders/browse?path=${encodeURIComponent(join(dir, "home", "peb"))}`)).json()) as { folders: { name: string }[]; parent: string; said: string | null };
    expect(res.folders.map((one) => one.name)).toEqual(["projects"]);
    expect(res.parent).toBe(join(dir, "home"));
    expect(res.said).toBeNull();
    if (process.getuid?.() === 0) return;
    chmodSync(join(dir, "home", "peb"), 0o000);
    const closed = (await (await call("GET", `/folders/browse?path=${encodeURIComponent(join(dir, "home", "peb"))}`)).json()) as { said: string };
    chmodSync(join(dir, "home", "peb"), 0o700);
    expect(closed.said).toBe(`Nouride cannot look inside ${join(dir, "home", "peb")}. Paste the path of the folder in it instead.`);
  });
});
