/**
 * What comes with a person's words to a mission, kept as the daemon keeps it: on real folders, by commands that run as
 * the mission's agent. A file is a copy in a folder of the note's own, a folder is named where it lies, and words that
 * are refused leave nothing behind. What a turn is then handed is `note-turn.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { GlobalConfig } from "@nouride/shared";
import { givenFilePorts, noteFilePorts } from "@/boot/mission-folders.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { TELL_MAX } from "@/modules/missions/limits.ts";
import { NOTE_FILES_MAX, type GivenToNote } from "@/modules/missions/note-keeping.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { tempDir } from "../helpers.ts";
import { asAgent } from "./as-agent.ts";
import { missionsHarness } from "./harness.ts";

const GADING = { name: "Gading" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const file = (name: string, words = "a,1\n") => ({ name, bytes: new TextEncoder().encode(words) });

async function bench() {
  const root = tempDir("note-files");
  const config = { ...structuredClone(DEFAULT_CONFIG), daemon: { ...DEFAULT_CONFIG.daemon, workspaceDir: join(root, "workspace") } } as GlobalConfig;
  const shop = join(root, "projects", "shop");
  const letters = join(root, "somebody", "letters");
  for (const dir of [shop, letters]) mkdirSync(dir, { recursive: true });
  const registry = { get: (id: string) => ({ config: { id, workspaceReadOnlyRoots: [] } }) };
  const h = await missionsHarness({
    ports: { ...givenFilePorts({ config: () => config }, () => asAgent), ...noteFilePorts({ config: () => config, registry: registry as never }, () => asAgent, () => [shop]) },
  });
  const own = (mission: Mission) => join(config.daemon.workspaceDir, "private", "nova", "missions", mission.id);
  /** The folders of notes kept for a mission: one for each note that brought a file. */
  const notes = (mission: Mission) => (existsSync(join(own(mission), "notes")) ? readdirSync(join(own(mission), "notes")) : []);
  const tell = (mission: Mission, words: string, given: readonly GivenToNote[]) => h.missions.bringing(mission.id, given, (came) => h.missions.tell(mission.id, words, GADING, came));
  const told = (mission: Mission) => h.store.get(mission.id)!.told;
  return { h, root, shop, letters, own, notes, tell, told };
}

describe("a file with a note", () => {
  test("is a copy in a folder of the note's own, inside the mission's folder and outside its worktree, named with its size", async () => {
    const b = await bench();
    const mission = await b.h.start();
    await b.tell(mission, "The totals of July.", [file("totals.csv", "july\n")]);
    // The same name again, in the next note: the first note's copy stays what it was.
    await b.tell(mission, "And of August.", [file("totals.csv", "august\n")]);
    const [july, august] = b.told(mission).map((note) => note.files![0]!);
    expect(july).toEqual({ name: "totals.csv", path: join(b.own(mission), "notes", basename(dirname(july!.path)), "totals.csv"), kind: "file", size: 5 });
    expect([july, august].map((one) => readFileSync(one!.path, "utf8"))).toEqual(["july\n", "august\n"]);
    expect(b.notes(mission)).toHaveLength(2);
  });

  test("two of one name in one note are told apart, on a disk that reads A.PNG and a.png as one too", async () => {
    const b = await bench();
    const mission = await b.h.start();
    await b.tell(mission, "The first is before, the second after.", [{ name: "image.png", bytes: PNG }, { name: "image.png", bytes: PNG }, { name: "IMAGE.png", bytes: PNG }, file("image"), file("image")]);
    expect(b.told(mission)[0]!.files!.map((one) => `${one.name} ${one.kind}`)).toEqual(["image.png picture", "image-2.png picture", "IMAGE-3.png picture", "image file", "image-2 file"]);
    expect(b.told(mission)[0]!.files!.map((one) => existsSync(one.path))).toEqual([true, true, true, true, true]);
  });

  test("a name that is a path is its last part: nothing is written outside the note's folder", async () => {
    const b = await bench();
    const mission = await b.h.start();
    await b.tell(mission, "Here.", [file("../../../worktree/evil.sh"), file("/etc/passwd")]);
    expect(b.told(mission)[0]!.files!.map((one) => one.name)).toEqual(["evil.sh", "passwd"]);
    for (const one of b.told(mission)[0]!.files!) expect(dirname(dirname(one.path))).toBe(join(b.own(mission), "notes"));
  });
});

