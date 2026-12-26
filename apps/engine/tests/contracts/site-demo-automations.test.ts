/**
 * The Automations page's demo: the command it writes is one that works, and it runs when the demo says.
 *
 * Somebody copies the line and trusts the days beside it. So every line goes the way it would on their machine: a shell
 * reads it, the CLI's own `cron add` makes the request of it, and the engine parses that request and checks it. The
 * days are held to the engine's own sum, in zones that change their clocks and on the days they do.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dispatchedArgv, helpAsked } from "@nouride/cli-kit";
import { nextCronOccurrence, parseCronExpr } from "@/modules/cron/expr.ts";
import { parseScheduleInput } from "@/modules/cron/parse.ts";
import { validateJob } from "@/modules/cron/validate.ts";
import { cronInputFrom } from "@/modules/web/control/payloads.ts";
import { eventually } from "../wait.ts";
import { type El, leavePage, type Locale, openPage, type Page, ROOT, SITE, site, wordsOf } from "./site-demo/page.ts";

type Plan = { does: string; said: string; when: string; time: string; weekday: number; day: number; count: number; unit: "m" | "h"; date: string };
type Square = { day: number; past: boolean; today: boolean; runs: boolean };
type Words = {
  does: Record<string, { label: string; asks: string; says: string; name: string; example: string }>;
  rhythms: Record<string, string>;
  days: string[];
  months: string[];
  counts: Record<string, string>;
  past: string;
};
const { MOST, NEEDS, START, ZONE, calendarMarkup, commandOf, countSaid, dateOf, dayAt, nextRuns, numberOf, openAutomations, runText, runsAMonth, said, scheduleFlags, squares } = await site<{
  MOST: Record<"m" | "h", number>;
  NEEDS: Record<string, string[]>;
  START: Plan;
  ZONE: string;
  calendarMarkup: (days: Square[], words: Words) => string;
  commandOf: (plan: Plan, zone: string, words: Words) => string;
  countSaid: (plan: Plan, words: Words, locale: string) => string;
  dateOf: (day: number) => string;
  dayAt: (at: number, zone: string) => number;
  nextRuns: (plan: Plan, now: number, zone: string, most?: number) => number[];
  numberOf: (typed: string, most: number, or: number) => number;
  openAutomations: (root: unknown, by?: { now?: () => number; zone?: string }) => void;
  runText: (at: number, now: number, zone: string, words: Words) => string;
  runsAMonth: (plan: Plan) => number;
  said: (plan: Plan, today: number, words: Words) => string;
  scheduleFlags: (plan: Plan, zone: string) => string;
  squares: (plan: Plan, now: number, zone: string) => Square[];
}>("demos/automations.mjs");
// By a path that is put together: the CLI's own types are not this package's to check.
const { cron } = (await import(join(ROOT, "apps/cli/src/commands/cron.ts"))) as { cron: (client: unknown, args: string[]) => Promise<void> };
const WORDS = { en: await wordsOf<Words>("automations", "en"), id: await wordsOf<Words>("automations", "id") };

/** A Saturday evening in Jakarta. */
const NOW = Date.parse("2026-12-26T13:30:00Z");
const plan = (how: Partial<Plan>): Plan => ({ ...START, date: "2026-12-30", ...how });
const RHYTHMS: Partial<Plan>[] = [
  { when: "daily" },
  { when: "daily", time: "00:05" },
  { when: "weekdays", time: "07:30" },
  ...[0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ when: "weekly", weekday, time: "18:00" })),
  { when: "monthly", day: 1 },
  { when: "monthly", day: 31, time: "23:59" },
  { when: "interval", count: 15 },
  { when: "interval", count: 2, unit: "h" },
  { when: "once", time: "10:45" },
];

/** What a shell makes of a line that begins with `nouride`: the words the command is started with. */
function words(lines: string[]): string[][] {
  const out = spawnSync("sh", ["-c", `nouride() { for word in "$@"; do printf '%s\\1' "$word"; done; printf '\\2'; }\n${lines.join("\n")}`], { encoding: "utf8" });
  expect(out.stderr).toBe("");
  return out.stdout.split("\u0002").slice(0, -1).map((line) => line.split("\u0001").slice(0, -1));
}

