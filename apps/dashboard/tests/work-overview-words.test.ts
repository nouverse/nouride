/**
 * What Work's overview says, decided apart from how it is drawn: the greeting's sentence for each mix of counts, a
 * mission as a road (how far, its stops, its line), what is helping out with whose it is and what for, and the day's
 * automations as beats. Each is a pure function, so every answer is read here without a page.
 */

import { describe, expect, test } from "bun:test";
import type { AutomationSummary, BackgroundJob, CronRunEntry, KnownChat } from "@nouride/wire";
import { clockAt, comingNext, dayBeats, whenNext, whenNextRuns } from "@/commons/lib/automation-day";
import { runningNow } from "@/commons/lib/job-words";
import { onTheRoad, roadShare } from "@/commons/lib/mission-road";
import { busyLine, waitingTitle } from "@/modules/work/lib/greeting";
import { helpingOut } from "@/modules/work/lib/helping";
import { automation } from "./automation-fixtures.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;

describe("the greeting's sentence", () => {
  test("says how many things wait in a word, one of them as one, and nothing as nothing", () => {
    expect([0, 1, 2, 3, 10, 11, 24].map(waitingTitle)).toEqual([
      "Nothing is waiting for you",
      "One thing is waiting for you",
      "Two things are waiting for you",
      "Three things are waiting for you",
      "Ten things are waiting for you",
      "11 things are waiting for you",
      "24 things are waiting for you",
    ]);
  });

  test("lists what is moving, each part left out when it is zero, one and many said right", () => {
    expect(busyLine({ waiting: 2, missions: 1, helpers: 3, next: "at 22:00" })).toBe("Everyone else is busy: 1 mission on the road, 3 helpers at work, and the next automation at 22:00.");
    expect(busyLine({ waiting: 2, missions: 2, helpers: 1, next: null })).toBe("Everyone else is busy: 2 missions on the road and 1 helper at work.");
    expect(busyLine({ waiting: 1, missions: 0, helpers: 4, next: "tomorrow at 06:30" })).toBe("Everyone else is busy: 4 helpers at work and the next automation tomorrow at 06:30.");
    expect(busyLine({ waiting: 1, missions: 3, helpers: 0, next: null })).toBe("Everyone else is busy: 3 missions on the road.");
  });

  test("with nothing waiting there is no \"else\", and with only an automation to come nobody is said to be busy", () => {
    expect(busyLine({ waiting: 0, missions: 1, helpers: 0, next: null })).toBe("Your agents are busy: 1 mission on the road.");
    expect(busyLine({ waiting: 0, missions: 0, helpers: 0, next: "at 22:00" })).toBe("The next automation runs at 22:00.");
    expect(busyLine({ waiting: 3, missions: 0, helpers: 0, next: "at 22:00" })).toBe("The next automation runs at 22:00.");
    expect(busyLine({ waiting: 3, missions: 0, helpers: 0, next: null })).toBe("Nothing else is moving right now.");
    expect(busyLine({ waiting: 0, missions: 0, helpers: 0, next: null })).toBe("");
  });

  test("a mission held up for its model is on the road, and the line says how many of them are", () => {
    expect(busyLine({ waiting: 1, missions: 2, heldUp: 1, helpers: 0, next: "at 23:30" })).toBe("Everyone else is busy: 2 missions on the road (1 held up) and the next automation at 23:30.");
    expect(busyLine({ waiting: 0, missions: 1, heldUp: 1, helpers: 0, next: null })).toBe("Your agents are busy: 1 mission on the road (held up).");
    expect(busyLine({ waiting: 0, missions: 2, heldUp: 2, helpers: 1, next: null })).toBe("Your agents are busy: 2 missions on the road (all held up) and 1 helper at work.");
  });
});

describe("a mission as a road", () => {
  test("the missions on it are the ones at work: queued, running, being checked", () => {
    const all = ["queued", "running", "checking", "waiting", "done", "failed", "stopped"].map((status) => ({ status }) as { status: "running" });
    // The ones at work first, in the order they came, then the ones still to start: the first road is drawn in full.
    expect(onTheRoad(all).map((one) => one.status as string)).toEqual(["running", "checking", "queued"]);
  });

  test("how far is the steps done of the steps stated, and the start where none are", () => {
    expect(roadShare({ done: 2, total: 6, active: "x" })).toBeCloseTo(1 / 3);
    expect(roadShare({ done: 6, total: 6, active: null })).toBe(1);
    expect(roadShare({ done: 9, total: 6, active: null })).toBe(1);
    expect(roadShare({ done: 0, total: 0, active: null })).toBe(0);
    expect(roadShare(null)).toBe(0);
    expect(roadShare(undefined)).toBe(0);
  });
});