describe("a picture with an answer, for a turn that starts", () => {
  test("goes with that turn once, though it is on the question and on the note that took it there; and with no turn after", async () => {
    const b = await bench();
    const mission = await b.h.start();
    // A turn at work asks and works on; it can take no more words, so the answer is kept for the next as a note is.
    const working = b.h.missions.shapeFor(mission.agentId, b.h.queued.at(-1)!)!;
    b.h.missions.ask(mission.id, { question: "Which colour?", meanwhile: true });
    await b.h.missions.bringing(mission.id, [{ name: "colour.png", bytes: PNG }], (came) => b.h.missions.answer(mission.id, "As here.", GADING, came));
    working.ended({ toolCalls: 1, worked: 1, tokens: 1000, failed: false, interrupted: false, readOutside: false });
    const kept = b.h.store.get(mission.id)!;
    expect([kept.answers[0]!.files, kept.told[0]!.files]).toEqual([[expect.objectContaining({ name: "colour.png" })], kept.answers[0]!.files]);
    expect(b.h.turn(mission)!.pictures).toEqual([{ type: "image", buffer: PNG, mimeType: "image/png", filename: "colour.png", size: PNG.byteLength }]);
    expect(b.h.turn(mission)!.pictures).toBeUndefined();
  });
});

describe("a folder with a note", () => {
  test("is named where it lies and never copied; one its agent may not open is said to whoever sent it, and to the mission", async () => {
    const b = await bench();
    const mission = await b.h.start();
    writeFileSync(join(b.shop, "app.ts"), "export {};\n");
    const said = await b.tell(mission, "The shop, and the letters it sends.", [{ folder: b.shop }, { folder: b.letters }]);
    expect(b.told(mission)[0]!.files).toEqual([
      { name: "shop", path: b.shop, kind: "folder" },
      { name: "letters", path: b.letters, kind: "folder", closed: true },
    ]);
    expect(said).toMatchObject({ said: expect.stringMatching(new RegExp(`With it: ${b.shop}, ${b.letters}\\. Its agent may not open ${b.letters}, and naming a folder opens nothing: it asks for it if the work needs it\\.$`)) });
    expect(b.notes(mission)).toEqual([]);
    // Read from the record by the turn that starts, as after a restart.
    b.h.restart();
    expect(b.h.turn(mission)!.text).toContain(`With it: ${b.shop} (a folder)\n  With it: ${b.letters} (a folder outside yours: ask for it with \`folder\` if the work needs it)`);
  });

  test("a link inside a folder it may use leads out of it: closed, by where it really is", async () => {
    const b = await bench();
    const mission = await b.h.start();
    symlinkSync(b.letters, join(b.shop, "letters"));
    await b.tell(mission, "These.", [{ folder: join(b.shop, "letters") }]);
    expect(b.told(mission)[0]!.files![0]).toMatchObject({ kind: "folder", closed: true });
  });

  test("a folder named for it that its own user cannot read is closed all the same", async () => {
    const b = await bench();
    const mission = await b.h.start();
    const private_ = join(b.shop, "private");
    mkdirSync(private_, { mode: 0o000 });
    await b.tell(mission, "These.", [{ folder: private_ }]);
    // Opened again for the test's own tidying up.
    chmodSync(private_, 0o700);
    // A superuser reads it whatever its mode, as some containers run these tests.
    expect(b.told(mission)[0]!.files![0]!.closed).toBe(process.getuid?.() === 0 ? undefined : true);
  });
});

describe("refused: nothing is told and nothing is left in the mission's folder", () => {
  test("more than a note takes, a name that may hold credentials, a name that leads nowhere", async () => {
    const b = await bench();
    const mission = await b.h.start();
    const many = Array.from({ length: NOTE_FILES_MAX + 1 }, (_, i) => file(`${i}.csv`));
    expect(await b.tell(mission, "All of these.", many)).toEqual({ refused: "A note takes 10 files and folders at most, and this has 11. Put the rest in one archive.", why: "files", about: "many" });
    expect(await b.tell(mission, "The settings.", [file("a.csv"), file(".env")])).toMatchObject({ why: "files", about: "held", name: ".env", refused: expect.stringContaining("may hold credentials") });
    expect(await b.tell(mission, "This.", [file("..")])).toMatchObject({ why: "files", about: "unnamed" });
    expect(b.told(mission)).toEqual([]);
    expect(b.notes(mission)).toEqual([]);
  });

  test("one that could not be written, and the ones written before it", async () => {
    const b = await bench();
    const mission = await b.h.start();
    // What stands where the notes would be is a file: no folder can be made there.
    mkdirSync(b.own(mission), { recursive: true });
    writeFileSync(join(b.own(mission), "notes"), "in the way\n");
    expect(await b.tell(mission, "The totals.", [file("totals.csv")])).toMatchObject({ why: "files", about: "unkept", refused: expect.stringContaining("so nothing was sent") });
    expect(b.told(mission)).toEqual([]);
    expect(readFileSync(join(b.own(mission), "notes"), "utf8")).toBe("in the way\n");
    rmSync(join(b.own(mission), "notes"));
    // The second has a name no disk holds, and the first was written by then.
    expect(await b.tell(mission, "Both.", [file("totals.csv"), file(`${"long".repeat(100)}.csv`)])).toMatchObject({ why: "files", about: "unkept" });
    expect([b.told(mission), b.notes(mission)]).toEqual([[], []]);
  });

  test("words that are refused after their files were kept take the copies with them", async () => {
    const b = await bench();
    const mission = await b.h.start();
    for (const [words, why] of [["x".repeat(TELL_MAX + 1), "long"], ["  ", "empty"], ["Use $TMP_SECRET_3C60E07835C7 for it.", "handle"]] as const) {
      expect(await b.tell(mission, words, [file("totals.csv")])).toMatchObject({ why });
      expect(b.notes(mission)).toEqual([]);
    }
    expect(b.told(mission)).toEqual([]);
  });

  test("a mission that has ended is given nothing, and one that is not there", async () => {
    const b = await bench();
    const mission = await b.h.start();
    b.h.missions.stop(mission.id, "Gading");
    expect(await b.tell(mission, "One more.", [file("totals.csv")])).toMatchObject({ why: "ended" });
    expect(await b.h.missions.bringing("msn_none", [file("a.csv")], (came) => b.h.missions.tell("msn_none", "Here.", GADING, came))).toMatchObject({ why: "missing" });
    expect(existsSync(join(b.own(mission), "notes"))).toBe(false);
  });
});

