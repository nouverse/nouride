/**
 * A mission's notices as cards (`missions/cards.ts`, `missions/telling.ts`): its title, how it stands, what it says, and
 * the way to its page, wherever that opens from its chat; and the notice in words, answered with typed commands, where
 * it does not.
 *
 * Each moment a mission is told of is brought about on the service itself, once for each kind of chat. A chat held a
 * draft's goal and brief, a report as a file and four typed commands with ids in them, and a person read it to find out
 * whether anything was asked of them.
 */

import { describe, expect, test } from "bun:test";
import type { ButtonPress, MessageButton } from "@nouride/shared";
import type { MissionMark } from "@nouride/wire";
import { ActionPresses } from "@/modules/missions/actions.ts";
import { cardKept, cardText, changeCard, doneCard, draftCard, endedCard, queuedCard, startedCard, waitCard } from "@/modules/missions/cards.ts";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import { FOLLOW_UP_MS, GIST_MAX } from "@/modules/missions/limits.ts";
import { needsYouNotice, QUESTION_CHARS } from "@/modules/missions/notices.ts";
import { OptionPresses } from "@/modules/missions/options.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { missionsHarness } from "./harness.ts";

type Harness = Awaited<ReturnType<typeof missionsHarness>>;
type Told = Harness["told"][number];

const TITLE = "The shop page";
const GOAL = "Put the product on the shop, with its price and three pictures.";
const HOUR = 3_600_000;
const address = (mission: Pick<Mission, "id">) => `https://box.example/dashboard/missions/${mission.id}`;
const short = (mission: Pick<Mission, "id">) => mission.id.slice(0, 10);

/** The chats a mission reports to: its page opens from the first two. */
type PageOf = NonNullable<MissionsDeps["pageOf"]>;
const LINKED: PageOf = (mission) => ({ link: address(mission) });
const BESIDE: PageOf = () => ({});
const NONE: PageOf = () => null;

const start = (h: Harness, extra: Record<string, unknown> = {}) => h.start(GOAL, { title: TITLE, ...extra });
const ask = (h: Harness, mission: Mission, question: string, more: Record<string, unknown> = {}) => void h.missions.ask(mission.id, { question, ...more });
const finish = (h: Harness, mission: Mission) => h.turn(mission, {}, () => h.missions.claim(mission.id, { kind: "done", summary: "The product is on the shop, with **three** pictures.", report: "How it was done, at length.", files: [] }));

interface Moment {
  name: string;
  /** Brings a mission there; what it is told of last is the notice looked at, unless `of` finds another. */
  bring: (h: Harness) => Promise<Mission>;
  of?: (told: Told[], mission: Mission) => Told | undefined;
  mark: MissionMark;
  /** The card, as a chat app that draws no buttons shows it. */
  card: string;
  /** What it says of answering where the buttons are drawn, in place of the last paragraph. */
  buttoned?: string;
  buttons?: string[];
  /** How the notice in words starts. */
  typed: (mission: Mission) => string;
  options?: Parameters<typeof missionsHarness>[0];
}

/** How a draft is started and dropped from its chat: tapped, or told to its agent where nothing is drawn. */
const START_OR_DROP = { buttoned: "", buttons: ["Start it", "Drop it"] };
const BY_REPLY = "\n\nReply here to start it or drop it.";

