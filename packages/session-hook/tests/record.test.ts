/** What was said, kept on that computer until it was sent (`src/program/record.ts`). */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SaidTurn } from "../src/apps.ts";
import { Records, stretchesOf } from "../src/program/record.ts";

const HOUR = 3_600_000;
const at = (time: string) => new Date(`2026-12-30T${time}:00`).getTime();
const user = (text: string, when: number): SaidTurn => ({ role: "user", text, at: when });
const reply = (text: string, when: number): SaidTurn => ({ role: "assistant", text, at: when });

describe("a session taken as the conversations it was", () => {
  test("is one for as long as it goes on, and a new one after hours of silence or on another day", () => {
    const said = [user("a", at("09:00")), reply("b", at("09:05")), user("c", at("12:59")), reply("d", at("13:00")), user("e", at("17:00")), reply("f", at("17:01")), user("g", at("23:50")), reply("h", at("23:51")), user("i", at("23:59") + 5 * 60_000), reply("j", at("23:59") + 6 * 60_000)];
    expect(stretchesOf(said).map(({ id, turns }) => [id, turns.map(({ text }) => text).join("")])).toEqual([
      ["202612300900", "abcd"],
      ["202612301700", "ef"],
      ["202612302350", "gh"],
      ["202612310004", "ij"],
    ]);
  });

  test("keeps a reply with what it answers, however long that took", () => {
    expect(stretchesOf([user("build it all", at("18:00")), reply("done", at("18:00") + 9 * HOUR)])).toHaveLength(1);
  });
});

describe("the file of a session", () => {
  let folder: string;
  let now = at("10:00");
  beforeEach(() => {
    folder = join(mkdtempSync(join(tmpdir(), "nouride-hook-record-")), "sessions");
    now = at("10:00");
  });
  afterEach(() => rmSync(join(folder, ".."), { recursive: true, force: true }));
  const records = () => new Records(folder, () => now);

  test("is its owner's alone to read, and holds what was said in order", () => {
    records().add("one", user("hello\nthere", at("09:00")));
    records().add("one", reply("hi", at("09:01")));
    expect(records().said("one")).toEqual([user("hello\nthere", at("09:00")), reply("hi", at("09:01"))]);
    expect([statSync(folder).mode & 0o777, statSync(join(folder, "one.jsonl")).mode & 0o777]).toEqual([0o700, 0o600]);
  });

  test("is one file whatever the app calls the session, and never one outside its folder", () => {
    records().add("../../etc/passwd", user("x", at("09:00")));
    records().add("", user("x", at("09:00")));
    records().add("..", user("x", at("09:00")));
    expect(readdirSync(folder)).toEqual(["------etc-passwd.jsonl"]);
    expect(records().said("../../etc/passwd")).toHaveLength(1);
  });

  test("says what waits: a stretch with a question and an answer in it, until all of it was sent", () => {
    const mine = records();
    mine.add("one", user("a", at("09:00")));
    expect(mine.waiting("one")).toEqual([]);
    mine.add("one", reply("b", at("09:01")));
    const [stretch] = mine.waiting("one");
    expect(stretch!.turns).toHaveLength(2);
    mine.markSent("one", stretch!);
    expect(mine.waiting("one")).toEqual([]);
    mine.add("one", user("c", at("09:30")));
    expect(mine.waiting("one").map(({ id, turns }) => [id, turns.length])).toEqual([["202612300900", 3]]);
    mine.add("one", user("later", at("16:00")));
    mine.add("one", reply("yes", at("16:01")));
    mine.markSent("one", mine.waiting("one")[0]!);
    expect(mine.waiting("one").map(({ id }) => id)).toEqual(["202612301600"]);
  });

  test("goes on past a line that was not written whole", () => {
    records().add("one", user("a", at("09:00")));
    writeFileSync(join(folder, "one.jsonl"), '{"role":"user","te\n{"role":"tool","text":"x","at":1}\n7\n', { flag: "a" });
    records().add("one", reply("b", at("09:01")));
    expect(records().said("one").map(({ text }) => text)).toEqual(["a", "b"]);
    writeFileSync(join(folder, "one.sent.json"), "{");
    expect(records().waiting("one")).toHaveLength(1);
  });

  test("is found again once nothing was said in it for a while, and forgotten after a month", () => {
    const touched = (name: string, ago: number) => utimesSync(join(folder, name), (now - ago) / 1000, (now - ago) / 1000);
    for (const session of ["quiet", "busy", "old", "sent"]) {
      records().add(session, user("a", at("09:00")));
      records().add(session, reply("b", at("09:01")));
    }
    records().markSent("sent", records().waiting("sent")[0]!);
    touched("quiet.jsonl", 11 * 60_000);
    touched("busy.jsonl", 2 * 60_000);
    touched("sent.jsonl", 11 * 60_000);
    touched("old.jsonl", 31 * 24 * HOUR);
    expect(records().left(10 * 60_000)).toEqual(["quiet"]);
    expect(existsSync(join(folder, "old.jsonl"))).toBe(false);
    expect(new Records(join(folder, "none")).left(0)).toEqual([]);
  });
});