/** The request the CLI makes of those words, and the job the engine makes of the request, checked as it checks one. */
async function job(typed: string[], now: number, zone: string) {
  const { argv, json } = dispatchedArgv(typed);
  // Neither its help nor its JSON was asked for, whatever the text says.
  expect([argv[0], argv[1], helpAsked(argv), json]).toEqual(["cron", "add", null, false]);
  let sent: Record<string, unknown> = {};
  const print = spyOn(console, "log").mockImplementation(() => {});
  await cron({ post: async (path: string, body: Record<string, unknown>) => ((sent = { path, ...body }), { job: { id: "cron_1", name: body.name } }) }, argv.slice(1));
  print.mockRestore();
  expect(sent.path).toBe("/cron");
  // The daemon's own zone is another one, so a schedule that forgot its zone would come out wrong.
  const input = cronInputFrom(sent, "gading", zone === "UTC" ? "Asia/Tokyo" : "UTC");
  validateJob(input, { now, minIntervalMs: 60_000, timezone: "UTC" });
  return input;
}

afterEach(leavePage);

describe("the command it writes", () => {
  test("opens on the page's own example, in both languages, word for word", () => {
    for (const locale of ["en", "id"] as const) {
      const page = readFileSync(join(SITE, `src/content/docs/${locale}/docs/manual/schedule.md`), "utf8");
      const [, example] = /```bash\n(nouride cron add --name "morning-brief"[\s\S]*?)\n```/.exec(page)!;
      expect(commandOf(START, ZONE, WORDS[locale])).toBe(example!.replace(/ \\\n +/g, " "));
    }
  });

  test("for everything that can be picked, the CLI sends it and the engine takes it, meaning what was picked", async () => {
    const kinds = { message: "agentTurn", mission: "mission", text: "systemEvent", command: "command" } as Record<string, string>;
    expect(Object.keys(WORDS.en.does)).toEqual(Object.keys(kinds));
    const asked = Object.keys(kinds).flatMap((does) => RHYTHMS.map((rhythm) => plan({ does, ...rhythm })));
    const typed = words(asked.map((one) => commandOf(one, ZONE, WORDS.en)));
    expect(typed).toHaveLength(asked.length);
    for (const [i, one] of asked.entries()) {
      const input = await job(typed[i]!, NOW, ZONE);
      const { name, example } = WORDS.en.does[one.does]!;
      expect(input).toMatchObject({ name, agentId: "nouva", target: { gatewayId: "telegram:nouva", chatId: "123456789" } });
      expect(input.payload).toMatchObject({ kind: kinds[one.does] });
      expect(JSON.stringify(input.payload)).toContain(JSON.stringify(example));
      expect(input.trigger.kind).toBe(one.when === "interval" ? "every" : one.when === "once" ? "at" : "cron");
      if (input.trigger.kind === "every") expect(input.trigger.everyMs).toBe(one.count * (one.unit === "h" ? 3_600_000 : 60_000));
      if (input.trigger.kind === "at") expect(new Date(input.trigger.at).toISOString()).toBe("2026-12-30T03:45:00.000Z");
    }
  });

  test("whatever is typed arrives as it was typed, and is never a flag, a quote or a command of the shell", async () => {
    const texts = [
      `Say "good morning" to $USER, it's \`date\``,
      // One sign that means something to a shell in each.
      "Don't forget the milk",
      "It costs $5 in $HOME",
      "It is `date` now",
      "Two \\\\ of them",
      `a \\ and a ' and a " and $(touch /tmp/x)`,
      "two\nlines",
      "--json",
      "--",
      "-h",
      "--help",
      "--quiet=yes",
      "--text",
      "ありがとう",
      "!!!",
    ];
    for (const does of ["message", "mission", "text", "command"]) {
      const typed = words(texts.map((text) => commandOf(plan({ does, said: `  ${text} ` }), ZONE, WORDS.en)));
      expect(typed).toHaveLength(texts.length);
      for (const [i, text] of texts.entries()) {
        const input = await job(typed[i]!, NOW, ZONE);
        const got = input.payload as { message?: string; goal?: string; text?: string; argv?: string[] };
        const arrived = (got.message ?? got.goal ?? got.text ?? got.argv?.[2])!;
        // A space before a dash is what keeps it from being a flag.
        expect(text.startsWith("-") ? arrived.trim() : arrived).toBe(text);
        expect(input.name).toMatch(/^[\p{L}\p{N}-]{1,40}$/u);
      }
    }
    // A shell somebody sits at also reads the mark that calls an old command back, unless it is in single quotes.
    expect(commandOf(plan({ said: "Get up!" }), ZONE, WORDS.en)).toEndWith("--message 'Get up!'");
    // Its name is its first words; a text without any keeps the example's.
    const nameIn = (text: string) => /--name "([^"]*)"/.exec(commandOf(plan({ said: text }), ZONE, WORDS.en))![1];
    expect([nameIn("Check MY inbox, for invoices"), nameIn("Don't forget it"), nameIn("!!!"), nameIn("x".repeat(90))]).toEqual(["check-my-inbox-for", "dont-forget-it", "morning-brief", "x".repeat(40)]);
  });

  test("the longest text and the longest interval that can be put in are still taken", async () => {
    const component = readFileSync(join(SITE, "src/components/demos/Automations.astro"), "utf8");
    const longest = Number(/<textarea [^>]*maxlength="(\d+)"/.exec(component)![1]);
    const asked = [...["message", "mission", "text", "command"].map((does) => plan({ does, said: "word ".repeat(longest / 5) })), ...(["m", "h"] as const).map((unit) => plan({ when: "interval", unit, count: MOST[unit] }))];
    for (const typed of words(asked.map((one) => commandOf(one, ZONE, WORDS.en)))) await job(typed, NOW, ZONE);
    for (const one of asked.slice(-2)) expect(runsAMonth(one)).toBeGreaterThan(3);
  });
});