const MOMENTS: Moment[] = [
  {
    name: "started, by the person who typed its goal",
    bring: (h) => start(h),
    mark: "working",
    card: "▶ **The shop page**\nStarted",
    typed: (mission) => `▶ The shop page (${short(mission)})\n\n${GOAL}\n\n`,
  },
  {
    name: "started with a brief nobody was shown",
    bring: (h) => start(h, { brief: "Read the catalogue first.", byAgent: "nox", agentId: "nova" }),
    mark: "working",
    card: `▶ **The shop page**\nStarted\n\n${GOAL}`,
    typed: (mission) => `▶ The shop page (${short(mission)})\n\n${GOAL}\n\n`,
  },
  {
    name: "a draft its agent made",
    bring: (h) => start(h, { byAgent: "nova", proposed: true, brief: "Read the catalogue first." }),
    mark: "draft",
    card: `📝 **The shop page**\nDraft, not started\n\n${GOAL}${BY_REPLY}`,
    ...START_OR_DROP,
    typed: (mission) => `📝 Draft ${short(mission)}`,
  },
  {
    name: "a draft one agent made for another",
    bring: (h) => start(h, { byAgent: "nox", agentId: "nova", proposed: true }),
    mark: "draft",
    card: `📝 **The shop page**\nDraft by Nox for Nova, not started\n\n${GOAL}${BY_REPLY}`,
    ...START_OR_DROP,
    typed: (mission) => `📝 Draft ${short(mission)}`,
  },
  {
    name: "a draft that changed",
    bring: async (h) => {
      const draft = await start(h, { byAgent: "nova", proposed: true });
      await h.missions.edit(draft.id, { checks: ["true"], goal: "Put the product on the shop." }, {});
      await h.settle();
      return draft;
    },
    mark: "draft",
    card: `📝 **The shop page**\nDraft changed: goal, checks \\(1\\). Not started\n\nPut the product on the shop.${BY_REPLY}`,
    ...START_OR_DROP,
    typed: (mission) => `✎ Draft ${short(mission)} changed: `,
  },
  {
    name: "a question that offers answers",
    bring: async (h) => {
      const mission = await start(h);
      h.turn(mission, {}, () => ask(h, mission, "Which picture first?", { options: ["the front", "the box"] }));
      return mission;
    },
    mark: "needs_you",
    card: "❓ **The shop page**\nAsks you\n\nWhich picture first?\n\nA) the front\nB) the box\n\nReply to this in your own words.",
    buttoned: "Tap an answer, or reply to this in your own words.",
    buttons: ["A: the front", "B: the box"],
    typed: (mission) => `❓ The shop page (${short(mission)}) asks:\n\nWhich picture first?`,
  },
  {
    name: "a question asked while it works on",
    bring: async (h) => {
      const mission = await start(h);
      ask(h, mission, "Which picture first?", { meanwhile: true });
      return mission;
    },
    mark: "needs_you",
    card: "❓ **The shop page**\nAsks you, and works on meanwhile\n\nWhich picture first?\n\nReply to this in your own words.",
    typed: (mission) => `❓ The shop page (${short(mission)}) asks, and works on meanwhile:`,
  },
  {
    name: "that question waited for now",
    bring: async (h) => {
      const mission = await start(h);
      h.turn(mission, {}, () => ask(h, mission, "Which picture first?", { meanwhile: true }));
      return mission;
    },
    mark: "needs_you",
    card: "⏸ **The shop page**\nHas done what it could without your answer, and waits for it\n\nWhich picture first?\n\nReply to this in your own words.",
    typed: (mission) => `⏸ The shop page (${short(mission)}) has done what it could without your answer`,
  },
  {
    name: "finished but for the answer",
    bring: async (h) => {
      const mission = await start(h, { checks: ["true"] });
      h.turn(mission, {}, () => {
        ask(h, mission, "Which picture first?", { meanwhile: true });
        h.missions.claim(mission.id, { kind: "done", summary: "All but that.", report: "All but that.", files: [] });
      });
      await h.settle();
      return mission;
    },
    mark: "needs_you",
    card: "⏸ **The shop page**\nHas finished everything else, and waits for your answer\n\nWhich picture first?\n\nReply to this in your own words.",
    typed: (mission) => `⏸ The shop page (${short(mission)}) has finished everything else`,
  },
  {
    name: "one check proposed in place of another",
    bring: async (h) => {
      const mission = await start(h, { checks: ["curl -sf https://shop.example/pro"] });
      h.turn(mission, {}, () => ask(h, mission, "The page moved, so no work can pass it.", { check: { old: "curl -sf https://shop.example/pro", new: "curl -sf https://shop.example/nouride-pro" } }));
      return mission;
    },
    mark: "needs_you",
    card: "❓ **The shop page**\nNova wants to replace a check\n\nThe page moved, so no work can pass it.\n\nNow: `curl -sf https://shop.example/pro`\nNew: `curl -sf https://shop.example/nouride-pro`\n\nAgree or refuse on its page.",
    buttoned: "",
    buttons: ["Agree", "Refuse"],
    typed: (mission) => `❓ The shop page (${short(mission)}): Nova wants to replace a check.`,
  },
  {
    name: "a call that waits for a yes",
    bring: async (h) => {
      const mission = await start(h);
      h.parked.set(mission.id, [{ id: "apr_1", what: "exec: scp prices.csv shop:" }]);
      h.turn(mission, { worked: 0 });
      return mission;
    },
    mark: "needs_you",
    card: "✋ **The shop page**\nWaits for your yes\n\nNothing else can move until you answer:\nexec: scp prices.csv shop:",
    typed: (mission) => `✋ The shop page (${short(mission)}) needs you: nothing else can move until you answer approval #apr_1`,
  },
  {
    name: "a limit reached",
    options: { settings: { limitTurns: 1 } },
    bring: async (h) => {
      const mission = await start(h);
      h.turn(mission);
      return mission;
    },
    mark: "needs_you",
    card: "⏸ **The shop page**\nReached its turn limit \\(1 turn\\), and waits\n\nGoing on gives it 1 more turn.\n\nAnswer it on its page.",
    buttoned: "",
    buttons: ["Continue", "Accept as it is", "Stop"],
    typed: (mission) => `⏸ The shop page (${short(mission)}) reached its turn limit (1 turn), and waits.`,
  },
  {
    name: "a result its reviewer could not look at",
    bring: async (h) => {
      h.reviewerDown();
      const mission = await start(h, { checks: ["true"], review: true });
      finish(h, mission);
      await h.settle();
      return mission;
    },
    of: (told) => told.findLast((one) => one.text.startsWith("☑")),
    mark: "needs_you",
    card: "☑ **The shop page**\nPassed its checks, and waits for you to accept it\n\nThe product is on the shop, with **three** pictures.\n\n(The reviewer could not run, so this waits for you.)\n\nAnswer it on its page.",
    buttoned: "",
    buttons: ["Accept", "Continue", "Stop"],
    typed: (mission) => `☑ The shop page (${short(mission)}) passed its checks.`,
  },
  {
    name: "stuck",
    bring: async (h) => {
      const mission = await start(h);
      for (let turn = 0; turn < 3; turn += 1) h.turn(mission, { worked: 0 });
      return mission;
    },
    mark: "needs_you",
    card: "⚠ **The shop page**\nStuck, and waits for you\n\n3 turns in a row called no tool and moved no step.\n\nAnswer it on its page.",
    buttoned: "",
    buttons: ["Continue", "Accept as it is", "Stop"],
    typed: (mission) => `⚠ The shop page (${short(mission)}) is stuck:`,
  },
  {
    name: "cut off by a restart in the middle of a call",
    bring: async (h) => {
      const mission = await start(h);
      h.missions.afterRestart(new Set([mission.id]), () => [{ name: "exec", arguments: { command: "rm -rf /srv/old" } }]);
      return mission;
    },
    mark: "needs_you",
    card: "⚠ **The shop page**\nCut off by a restart, and waits for you\n\nIt was in the middle of exec rm -rf /srv/old, and whether that ran is unknown. Look first, then let it go on or stop it.\n\nAnswer it on its page.",
    buttoned: "",
    buttons: ["Continue", "Stop"],
    typed: (mission) => `⚠ The shop page (${short(mission)}) was cut off by a restart`,
  },
  {
    name: "held up for its model",
    bring: async (h) => {
      const mission = await start(h);
      h.turn(mission, { failed: true, error: "usage limit reached" });
      return mission;
    },
    mark: "held",
    card: "⏳ **The shop page**\nHeld up: its model could not answer\n\nusage limit reached\n\nIt tries again by itself, after 2, 10 and 30 minutes, then every hour, for about a day.\n\nAnswer it on its page.",
    buttoned: "",
    buttons: ["Retry now", "Stop"],
    typed: (mission) => `⏳ The shop page (${short(mission)}) is held up because its model could not answer:`,
  },
  {
    name: "on again once its model answers",
    bring: async (h) => {
      const mission = await start(h);
      h.turn(mission, { failed: true, error: "usage limit reached" });
      h.tick(HOUR);
      h.missions.tick();
      h.turn(h.store.get(mission.id)!, { worked: 1 });
      return mission;
    },
    mark: "working",
    card: "▶ **The shop page**\nGoes on: its model answered again",
    typed: (mission) => `▶ The shop page (${short(mission)}) goes on: its model answered again.`,
  },
  {
    name: "paused",
    bring: async (h) => {
      const mission = await start(h);
      h.missions.pause(mission.id, "Sam");
      return mission;
    },
    mark: "held",
    card: "⏸ **The shop page**\nPaused by Sam\n\nIts work so far and its folder are kept, and the time it is paused is not counted.\n\nAnswer it on its page.",
    buttoned: "",
    buttons: ["Resume", "Stop"],
    typed: (mission) => `⏸ The shop page (${short(mission)}) is paused by Sam.`,
  },
  {
    name: "queued for a slot",
    bring: async (h) => {
      await h.start("the first", { title: "The catalogue" });
      return await start(h);
    },
    mark: "held",
    card: "⏳ **The shop page**\nQueued\n\nNova works on one mission at a time and is on \"The catalogue\". It starts by itself.",
    typed: (mission) => `⏳ The shop page (${short(mission)}) is queued: `,
  },
  {
    name: "not started, the one it was to follow stopped",
    bring: async (h) => {
      const first = await h.start("the first", { title: "The catalogue" });
      const mission = await start(h, { after: first.id });
      h.missions.stop(first.id, "Sam");
      await h.settle();
      return mission;
    },
    mark: "needs_you",
    card: "⚠ **The shop page**\nNot started\n\nThe catalogue, which it was to start after, was stopped.\n\nAnswer it on its page.",
    buttoned: "",
    buttons: ["Start it anyway", "Drop it"],
    typed: (mission) => `⚠ The shop page (${short(mission)}) has not started: `,
  },
  {
    name: "started, the one it followed done",
    bring: async (h) => {
      const first = await h.start("the first", { title: "The catalogue" });
      const mission = await start(h, { after: first.id });
      h.missions.end(h.store.get(first.id)!, "done");
      await h.settle();
      return mission;
    },
    of: (told, mission) => told.find((one) => one.mission === mission.id && one.text.startsWith("▶")),
    mark: "working",
    card: "▶ **The shop page**\nStarted: The catalogue is done",
    typed: (mission) => `▶ The shop page (${short(mission)})\n\nIt was to start after The catalogue, which is done.`,
  },
  {
    name: "done, its checks passed and its reviewer agreed",
    bring: async (h) => {
      const mission = await start(h, { checks: ["true"], review: true });
      finish(h, mission);
      await h.settle();
      return mission;
    },
    mark: "done",
    card: "✓ **The shop page**\nDone \\(checks passed, reviewed\\)\n\nThe product is on the shop, with **three** pictures.",
    typed: (mission) => `✓ The shop page (${short(mission)}) done (checks passed, reviewed).`,
  },
  {
    name: "failed",
    bring: async (h) => {
      const mission = await start(h);
      h.turn(mission, {}, () => h.missions.claim(mission.id, { kind: "fail", reason: "the shop has no such product", report: "Looked in both lists." }));
      await h.settle();
      return mission;
    },
    mark: "failed",
    card: "✗ **The shop page**\nFailed\n\nGave up: the shop has no such product.",
    typed: (mission) => `✗ The shop page (${short(mission)}) ended: `,
  },
  {
    name: "stopped by its person",
    bring: async (h) => {
      const mission = await start(h);
      h.missions.stop(mission.id, "Sam");
      await h.settle();
      return mission;
    },
    mark: "stopped",
    card: "✗ **The shop page**\nStopped by Sam",
    typed: (mission) => `✗ The shop page (${short(mission)}) stopped: stopped by Sam`,
  },
  {
    name: "a draft dropped",
    bring: async (h) => {
      const mission = await start(h, { byAgent: "nova", proposed: true });
      h.missions.stop(mission.id, "Sam");
      await h.settle();
      return mission;
    },
    mark: "stopped",
    card: "✗ **The shop page**\nDropped by Sam",
    typed: (mission) => `✗ The shop page (${short(mission)}) stopped: stopped by Sam`,
  },
  {
    name: "opened again after its end",
    bring: async (h) => {
      const mission = await start(h, { checks: ["true"] });
      finish(h, mission);
      await h.settle();
      h.missions.continueMission(mission.id, { name: "Sam" }, { note: "the price is missing" });
      await h.settle();
      return mission;
    },
    mark: "working",
    card: "▶ **The shop page**\nGoes on: Sam opened it again",
    typed: (mission) => `▶ The shop page (${short(mission)}) goes on: Sam opened it again.`,
  },
  {
    name: "near its limit",
    options: { settings: { limitTurns: 5 } },
    bring: async (h) => {
      const mission = await start(h);
      for (let turn = 0; turn < 4; turn += 1) h.turn(h.store.get(mission.id)!);
      return mission;
    },
    mark: "working",
    card: "⚠ **The shop page**\nHas used 80% of its 5 turns",
    typed: (mission) => `The shop page (${short(mission)}) has used 80% of its 5 turns.`,
  },
  {
    name: "a question nobody answered for hours",
    bring: async (h) => {
      const mission = await start(h);
      h.turn(mission, {}, () => ask(h, mission, "Which picture first?", { options: ["the front", "the box"] }));
      h.tick(FOLLOW_UP_MS + 60_000);
      h.missions.tick();
      return mission;
    },
    mark: "needs_you",
    card: "⏰ **The shop page**\nStill waits for your answer\n\nWhich picture first?\n\nA) the front\nB) the box\n\nReply to this in your own words.",
    buttoned: "Tap an answer, or reply to this in your own words.",
    buttons: ["A: the front", "B: the box"],
    typed: (mission) => `⏰ The shop page (${short(mission)}) is still waiting for you`,
  },
  {
    name: "a yes nobody gave for hours",
    bring: async (h) => {
      const mission = await start(h);
      h.parked.set(mission.id, [{ id: "apr_1", what: "exec: scp prices.csv shop:" }]);
      h.turn(mission, { worked: 0 });
      h.tick(FOLLOW_UP_MS + 60_000);
      h.missions.tick();
      return mission;
    },
    mark: "needs_you",
    card: "⏰ **The shop page**\nStill waits for your yes\n\nNothing else can move until you answer:\nexec: scp prices.csv shop:",
    typed: (mission) => `⏰ The shop page (${short(mission)}) is still waiting for you`,
  },
];

