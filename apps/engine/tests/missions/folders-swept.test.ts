/**
 * What becomes of the folder the daemon made for a mission, once the mission has ended (`missions/timers.ts`): removed
 * a week on whatever is in it, sooner where the disk is low and nothing in it is uncommitted; one kept from before the
 * folder was a workbench given a week and its chat told once; one no record names removed the same way; and what the
 * sweep writes to the log. In a file of its own: these are one subject, and the missions' own tests are long.
 */

import { describe, expect, test } from "bun:test";
import { addLogSink, type LogEntry } from "@nouride/shared";
import { missionsHarness } from "./harness.ts";

describe("an ended mission's folder", () => {
  test("a week on, the folder the daemon made for it is removed whatever is in it, for one that worked in a folder a person named too", async () => {
    // Work nobody committed kept such a folder for good: on a live box seven held 1.4 GB, for a file a framework
    // writes again and the missions' own reports.
    const h = await missionsHarness({ settings: { maxRunning: 4, perAgent: 4 }, unsavedIn: () => ["/w/nova/missions/x/worktree"] });
    const own = await h.start("own folder");
    const named = await h.start("in the repo", { workdir: "/srv/repo" });
    h.missions.stop(own.id, "Gading");
    h.missions.stop(named.id, "Gading");
    h.tick(6 * 24 * 60 * 60_000);
    h.missions.tick();
    expect(h.removed).toEqual([]);
    h.tick(2 * 24 * 60 * 60_000);
    h.missions.tick();
    await h.settle();
    // Each asked once, and neither with a look at what is uncommitted first: its week is over.
    expect([...h.removed].sort()).toEqual([own.id, named.id].sort());
    expect(h.keepingUnsaved).toEqual([]);
    // Not again an hour later.
    h.tick(61 * 60_000);
    h.missions.tick();
    await h.settle();
    expect(h.removed).toHaveLength(2);
  });
});

describe("a folder kept before it was a workbench", () => {
  const DAY = 24 * 60 * 60_000;

  test("has a week from the first start that holds it to be one, its chat told once which files and the day; then it goes", async () => {
    // Its own notice said "The folder is kept while it is there": removed within the hour of an update, it was not.
    let since = { at: 0, first: false };
    const h = await missionsHarness({
      settings: { maxRunning: 4, perAgent: 4 },
      unsavedIn: (mission) => (mission.title === "holds work" ? ["/w/nova/missions/x/worktree"] : []),
      leftUncommitted: async () => ["src/parser.ts"],
      workbenchSince: () => since,
    });
    const holds = await h.start("holds work");
    const clean = await h.start("all committed");
    h.missions.stop(holds.id, "Gading");
    h.missions.stop(clean.id, "Gading");
    await h.settle();
    h.tick(20 * DAY);
    // The first start with the rule: now.
    since = { at: h.now(), first: true };
    const said = h.told.length;
    h.missions.tick();
    await h.settle();
    expect(h.removed).toEqual([clean.id]);
    const goes = new Date(since.at + 7 * DAY).toISOString().slice(0, 10);
    expect(h.told.slice(said).map((one) => one.text)).toEqual([
      `holds work (${holds.id.slice(0, 10)}) ended a while ago, and its folder was kept for files nobody committed. A mission's folder is now removed a week after it ends, whatever is in it. Not committed in its folder: src/parser.ts. The folder is removed on ${goes} with whatever is in it: have what should be kept committed before then.`,
    ]);
    // Looked at again each hour, kept, and not told twice.
    h.tick(2 * DAY);
    h.missions.tick();
    await h.settle();
    expect(h.removed).toEqual([clean.id]);
    expect(h.told).toHaveLength(said + 1);
    // Its week from that start over: it goes with whatever is in it.
    h.tick(6 * DAY);
    h.missions.tick();
    await h.settle();
    expect(h.removed).toEqual([clean.id, holds.id]);
  });

  test("a start after the one that began it says nothing again; a mission that ended since has its own week and no more", async () => {
    let since = { at: 0, first: false };
    const h = await missionsHarness({ settings: { maxRunning: 4, perAgent: 4 }, unsavedIn: () => ["/w/nova/missions/x/worktree"], leftUncommitted: async () => ["notes.md"], workbenchSince: () => since });
    const before = await h.start("ended before");
    h.missions.stop(before.id, "Gading");
    await h.settle();
    h.tick(10 * DAY);
    // Not the run that began it: a restart inside the week.
    since = { at: h.now() - DAY, first: false };
    const after = await h.start("ended since");
    h.missions.stop(after.id, "Gading");
    await h.settle();
    const said = h.told.length;
    h.missions.tick();
    await h.settle();
    expect(h.removed).toEqual([]);
    expect(h.told).toHaveLength(said);
    // A week on: the one from before is past the week it was given, and the one since past its own.
    h.tick(8 * DAY);
    h.missions.tick();
    await h.settle();
    expect([...h.removed].sort()).toEqual([before.id, after.id].sort());
  });
});