describe("when it runs", () => {
  /** The engine's own next runs of the same schedule. */
  const engines = (one: Plan, now: number, zone: string, most: number): number[] => {
    const [, how, value] = /^--(cron|at) "(.+?)"/.exec(scheduleFlags(one, zone))!;
    const trigger = parseScheduleInput({ [how!]: value!, tz: zone }, now, "UTC");
    if (trigger.kind === "at") return trigger.at > now ? [trigger.at] : [];
    if (trigger.kind !== "cron") throw new Error(trigger.kind);
    const runs: number[] = [];
    for (let at = now; runs.length < most; runs.push(at)) at = nextCronOccurrence(parseCronExpr(trigger.expr), at, zone);
    return runs;
  };

  test("the next runs are the engine's, in every zone, also over the days the clocks change", () => {
    const nows = ["2026-12-26T13:30:00Z", "2027-03-13T12:00:00Z", "2027-03-27T23:30:00Z", "2026-10-31T20:15:00Z", "2027-01-31T23:59:30Z"].map((at) => Date.parse(at));
    let compared = 0;
    for (const zone of ["Asia/Jakarta", "America/New_York", "Europe/Berlin", "Australia/Lord_Howe", "Pacific/Apia", "UTC"]) {
      for (const now of nows) {
        for (const rhythm of [...RHYTHMS, { when: "daily", time: "02:30" }, { when: "daily", time: "01:30" }, { when: "once", date: "2027-03-28", time: "02:30" }, { when: "once", date: "2020-02-29" }]) {
          const one = plan(rhythm);
          if (one.when === "interval") continue;
          expect([zone, now, rhythm, nextRuns(one, now, zone)]).toEqual([zone, now, rhythm, engines(one, now, zone, 3)]);
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(400);
  });

  test("an interval counts from now on", () => {
    expect(nextRuns(plan({ when: "interval", count: 90 }), NOW, ZONE).map((at) => (at - NOW) / 60_000)).toEqual([90, 180, 270]);
    expect(nextRuns(plan({ when: "interval", count: 2, unit: "h" }), NOW, ZONE, 2).map((at) => (at - NOW) / 60_000)).toEqual([120, 240]);
  });

  test("the calendar is five weeks from this one's Monday, and marks the days it has yet to run on", () => {
    const shown = (how: Partial<Plan>, now = NOW) => squares(plan(how), now, ZONE);
    const ran = (days: Square[]) => days.filter((day) => day.runs).map((day) => dateOf(day.day));
    const days = shown({});
    expect(days).toHaveLength(35);
    expect([dateOf(days[0]!.day), dateOf(days[34]!.day)]).toEqual(["2026-12-21", "2027-01-24"]);
    expect(days.filter((day) => day.past)).toHaveLength(5);
    expect(days.filter((day) => day.today).map((day) => dateOf(day.day))).toEqual(["2026-12-26"]);
    // Nine this morning is over, nine tonight is not.
    expect(ran(days)).toHaveLength(29);
    expect(ran(shown({ time: "21:00" }))[0]).toBe("2026-12-26");
    expect(ran(shown({ when: "weekly", weekday: 0 }))).toEqual(["2026-12-27", "2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24"]);
    expect(ran(shown({ when: "monthly", day: 31 }))).toEqual(["2026-12-31"]);
    expect(ran(shown({ when: "once" }))).toEqual(["2026-12-30"]);
    // Every so many hours: the days between two runs have none, and neither does what is left of today.
    expect(ran(shown({ when: "interval", count: 15 }))).toHaveLength(30);
    expect(ran(shown({ when: "interval", unit: "h", count: 72 })).slice(0, 3)).toEqual(["2026-12-29", "2027-01-01", "2027-01-04"]);
    // A Sunday is the last day of its week.
    expect(dateOf(shown({}, Date.parse("2026-12-27T05:00:00Z"))[0]!.day)).toBe("2026-12-21");
    // Each day that runs is one the engine has a run on.
    for (const rhythm of RHYTHMS.filter((one) => one.when !== "interval")) {
      const until = Date.parse("2027-01-24T17:00:00Z");
      const engine = engines(plan(rhythm), NOW, ZONE, rhythm.when === "once" ? 1 : 40).filter((at) => at < until);
      expect([rhythm, ran(shown(rhythm))]).toEqual([rhythm, engine.map((at) => dateOf(dayAt(at, ZONE)))]);
    }
  });

  test("it is said in words that are true of the engine's next run", () => {
    const today = dayAt(NOW, ZONE);
    for (const locale of ["en", "id"] as const) {
      const [day, month] = [new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: ZONE }), new Intl.DateTimeFormat(locale, { month: "long", timeZone: ZONE })];
      for (const weekday of [0, 1, 2, 3, 4, 5, 6]) {
        const one = plan({ when: "weekly", weekday, time: "18:00" });
        const third = engines(one, NOW, ZONE, 3)[2]!;
        expect(said(one, today, WORDS[locale])).toContain(day.format(third));
        expect(runText(third, NOW, ZONE, WORDS[locale])).toBe(`${day.format(third)} ${new Date(third).getUTCDate()} ${month.format(third)}, 18:00`);
      }
      const months = [...Array(12).keys()].map((at) => month.format(Date.UTC(2027, at, 15)));
      expect(WORDS[locale].months).toEqual(months);
    }
    const saying = (how: Partial<Plan>) => said(plan(how), today, WORDS.en);
    expect([saying({}), saying({ when: "weekdays" }), saying({ when: "monthly", day: 31 })]).toEqual(["Every day at 09:00", "On weekdays at 09:00", "On day 31 of each month at 09:00"]);
    expect([saying({ when: "interval" }), saying({ when: "interval", count: 1 }), saying({ when: "interval", count: 2, unit: "h" })]).toEqual(["Every 15 minutes", "Every minute", "Every 2 hours"]);
    expect([saying({ when: "once", date: "2026-12-27" }), saying({ when: "once" }), saying({ when: "once", date: "2028-02-29" })]).toEqual(["Once, tomorrow at 09:00", "Once, Wednesday 30 December at 09:00", "Once, Tuesday 29 February 2028 at 09:00"]);
    expect(runText(Date.parse("2026-12-27T02:00:00Z"), NOW, ZONE, WORDS.en)).toBe("Tomorrow, 09:00");
    expect(runText(Date.parse("2026-12-26T14:00:00Z"), NOW, ZONE, WORDS.id)).toBe("Hari ini, 21:00");
  });

  test("and how often: a day a month does not have is pointed out, and so is an agent woken all the time", () => {
    const counted = (how: Partial<Plan>, locale: Locale = "en") => countSaid(plan(how), WORDS[locale], locale);
    expect([counted({}), counted({ when: "weekdays" }), counted({ when: "weekly" }), counted({ when: "monthly", day: 28 })]).toEqual(["About 30 runs a month.", "About 22 runs a month.", "About 4 runs a month.", "One run a month."]);
    expect(counted({ when: "monthly", day: 29 })).toBe("One run a month. A month without a day 29 is skipped.");
    expect(counted({ when: "interval", does: "command" })).toBe("About 2,880 runs a month.");
    expect(counted({ when: "interval", does: "text" }, "id")).toBe("Kira-kira 2.880 run sebulan.");
    for (const does of ["message", "mission"]) expect(counted({ when: "interval", does })).toContain("`--then agent`");
    expect(counted({ when: "once" })).toContain("`--keep`");
  });
});

describe("on its page", () => {
  const radio = (name: string, options: string[]) => options.map((value, i) => `<input type="radio" name="demo-${name}" value="${value}"${i ? "" : " checked"}>`).join("");
  const field = (name: string) => `[name="demo-${name}"]`;
  const PARTS = ["asks", "does-says", "calendar", "when", "next", "counts", "zone"];
  const BODY = `${radio("does", ["message", "mission", "text", "command"])}<textarea data-said></textarea>${radio("when", Object.keys(NEEDS))}
    ${["weekday", "day", "count", "date", "time"].map((name) => `<div data-field="${name}"><input name="demo-${name}"></div>`).join("")}<input name="demo-unit" value="m">
    ${PARTS.map((name) => `<div data-${name}></div>`).join("")}<div data-upcoming></div><div data-result><div data-command></div></div>`;
  const open = async (locale: Locale = "en", now = NOW, before?: (page: Page) => void): Promise<Page> => {
    const page = await openPage("automations", BODY, { words: WORDS[locale] });
    page.window.document.querySelector("html")!.setAttribute("lang", locale);
    for (const [name, value] of Object.entries({ weekday: "1", day: "1", count: "15", time: "09:00" })) page.find(field(name)).value = value;
    before?.(page);
    openAutomations(page.root, { now: () => now, zone: ZONE });
    return page;
  };
  const pick = (page: Page, name: string, value: string) => page.set(page.find(`${field(name)}[value="${value}"]`), { checked: true });
  const command = (page: Page) => page.find("[data-code]").textContent;
  const fields = (page: Page) => page.all("[data-field]").filter((one: El) => !one.hidden).map((one) => one.dataset.field);

  test("it goes by the reader's own zone, and asks only what the rhythm needs", async () => {
    const page = await open();
    expect(command(page)).toBe(commandOf(START, ZONE, WORDS.en));
    expect(page.find("[data-zone]").textContent).toContain(ZONE);
    expect(page.all("[data-next] li").map((line) => line.textContent)).toEqual(["Tomorrow, 09:00", "Monday 28 December, 09:00", "Tuesday 29 December, 09:00"]);
    expect(page.all("[data-calendar] [data-runs]")).toHaveLength(29);
    for (const [when, needs] of Object.entries(NEEDS)) {
      pick(page, "when", when);
      expect([when, fields(page).sort()]).toEqual([when, [...needs].sort()]);
    }
    // Opened with one it had when the reader left, it is drawn as that one.
    leavePage();
    const again = await open("en", NOW, (left) => Object.assign(left.find(`${field("when")}[value="weekdays"]`), { checked: true }));
    expect(command(again)).toContain('"0 9 * * 1-5"');
  });

  test("what was typed stays with what it was typed for, and is shown as text", async () => {
    const page = await open("id");
    const text = page.find("[data-said]");
    page.set(text, { value: "<b>Halo</b>" }, "input");
    expect(command(page)).toContain('--name "b-halo-b"');
    expect(command(page)).toContain('--message "<b>Halo</b>"');
    expect(page.find("[data-command]").innerHTML).not.toContain("<b>");
    pick(page, "does", "command");
    expect([text.value, text.getAttribute("placeholder"), page.find("[data-asks]").textContent]).toEqual(["", "df -h /", "Perintahnya"]);
    expect(command(page)).toContain('--command "df -h /"');
    pick(page, "does", "message");
    expect(text.value).toBe("<b>Halo</b>");
  });

  test("a field half filled in keeps what it had, and a number out of range is the nearest one in it", async () => {
    const page = await open();
    page.set(page.find(field("time")), { value: "06:15" }, "input");
    page.set(page.find(field("time")), { value: "" }, "input");
    expect(command(page)).toContain('"15 6 * * *"');
    pick(page, "when", "monthly");
    page.set(page.find(field("day")), { value: "12" }, "input");
    expect(command(page)).toContain('"15 6 12 * *"');
    page.set(page.find(field("day")), { value: "32" }, "input");
    expect(command(page)).toContain('"15 6 31 * *"');
    pick(page, "when", "interval");
    page.set(page.find(field("unit")), { value: "h" });
    page.set(page.find(field("count")), { value: "168" }, "input");
    expect(command(page)).toContain("--every 168h");
    page.set(page.find(field("count")), { value: "169" }, "input");
    expect(command(page)).toContain("--every 168h");
    expect(["0", "-4", "1.4", "", " ", "9", "10", "1e9"].map((typed) => numberOf(typed, 9, 5))).toEqual([1, 1, 1, 5, 5, 9, 9, 9]);
  });

  test("once a field is left it has what the command has, and not while it is typed in", async () => {
    const page = await open();
    const [time, day, count, unit] = ["time", "day", "count", "unit"].map((name) => page.find(field(name)));
    pick(page, "when", "monthly");
    page.set(day!, { value: "0" }, "input");
    expect(day!.value).toBe("0");
    page.set(day!, {});
    expect([day!.value, command(page).includes('"0 9 1 * *"')]).toEqual(["1", true]);
    pick(page, "when", "interval");
    page.set(count!, { value: "999" });
    expect(count!.value).toBe("999");
    // There are not so many hours: the field follows the unit.
    page.set(unit!, { value: "h" });
    expect([count!.value, command(page).includes("--every 168h")]).toEqual(["168", true]);
    pick(page, "when", "daily");
    page.set(time!, { value: "18:30" }, "input");
    page.set(time!, { value: "" }, "input");
    page.set(time!, {});
    expect(time!.value).toBe("");
    page.set(time!, {}, "focusout");
    expect([time!.value, command(page).includes('"30 18 * * *"')]).toEqual(["18:30", true]);
  });

  test("once starts at tomorrow, and a time that has passed gets no command to copy", async () => {
    const page = await open();
    pick(page, "when", "once");
    expect([page.find(field("date")).value, page.find(field("date")).getAttribute("min")]).toEqual(["2026-12-27", "2026-12-26"]);
    expect(command(page)).toContain('--at "2026-12-27 09:00" --tz Asia/Jakarta');
    expect(page.find("[data-result]").hidden).toBe(false);
    page.set(page.find(field("date")), { value: "2026-12-26" });
    expect([page.find("[data-result]").hidden, page.find("[data-upcoming]").hidden, page.find("[data-counts]").textContent]).toEqual([true, true, WORDS.en.past]);
    expect(page.find("[data-live]").textContent).toBe(WORDS.en.past);
    page.set(page.find(field("time")), { value: "21:00" });
    expect([page.find("[data-result]").hidden, page.find("[data-upcoming]").hidden]).toEqual([false, false]);
  });

  test("a change is said aloud, and copying the command is its end", async () => {
    const page = await open();
    pick(page, "when", "weekdays");
    expect(page.find("[data-live]").textContent).toBe("On weekdays at 09:00. Next: Monday 28 December, 09:00.");
    expect(page.cheers()).toBe(0);
    page.find("[data-copy]").click();
    await eventually(() => page.cheers() === 1);
  });

  test("the calendar is drawn before the script runs, without a date that would be old by then", () => {
    const empty = calendarMarkup([], WORDS.en);
    expect(empty.match(/<span><\/span>/g)).toHaveLength(35);
    expect([...empty.matchAll(/<b>(\w+)<\/b>/g)].map((name) => name[1])).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    const drawn = calendarMarkup(squares(plan({ when: "weekly", weekday: 5 }), NOW, ZONE), WORDS.id);
    expect(drawn).toContain("<i>1 Jan</i>");
    expect([...drawn.matchAll(/data-runs style="--n: (\d)"/g)].map((paw) => paw[1])).toEqual(["0", "1", "2", "3"]);
  });
});
