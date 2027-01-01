/**
 * What a mission is announced for, and which change is new (`mission-notices.ts`): done, failed, stopped and needs you
 * are; held up, a draft, at work and queued are not. A change seen once is announced once; a browser that kept nothing
 * yet announces nothing on its first look.
 */

import { describe, expect, test } from "bun:test";
import type { MissionView } from "@nouride/wire";
import { announcedAs, doneHow, newNotices, noticeWords } from "@/commons/lib/mission-notices";
import { WIRE } from "./mount-harness.ts";

const listed = (WIRE["/missions"] as { missions: MissionView[] }).missions[0]!;
const mission = (id: string, over: Partial<MissionView>): MissionView => ({ ...listed, id, changeable: true, ...over });
const AT_WORK = mission("m1", { status: "running", seen: "working", waitKind: null, answers: [] });
const DONE = { ...AT_WORK, status: "done" as const, seen: "done" as const, checks: ["true"], reviewed: true };
const HELD = { ...AT_WORK, status: "waiting" as const, seen: "needs_you" as const, waitKind: "retry" as const };
const ASKING = { ...AT_WORK, status: "waiting" as const, seen: "needs_you" as const, waitKind: "input" as const, answers: [{ question: "Singapore\nor Jakarta?", at: 1 }] };

describe("what a mission is announced as", () => {
  test("ended or waiting for the reader; held up, a draft, at work and queued not", () => {
    expect(announcedAs(DONE)).toBe("done");
    expect(announcedAs({ ...AT_WORK, status: "failed", seen: "ended" })).toBe("failed");
    expect(announcedAs({ ...AT_WORK, status: "stopped", seen: "ended" })).toBe("stopped");
    expect(announcedAs(ASKING)).toBe("needs you");
    expect(announcedAs(HELD)).toBeNull();
    expect(announcedAs({ ...AT_WORK, status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null })).toBeNull();
    expect(announcedAs(AT_WORK)).toBeNull();
    expect(announcedAs({ ...AT_WORK, status: "queued" })).toBeNull();
    // Another person's: it waits for them, not the reader.
    expect(announcedAs({ ...ASKING, changeable: false })).toBeNull();
  });
});

describe("which change is new", () => {
  test("nothing on a first look; a change seen once is announced once; held up never", () => {
    const first = newNotices([AT_WORK, { ...DONE, id: "m0" }], null);
    expect(first.announce).toEqual([]);
    const ended = newNotices([DONE, { ...DONE, id: "m0" }], first.kept);
    expect(ended.announce.map((one) => [one.mission.id, one.as])).toEqual([["m1", "done"]]);
    // Read again, or after a reload with what was kept: nothing new.
    expect(newNotices([DONE, { ...DONE, id: "m0" }], ended.kept).announce).toEqual([]);
    expect(newNotices([HELD], newNotices([AT_WORK], {}).kept).announce).toEqual([]);
  });

  test("a mission that asks again after an answer is announced again", () => {
    const asked = newNotices([ASKING], { m1: "" });
    expect(asked.announce.map((one) => one.as)).toEqual(["needs you"]);
    const answered = newNotices([AT_WORK], asked.kept);
    expect(newNotices([ASKING], answered.kept).announce.map((one) => one.as)).toEqual(["needs you"]);
  });

  test("one the reader stopped or accepted themself is announced as any is: nothing asks whose change it was", () => {
    // The walk saw no notice for a mission the walker changed itself, and asked whether that was a rule: it is not one.
    const seen = newNotices([AT_WORK, { ...AT_WORK, id: "m2" }], {});
    const changed = newNotices([{ ...AT_WORK, status: "stopped", seen: "ended" }, { ...DONE, id: "m2" }], seen.kept);
    expect(changed.announce.map((one) => [one.mission.id, one.as])).toEqual([["m1", "stopped"], ["m2", "done"]]);
  });

  test("only the missions listed are kept", () => {
    expect(Object.keys(newNotices([AT_WORK], { gone: "done", m1: "" }).kept)).toEqual(["m1"]);
  });
});

test("its words: a done one how it passed, a question in the agent's words, an ended one why", () => {
  expect(noticeWords(DONE, "done", "Nix")).toEqual({ label: "Mission done", pose: "trophy", tone: "success", line: "Nix · checks passed, reviewed" });
  // Closed by a person while its check kept failing: its reason is the line, and "checks passed" is never said of it.
  const asItStood = { ...DONE, reviewed: false, reason: "accepted by gading as it stood,\nwithout its checks passing" };
  expect(noticeWords(asItStood, "done", "Nix").line).toBe("Nix · accepted by gading as it stood, without its checks passing");
  expect(doneHow(asItStood)).not.toContain("checks passed");
  expect(doneHow({ checks: [], reviewed: false, reason: null })).toBe("");
  expect(noticeWords(ASKING, "needs you", "Nero")).toMatchObject({ label: "Mission needs you", pose: "waiting", tone: "accent", line: "Nero asks: “Singapore or Jakarta?”" });
  expect(noticeWords({ ...AT_WORK, status: "failed", reason: "its checks failed" }, "failed", "Nix")).toEqual({ label: "Mission failed", pose: "stuck", tone: "plain", line: "Nix · its checks failed" });
  expect(noticeWords({ ...AT_WORK, status: "stopped", reason: "stopped by Sam" }, "stopped", "Nix")).toMatchObject({ label: "Mission stopped", line: "Nix · stopped by Sam" });
  expect(noticeWords({ ...AT_WORK, status: "stopped", startedAt: null, reason: "dropped by Sam" }, "stopped", "Nix")).toMatchObject({ label: "Mission dropped", line: "Nix · dropped by Sam" });
});
