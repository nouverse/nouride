/**
 * A Telegram group that became a supergroup, at the start after Telegram said so (`boot/chat-moves.ts`): what every part
 * of the daemon kept of it is found under its new id, by what reads it, and nothing of it under the old one. Through the
 * same opening of the stores a start goes through, over an install whose every part was written by what keeps it.
 *
 * That no table and no state is forgotten is held elsewhere: `contracts/key-columns.test.ts`, and the list in
 * `commons/daemon-state-chats.ts`, which does not compile without each state.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { removePath } from "@nouride/runtime";
import { PACK_FIELDS } from "@nouride/persona";
import { sessionIdFor } from "@nouride/shared";
import type { Stores } from "@/boot/stores.ts";
import { alertsMoved, bindingsMoved } from "@/boot/chat-moves.ts";
import { openAndMigrate } from "@/db/index.ts";
import { attachmentsOf } from "@/modules/attachments/store.ts";
import { describeConfig } from "@/modules/config/schema.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { tempDir } from "../helpers.ts";
import { filesUnder, GROUP, installWithMovedGroup, MOVE, OTHER_GROUP, startOn, SUPERGROUP, TALKERS } from "./fixtures/moved-chat.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

async function install(late = false): Promise<string> {
  const root = tempDir("moved-chat");
  cleanup.push(() => removePath(root));
  await installWithMovedGroup(root, late);
  return root;
}

async function start(root: string): Promise<Awaited<ReturnType<typeof startOn>>> {
  const stores = await startOn(root);
  cleanup.push(() => stores.db.close());
  return stores;
}

/** What one agent reads back of its conversation in a chat, each through what reads it while the daemon runs. */
function kept(stores: Stores, { agentId, gatewayId }: { agentId: string; gatewayId: string }, chatId: string) {
  const key = { agentId, gatewayId, chatId };
  const messages = stores.sessions.messagesById(sessionIdFor(key)) ?? [];
  const named = messages.flatMap((message) => String(message.content).match(/\/\S+\.txt/g) ?? []);
  return {
    talked: messages.length,
    // The files its messages name, opened where they are named, each in this conversation's own folder.
    opens: named.map((path) => existsSync(path) && readFileSync(path, "utf8").split("\n")[0]),
    inItsFolder: named.every((path) => [stores.attachments.rootFor(key), stores.spill.rootFor({ agentId, sessionId: sessionIdFor(key) })].some((folder) => path.startsWith(`${folder}/`))),
    files: stores.attachments.takeStock([key]).length,
    notes: stores.notes.tasks(key).map((task) => task.title),
  };
}

const NOTHING = { talked: 0, opens: [], inItsFolder: true, files: 0, notes: [] };

