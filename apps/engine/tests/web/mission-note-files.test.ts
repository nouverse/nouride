/**
 * What goes with a person's note, answer or Continue from a mission's page: files from the device they are on, sent as
 * a form, and files and folders of the machine Nouride runs on, by path, an admin's alone to name. Through the real
 * routes into real folders, and read back by its place on the mission's record. How the mission is then told of them is
 * `missions/note-files.test.ts` and `missions/note-turn.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import type { FolderBrowse, MissionView } from "@nouride/wire";
import type { GlobalConfig } from "@nouride/shared";
import { givenFilePorts, noteFilePorts } from "@/boot/mission-folders.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { registerFolderRoutes } from "@/modules/web/control/routes/folders.ts";
import { registerMissionFileRoute } from "@/modules/web/control/routes/mission-files.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { tempDir } from "../helpers.ts";
import { asAgent } from "../missions/as-agent.ts";
import { missionsHarness, NO_APPROVALS } from "../missions/harness.ts";

const PEOPLE = [
  { key: "gading", name: "Gading", ids: ["web:usr_gading", "telegram:814"] },
  { key: "rina", name: "Rina", ids: ["web:usr_rina", "telegram:555"] },
];
const ROLES = { usr_gading: "admin", usr_rina: "operator", usr_dodi: "operator", usr_tamu: "viewer" } as const;
type Account = keyof typeof ROLES;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
/** One of the daemon's own secrets, as its store would name it. */
const KEPT = "kept-by-the-daemon-0123456789";

/** What the page is answered: the mission as it reads it, and what it says of what was sent. */
interface Answer {
  status: number;
  body: { mission?: MissionView; plain?: string; error?: string };
}

async function house() {
  const root = realpathSync(tempDir("note-page"));
  const own = join(root, "install", ".nouride");
  /** A project the missions' agent may open, and a folder it may not. */
  const shop = join(root, "projects", "shop");
  const letters = join(root, "letters");
  for (const dir of [join(own, "data"), shop, letters]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(shop, "totals.csv"), "july,12\n");
  const config = {
    ...structuredClone(DEFAULT_CONFIG),
    daemon: { ...DEFAULT_CONFIG.daemon, dataDir: join(own, "data"), workspaceDir: join(own, "workspace") },
    attachments: { ...DEFAULT_CONFIG.attachments, maxSizeMb: 1 },
    people: PEOPLE,
  } as unknown as GlobalConfig;
  const registry = { get: (id: string) => ({ config: { id, workspaceReadOnlyRoots: [] } }) };
  const h = await missionsHarness({
    settings: { perAgent: 9, maxRunning: 9 },
    ports: { ...givenFilePorts({ config: () => config }, () => asAgent), ...noteFilePorts({ config: () => config, registry: registry as never }, () => asAgent, () => [shop]) },
  });
  const accounts = new Map(Object.entries(ROLES).map(([id, role]) => [id, { id, username: id.slice(4), displayName: id.slice(4), role }]));
  const audited: { action: string; details?: Record<string, unknown> }[] = [];
  const deps = {
    ctx: { config, configSource: join(own, "config.toml") },
    users: { byId: (id: string) => accounts.get(id) ?? null, comesIn: () => true },
    sessions: { openerOfChat: (_: string, chatId: string) => `telegram:${chatId}` },
    missions: h.missions,
    notes: h.notes,
    approvals: NO_APPROVALS,
    audit: { record: (entry: (typeof audited)[number]) => audited.push(entry) },
    secrets: { knownValues: () => ({ SHOP_KEY: KEPT }) },
    folders: { reach: (path: string) => (existsSync(path) ? "writable" : "missing") },
  };
  let principal: unknown;
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  registerMissionRoutes(control as never, deps as never);
  registerMissionFileRoute(control as never, deps as never);
  registerFolderRoutes(control as never, deps as never);

  const ask = async (as: Account, path: string, init: RequestInit = {}) => {
    const account = accounts.get(as)!;
    principal = { kind: "user", actor: as, role: account.role, user: account };
    return await control.request(path, init);
  };
  const post = async (as: Account, path: string, body: Record<string, unknown> | FormData): Promise<Answer> => {
    const init = body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
    const res = await ask(as, path, init);
    return { status: res.status, body: (await res.json()) as Answer["body"] };
  };
  const folder = (id: string) => join(config.daemon.workspaceDir, "private", "nova", "missions", id, "notes");
  /** Each note's folder kept for a mission: one for each that brought a file. */
  const kept = (id: string) => (existsSync(folder(id)) ? readdirSync(folder(id)) : []);
  const rinas = await h.start("sort the receipts", { startedBy: "555", chatId: "555" });
  const record = () => h.store.get(rinas.id)!;
  /** The mission asks, and waits for its answer. */
  const asks = async (question: string) => {
    h.turn(record(), {}, () => h.missions.ask(rinas.id, { question }));
    await h.settle();
    h.tick(1000);
    return record().answers.at(-1)!.at;
  };
  return { h, root, own, shop, letters, audited, ask, post, folder, kept, rinas, record, asks };
}