const lastOf = (h: Harness, mission: Mission): Told => h.told.findLast((one) => one.mission === mission.id)!;

async function told(moment: Moment, pageOf: PageOf): Promise<{ h: Harness; mission: Mission; one: Told }> {
  const h = await missionsHarness({ ...moment.options, pageOf });
  const mission = await moment.bring(h);
  return { h, mission, one: moment.of?.(h.told, mission) ?? lastOf(h, mission) };
}

const labels = (buttons: MessageButton[] | undefined) => buttons?.map((button) => button.label);

describe("where its page opens from its chat, each moment is a card", () => {
  for (const moment of MOMENTS) {
    test(moment.name, async () => {
      const { mission, one } = await told(moment, LINKED);
      expect(one.text).toBe(moment.card);
      expect(one.card).toMatchObject({ mark: moment.mark, title: TITLE });
      expect(one.link).toBe(address(mission));
      expect(labels(one.buttons)).toEqual(moment.buttons);
      // The words where the chat draws the buttons say how to answer with them there, or nothing more.
      const paragraphs = moment.card.split("\n\n");
      if (moment.buttoned !== undefined) expect(one.buttoned).toBe([...paragraphs.slice(0, -1), moment.buttoned].filter(Boolean).join("\n\n"));
      else expect(one.buttoned).toBeUndefined();
      // No id and no typed command: nothing on it is for a machine to read.
      for (const words of [one.text, one.buttoned ?? ""]) {
        expect(words).not.toContain("msn_");
        expect(words).not.toContain("/mission");
      }
      // Its agent reads it back with the id its tools take, and what was asked.
      expect(one.kept).toContain(`The shop page (${short(mission)}): `);
      if (one.card!.words) expect(one.kept).toEndWith(one.card!.words);
    });
  }

  test("in the dashboard's own chat it is the same card, with no address: the page is there already, and a draft's start is on it", async () => {
    for (const moment of MOMENTS) {
      const { one } = await told(moment, BESIDE);
      const buttons = moment.mark === "draft" ? undefined : moment.buttons;
      expect({ name: moment.name, text: one.text, link: one.link, buttons: labels(one.buttons) }).toEqual({ name: moment.name, text: moment.card, link: undefined, buttons });
    }
  });
});