describe("what the sweep says", () => {
  const said: LogEntry[] = [];
  addLogSink((entry) => void (entry.component === "missions.timers" && said.push(entry)));

  test("removed, of a folder it removed; nothing of an ended mission whose folder was not there", async () => {
    // After every restart the sweep came to each mission of the last thirty days again and logged "removed" for all
    // of them: 41 lines a sweep on the box, for folders gone a week or more. In a sandbox over a copy of the live data
    // the same lines read as the copy deleting the live install's folders.
    const gone = new Set<string>();
    const h = await missionsHarness({ settings: { maxRunning: 4, perAgent: 4 }, noFolder: (mission) => gone.has(mission.id) });
    const there = await h.start("its folder is there");
    const not = await h.start("its folder went long ago");
    gone.add(not.id);
    h.missions.stop(there.id, "Gading");
    h.missions.stop(not.id, "Gading");
    said.length = 0;
    h.tick(8 * 24 * 60 * 60_000);
    h.missions.tick();
    await h.settle();
    expect(said.filter((entry) => entry.message.includes("folder")).map((entry) => [entry.message, (entry.data as { mission: string }).mission])).toEqual([["an ended mission's folder removed", there.id]]);
    // Both were looked at, and one was removed; neither with a look at what is uncommitted, its week being over.
    expect(h.keepingUnsaved).toEqual([]);
    expect(h.removed).toEqual([there.id]);
  });
});

describe("an ended mission's folder, with the disk low", () => {
  test("goes an hour after it ended, oldest first, and then not over work nobody committed: that has its week", async () => {
    // Sixteen ended missions' folders held 1.9 GB on the live box; a Box on a small eMMC cannot keep a week.
    let freeMb: number | null = null;
    const holdsWork = new Set<string>();
    const h = await missionsHarness({ settings: { maxRunning: 4, perAgent: 4 }, diskLow: () => freeMb, unsavedIn: (mission) => (holdsWork.has(mission.id) ? ["/w/nova/missions/x/worktree"] : []) });
    const older = await h.start("older");
    const unsaved = await h.start("its work was never committed");
    holdsWork.add(unsaved.id);
    h.missions.stop(older.id, "Gading");
    h.missions.stop(unsaved.id, "Gading");
    h.tick(30 * 60_000);
    const newer = await h.start("newer");
    h.missions.stop(newer.id, "Gading");
    h.tick(2 * 60 * 60_000);
    h.missions.tick();
    await h.settle();
    // Room on the disk: a week, as ever.
    expect(h.removed).toEqual([]);
    freeMb = 600;
    h.tick(2 * 60 * 60_000);
    h.missions.tick();
    await h.settle();
    // Early, each is asked what is uncommitted first, and the one that holds some stays: its notice named a day.
    expect(h.removed).toEqual([older.id, newer.id]);
    expect([...new Set(h.keepingUnsaved)].sort()).toEqual([older.id, unsaved.id, newer.id].sort());
    // Asked again each hour while the disk is low, and still kept.
    h.tick(61 * 60_000);
    h.missions.tick();
    await h.settle();
    expect(h.removed).toEqual([older.id, newer.id]);
    // Its week over, it goes with whatever is in it, and nothing asks first.
    const asked = h.keepingUnsaved.length;
    h.tick(8 * 24 * 60 * 60_000);
    h.missions.tick();
    await h.settle();
    expect(h.removed).toEqual([older.id, newer.id, unsaved.id]);
    expect(h.keepingUnsaved).toHaveLength(asked);
  });
});