/** What a page sends with files in it. */
function form(fields: { text?: string; question?: number; files?: [name: string, bytes: Uint8Array<ArrayBuffer> | string][]; paths?: string[] }): FormData {
  const body = new FormData();
  if (fields.text !== undefined) body.append("text", fields.text);
  if (fields.question !== undefined) body.append("question", String(fields.question));
  for (const [name, bytes] of fields.files ?? []) body.append("files", new File([bytes], name));
  for (const path of fields.paths ?? []) body.append("paths", path);
  return body;
}

describe("files from the device the page is on", () => {
  test("go with a note: kept in the mission's folder, and the page is told each one's name, kind and size", async () => {
    const { post, folder, record, rinas, audited } = await house();
    const sent = await post("usr_rina", `/missions/${rinas.id}/tell`, form({ text: "The header is as in the picture.", files: [["header.png", PNG], ["totals.csv", "july,12\n"]] }));
    expect(sent.status).toBe(200);
    // By name alone: where the copy lies is the daemon's to know, and is no use to a browser.
    expect(sent.body.mission!.told[0]).toMatchObject({ text: "The header is as in the picture.", mine: true, files: [{ name: "header.png", kind: "picture", size: PNG.byteLength }, { name: "totals.csv", kind: "file", size: 8 }] });
    expect(sent.body.mission!.told[0]!.files!.map((file) => Object.keys(file).sort())).toEqual([["kind", "name", "size"], ["kind", "name", "size"]]);
    const [picture, table] = record().told[0]!.files!;
    expect(dirname(dirname(picture!.path))).toBe(folder(rinas.id));
    expect([new Uint8Array(readFileSync(picture!.path)), readFileSync(table!.path, "utf8")]).toEqual([PNG, "july,12\n"]);
    expect(audited).toEqual([expect.objectContaining({ action: "mission_tell", details: { mission: rinas.id, chars: 32, files: 2 } })]);
  });

  test("go with an answer, to the question it names, and with a Continue", async () => {
    const { h, post, record, rinas, asks } = await house();
    const first = await asks("Which month?");
    const answered = await post("usr_rina", `/missions/${rinas.id}/answer`, form({ text: "The one in here.", question: first, files: [["month.csv", "june\n"]] }));
    expect(answered.status).toBe(200);
    expect(answered.body.mission!.answers[0]).toMatchObject({ answer: "The one in here.", files: [{ name: "month.csv", kind: "file", size: 5 }] });
    // The question a form names is the one answered: another was asked since this page was read.
    await asks("And which year?");
    const late = await post("usr_rina", `/missions/${rinas.id}/answer`, form({ text: "June.", question: first, files: [["month.csv", "june\n"]] }));
    expect(late).toMatchObject({ status: 409, body: { plain: "This question is already answered." } });
    expect(record().answers.at(-1)!.answer).toBeUndefined();
    await post("usr_rina", `/missions/${rinas.id}/answer`, { text: "2026.", question: record().answers.at(-1)!.at });

    h.missions.pause(rinas.id, "Rina");
    const went = await post("usr_rina", `/missions/${rinas.id}/continue`, form({ text: "With last year's as a guide.", files: [["2025.csv", "x\n"]] }));
    expect(went.status).toBe(200);
    expect(record().told.at(-1)).toMatchObject({ text: "With last year's as a guide.", files: [{ name: "2025.csv", kind: "file" }] });
  });

  test("a stop, a pause and an accept take none, and nothing of the mission changes", async () => {
    const { post, kept, record, rinas } = await house();
    for (const verb of ["stop", "pause", "accept"]) {
      expect([verb, await post("usr_rina", `/missions/${rinas.id}/${verb}`, form({ text: "Here.", files: [["a.csv", "1\n"]] }))]).toEqual([
        verb,
        { status: 400, body: { error: `${verb} takes no files`, plain: "Files go with a note or an answer. Nothing was changed." } },
      ]);
    }
    expect(record().status).toBe("running");
    expect(kept(rinas.id)).toEqual([]);
    // Neither is there a verb of another name, or another person's mission to send one to.
    expect((await post("usr_rina", `/missions/${rinas.id}/shout`, { text: "x" })).status).toBe(404);
    expect((await post("usr_dodi", `/missions/${rinas.id}/tell`, form({ text: "x", files: [["a.csv", "1\n"]] }))).status).toBe(404);
    expect((await post("usr_rina", "/missions/msn_nothinghere/tell", { text: "x" })).status).toBe(404);
    expect((await post("usr_tamu", `/missions/${rinas.id}/tell`, form({ text: "x", files: [["a.csv", "1\n"]] }))).status).toBe(403);
    expect(kept(rinas.id)).toEqual([]);
  });

  test("refused whole, in the page's words, with nothing told and nothing kept", async () => {
    const { post, kept, record, rinas } = await house();
    const good: [string, string] = ["a.csv", "1\n"];
    const refusals: [ReturnType<typeof form>, number, string][] = [
      [form({ text: "Here.", files: [good, ["empty.csv", ""]] }), 400, "empty.csv is empty, so nothing was sent."],
      [form({ text: "Here.", files: [good, ["film.mp4", new Uint8Array(1024 * 1024 + 1)]] }), 413, "film.mp4 is too large: 1 MB at most. Nothing was sent."],
      [form({ text: "Here.", files: Array.from({ length: 11 }, (_, i): [string, string] => [`${i}.csv`, "1\n"]) }), 413, "Attach 10 files and folders at most. Put the rest in one archive."],
      [form({ text: "Here.", files: [good, [".env", "A=1\n"]] }), 409, ".env may hold a password or a key, so nothing was sent. Keep that under Secrets, and tell the mission its name there."],
      [form({ text: "  ", files: [good] }), 409, "Write what it should know first."],
      [form({ text: "x".repeat(4001), files: [good] }), 409, "That is 4001 characters, and a message to a mission can be 4000 at most. Make it shorter, or put the rest in a file and attach it."],
    ];
    for (const [body, status, plain] of refusals) {
      const answer = await post("usr_rina", `/missions/${rinas.id}/tell`, body);
      expect({ status: answer.status, plain: answer.body.plain }).toEqual({ status, plain });
      expect([plain, record().told, kept(rinas.id)]).toEqual([plain, [], []]);
    }
  });

  test("a form cut off on its way is said as that, and is not taken for words alone", async () => {
    const { ask, record, rinas } = await house();
    const res = await ask("usr_rina", `/missions/${rinas.id}/tell`, { method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" }, body: '--x\r\nContent-Disposition: form-data; name="text"\r\n\r\nThe header is' });
    expect([res.status, ((await res.json()) as { plain: string }).plain]).toEqual([400, "What you attached did not arrive whole, so nothing was sent. Try again."]);
    expect(record().told).toEqual([]);
  });

  test("a credential in the words is taken out of the note, and whoever wrote it is told where to keep it", async () => {
    const { post, record, rinas } = await house();
    const sent = await post("usr_rina", `/missions/${rinas.id}/tell`, { text: "Sign in with password: hunter2-hunter2 and go on." });
    expect(sent.status).toBe(200);
    expect(record().told[0]!.text).not.toContain("hunter2");
    expect(sent.body.plain).toEndWith("What looked like a password or a key in it was taken out. Keep that under Secrets, and tell the mission its name there.");
  });
});

describe("files and folders of Nouride's machine", () => {
  test("an admin names them by path, alone or beside a file of their own: a file is copied, a folder is named where it is", async () => {
    const { post, record, kept, rinas, shop, letters } = await house();
    const sent = await post("usr_gading", `/missions/${rinas.id}/tell`, { text: "The shop and the letters it sends.", paths: [join(shop, "totals.csv"), shop, letters] });
    expect(sent.status).toBe(200);
    expect(sent.body.mission!.told[0]!.files).toEqual([
      { name: "totals.csv", kind: "file", size: 8 },
      { name: "shop", kind: "folder", path: shop },
      { name: "letters", kind: "folder", path: letters, closed: true },
    ]);
    // Said to whoever attached it, after where the words went: attaching a folder opens nothing.
    expect(sent.body.plain).toBe(`Kept for its next turn, which reads it first. Its agent cannot open ${letters} yet, and asks for it if the work needs it.`);
    // The file's own copy, so that what the agent reads is what was sent.
    writeFileSync(join(shop, "totals.csv"), "changed\n");
    expect(readFileSync(record().told[0]!.files![0]!.path, "utf8")).toBe("july,12\n");
    expect(kept(rinas.id)).toHaveLength(1);

    const both = await post("usr_gading", `/missions/${rinas.id}/tell`, form({ text: "And this.", files: [["mine.csv", "1\n"]], paths: [shop] }));
    expect(both.body.mission!.told.at(-1)!.files!.map((file) => file.name)).toEqual(["mine.csv", "shop"]);
  });

  test("anybody else names none, however it is sent: nothing on the machine is read for them", async () => {
    const { post, record, kept, rinas, shop } = await house();
    for (const body of [{ text: "Here.", paths: [shop] }, form({ text: "Here.", paths: [join(shop, "totals.csv")] }), { text: "Here.", paths: join(shop, "gone.csv") }]) {
      expect(await post("usr_rina", `/missions/${rinas.id}/tell`, body)).toEqual({ status: 403, body: { error: "only an admin names a path on this machine", plain: "Only an admin can attach what is on Nouride's machine. Attach a file from this device." } });
    }
    expect([record().told, kept(rinas.id)]).toEqual([[], []]);
  });

  test("what may hold a credential is refused by its name, whether it is there or not, through a link and by what is in it", async () => {
    const { post, record, kept, rinas, root, own, shop } = await house();
    writeFileSync(join(own, "data", "secrets.json"), "{}\n");
    writeFileSync(join(own, "data", "nouride.db"), "everybody's chats\n");
    writeFileSync(join(shop, "deploy.pem"), "a key\n");
    symlinkSync(join(shop, "deploy.pem"), join(shop, "readme.txt"));
    symlinkSync(join(own, "data"), join(shop, "data"));
    writeFileSync(join(shop, "log.txt"), `calling with ${KEPT}\n`);
    const refused: [string, string][] = [
      [join(own, "data", "secrets.json"), "secrets.json"],
      [join(own, "data", "nouride.db"), "nouride.db"],
      [join(own, "data", "secrets.missing"), "secrets.missing"],
      [join(shop, "deploy.pem"), "deploy.pem"],
      [join(shop, "readme.txt"), "readme.txt"],
      [join(shop, "data", "nouride.db"), "nouride.db"],
      ["/home/gading/.ssh/id_ed25519", "id_ed25519"],
      ["/home/gading/.netrc-of-mine", ".netrc-of-mine"],
      ["/root/.config", ".config"],
      [join(shop, "log.txt"), "log.txt"],
    ];
    for (const [path, name] of refused) {
      const answer = await post("usr_gading", `/missions/${rinas.id}/tell`, { text: "Here.", paths: [join(shop, "totals.csv"), path] });
      expect({ path, status: answer.status, plain: answer.body.plain }).toEqual({ path, status: 400, plain: `${name} may hold a password or a key, so nothing was sent. Keep that under Secrets, and tell the mission its name there.` });
    }
    // The value a file holds is in no answer.
    expect(JSON.stringify(await post("usr_gading", `/missions/${rinas.id}/tell`, { text: "Here.", paths: [join(shop, "log.txt")] }))).not.toContain(KEPT);
    expect([record().told, kept(rinas.id)]).toEqual([[], []]);
    expect(existsSync(root)).toBe(true);
  });

  test("a path that is not a whole one, nothing there, an empty file and one too large are each said", async () => {
    const { post, record, kept, rinas, shop } = await house();
    writeFileSync(join(shop, "empty.csv"), "");
    writeFileSync(join(shop, "film.mp4"), new Uint8Array(1024 * 1024 + 1));
    const refused: [string, number, string][] = [
      ["shop/totals.csv", 400, "Name the file or folder by its full path, starting with /."],
      ["~/totals.csv", 400, "Name the file or folder by its full path, starting with /."],
      [join(shop, "gone.csv"), 400, `There is nothing at ${join(shop, "gone.csv")}, or Nouride cannot see it. Nothing was sent.`],
      [join(shop, "empty.csv"), 400, "empty.csv is empty, so nothing was sent."],
      [join(shop, "film.mp4"), 413, "film.mp4 is too large: 1 MB at most. Nothing was sent."],
    ];
    for (const [path, status, plain] of refused) {
      const answer = await post("usr_gading", `/missions/${rinas.id}/tell`, { text: "Here.", paths: [path] });
      expect({ path, status: answer.status, plain: answer.body.plain }).toEqual({ path, status, plain });
    }
    expect([record().told, kept(rinas.id)]).toEqual([[], []]);
  });

  test("the browser behind Attach lists files beside folders, and none a note would be refused with", async () => {
    const { ask, post, rinas, shop, own } = await house();
    mkdirSync(join(shop, "src"));
    for (const name of ["deploy.pem", ".env", "notes.md"]) writeFileSync(join(shop, name), "x\n");
    mkdirSync(join(shop, "secrets"));
    writeFileSync(join(own, "data", "nouride.db"), "x\n");
    mkdirSync(join(own, "data", "attachments"));
    const browse = async (path: string, files = "&files=1") => (await (await ask("usr_gading", `/folders/browse?path=${encodeURIComponent(path)}${files}`)).json()) as FolderBrowse;
    const listed = await browse(shop);
    expect(listed.folders).toEqual([{ name: "src", path: join(shop, "src") }]);
    expect(listed.files).toEqual([{ name: "notes.md", path: join(shop, "notes.md"), size: 2 }, { name: "totals.csv", path: join(shop, "totals.csv"), size: 8 }]);
    // Each is taken as it was offered.
    const taken = await post("usr_gading", `/missions/${rinas.id}/tell`, { text: "All of it.", paths: [...listed.folders, ...listed.files!].map((one) => one.path) });
    expect(taken.body.mission!.told[0]!.files!.map((file) => file.name)).toEqual(["src", "notes.md", "totals.csv"]);
    // Nouride's own database is not offered either.
    const data = await browse(join(own, "data"));
    expect([data.folders.map((one) => one.name), data.files]).toEqual([["attachments"], []]);
    // The sheet that gives an agent a folder is offered folders, all of them, as it was.
    const folders = await browse(shop, "");
    expect([folders.folders.map((one) => one.name), folders.files]).toEqual([["secrets", "src"], undefined]);
    expect((await ask("usr_rina", `/folders/browse?path=${encodeURIComponent(shop)}&files=1`)).status).toBe(403);
  });

  test("a folder of thousands lists the first of each and says how many it left out", async () => {
    const { ask, letters } = await house();
    for (let i = 0; i < 503; i += 1) writeFileSync(join(letters, `${String(i).padStart(4, "0")}.txt`), "x");
    const listed = (await (await ask("usr_gading", `/folders/browse?path=${encodeURIComponent(letters)}&files=1`)).json()) as FolderBrowse;
    expect([listed.files!.length, listed.files!.at(-1)!.name, listed.more]).toEqual([500, "0499.txt", 3]);
  });
});

describe("what came with a note, read back on the page", () => {
  test("each by its place: a picture drawn, words as plain text, anything else to save; to whoever may see the mission", async () => {
    const { ask, post, rinas, record, asks, shop } = await house();
    await post("usr_gading", `/missions/${rinas.id}/tell`, form({ text: "These.", files: [["header.png", PNG], ["page.html", "<script>1</script>"], ["totals.csv", "july,12\n"]], paths: [shop] }));
    const note = record().told[0]!.id;
    const open = async (place: string, as: Account = "usr_rina") => await ask(as, `/missions/${rinas.id}/came/${place}`);
    const picture = await open(`${note}/0`);
    expect([picture.status, picture.headers.get("content-type"), picture.headers.get("content-disposition")]).toEqual([200, "image/png", 'inline; filename="header.png"']);
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PNG);
    // A page somebody sent is saved, never run as the dashboard's.
    const page = await open(`${note}/1`);
    expect([page.headers.get("content-type"), page.headers.get("content-disposition")]).toEqual(["application/octet-stream", 'attachment; filename="page.html"']);
    expect(await (await open(`${note}/2`)).text()).toBe("july,12\n");
    // A folder is named, not served; a place there is none of; a note there is none of.
    for (const nowhere of [`${note}/3`, `${note}/9`, `${note}/-1`, `${note}/0x1`, "tel_nothinghere/0"]) expect([nowhere, (await open(nowhere)).status]).toEqual([nowhere, 404]);
    // Another person's is not there for them.
    expect((await open(`${note}/0`, "usr_dodi")).status).toBe(404);

    // An answer's is by when its question was asked.
    const asked = await asks("Which month?");
    await post("usr_rina", `/missions/${rinas.id}/answer`, form({ text: "This one.", question: asked, files: [["month.txt", "june\n"]] }));
    expect(await (await open(`${asked}/0`)).text()).toBe("june\n");
  });

  test("one that is gone since, or a link put in its place, is not served, and the page is told", async () => {
    const { ask, post, rinas, record, own } = await house();
    writeFileSync(join(own, "data", "secrets.json"), "everything\n");
    await post("usr_rina", `/missions/${rinas.id}/tell`, form({ text: "These.", files: [["a.csv", "1\n"], ["b.csv", "2\n"]] }));
    const { id: note, files } = record().told[0]!;
    rmSync(files![0]!.path);
    rmSync(files![1]!.path);
    symlinkSync(join(own, "data", "secrets.json"), files![1]!.path);
    for (const place of [0, 1]) {
      const res = await ask("usr_rina", `/missions/${rinas.id}/came/${note}/${place}`);
      expect([place, res.status, await res.text()]).toEqual([place, 410, JSON.stringify({ error: "that file is no longer on disk" })]);
    }
    const page = (await (await ask("usr_rina", `/missions/${rinas.id}`)).json()) as { mission: MissionView };
    expect(page.mission.told[0]!.files![0]).toEqual({ name: "a.csv", kind: "file", size: 2, gone: true });
  });
});