describe("a group that became a supergroup, at the next start", () => {
  test("goes on as it was: its conversations, files, notes, schedule, memory and settings are the supergroup's", async () => {
    const root = await install();
    const stores = await start(root);

    for (const talker of TALKERS) {
      expect(kept(stores, talker, SUPERGROUP)).toEqual({ talked: 2, opens: [`first for ${talker.agentId}`, `first's output for ${talker.agentId}`], inItsFolder: true, files: 1, notes: ["first's task"] });
      expect(kept(stores, talker, GROUP)).toEqual(NOTHING);
      expect(kept(stores, talker, OTHER_GROUP)).toMatchObject({ talked: 2, files: 1, notes: ["elsewhere's task"] });
    }
    expect(stores.notes.plan({ ...TALKERS[0]!, chatId: SUPERGROUP })?.steps).toEqual([{ text: "one", state: "active" }]);
    expect(stores.notes.setAside({ ...TALKERS[0]!, chatId: SUPERGROUP })?.titles).toEqual(["Set aside in the group"]);
    // Each message by its number where it was sent: the two sevens are two messages.
    expect(stores.roomMessages.forChat("telegram:nova", SUPERGROUP).map(({ id, text }) => ({ id, text }))).toEqual([{ id: `${GROUP}~7`, text: "first said" }, { id: "7", text: "after the word" }]);
    expect(stores.cron.list({ includeDisabled: true })[0]).toMatchObject({ target: { chatId: SUPERGROUP }, delivery: { gatewayId: "telegram:iris", chatId: SUPERGROUP } });

    const state = (name: Parameters<typeof stores.state.get>[0]) => JSON.parse(stores.state.get(name)!) as unknown;
    expect(state("groups-told-people")).toEqual([`telegram:${SUPERGROUP}`, `telegram:${OTHER_GROUP}`, `discord:${GROUP}`]);
    expect(state("external-sessions")).toEqual({ [`nova|telegram:nova|${SUPERGROUP}`]: "s1", [`nova|telegram:nova|${SUPERGROUP}|asked`]: "s2", [`nova|telegram:nova|${OTHER_GROUP}`]: "s3" });
    expect(state("cli-left-running")).toMatchObject({ "nova|s1": { chatId: SUPERGROUP }, "nova|s3": { chatId: OTHER_GROUP } });

    const memory = filesUnder(join(root, "memory"));
    expect(memory["groups/garden.md"]).toContain(`chat: telegram:nova:${SUPERGROUP}\n`);
    expect(memory["shared.md"]).toContain(`says ${GROUP}. ([[x]]) {sam, in telegram:iris:${SUPERGROUP}}`);
    expect(memory["shared.md"]).toContain(`{in telegram:nova:${OTHER_GROUP}}`);
    expect(memory["shared.md"]).toContain(`{in discord:main:${GROUP}}`);
    expect(JSON.parse(memory[".deleted.json"]!)).toEqual({ [`telegram:nova:${SUPERGROUP}`]: "2026-12-30T03:00:00.999Z" });

    // The file as its person wrote it, and the config this daemon goes on with.
    expect(readFileSync(join(root, "config.toml"), "utf8")).toContain(`[alerts]\n# The group everyone reads.\ngateway = "telegram:iris"\nchat_id = "${SUPERGROUP}"\n`);
    expect(stores.config.alerts.chatId).toBe(SUPERGROUP);
    expect(readFileSync(join(root, "agents/nova/config.toml"), "utf8")).toBe(`# Nova's own.\n[channels]\n"telegram:nova" = ["${SUPERGROUP}", "${OTHER_GROUP}"]\n"discord:main" = ["${GROUP}"]\n`);
    expect(readFileSync(join(root, "agents/iris/config.toml"), "utf8")).toBe(`[channels]\n"telegram:iris" = ["${SUPERGROUP}"]\n`);

    // Filed under its new id from here on, and nothing is left to do: what follows changes nothing.
    expect(stores.chatMoves.on("telegram")).toEqual([{ from: GROUP, to: SUPERGROUP, knownAs: SUPERGROUP }]);
    expect(stores.chatMoves.unfinished()).toEqual([]);
  });

  test("a conversation begun under the new id before the word came is one with the group's: what was said first, then what was said since", async () => {
    const stores = await start(await install(true));
    const [nova, iris] = TALKERS as [(typeof TALKERS)[number], (typeof TALKERS)[number]];
    expect(kept(stores, nova, SUPERGROUP)).toEqual({ talked: 4, opens: ["first for nova", "first's output for nova", "since for nova", "since's output for nova"], inItsFolder: true, files: 2, notes: ["first's task", "since's task"] });
    expect(kept(stores, iris, SUPERGROUP)).toMatchObject({ talked: 2, files: 1, notes: ["first's task"] });
    for (const talker of TALKERS) expect(kept(stores, talker, GROUP)).toEqual(NOTHING);
    expect(stores.notes.plan({ ...nova, chatId: SUPERGROUP })?.task).toBe("first's task");
    expect(stores.notes.setAside({ ...nova, chatId: SUPERGROUP })?.titles).toEqual(["Set aside in the group", "Set aside in the supergroup"]);
    expect(stores.sessions.list({ agentId: "nova" }).map((session) => session.chatId).sort()).toEqual([SUPERGROUP, OTHER_GROUP].sort());
    expect(stores.roomMessages.forChat("telegram:nova", SUPERGROUP).map(({ id, text }) => `${id} ${text}`).sort()).toEqual([`${GROUP}~7 first said`, "7 since said"].sort());
  });

  test("moves once: the start after that finds nothing to do, and leaves every file as it is", async () => {
    const root = await install();
    (await startOn(root)).db.close();
    const before = filesUnder(root);
    (await startOn(root)).db.close();
    const after = filesUnder(root);
    const own = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith("data/nouride.db")));
    expect(own(after)).toEqual(own(before));
  });

  test("takes along the notes and files of an agent nobody spoke to there for months, and of one whose pack is gone", async () => {
    const iris = TALKERS[1]!;
    const quiet = await install();
    const db = await openAndMigrate(join(quiet, "data/nouride.db"));
    db.prepare("DELETE FROM sessions WHERE agent_id = 'iris'").run();
    db.close();
    const gone = await install();
    removePath(join(gone, "agents/iris"));
    for (const [root, talked] of [[quiet, 0], [gone, 2]] as const) {
      const stores = await start(root);
      expect(kept(stores, iris, SUPERGROUP)).toMatchObject({ talked, files: 1, notes: ["first's task"] });
      expect(kept(stores, iris, GROUP)).toEqual(NOTHING);
    }
  });

  test.skipIf(process.getuid?.() === 0)("notes that cannot be read, under either id, are left where they are, and go along at the start that can read them", async () => {
    const root = await install(true);
    const nova = TALKERS[0]!;
    const its = [GROUP, SUPERGROUP].map((chatId) => new NotesStore(join(root, "data/notes")).pathOf({ ...nova, chatId }).notes);
    for (const closed of its) {
      const words = readFileSync(closed, "utf8");
      chmodSync(closed, 0);
      const stores = await startOn(root);
      expect(stores.chatMoves.unfinished()).toHaveLength(1);
      stores.db.close();
      chmodSync(closed, 0o600);
      expect(readFileSync(closed, "utf8")).toBe(words);
    }
    const stores = await start(root);
    expect(kept(stores, nova, SUPERGROUP).notes).toEqual(["first's task", "since's task"]);
    expect(stores.chatMoves.unfinished()).toEqual([]);
  });

  /** Each thing that is moved by itself, with what keeps it where it is once that is closed, and whether it has moved. */
  const [nova, iris] = TALKERS as [(typeof TALKERS)[number], (typeof TALKERS)[number]];
  const PARTS: Record<string, { closes?: (root: string) => string; moved: (root: string, stores: Awaited<ReturnType<typeof startOn>>) => boolean }> = {
    "one agent's files": { closes: (root) => join(root, "attachments/nova"), moved: (_, stores) => kept(stores, nova, SUPERGROUP).files === 1 },
    "one agent's notes": { closes: (root) => new NotesStore(join(root, "data/notes")).pathOf({ ...nova, chatId: GROUP }).notes, moved: (_, stores) => kept(stores, nova, SUPERGROUP).notes.length === 1 },
    "another agent's files and notes": { moved: (_, stores) => kept(stores, iris, SUPERGROUP).files === 1 && kept(stores, iris, SUPERGROUP).notes.length === 1 },
    "the memory": { closes: (root) => join(root, "memory/groups"), moved: (root) => filesUnder(join(root, "memory"))["groups/garden.md"]!.includes(SUPERGROUP) },
    "a pack": { closes: (root) => join(root, "agents/nova"), moved: (root) => readFileSync(join(root, "agents/nova/config.toml"), "utf8").includes(SUPERGROUP) },
    "where the alerts go": { moved: (_, stores) => stores.config.alerts.chatId === SUPERGROUP },
  };
  // A folder that may be read and not written to, and one that may not even be looked into: what is in it is not gone.
  for (const [what, { closes }] of Object.entries(PARTS).filter(([, part]) => part.closes)) {
    for (const to of [0o500, 0]) {
      test.skipIf(process.getuid?.() === 0)(`${what} cannot be moved (${to.toString(8)}): the rest goes, and it goes along at a start that can move it`, async () => {
        const root = await install();
        const moved = (stores: Awaited<ReturnType<typeof startOn>>) => Object.keys(PARTS).filter((part) => PARTS[part]!.moved(root, stores));
        const closed = to === 0 && what === "one agent's notes" ? dirname(closes!(root)) : closes!(root);
        const mode = statSync(closed).mode;
        chmodSync(closed, statSync(closed).isDirectory() ? to : 0);
        const first = await startOn(root);
        chmodSync(closed, mode);
        expect(moved(first)).toEqual(Object.keys(PARTS).filter((part) => part !== what));
        expect(first.chatMoves.unfinished()).toHaveLength(1);
        first.db.close();
        const second = await start(root);
        expect(moved(second)).toEqual(Object.keys(PARTS));
        expect(second.chatMoves.unfinished()).toEqual([]);
      });
    }
  }

  test.skipIf(process.getuid?.() === 0)("files under both ids, or every pack, in a folder nobody may look into: taken along by the start that can", async () => {
    const root = await install(true);
    const older = attachmentsOf(join(root, "attachments"), { ...nova, chatId: GROUP });
    for (const closed of [join(root, "agents"), older]) {
      const mode = statSync(closed).mode;
      chmodSync(closed, 0);
      const stores = await startOn(root);
      chmodSync(closed, mode);
      expect(stores.chatMoves.unfinished()).toHaveLength(1);
      stores.db.close();
    }
    const stores = await start(root);
    expect(stores.chatMoves.unfinished()).toEqual([]);
    expect(kept(stores, nova, SUPERGROUP)).toMatchObject({ files: 2, inItsFolder: true });
    expect(existsSync(older)).toBe(false);
  });

  test.skipIf(process.getuid?.() === 0)("what lies beside the packs and is none holds back nothing, closed to the daemon", async () => {
    const root = await install();
    for (const name of ["lost+found", ".Trash-1000", ".git", "skills", "shared"]) {
      const beside = join(root, "agents", name);
      mkdirSync(beside, { recursive: true });
      chmodSync(beside, 0);
      cleanup.push(() => chmodSync(beside, 0o700));
    }
    expect((await start(root)).chatMoves.unfinished()).toEqual([]);
  });

  test("stopped at any of its steps, or failed by any of its looks, the next start ends where one that nothing stopped does", async () => {
    const run = async (...ways: string[]) => {
      const root = tempDir("moved-chat-stops");
      cleanup.push(() => removePath(root));
      const child = spawn(process.execPath, [join(import.meta.dir, "fixtures/chat-move-stops.ts"), root, ...ways], { cwd: join(import.meta.dir, "../.."), stdio: ["ignore", "pipe", "inherit"] });
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
      expect(await new Promise((resolve) => child.on("close", resolve))).toBe(0);
      return JSON.parse(out.trim().split("\n").at(-1)!) as { stops: Record<"dead" | "once" | "look", number>; faults: string[] };
    };
    const [stopped, failed] = await Promise.all([run("dead", "once"), run("look")]);
    expect([...stopped.faults, ...failed.faults]).toEqual([]);
    // Two agents' folders and notes, three files of memory, the config and two packs: it did stop, many times over.
    expect(Math.min(stopped.stops.dead, stopped.stops.once)).toBeGreaterThan(20);
    expect(failed.stops.look).toBeGreaterThan(80);
  }, 120_000);

  test("a pack that cannot be written is tried again at the next start, and the rest has moved", async () => {
    const root = await install();
    const pack = join(root, "agents/nova/config.toml");
    const whole = readFileSync(pack, "utf8");
    writeFileSync(pack, "[channels\n");
    const first = await startOn(root);
    expect(first.chatMoves.unfinished()).toHaveLength(1);
    expect(first.sessions.kept(sessionIdFor({ ...TALKERS[0]!, chatId: SUPERGROUP }))).toBe(true);
    expect(readFileSync(join(root, "agents/iris/config.toml"), "utf8")).toContain(SUPERGROUP);
    first.db.close();

    writeFileSync(pack, whole);
    const second = await start(root);
    expect(second.chatMoves.unfinished()).toEqual([]);
    expect(readFileSync(pack, "utf8")).toContain(`"telegram:nova" = ["${SUPERGROUP}", "${OTHER_GROUP}"]`);
  });
});

describe("what the settings name a chat in", () => {
  test("every setting with a chat in it is one the move writes, or names none", () => {
    const named = (path: string, type: string) => type !== "boolean" && /chat|channel/.test(path);
    expect(describeConfig().filter(({ path, type }) => named(path, type)).map(({ path }) => path)).toEqual(["alerts.chat_id"]);
    expect(PACK_FIELDS.filter(({ path, type }) => named(path, type)).map(({ path }) => path)).toEqual(["channels"]);
  });

  test("only the chat that moved, on its own platform", () => {
    const move = { ...MOVE, knownAs: GROUP };
    for (const text of [`[alerts]\ngateway = "discord:main"\nchat_id = "${GROUP}"\n`, `[alerts]\ngateway = "telegram:nova"\nchat_id = "${OTHER_GROUP}"\n`, "[alerts]\ncooldown_ms = 5\n", ""]) expect(alertsMoved(text, move)).toBe(text);
    for (const text of [`[channels]\n"discord:main" = ["${GROUP}"]\n`, `[channels]\n"telegram:nova" = ["${OTHER_GROUP}"]\n`, "[llm]\nmodel = \"x\"\n", ""]) expect(bindingsMoved(text, move)).toBe(text);
  });
});