describe("a folder no mission's record names", () => {
  const DAY = 24 * 60 * 60_000;

  test("a week untouched, is removed whatever is in it: not a newer one, and not one a record still names", async () => {
    // On the live box fourteen such folders had stayed since their missions' records went, and nothing looked at them.
    let folders: { agentId: string; id: string; changedAt: number }[] = [];
    const h = await missionsHarness({ left: () => folders, unsavedInLeft: (id) => (id === "msn_unsaved" ? ["/w/nova/missions/msn_unsaved/worktree"] : []) });
    const recorded = await h.start("still on record");
    h.missions.stop(recorded.id, "Gading");
    // The folders are looked at once an hour.
    h.tick(61 * 60_000);
    const at = h.now();
    folders = [
      { agentId: "nova", id: "msn_gone", changedAt: at - 8 * DAY },
      { agentId: "nox", id: "msn_another", changedAt: at - 30 * DAY },
      { agentId: "nova", id: "msn_fresh", changedAt: at - 6 * DAY },
      // Work in it nobody committed: kept for that, it stayed for good, with nobody left to ask what the work was.
      { agentId: "nova", id: "msn_unsaved", changedAt: at - 40 * DAY },
      // Its record is still there: the sweep of ended missions is the one that decides for it.
      { agentId: "nova", id: recorded.id, changedAt: at - 40 * DAY },
    ];
    h.missions.tick();
    await h.settle();
    expect(h.removedLeft).toEqual(["msn_gone", "msn_another", "msn_unsaved"]);
    expect(h.askedLeft).toEqual(["nova:msn_gone", "nox:msn_another", "nova:msn_unsaved"]);
    // Each is looked at once while it is there.
    h.tick(61 * 60_000);
    h.missions.tick();
    await h.settle();
    expect(h.askedLeft).toHaveLength(3);
    // The newer one, once its week has passed.
    h.tick(2 * DAY);
    h.missions.tick();
    await h.settle();
    expect(h.removedLeft).toEqual(["msn_gone", "msn_another", "msn_unsaved", "msn_fresh"]);
  });

  test("kept from before a folder was a workbench, one that holds uncommitted work has a week from then, and goes after it", async () => {
    let folders: { agentId: string; id: string; changedAt: number }[] = [];
    let since = { at: 0, first: false };
    const h = await missionsHarness({ left: () => folders, unsavedInLeft: (id) => (id === "msn_unsaved" ? ["/w/nova/missions/msn_unsaved/worktree"] : []), workbenchSince: () => since });
    h.tick(61 * 60_000);
    since = { at: h.now(), first: true };
    folders = [
      { agentId: "nova", id: "msn_clean", changedAt: h.now() - 40 * DAY },
      { agentId: "nova", id: "msn_unsaved", changedAt: h.now() - 40 * DAY },
    ];
    h.missions.tick();
    await h.settle();
    expect(h.removedLeft).toEqual(["msn_clean"]);
    // Asked again each hour of its week, and kept.
    h.tick(3 * DAY);
    h.missions.tick();
    await h.settle();
    expect(h.removedLeft).toEqual(["msn_clean"]);
    h.tick(5 * DAY);
    h.missions.tick();
    await h.settle();
    expect(h.removedLeft).toEqual(["msn_clean", "msn_unsaved"]);
  });

  test("what was looked at is let go once the folder is gone", async () => {
    let folders = [{ agentId: "nova", id: "msn_gone", changedAt: 0 }];
    const h = await missionsHarness({ left: () => folders });
    h.tick(8 * DAY);
    h.missions.tick();
    await h.settle();
    expect(h.removedLeft).toEqual(["msn_gone"]);
    expect(h.missions.tables().swept).toBe(1);
    folders = [];
    h.tick(61 * 60_000);
    h.missions.tick();
    expect(h.missions.tables().swept).toBe(0);
  });

  test("a daemon that cannot list or remove them looks at none", async () => {
    const h = await missionsHarness();
    h.tick(8 * DAY);
    h.missions.tick();
    await h.settle();
    expect(h.askedLeft).toEqual([]);
  });
});
