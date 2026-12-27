/**
 * A piece of work a mission hands out as a mission of its own: what its parent is told, how the parent waits for it,
 * and that the parent is never what holds it back.
 */

import { describe, expect, test } from "bun:test";
import { blockedBy } from "@/modules/missions/decide.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { missionsHarness } from "./harness.ts";

describe("a mission handed out from inside another", () => {
  test("tells the one it came from how it ended — the parent's next turn starts from that", async () => {
    const h = await missionsHarness({ settings: { maxRunning: 4 } });
    const parent = await h.start("ship the release");
    const child = await h.start("write the notes", { agentId: "nox", parentId: parent.id });
    h.turn(child, {}, () => h.missions.claim(child.id, { kind: "done", summary: "Done.", report: "Notes written.", files: [] }));
    await h.settle();
    h.missions.accept(child.id, "Gading");
    const told = h.queued.filter((one) => one.chatId === parent.id).at(-1)!;
    expect(told.text).toContain(`the mission you handed to nox, ${child.id.slice(0, 10)}, is done: Notes written.`);
  });

  test("its parent waits for it as for a job of its own: no next turn with nothing to do, no nudge — its end is the next", async () => {
    // A parent with nothing left but its child's result went round idle turns into `stuck`, and the child's end found it
    // waiting and was dropped.
    const h = await missionsHarness({ settings: { maxRunning: 4 } });
    const parent = await h.start("ship the release");
    const child = await h.start("write the notes", { agentId: "nox", parentId: parent.id });
    const parentTurns = () => h.queued.filter((one) => one.chatId === parent.id);
    h.turn(parent, { worked: 0 });
    expect(parentTurns()).toHaveLength(1);
    h.tick(3 * 60 * 60_000);
    h.missions.tick();
    expect(h.store.get(parent.id)!.status).toBe("running");
    expect(parentTurns()).toHaveLength(1);
    h.turn(h.store.get(child.id)!, {}, () => h.missions.claim(child.id, { kind: "fail", reason: "no access to the wiki", report: "" }));
    expect(parentTurns().at(-1)!.text).toContain("ended (failed): gave up: no access to the wiki");
  });

  test("handed to its own agent, it starts beside its parent: the parent takes no turn until it ends, so held behind it neither ever moved", async () => {
    // `per_agent` 1, as an install has it: the piece stayed queued behind its parent, and its parent waited for the piece.
    const h = await missionsHarness();
    const parent = await h.start("ship the release");
    const child = await h.start("write the notes", { parentId: parent.id });
    expect(h.store.get(child.id)!.status).toBe("running");
    expect(h.told.filter((one) => one.mission === child.id && one.text.includes("waits"))).toEqual([]);
    h.turn(parent, {});
    h.turn(h.store.get(child.id)!, {}, () => h.missions.claim(child.id, { kind: "fail", reason: "no access to the wiki", report: "" }));
    expect(h.queued.filter((one) => one.chatId === parent.id).at(-1)!.text).toContain("ended (failed): gave up: no access to the wiki");
  });

  test("only its parent is set aside: a second piece for the same agent waits for the first, and starts when that ends", async () => {
    const h = await missionsHarness({ settings: { maxRunning: 4 } });
    const parent = await h.start("ship the release");
    const first = await h.start("write the notes", { parentId: parent.id });
    const second = await h.start("write the changelog", { parentId: parent.id });
    expect(h.store.get(second.id)!.status).toBe("queued");
    expect(h.told.filter((one) => one.mission === second.id).at(-1)!.text).toContain(`Nova works on one mission at a time and is on "write the notes"`);
    h.turn(h.store.get(first.id)!, {}, () => h.missions.claim(first.id, { kind: "fail", reason: "no access to the wiki", report: "" }));
    await h.settle();
    expect(h.store.get(second.id)!.status).toBe("running");
  });

  test("its parent holds neither the box's count nor its folder against it, and holds both against any other", () => {
    const parent = { id: "msn_parent", title: "The release", agentId: "nova", workdir: "/work/site", status: "running", startedAt: 1, parentId: null } as Mission;
    const onePlace = { perAgent: 1, maxRunning: 1 };
    const same = (dir: string) => dir;
    expect(blockedBy({ id: "msn_child", agentId: "nox", workdir: "/work/site", parentId: parent.id } as Mission, [parent], onePlace, same)).toBeNull();
    expect(blockedBy({ id: "msn_other", agentId: "nox", workdir: "/work/else", parentId: null } as Mission, [parent], onePlace, same)).toBe(`this machine runs one mission at a time and is running "The release"`);
    expect(blockedBy({ id: "msn_other", agentId: "nox", workdir: "/work/site", parentId: null } as Mission, [parent], { perAgent: 1, maxRunning: 4 }, same)).toBe(`"The release" is working in the same folder (/work/site)`);
    // A child's own child there is none of (one level only), and a child is held by what its parent is not: another's work.
    const busy = { id: "msn_busy", title: "The audit", agentId: "nox", workdir: "/work/else", status: "running", startedAt: 1, parentId: null } as Mission;
    expect(blockedBy({ id: "msn_child", agentId: "nox", workdir: "/work/site", parentId: parent.id } as Mission, [parent, busy], { perAgent: 1, maxRunning: 4 }, same, () => "Nox")).toBe(`Nox works on one mission at a time and is on "The audit"`);
  });

  test("how it went is on its parent's page — an end that came while the parent waited for a person is not lost", async () => {
    const h = await missionsHarness({ settings: { maxRunning: 4 } });
    const parent = await h.start("ship the release");
    const child = await h.start("write the notes", { agentId: "nox", parentId: parent.id });
    h.turn(parent, {}, () => h.missions.ask(parent.id, { question: "Which version?" }));
    h.turn(child, {}, () => h.missions.claim(child.id, { kind: "done", summary: "Done.", report: "Notes written.", files: [] }));
    await h.settle();
    h.missions.accept(child.id, "Gading");
    h.missions.answer(parent.id, "0.8.1", { name: "Gading" });
    const page = h.missions.shapeFor("nova", h.queued.filter((one) => one.chatId === parent.id).at(-1)!)!.text;
    expect(page).toContain(`Missions you handed out: ${child.id.slice(0, 10)} to nox (done: Notes written.)`);
  });
});