describe("where it does not open, each moment is said in words, as it was", () => {
  for (const moment of MOMENTS) {
    test(moment.name, async () => {
      const { mission, one } = await told(moment, NONE);
      expect(one.text).toStartWith(moment.typed(mission));
      expect(one.link).toBeUndefined();
      expect(one.kept).toBeUndefined();
      if (one.buttons) expect(one.buttoned).toBe(`${one.text}\nOr tap a button below.`);
      // The dashboard's conversation is drawn the card all the same: whoever reads it there can open the page.
      expect(one.card).toMatchObject({ mark: moment.mark, title: TITLE });
    });
  }
});

describe("a draft's card says what its agent told its person of it, in their language", () => {
  const GIST = "Produknya dipasang di toko, lengkap dengan harga dan tiga foto. Kira-kira satu jam.";
  const drafted = async (extra: Record<string, unknown> = {}, pageOf: PageOf = LINKED) => {
    const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, pageOf });
    const draft = await start(h, { byAgent: "nova", proposed: true, brief: "Read the catalogue first.", gist: GIST, ...extra });
    await h.settle();
    const words = () => lastOf(h, draft).card!.words;
    return { h, draft, words, kept: () => h.store.get(draft.id)!.gist };
  };

  test("in place of its goal, which is an instruction and in English; the notice in words says the goal whole, as it did", async () => {
    const { h, draft, words, kept } = await drafted();
    expect([words(), kept()]).toEqual([GIST, GIST]);
    expect(lastOf(h, draft).buttoned).toBe(`📝 **The shop page**\nDraft, not started\n\n${GIST}`);
    const typed = await drafted({}, NONE);
    expect(lastOf(typed.h, typed.draft).text).toContain(GOAL);
    expect(lastOf(typed.h, typed.draft).text).not.toContain(GIST);
    // Drawn as a card for whoever reads that chat on the dashboard.
    expect(typed.words()).toBe(GIST);
  });

  test("started with nobody shown a draft of it, its start says it", async () => {
    const h = await missionsHarness({ pageOf: LINKED });
    const mission = await start(h, { byAgent: "nox", agentId: "nova", brief: "Read the catalogue first.", gist: GIST });
    expect(lastOf(h, mission).card!.words).toBe(GIST);
  });

  test("its person's new goal is what it says from then on; their change of anything else leaves it", async () => {
    const { h, draft, words, kept } = await drafted();
    await h.missions.edit(draft.id, { brief: "Read the catalogue, then the prices.", checks: ["true"] }, {});
    expect([words(), kept()]).toEqual([GIST, GIST]);
    await h.missions.edit(draft.id, { goal: "Put the product on the shop." }, {});
    expect([words(), kept()]).toEqual(["Put the product on the shop.", null]);
  });

  test("told anew with a goal or a brief it is part of that change; alone it is a change of its own; the same again is none", async () => {
    const { h, draft, words } = await drafted();
    const change = async (more: Record<string, unknown>) => {
      const edited = await h.missions.edit(draft.id, more, { byAgent: "nova" });
      return "refused" in edited ? edited.refused : edited.changed;
    };
    expect(await change({ goal: "Put both products on the shop.", gist: "Dua produk." })).toEqual(["goal"]);
    expect(words()).toBe("Dua produk.");
    expect(await change({ brief: "Read both catalogues first.", gist: "Dua produk, dua katalog." })).toEqual(["the brief"]);
    expect(words()).toBe("Dua produk, dua katalog.");
    expect(await change({ gist: "Dua produk, dua jam." })).toEqual(["its summary"]);
    expect(words()).toBe("Dua produk, dua jam.");
    expect(await change({ gist: "Dua produk, dua jam." })).toBe("Nothing in the draft changes.");
  });

  test("it is kept up to what a card holds, cut at a word", async () => {
    const { kept } = await drafted({ gist: "Produknya dipasang di toko. ".repeat(60) });
    expect(kept()!.length).toBeLessThanOrEqual(GIST_MAX + 1);
    expect(kept()).toEndWith("…");
    expect((await drafted({ gist: "  " })).kept()).toBeNull();
  });
});