describe("what is helping out", () => {
  const NOW = 1_800_000_000_000;
  const job = (id: string, over: Partial<BackgroundJob> = {}): BackgroundJob => ({
    id, agentId: "nix", gatewayId: "telegram:main", chatId: "5550001", command: "bun test", kind: "command", cwd: "/srv", status: "running", pid: 7, exitCode: null,
    startedAt: NOW - 4 * MIN, endedAt: null, logBytes: 0, logUpdatedAt: null, brief: null, ask: null, report: null, turnId: null, processAlive: true, service: false, ...over,
  });
  const chats: KnownChat[] = [
    { gatewayId: "telegram:main", chatId: "5550001", platform: "telegram", kind: "dm", people: ["Gading"], lastActive: 0 },
    { gatewayId: "telegram:main", chatId: "-100200", platform: "telegram", kind: "group", title: "Rumah", people: ["Gading"], lastActive: 0 },
    { gatewayId: "telegram:main", chatId: "-100300", platform: "telegram", kind: "group", people: [], lastActive: 0 },
    { gatewayId: "telegram:main", chatId: "5550002", platform: "telegram", kind: "dm", people: ["+62 811 000"], lastActive: 0 },
  ];
  const names: Record<string, string> = { nix: "Nix", nouva: "Nouva", agp: "AGP Project" };
  const context = { nameOf: (id: string) => names[id] ?? id, missions: [{ id: "msn_1", title: "The release", goal: "Cut it" }], chats, now: NOW };

  test("a job, a helper, an ask and a service are a card each, with whose it is, what it is for and how long", () => {
    const cards = helpingOut(
      [
        job("job_ci", { gatewayId: "web:mission", chatId: "msn_1", command: "gh run watch 18234" }),
        job("job_help", { agentId: "nouva", kind: "helper", command: "helper: Read three sources", brief: { goal: "Read three sources" }, startedAt: NOW - 1 * MIN }),
        job("job_ask", { agentId: "nouva", kind: "ask", command: "ask nix: Review the diff", ask: { agent: "nix", task: "Review the diff" }, chatId: "-100200", startedAt: NOW - 90_000 }),
        job("job_dev", { agentId: "agp", command: "bun run dev --port 3000", service: true, chatId: "-100300", startedAt: NOW - 125 * MIN }),
      ],
      context,
    );
    expect(cards).toEqual([
      { id: "job_ci", kind: "command", pose: "coffee", title: "gh run watch 18234", code: true, line: "Nix's job · for the mission · 4 min", mission: "The release" },
      { id: "job_help", kind: "helper", pose: "working", title: "Read three sources", code: false, line: "Nouva's helper · for a chat with Gading · 1 min" },
      { id: "job_ask", kind: "ask", pose: "sent", title: "Review the diff", code: false, line: "Nouva asked Nix · for Rumah · 2 min" },
      { id: "job_dev", kind: "service", pose: "coding", title: "bun run dev --port 3000", code: true, line: "AGP Project's service · for a group chat · up for 2 h" },
    ]);
  });

  test("a card says the few words its agent's model called it, whatever it is, and those are no code", () => {
    const said = (over: Partial<BackgroundJob>) => helpingOut([job("j", over)], context)[0]!;
    expect(said({ command: "gh run watch 18234", title: "The checks on the sign-in change" })).toMatchObject({ title: "The checks on the sign-in change", code: false });
    expect(said({ kind: "ask", command: "ask nix: …", ask: { agent: "nix", task: "Read the whole change of the sign-in.\nSay what is wrong." }, title: "Review of the sign-in" })).toMatchObject({ title: "Review of the sign-in", code: false });
    // Before the words are in: the first line of what was asked, never the whole of a long one.
    expect(said({ kind: "ask", command: "ask nix: …", ask: { agent: "nix", task: "Read the whole change of the sign-in.\nSay what is wrong." } })).toMatchObject({ title: "Read the whole change of the sign-in.", code: false });
  });

  test("what it is for is never guessed: a mission that is not listed, a chat nobody named, a person known by a number alone", () => {
    const said = (over: Partial<BackgroundJob>) => helpingOut([job("j", over)], context)[0]!.line.split(" · ")[1];
    expect(said({ gatewayId: "web:mission", chatId: "msn_gone" })).toBe("for a mission");
    expect(said({ gatewayId: "web:dashboard", chatId: "usr_1" })).toBe("for a chat");
    expect(said({ chatId: "5550002" })).toBe("for a chat");
  });

  test("only what runs now, with a process behind it, is helping", () => {
    const all = [job("a"), job("b", { status: "succeeded", endedAt: NOW }), job("c", { processAlive: false }), job("d", { status: "failed" }), job("e", { processAlive: null })];
    expect(runningNow(all).map((one) => one.id)).toEqual(["a", "e"]);
    expect(helpingOut(all, context).map((one) => one.id)).toEqual(["a", "e"]);
  });

  test("a daemon that says nothing of services lists a server as the job it is", () => {
    const { service: _left, ...before } = job("old", { command: "bun run dev" });
    expect(helpingOut([before], context)[0]).toMatchObject({ kind: "command", line: "Nix's job · for a chat with Gading · 4 min" });
  });
});

