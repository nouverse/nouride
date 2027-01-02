/**
 * Work notes on disk (0.7.26, `modules/notes/`): a section per task, written whole, checked before it is kept, set aside
 * after two weeks untouched.
 *
 * The case they exist for: a four-hour audit in a WhatsApp group (2026-10-20) lost which documents were done, the rules
 * the person had set, and that Excel had to be closed first, to compaction and the trim. These hold that place.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { removePath } from "@nouride/runtime";
import { cleanBody, parseNotes, renderNotes } from "@/modules/notes/format.ts";
import { NotesRefused, NotesStore, STALE_AFTER_MS } from "@/modules/notes/store.ts";
import { notesTail, tailFor } from "@/modules/notes/tail.ts";
import { tempDir } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePath(dir);
});

const MIRA = { agentId: "nouva", gatewayId: "whatsapp:nouva", chatId: "audit-group@g.us" };
const AUDIT = "Verify 52 documents in KK 1.1";
const BODY = "- Done: 1–30\n- Next: 31\n- Rules: certain fit → v; misfit → -\n- Facts: laptop 192.0.2.15 (user mira); close Excel before overwriting";

function store(now = () => 1_000_000) {
  const dir = tempDir("notes");
  dirs.push(dir);
  return { notes: new NotesStore(join(dir, "notes"), now), dir: join(dir, "notes") };
}

describe("the file", () => {
  test("a section per task, read back as written", () => {
    const tasks = [
      { title: AUDIT, body: BODY },
      { title: "Payment types", body: "- Next: LS / UP for each" },
    ];
    expect(parseNotes(renderNotes(tasks))).toEqual(tasks);
  });

  test("a heading inside a task's words would start a task of its own, so it becomes a smaller one", () => {
    expect(cleanBody("## Done\n# Next\n### Facts")).toBe("### Done\n### Next\n### Facts");
  });
});

describe("writing", () => {
  test("write creates a task and replaces it by its title — case and spacing do not make two", async () => {
    const { notes } = store();
    expect(await notes.write(MIRA, AUDIT, BODY)).toEqual({ created: true });
    expect(await notes.write(MIRA, "verify 52  documents in kk 1.1", "- Done: 1–40")).toEqual({ created: false });
    expect(notes.tasks(MIRA)).toEqual([{ title: AUDIT, body: "- Done: 1–40" }]);
  });

  test("remove takes one task out, and the plan kept with it", async () => {
    const { notes } = store();
    await notes.write(MIRA, AUDIT, BODY);
    await notes.write(MIRA, "Payment types", "- Next: LS / UP");
    await notes.keepPlan(MIRA, AUDIT, [{ text: "check 31–52", state: "active" }]);
    expect((await notes.remove(MIRA, AUDIT))?.title).toBe(AUDIT);
    expect(notes.tasks(MIRA).map((task) => task.title)).toEqual(["Payment types"]);
    expect(notes.plan(MIRA)).toBeUndefined();
    expect(await notes.remove(MIRA, "nothing of that name")).toBeNull();
  });

  test("past 8 KB a write is refused, with how to make room", async () => {
    const { notes } = store();
    await notes.write(MIRA, AUDIT, BODY);
    const refused = notes.write(MIRA, "Huge", "x".repeat(9_000));
    await expect(refused).rejects.toBeInstanceOf(NotesRefused);
    await expect(refused).rejects.toThrow(/condense what is finished/);
    expect(notes.tasks(MIRA)).toHaveLength(1);
  });

  test("a credential's value is refused — its name or handle is what goes in", async () => {
    const { notes } = store();
    await expect(notes.write(MIRA, "Deploy", "token ghp_0123456789abcdefghijklmnopqrstuvwxyzAB")).rejects.toThrow(/credential/);
    await notes.write(MIRA, "Deploy", "- Facts: github_token is bound; the one sent in chat is $TMP_SECRET_0123456789ab");
    expect(notes.tasks(MIRA)).toHaveLength(1);
  });

  test("two chats are two files, even when their ids clean to the same name", async () => {
    const { notes } = store();
    await notes.write({ ...MIRA, chatId: "a:b" }, "One", "x");
    await notes.write({ ...MIRA, chatId: "a_b" }, "Two", "y");
    expect(notes.tasks({ ...MIRA, chatId: "a:b" }).map((task) => task.title)).toEqual(["One"]);
    expect(notes.tasks({ ...MIRA, chatId: "a_b" }).map((task) => task.title)).toEqual(["Two"]);
  });

  test("a person's edit of the whole file keeps when an unchanged task was written", async () => {
    let now = 1_000_000;
    const { notes } = store(() => now);
    await notes.write(MIRA, AUDIT, BODY);
    await notes.write(MIRA, "Payment types", "- Next: LS / UP");
    now += STALE_AFTER_MS - 1;
    // The person fixes a fact in one task; the other is not touched, and still goes stale on its own clock.
    await notes.replace(MIRA, renderNotes([{ title: AUDIT, body: `${BODY}\n- Facts: the file is on the D: drive` }, { title: "Payment types", body: "- Next: LS / UP" }]));
    now += 2;
    expect(await notes.sweep(now)).toBe(1);
    expect(notes.tasks(MIRA).map((task) => task.title)).toEqual([AUDIT]);
  });

  test("a heading with no words under it is kept as words, never dropped with what stood under it", async () => {
    const { notes } = store();
    const tasks = await notes.replace(MIRA, "## Audit\n\n- Done: 1\n\n## \n\n- Next: 2\n");
    expect(tasks).toEqual([{ title: "Audit", body: "- Done: 1\n\n### \n\n- Next: 2" }]);
  });
});

describe("clearing and setting aside", () => {
  test("clear says how many tasks went, and keeps the file before a day", async () => {
    // The real clock: the copy's age is its file's.
    let now = Date.now();
    const { notes, dir } = store(() => now);
    await notes.write(MIRA, AUDIT, BODY);
    await notes.write(MIRA, "Payment types", "- Next");
    expect(await notes.clear(MIRA)).toBe(2);
    expect(notes.tasks(MIRA)).toEqual([]);
    expect(await notes.clear(MIRA)).toBe(0);
    const prev = `${notes.pathOf(MIRA).notes.replace(/\.md$/, "")}.prev.md`;
    expect(readFileSync(prev, "utf8")).toContain(AUDIT);
    now += 25 * 60 * 60_000;
    await notes.sweep(now);
    expect(existsSync(prev)).toBe(false);
    expect(dir).toBeTruthy();
  });

  test("a conversation deleted on purpose keeps no copy", async () => {
    const { notes } = store();
    await notes.write(MIRA, AUDIT, BODY);
    await notes.clear(MIRA);
    const prev = `${notes.pathOf(MIRA).notes.replace(/\.md$/, "")}.prev.md`;
    expect(existsSync(prev)).toBe(true);
    await notes.write(MIRA, AUDIT, BODY);
    expect(await notes.clear(MIRA, { keep: false })).toBe(1);
    expect(existsSync(prev)).toBe(false);
  });

  test("a conversation deleted on purpose keeps nothing of a task set aside", async () => {
    let now = 1_000_000;
    const { notes } = store(() => now);
    await notes.write(MIRA, AUDIT, BODY);
    now += STALE_AFTER_MS + 1;
    await notes.sweep(now);
    expect(await notes.clear(MIRA, { keep: false })).toBe(0);
    expect(existsSync(notes.pathOf(MIRA).archive)).toBe(false);
    expect(notes.setAside(MIRA)).toBeUndefined();
  });

  test("a task untouched two weeks is set aside to the archive, and the agent is told once", async () => {
    let now = 1_000_000;
    const { notes } = store(() => now);
    await notes.write(MIRA, AUDIT, BODY);
    now += STALE_AFTER_MS - 1;
    await notes.write(MIRA, "Payment types", "- Next");
    now += 2;
    expect(await notes.sweep(now)).toBe(1);
    expect(notes.tasks(MIRA).map((task) => task.title)).toEqual(["Payment types"]);
    expect(readFileSync(notes.pathOf(MIRA).archive, "utf8")).toContain(`## ${AUDIT} (set aside`);
    const tail = tailFor(notes, MIRA)!;
    expect(tail).toContain(`Set aside on`);
    expect(tail).toContain(notes.pathOf(MIRA).archive);
    await notes.acknowledge(MIRA);
    expect(tailFor(notes, MIRA)).not.toContain("Set aside");
  });
});

describe("what the model reads", () => {
  test("every task, with its plan under it — and nothing at all when there is nothing", async () => {
    const { notes } = store();
    expect(tailFor(notes, MIRA)).toBeUndefined();
    await notes.write(MIRA, AUDIT, BODY);
    await notes.keepPlan(MIRA, AUDIT, [
      { text: "copy the 52 rows", state: "done" },
      { text: "check 31–52", state: "active" },
      { text: "documents 5 and 7", state: "skipped", reason: "no physical document yet" },
    ]);
    const tail = tailFor(notes, MIRA)!;
    expect(tail).toStartWith("WORK NOTES");
    expect(tail).toContain(`## ${AUDIT}\n${BODY}\nPlan (2/3 done):`);
    expect(tail).toContain("2. [~] check 31–52");
    expect(tail).toContain("3. [-] documents 5 and 7 (skipped: no physical document yet)");
  });

  test("a plan for a task the notes do not have makes the task", async () => {
    const { notes } = store();
    await notes.keepPlan(MIRA, "Reorganise the sheet", [{ text: "sort", state: "pending" }]);
    expect(notes.tasks(MIRA)).toEqual([{ title: "Reorganise the sheet", body: "" }]);
    expect(notesTail({ tasks: notes.tasks(MIRA), plan: notes.plan(MIRA), archive: "x" })).toContain("1. [ ] sort");
  });
});

describe("a chat that got another id", () => {
  const WAS = { ...MIRA, gatewayId: "telegram:nouva", chatId: "-5100" };
  const NOW = { ...WAS, chatId: "-1006035" };

  test("takes its notes along: every task, its plan, what was set aside and the copy before the last clear", async () => {
    let at = 1_000;
    const { notes, dir } = store(() => at);
    await notes.write(WAS, "Cleared", "- Done");
    await notes.clear(WAS);
    await notes.write(WAS, "Old", "- Next");
    at += STALE_AFTER_MS + 1;
    await notes.write(WAS, AUDIT, BODY);
    await notes.keepPlan(WAS, AUDIT, [{ text: "check 31–52", state: "active" }]);
    await notes.sweep(at);
    const before = { tasks: notes.tasks(WAS), plan: notes.plan(WAS), written: notes.writtenAt(WAS, AUDIT), setAside: notes.setAside(WAS) };
    expect(before.setAside?.titles).toEqual(["Old"]);
    const files = () => [...notes.written()].map((text) => text.replaceAll(NOW.chatId, WAS.chatId)).sort();
    const kept = files();

    await notes.moveChat(WAS, NOW);
    expect({ tasks: notes.tasks(NOW), plan: notes.plan(NOW), written: notes.writtenAt(NOW, AUDIT), setAside: notes.setAside(NOW) }).toEqual(before);
    expect([notes.tasks(WAS), notes.plan(WAS), notes.setAside(WAS)]).toEqual([[], undefined, undefined]);
    expect(files()).toEqual(kept);
    expect(existsSync(dir)).toBe(true);
    // Once more, as a start that stopped halfway does, and for a chat that never had any.
    await notes.moveChat(WAS, NOW);
    await notes.moveChat({ ...WAS, chatId: "-77" }, { ...WAS, chatId: "-78" });
    expect(files()).toEqual(kept);
  });

  test("with notes under both ids they are one set: every task once, of two with one title the newer chat's, its plan, and its copy before the last clear", async () => {
    let at = 1_000;
    const { notes } = store(() => at);
    for (const key of [WAS, NOW]) {
      await notes.write(key, "Cleared", `- In ${key.chatId}`);
      await notes.clear(key);
    }
    await notes.write(WAS, "Old", "- Aside");
    await notes.write(NOW, "Newer", "- Aside too");
    at += STALE_AFTER_MS;
    await notes.sweep(at);
    await notes.write(WAS, AUDIT, "- Done: 1–30");
    await notes.write(WAS, "Payment types", "- Next: LS");
    await notes.keepPlan(WAS, AUDIT, [{ text: "check 31–52", state: "active" }]);
    at += 10;
    await notes.write(NOW, "verify 52 documents in KK 1.1", "- Done: 1–40");
    await notes.keepPlan(NOW, AUDIT, [{ text: "check 41–52", state: "active" }]);
    await notes.moveChat(WAS, NOW);
    expect(notes.tasks(NOW)).toEqual([{ title: "Payment types", body: "- Next: LS" }, { title: "verify 52 documents in KK 1.1", body: "- Done: 1–40" }]);
    expect(notes.plan(NOW)?.steps).toEqual([{ text: "check 41–52", state: "active" }]);
    expect([notes.writtenAt(NOW, "Payment types"), notes.writtenAt(NOW, AUDIT)]).toEqual([at - 10, at]);
    expect(notes.setAside(NOW)?.titles).toEqual(["Old", "Newer"]);
    expect(readFileSync(notes.pathOf(NOW).archive, "utf8")).toMatch(/^## Old .*- Aside\n.*## Newer .*- Aside too/s);
    expect(readFileSync(notes.pathOf(NOW).notes.replace(/md$/, "prev.md"), "utf8")).toContain(`- In ${NOW.chatId}`);
    expect(notes.tasks(WAS)).toEqual([]);
  });
});