describe("what a chat is no longer sent, where the page has it", () => {
  test("its brief under the draft or the start, and its report under the end: sent as files only where the page does not open", async () => {
    for (const [pageOf, sent] of [
      [LINKED, ["notice", "notice", "notice", "notice"]],
      [NONE, ["notice", "BRIEF.md", "notice", "BRIEF.md", "notice", "report.md", "notice"]],
    ] as const) {
      const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, pageOf });
      const draft = await start(h, { byAgent: "nova", proposed: true, brief: "Read the catalogue first." });
      await h.settle();
      const mission = await start(h, { byAgent: "nox", brief: "Read the prices first.", checks: ["true"] });
      await h.settle();
      finish(h, mission);
      await h.settle();
      h.missions.stop(draft.id, "Sam");
      await h.settle();
      expect(h.sent).toEqual([...sent]);
    }
  });

});

describe("a press leaves the card as it stands now, still opening its page", () => {
  const press = (data: string): ButtonPress => ({ gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", messageId: "m1", data, senderId: "8142", senderName: "Sam" });
  const both = async (moment: string, pageOf: PageOf, label: string) => {
    const found = await told(MOMENTS.find((one) => one.name === moment)!, pageOf);
    const presses = { missions: found.h.missions, isAdmin: () => false, pageOf };
    const data = found.one.buttons!.find((button) => button.label === label)!.data;
    const pressed = () => (data.startsWith("mission:do:") ? new ActionPresses(presses) : new OptionPresses(presses)).press(press(data));
    return { ...found, pressed, open: [{ label: "Open page", url: address(found.mission) }] };
  };

  test("a question answered: which answer, by whom, under what was asked", async () => {
    const { pressed, open } = await both("a question that offers answers", LINKED, "B: the box");
    expect(await pressed()).toEqual({ notice: "Answered B.", settled: "❓ **The shop page**\nAnswered by Sam: the box\n\nWhich picture first?", links: open });
    // Pressed again under another copy of it: what was asked, and that it has its answer.
    expect(await pressed()).toEqual({ notice: "That question is already answered.", settled: "❓ **The shop page**\nAlready answered\n\nWhich picture first?", links: open });
  });

  test("a check's change agreed to, or refused: which check it is judged by now", async () => {
    const agreed = await both("one check proposed in place of another", LINKED, "Agree");
    expect(await agreed.pressed()).toMatchObject({ settled: "❓ **The shop page**\nSam agreed to replace a check\n\nThe check it is judged by: `curl -sf https://shop.example/nouride-pro`", links: agreed.open });
    const refused = await both("one check proposed in place of another", LINKED, "Refuse");
    expect(await refused.pressed()).toMatchObject({ settled: "❓ **The shop page**\nSam refused to replace a check\n\nThe check it is judged by: `curl -sf https://shop.example/pro`", links: refused.open });
  });

  test("a wait acted on: accepted, told to go on, stopped, each with the sign its own notice has", async () => {
    for (const [moment, label, settled] of [
      ["a result its reviewer could not look at", "Accept", "✓ **The shop page**\nAccepted by Sam"],
      ["a limit reached", "Continue", "▶ **The shop page**\nTold to go on by Sam"],
      ["paused", "Stop", "✗ **The shop page**\nStopped by Sam"],
    ] as const) {
      const { pressed, open } = await both(moment, LINKED, label);
      expect(await pressed()).toMatchObject({ settled, links: open });
    }
  });

  test("one that moved on before the press says so, and keeps its way in", async () => {
    const { h, mission, pressed, open } = await both("a limit reached", LINKED, "Continue");
    h.missions.stop(mission.id, "Kim");
    expect(await pressed()).toMatchObject({ settled: "▶ **The shop page**\nMoved on before this was answered \\(stopped\\)", links: open });
  });

  test("where its page does not open, the line it left before", async () => {
    const answered = await both("a question that offers answers", NONE, "B: the box");
    expect(await answered.pressed()).toEqual({ notice: "Answered B.", settled: `❓ The shop page (${short(answered.mission)}), answered by Sam: B) the box` });
    const stopped = await both("paused", NONE, "Stop");
    expect(await stopped.pressed()).toEqual({ notice: `The shop page (${short(stopped.mission)}) stopped.`, settled: `The shop page (${short(stopped.mission)}): stopped by Sam.` });
  });
});

describe("what a card says", () => {
  const base = { id: "msn_0123456789abcdef0123", title: TITLE, goal: GOAL, gist: null, agentId: "nova", byAgent: null, checks: ["true"], summary: null, startedAt: 1, reason: null, reviewed: false, workdir: "/w", branch: null, jobId: null, again: null } as unknown as Mission;
  const nobody = { files: [], goes: "" };

  test("a title and a state somebody wrote are words, not marks: the rest is markdown, as it was written", () => {
    expect(cardText({ sign: "✓", title: "Fix *all* of `cart_total`", state: "Stopped by sam_w", words: "**Done**, see `cart_total`." })).toBe("✓ **Fix \\*all\\* of \\`cart\\_total\\`**\nStopped by sam\\_w\n\n**Done**, see `cart_total`.");
  });

  test("one with no title is named by its id, so two of them are told apart", () => {
    expect(startedCard({ ...base, title: " " }, null, null, false).title).toBe("Mission msn_012345");
    expect(cardKept({ ...base, title: "" }, { sign: "▶", state: "Started" })).toBe("▶ Mission msn_012345: Started.");
  });

  test("a long goal is cut at a word, and said to go on", () => {
    const words = draftCard({ ...base, goal: "Rewrite the parser and keep every test green. ".repeat(40) }, (id) => id).words!;
    expect(words.length).toBeLessThanOrEqual(401);
    expect(words).toEndWith("…");
    expect("Rewrite the parser and keep every test green. ".repeat(40)).toStartWith(`${words.slice(0, -1)} `);
  });

  test("the model it works on is said as it starts: a stronger one costs more", () => {
    const on = { kind: "tier", tier: "strong", model: "opus" } as never;
    expect(startedCard(base, on, null, false).words).toBeTruthy();
  });

  test("a question past what one message holds is cut, and said to be whole on its page", () => {
    const long = waitCard(base, "input", "x".repeat(QUESTION_CHARS + 50));
    expect(long.words).toEndWith("\n(The question goes on: all of it is on its page.)");
    expect(waitCard(base, "input", "y".repeat(QUESTION_CHARS)).words).toBe("y".repeat(QUESTION_CHARS));
  });

  test("both checks are shown whole, however long: nobody agrees to what they were not shown", () => {
    const question = `The page moved.\n\nOld: \`curl ${"a".repeat(480)}\`\nNew: \`curl ${"b".repeat(480)}\``;
    expect(changeCard(base, "Nova", question, false).words).toBe(question);
    expect(changeCard({ ...base, jobId: "job_1" }, "Nova", question, false).words).toEndWith("Agreed, it is replaced for this run. The automation keeps its own check for the next one.");
  });

  test("a done one says how it came to be, the note of whoever closed it, its result, and what was left uncommitted", () => {
    const closed = { ...base, reason: "accepted by Sam, done outside its checks: merged by hand in #31", summary: "Three pages." };
    expect(doneCard(closed, true, nobody)).toMatchObject({ state: "Done (accepted by Sam, done outside its checks)", words: "merged by hand in #31\n\nThree pages." });
    expect(doneCard({ ...base, summary: "Three pages." }, false, { files: ["notes.md"], goes: "2027-01-02" }).words).toBe("Three pages.\n\nNot committed in its folder: notes.md. The folder is removed on 2027-01-02 with whatever is in it: have what should be kept committed before then.");
  });

  test("one that failed says why in a sentence; one stopped for a reason nobody gave as a name says that reason", () => {
    expect(endedCard({ ...base, status: "failed" }, "gave up: the parser is gone", nobody)).toMatchObject({ mark: "failed", state: "Failed", words: "Gave up: the parser is gone." });
    expect(endedCard({ ...base, status: "stopped" }, "its automation was deleted", nobody)).toMatchObject({ mark: "stopped", state: "Stopped", words: "Its automation was deleted." });
  });

  test("one opened again waits its turn as that, not as one that never ran", () => {
    expect(queuedCard({ ...base, again: { by: "Sam" } } as never, "no slot is free")).toMatchObject({ mark: "held", state: "Queued to go on: Sam opened it again", words: "No slot is free. It goes on by itself." });
  });

  test("each wait has a card of its own words, and none is the notice in words", () => {
    for (const kind of ["input", "approval", "limit", "accept", "unknown_outcome", "stuck", "after", "retry", "paused"] as const) {
      const card = waitCard(base, kind, "its time limit");
      expect(card.state.length).toBeGreaterThan(5);
      expect(cardText(card, card.answer?.(false))).not.toBe(needsYouNotice(base, kind, "its time limit"));
    }
  });
});