describe("the day's automations as beats", () => {
  // Jakarta is seven hours ahead all year: 14:32 UTC is 21:32 there, and its day began at 17:00 UTC the day before.
  const ZONE = "Asia/Jakarta";
  const NOW = Date.UTC(2026, 5, 10, 14, 32);
  const at = (hour: number, minute = 0, day = 10) => Date.UTC(2026, 5, day, hour - 7, minute);
  const run = (id: string, jobId: string, jobName: string, startedAt: number, over: Partial<CronRunEntry> = {}): CronRunEntry => ({ id, jobId, jobName, agentId: "nero", startedAt, finishedAt: startedAt + 1000, status: "success", ...over });
  const next = (id: string, name: string, nextRunAt: number | undefined, over: Partial<AutomationSummary> = {}): AutomationSummary => automation({ id, name, agentId: "nero", ...(nextRunAt === undefined ? {} : { nextRunAt }), ...over });
  const RUNS = [
    run("r1", "cron_a", "Server report", at(7)),
    run("r2", "cron_b", "Daily content ideas", at(9), { agentId: "nexa", status: "error", result: "\n**sign-in ended**\nthe account asks to sign in again" }),
  ];
  const AUTOMATIONS = [next("cron_c", "Backup check", at(22)), next("cron_d", "Morning brief", at(6, 30, 11), { agentId: "nouva" })];

  test("a run that went fine, one that failed with its reason, now, and the next ones with when", () => {
    expect(dayBeats({ runs: RUNS, automations: AUTOMATIONS, timezone: ZONE, now: NOW })).toEqual([
      { key: "r1", kind: "fine", said: "all fine", time: "07:00", name: "Server report", agentId: "nero", jobId: "cron_a" },
      { key: "r2", kind: "failed", said: "failed", time: "09:00", name: "Daily content ideas", agentId: "nexa", jobId: "cron_b", reason: "sign-in ended" },
      { key: "now", kind: "now", time: "21:32", name: "Now", said: "" },
      { key: "next-cron_c", kind: "next", time: "22:00", name: "Backup check", agentId: "nero", jobId: "cron_c", said: "in 28 min" },
      { key: "next-cron_d", kind: "next", time: "06:30", name: "Morning brief", agentId: "nouva", jobId: "cron_d", said: "tomorrow" },
    ]);
  });

  test("only today's runs, by the automations' own day, and each automation once, by its newest run", () => {
    const beats = dayBeats({
      runs: [
        // 23:30 the evening before, there: yesterday's, though the same day in UTC.
        run("old", "cron_a", "Server report", at(23, 30, 9)),
        run("c1", "cron_c", "Shop check", at(8), { status: "error", result: "down" }),
        run("c2", "cron_c", "Shop check", at(12)),
        run("c3", "cron_c", "Shop check", at(10), { status: "error", result: "down again" }),
        run("later", "cron_z", "Not yet", NOW + HOUR),
      ],
      automations: [],
      timezone: ZONE,
      now: NOW,
    });
    expect(beats.map((beat) => [beat.key, beat.kind, beat.time])).toEqual([["c2", "fine", "12:00"], ["now", "now", "21:32"]]);
  });

  test("at most a handful: the last three that ran and the next two, soonest first, off and past ones left out", () => {
    const runs = ["a", "b", "c", "d", "e"].map((id, n) => run(`r_${id}`, `cron_${id}`, id.toUpperCase(), at(6 + n)));
    const automations = [
      next("n3", "Third", at(9, 0, 12)),
      next("n1", "First", at(22)),
      next("off", "Switched off", at(21, 40), { enabled: false }),
      next("past", "Already ran", at(20)),
      next("none", "Started by hand", undefined),
      next("n2", "Second", at(6, 0, 11)),
    ];
    expect(comingNext(automations, NOW).map((one) => one.id)).toEqual(["n1", "n2", "n3"]);
    const beats = dayBeats({ runs, automations, timezone: ZONE, now: NOW });
    expect(beats.map((beat) => beat.name)).toEqual(["C", "D", "E", "Now", "First", "Second"]);
    expect(dayBeats({ runs, automations, timezone: ZONE, now: NOW, ran: 1, next: 1 }).map((beat) => beat.name)).toEqual(["E", "Now", "First"]);
  });

  test("every other way a run ends has its own words, and one this build does not know is said as it came", () => {
    const said = (status: string) => dayBeats({ runs: [run("r", "c", "X", at(8), { status: status as CronRunEntry["status"] })], automations: [], timezone: ZONE, now: NOW })[0];
    expect(said("skipped")).toMatchObject({ kind: "skipped", said: "skipped" });
    expect(said("interrupted")).toMatchObject({ kind: "cut", said: "cut off" });
    expect(said("running")).toMatchObject({ kind: "running", said: "running now" });
    expect(said("waiting")).toMatchObject({ kind: "waiting", said: "waiting at a step" });
    expect(said("paused")).toMatchObject({ kind: "cut", said: "paused" });
    // A reason is a failure's alone: a run that went fine says no more than that.
    expect(dayBeats({ runs: [run("r", "c", "X", at(8), { result: "All services answer." })], automations: [], timezone: ZONE, now: NOW })[0]).not.toHaveProperty("reason");
  });

  test("with nothing that ran today and nothing to come there is no line: \"Now\" alone says nothing", () => {
    expect(dayBeats({ runs: [], automations: [], timezone: ZONE, now: NOW })).toEqual([]);
    expect(dayBeats({ runs: [run("old", "cron_a", "Server report", at(7, 0, 9))], automations: [next("past", "Already ran", at(20))], timezone: ZONE, now: NOW })).toEqual([]);
  });

  test("when the next one comes is said by the day there: in a while today, tomorrow, the weekday, then the date", () => {
    expect(clockAt(NOW, ZONE)).toBe("21:32");
    expect(whenNext(at(22), NOW, ZONE)).toBe("in 28 min");
    expect(whenNext(at(23, 59), NOW, ZONE)).toBe("in 2 h");
    // Half past midnight there is tomorrow, three hours from now.
    expect(whenNext(at(0, 30, 11), NOW, ZONE)).toBe("tomorrow");
    expect(whenNext(at(6, 30, 13), NOW, ZONE)).toBe("on Saturday");
    expect(whenNext(at(6, 30, 24), NOW, ZONE)).toBe("on 24 Jun");
    expect(whenNextRuns(at(22), NOW, ZONE)).toBe("at 22:00");
    expect(whenNextRuns(at(6, 30, 11), NOW, ZONE)).toBe("tomorrow at 06:30");
    expect(whenNextRuns(at(6, 30, 13), NOW, ZONE)).toBe("on Saturday");
  });

  test("a zone the browser does not know reads as the browser's own, and the page still draws", () => {
    expect(clockAt(NOW, "Mars/Olympus")).toMatch(/^\d\d:\d\d$/);
    expect(dayBeats({ runs: [], automations: [next("n", "Next", NOW + 5 * MIN)], timezone: "Mars/Olympus", now: NOW }).map((beat) => beat.name)).toEqual(["Now", "Next"]);
  });
});