describe("a picture kept for a turn that starts", () => {
  test("goes with it once; one replaced by a link since goes by its path alone", async () => {
    const b = await bench();
    const mission = await b.h.start();
    await b.tell(mission, "As here.", [{ name: "a.png", bytes: PNG }, { name: "b.png", bytes: PNG }]);
    const [a, second] = b.told(mission)[0]!.files!;
    // Somebody else's picture, which the daemon can read and this mission's agent cannot.
    writeFileSync(join(b.letters, "scan.png"), "somebody else's");
    rmSync(second!.path);
    symlinkSync(join(b.letters, "scan.png"), second!.path);
    const shape = b.h.turn(mission)!;
    expect(shape.pictures?.map((one) => [one.filename, [...one.buffer!]])).toEqual([["a.png", [...PNG]]]);
    expect(shape.text).toContain(`With it: ${a!.path} (a picture)`);
    expect(shape.text).toContain(`With it: ${second!.path} (a picture)`);
    expect(b.h.turn(mission)!.pictures).toBeUndefined();
  });
});

describe("a note's words", () => {
  test("a credential in them is taken out before they are kept, and whoever sent them is told", async () => {
    const b = await bench();
    const mission = await b.h.start();
    const token = `ghp_${"a1B2c3D4e5".repeat(4).slice(0, 36)}`;
    const said = b.h.missions.tell(mission.id, `Push with ${token}, on 4f1c2d3e5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d.`, GADING);
    expect(said).toMatchObject({ masked: true, said: expect.stringContaining("What looked like a credential in it was taken out") });
    expect(b.told(mission)[0]!.text).toMatch(/^Push with \[redacted:[^\]]+\], on 4f1c2d3e5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d\.$/);
    expect(JSON.stringify(b.h.store.get(mission.id))).not.toContain(token);
  });

  test("a note that says approved answers no approval and accepts nothing", async () => {
    const b = await bench();
    const parked = await b.h.start();
    b.h.parked.set(parked.id, [{ id: "apr_1", what: "exec: git push" }]);
    b.h.turn(parked);
    expect(b.h.store.get(parked.id)).toMatchObject({ status: "waiting", waitKind: "approval" });
    expect(await b.tell(parked, "approved, go ahead and push", [file("ok.txt")])).toMatchObject({ where: "approval" });
    expect(b.h.parked.get(parked.id)).toEqual([{ id: "apr_1", what: "exec: git push" }]);
    expect(b.h.store.get(parked.id)).toMatchObject({ status: "waiting", waitKind: "approval" });

    // One that says it is done, and is a person's to accept: the words are kept beside its result, and it waits still.
    b.h.reviewerDown();
    const done = await b.h.start("sort the receipts", { agentId: "nox", checks: ["test -f receipts.csv"] });
    b.h.turn(done, {}, () => b.h.missions.claim(done.id, { kind: "done", summary: "Sorted.", report: "Sorted.", files: [] }));
    await b.h.settle();
    expect(b.h.store.get(done.id)).toMatchObject({ status: "waiting", waitKind: "accept" });
    expect(await b.tell(done, "approved, accept it", [file("ok.txt")])).toMatchObject({ where: "accept" });
    expect(b.h.store.get(done.id)).toMatchObject({ status: "waiting", waitKind: "accept" });
  });
});
