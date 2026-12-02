/**
 * The tidy of tags run by the daemon once a week (`tidy-weekly.ts`): the tidy a person runs from the Memory page,
 * applied by itself after a night's pass.
 *
 * Nothing ran it: on a box where nobody pressed "Tidy tags" for seven weeks, three merges by the rules waited, one of
 * them over 192 conversations. Each case is what the run promises, or a way it could do harm unseen: tidying every
 * night, asking the model every night where there is nothing to tidy, folding two subjects into one because a model
 * said so, or losing what a person was to be shown.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { readTextFileIfExists } from "@nouride/runtime";
import { startMemoryPass } from "@/boot/memory-pass.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { validateMemory } from "@/modules/config/global/validate-memory.ts";
import type { Episode } from "@/modules/memory/episode.ts";
import { TIDY_EVERY_MS, tidyLine } from "@/modules/memory/tidy-weekly.ts";
import { registerMemoryTagRoutes } from "@/modules/web/control/routes/memory-tags.ts";
import { GADING_DM, at, household, plant, type Household } from "./fixture.ts";
import { eventually } from "../helpers.ts";

let h: Household;
beforeEach(async () => {
  h = await household();
  h.clock.now = at(23, 0);
});
afterEach(() => h.close());

const DAY = 24 * 60 * 60 * 1000;
let planted = 0;
const episode = (tags: string[]): Episode => {
  planted += 1;
  const day = `2026-0${1 + Math.floor(planted / 28)}-${String(1 + (planted % 28)).padStart(2, "0")}`;
  return {
    id: `${day}-0900-nouva`, status: "summarized", kind: "dm", chat: "telegram:nouva:814", started: `${day}T09:00:00+07:00`, ended: `${day}T09:05:00+07:00`, day,
    agents: ["nouva"], people: ["gading"], mentions: [], tags, related: [], summary: "Something worth keeping.", transcript: "09:00 · Gading\nHalo\n",
  };
};

/** A plural beside its singular, and a narrower tag beside the broad one: two merges by the rules, the second the kind the dialog offers unticked. */
async function messy(): Promise<void> {
  planted = 0;
  for (let n = 0; n < 6; n += 1) plant(h.vault, episode(["architecture", "homelab"]));
  plant(h.vault, episode(["reminder"]));
  plant(h.vault, episode(["reminder", "homelab"]));
  plant(h.vault, episode(["reminders", "architecture-review"]));
  await h.memory.sync();
}

/** Twenty conversations each on two subjects, and one tag used once that means one of them. */
async function twoBigSubjects(): Promise<void> {
  for (let n = 0; n < 20; n += 1) plant(h.vault, episode(["docker"]));
  for (let n = 0; n < 20; n += 1) plant(h.vault, episode(["kubernetes"]));
  plant(h.vault, episode(["k8s"]));
  await h.memory.sync();
}

const tagsNow = () => Object.fromEntries(h.memory.tags.list().tags.map((entry) => [entry.tag, entry.n]));
const weekly = (options: Partial<Parameters<Household["memory"]["tags"]["weekly"]>[0]> = {}) => h.memory.tags.weekly({ on: true, proposals: "apply", ...options });
/** A model that answers the tidy's question with these groups, and counts how often it was asked. */
function model(groups: unknown[]) {
  const asked: string[] = [];
  return { asked, ask: async (prompt: { user: string }) => (asked.push(prompt.user), JSON.stringify({ groups })) };
}
const TWO_GROUPS = [
  { from: ["k8s"], into: "kubernetes", reason: "a spelling of it" },
  { from: ["docker"], into: "kubernetes", reason: "containers" },
];

describe("when a week has passed", () => {
  test("every change the rules find is applied as one tidy, recorded as its own, with a line a person reads; and not again the next night", async () => {
    await messy();
    expect(await weekly()).toEqual({ ran: true, changes: 2, episodes: 1, model: { asked: false, applied: 0, waiting: 0 } });
    // The plural is folded, and the narrower tag into the broad one with it: the one the dialog leaves unticked for a
    // person is applied by the run all the same, and nothing of the rules' is left behind.
    expect(tagsNow()).toEqual({ architecture: 7, homelab: 7, reminder: 3 });
    expect(h.memory.tags.plan().changes).toEqual([]);
    // One record, a tidy like a person's: its actor is the run, and undo reads it.
    const last = await h.memory.tags.last();
    expect(last).toMatchObject({ changes: 2, episodes: 1 });
    expect(await readTextFileIfExists(last!.file)).toContain("\nactor: the weekly tidy\n");
    // Recent changes: what was folded into what.
    expect(h.memory.changes({ limit: 10 })).toEqual([
      { at: at(23, 0), subject: "tags", change: "merged", cause: "tidy", text: "Tags folded: reminders into reminder; architecture-review into architecture. 1 conversation changed." },
    ]);

    // The next six nights it has nothing to do with it; the seventh it looks again.
    h.clock.now = at(23, 0) + 6 * DAY;
    expect(await weekly()).toEqual({ ran: false, why: "not due" });
    h.clock.now = at(23, 0) + 7 * DAY;
    expect(await weekly()).toEqual({ ran: true, changes: 0, episodes: 0, model: { asked: false, applied: 0, waiting: 0 } });
    // Nothing to tidy: no second record, no second line.
    expect((await h.memory.tags.last())!.at).toBe(last!.at);
    expect(h.memory.changes({ limit: 10 })).toHaveLength(1);
  });

  test("undone like a person's tidy: every tag back as it was", async () => {
    await messy();
    await weekly();
    expect(await h.memory.tags.undo()).toEqual({ restored: 1, skipped: [] });
    expect(tagsNow()).toEqual({ architecture: 6, homelab: 7, reminder: 2, reminders: 1, "architecture-review": 1 });
  });

  test("a week is counted from a person's own tidy too", async () => {
    await messy();
    await h.memory.tags.apply(["merge:R1:reminder"], [], "tester");
    h.clock.now += 6 * DAY;
    expect(await weekly()).toEqual({ ran: false, why: "not due" });
    h.clock.now += DAY;
    expect((await weekly()).ran).toBe(true);
    // What that person left unticked, the narrower tag, is folded by the week's run.
    expect(tagsNow()).toEqual({ architecture: 7, homelab: 7, reminder: 3 });
  });

  test("a vault with nothing to tidy is looked at once a week, not asked about every night", async () => {
    await twoBigSubjects();
    const quiet = model([]);
    expect(await weekly({ ask: quiet.ask })).toMatchObject({ ran: true, changes: 0, model: { asked: true, applied: 0, waiting: 0 } });
    for (let night = 1; night <= 6; night += 1) {
      h.clock.now += DAY;
      expect(await weekly({ ask: quiet.ask })).toEqual({ ran: false, why: "not due" });
    }
    expect(quiet.asked).toHaveLength(1);
    expect(TIDY_EVERY_MS).toBe(7 * DAY);
  });

  test("with fewer than two tags there is nothing one could be folded into, and the model is not asked", async () => {
    plant(h.vault, episode(["homelab"]));
    await h.memory.sync();
    const never = model(TWO_GROUPS);
    expect(await weekly({ ask: never.ask })).toEqual({ ran: true, changes: 0, episodes: 0, model: { asked: false, applied: 0, waiting: 0 } });
    expect(never.asked).toEqual([]);
  });

  test("turned off, nothing is looked at and nothing is asked", async () => {
    await messy();
    const never = model(TWO_GROUPS);
    expect(await weekly({ on: false, ask: never.ask })).toEqual({ ran: false, why: "off" });
    expect(never.asked).toEqual([]);
    expect(tagsNow().reminders).toBe(1);
    expect(h.tidyKept.value).toEqual({});
  });
});

describe("what the model proposes", () => {
  test("is folded at once, in the same tidy: a group of two much-used tags too, and nothing waits", async () => {
    await twoBigSubjects();
    const proposing = model(TWO_GROUPS);
    // The checks keep the first group and refuse the second for a tag already in a group.
    expect(await weekly({ ask: proposing.ask })).toEqual({ ran: true, changes: 1, episodes: 1, model: { asked: true, applied: 1, waiting: 0 } });
    expect(tagsNow()).toEqual({ docker: 20, kubernetes: 21 });

    // A week on, it proposes folding two tags of 20 and 21 conversations into one: the kind the dialog marks "Check
    // first". The run applies it as it applies the rest; the record is what puts it back.
    h.clock.now += 7 * DAY;
    const merging = model([{ from: ["docker"], into: "kubernetes", reason: "containers" }]);
    expect(await weekly({ ask: merging.ask })).toEqual({ ran: true, changes: 1, episodes: 20, model: { asked: true, applied: 1, waiting: 0 } });
    expect(tagsNow()).toEqual({ kubernetes: 41 });
    expect(h.memory.tags.waiting()).toBeNull();
    expect(await h.memory.tags.undo()).toMatchObject({ restored: 20 });
    expect(tagsNow()).toEqual({ docker: 20, kubernetes: 21 });
  });

  test("with `review`, every group waits to be seen and none is applied; the rules' own changes are applied all the same", async () => {
    await messy();
    plant(h.vault, episode(["nas"]));
    await h.memory.sync();
    const proposing = model([{ from: ["nas"], into: "homelab", reason: "the storage box is the homelab's" }]);
    const ran = await weekly({ proposals: "review", ask: proposing.ask });
    expect(ran).toMatchObject({ ran: true, changes: 2, model: { asked: true, applied: 0, waiting: 1 } });
    expect(tagsNow()).toMatchObject({ reminder: 3, nas: 1 });
    expect(h.memory.tags.waiting()?.changes.map((change) => `${change.from.join(",")} into ${change.into}`)).toEqual(["nas into homelab"]);
  });

  test("a group the rules folded in the same run does not wait, nor one a person has merged by hand since", async () => {
    await messy();
    plant(h.vault, episode(["home-lab"]));
    plant(h.vault, episode(["nas"]));
    await h.memory.sync();
    // The model names a spelling the rules are sure of themselves, and a synonym they cannot know.
    const proposing = model([{ from: ["home-lab"], into: "homelab", reason: "a spelling" }, { from: ["nas"], into: "architecture", reason: "storage" }]);
    expect(await weekly({ proposals: "review", ask: proposing.ask })).toMatchObject({ ran: true, changes: 3, model: { asked: true, applied: 0, waiting: 1 } });
    expect(h.memory.tags.waiting()?.changes.map((change) => change.from)).toEqual([["nas"]]);
    // Merged by hand into another tag: nothing of the waiting group is left to do, so nothing waits.
    await h.memory.tags.merge(["nas"], "homelab", "tester");
    expect(h.memory.tags.waiting()).toBeNull();
  });

  test("a model that cannot be asked leaves the rules' tidy done, and what waited before still waiting", async () => {
    await messy();
    plant(h.vault, episode(["nas"]));
    await h.memory.sync();
    h.tidyKept.value = { waiting: { at: 1, changes: [{ from: ["nas"], into: "homelab", reason: "storage" }, { not: "a group" }] } };
    expect(await weekly({ ask: async () => null })).toEqual({ ran: true, changes: 2, episodes: 1, model: { asked: false, applied: 0, waiting: 1 } });
    // What was kept is read through the same checks as it was written by: the row that is no group is let go of.
    expect(h.memory.tags.waiting()).toEqual({ at: 1, changes: [{ id: "model:homelab", kind: "merge", from: ["nas"], into: "homelab", episodes: 0, why: "model", reason: "storage" }] });
  });
});

describe("while another job has memory's turn", () => {
  test("it does nothing, asks no model, and is due still: the next night finds it", async () => {
    await messy();
    h.dm(GADING_DM, "nouva", "Halo lagi", "Hai.", at(9));
    let release!: () => void;
    let filing = false;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const pass = h.memory.pass(async () => {
      filing = true;
      await slow;
      return JSON.stringify({ summary: "A hello." });
    });
    await eventually(() => filing, 2_000, "the pass to have the turn");
    const never = model(TWO_GROUPS);
    expect(await weekly({ ask: never.ask })).toEqual({ ran: false, why: "busy" });
    expect(never.asked).toEqual([]);
    release();
    await pass;
    expect((await weekly()).ran).toBe(true);
  });

  test("a job that takes the turn while the model is being asked: nothing applied, and it is due still", async () => {
    await messy();
    h.dm(GADING_DM, "nouva", "Halo lagi", "Hai.", at(9));
    let release!: () => void;
    let filing = false;
    const slow = new Promise<void>((resolve) => (release = resolve));
    let pass: Promise<unknown> | null = null;
    // The model's answer comes after a pass has begun: the tidy finds the turn taken when it goes to apply.
    const ask = async () => {
      pass = h.memory.pass(async () => {
        filing = true;
        await slow;
        return JSON.stringify({ summary: "A hello." });
      });
      await eventually(() => filing, 2_000, "the pass to have the turn");
      return JSON.stringify({ groups: [] });
    };
    expect(await weekly({ ask })).toEqual({ ran: false, why: "busy" });
    expect(tagsNow().reminders).toBe(1);
    // Not marked as looked at: the next night's run is not put off by a week.
    expect(h.tidyKept.value).toEqual({});
    release();
    await pass;
    expect(await weekly()).toMatchObject({ ran: true, changes: 2 });
  });
});

describe("after a night's pass", () => {
  /** The scheduled pass as the daemon starts it, its model answering a conversation to file and the tidy's question apart. */
  function nightly() {
    const tidyAsked: string[] = [];
    let settled = false;
    const config = { ...structuredClone(DEFAULT_CONFIG), memory: h.config.memory, daemon: h.config.daemon };
    const pass = startMemoryPass({
      config,
      registry: { enabled: () => [{ config: { id: "nouva", llm: { provider: "openai", model: "gpt-small" } } }] as never },
      providers: {
        get: () =>
          ({
            chat: async ({ model, system, messages }: { model: string; system?: unknown; messages?: unknown }) => {
              const tidy = JSON.stringify(system).includes("You tidy the tags");
              if (tidy) tidyAsked.push(JSON.stringify(messages));
              return { text: JSON.stringify(tidy ? { groups: [{ from: ["k8s"], into: "kubernetes", reason: "a spelling of it" }] } : { summary: "Filed." }), model, usage: { inputTokens: 100, outputTokens: 10 } };
            },
          }) as never,
      },
      usage: { record: () => undefined, since: () => ({ usd: 0, unpricedRequests: 0, inputTokens: 0, outputTokens: 0, requests: 0 }) as never },
      memory: h.memory,
      // What follows a pass in the background ends by emptying the write-ahead log: the moment all of it is done.
      db: { checkpoint: () => ((settled = true), { busy: false, log: 0, checkpointed: 0 }) },
      now: () => h.clock.now,
    } as never);
    return { pass, tidyAsked, done: () => eventually(() => settled, 4_000, "what follows the pass to end") };
  }

  test("the daemon runs the tidy by itself, with the pass's model: the group it proposes is folded", async () => {
    await twoBigSubjects();
    h.dm(GADING_DM, "nouva", "halo", "halo", at(9));
    const night = nightly();
    try {
      expect("report" in (await night.pass.run())).toBe(true);
      await night.done();
      expect(tagsNow()).toEqual({ docker: 20, kubernetes: 21 });
      expect(night.tidyAsked).toHaveLength(1);
      expect((await h.memory.tags.last())?.changes).toBe(1);
    } finally {
      clearInterval(night.pass.timer);
    }
  });

  test("with the setting off, the pass files as before and nothing is tidied or asked", async () => {
    await twoBigSubjects();
    h.config.memory.tidyTags = false;
    h.dm(GADING_DM, "nouva", "halo", "halo", at(9));
    const night = nightly();
    try {
      expect("report" in (await night.pass.run())).toBe(true);
      await night.done();
      expect(tagsNow()).toEqual({ docker: 20, kubernetes: 20, k8s: 1 });
      expect(night.tidyAsked).toEqual([]);
      expect(await h.memory.tags.last()).toBeNull();
    } finally {
      clearInterval(night.pass.timer);
    }
  });
});

describe("what waits, for a person", () => {
  function app() {
    const hono = new Hono<{ Variables: { principal: unknown } }>();
    hono.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: "tester", role: "operator" });
      await next();
    });
    registerMemoryTagRoutes(hono as never, { ctx: { config: h.config }, memory: h.memory, audit: { record: () => undefined } } as never);
    return hono;
  }

  test("is in the plan the tidy's dialog reads, and is let go of once a person has applied a tidy from it", async () => {
    await messy();
    plant(h.vault, episode(["nas"]));
    await h.memory.sync();
    await weekly({ proposals: "review", ask: model([{ from: ["nas"], into: "homelab", reason: "storage" }]).ask });
    const plan = (await (await app().request("/memory/tags/tidy")).json()) as { waiting?: { at: number; changes: { from: string[]; into: string; why: string }[] } };
    expect(plan.waiting).toMatchObject({ at: at(23, 0), changes: [{ from: ["nas"], into: "homelab", why: "model" }] });

    // A plural turns up after the run. Applied from the dialog with the waiting group left unticked: it was seen, so it
    // waits no longer, and its tag is as it was.
    plant(h.vault, episode(["reminders"]));
    await h.memory.sync();
    const applied = await app().request("/memory/tags/tidy", { method: "POST", body: JSON.stringify({ ids: ["merge:R1:reminder"], model: [] }), headers: { "content-type": "application/json" } });
    expect(applied.status).toBe(200);
    expect(tagsNow()).toMatchObject({ nas: 1, reminder: 4 });
    expect(((await (await app().request("/memory/tags/tidy")).json()) as { waiting?: unknown }).waiting).toBeUndefined();
  });

  test("or once a person has looked and closed the dialog without applying anything", async () => {
    await messy();
    plant(h.vault, episode(["nas"]));
    await h.memory.sync();
    await weekly({ proposals: "review", ask: model([{ from: ["nas"], into: "homelab", reason: "storage" }]).ask });
    expect(h.memory.tags.waiting()).not.toBeNull();
    const seen = await app().request("/memory/tags/tidy/seen", { method: "POST" });
    expect([seen.status, await seen.json()]).toEqual([200, { ok: true }]);
    expect(h.memory.tags.waiting()).toBeNull();
    // Looked at is not applied: the tag is as it was, and the week is still counted from the run.
    expect(tagsNow().nas).toBe(1);
    expect(h.tidyKept.value).toEqual({ lookedAt: at(23, 0) });
  });

  test("a plan with nothing waiting says nothing of it", async () => {
    await messy();
    expect(Object.keys((await (await app().request("/memory/tags/tidy")).json()) as object)).not.toContain("waiting");
  });
});

describe("its line in Recent changes", () => {
  test("names what was folded into what and what was taken off, a long list cut with how many more, and the conversations changed", () => {
    const merge = (from: string, into: string) => ({ id: `merge:${into}`, kind: "merge" as const, from: [from], into, episodes: 1, why: "R1" as const });
    expect(tidyLine({ changes: [merge("reminders", "reminder"), { id: "trim:archive", kind: "trim", from: ["proxmox", "tokenomics"], episodes: 1, why: "limit" }], episodes: { a: { before: [], after: [] }, b: { before: [], after: [] } } })).toBe(
      "Tags folded: reminders into reminder. Taken off where a conversation had too many: proxmox; tokenomics. 2 conversations changed.",
    );
    const many = Array.from({ length: 8 }, (_, n) => merge(`old-${n}`, `new-${n}`));
    expect(tidyLine({ changes: many, episodes: {} })).toBe("Tags folded: old-0 into new-0; old-1 into new-1; old-2 into new-2; old-3 into new-3; old-4 into new-4; old-5 into new-5; and 2 more. 0 conversations changed.");
  });
});

describe("its two settings", () => {
  const memory = () => structuredClone(h.config.memory);

  test("on unless turned off, the model's groups applied unless they are to be seen first", () => {
    expect([h.config.memory.tidyTags, h.config.memory.tidyTagsProposals]).toEqual([true, "apply"]);
    expect(() => validateMemory({ memory: { ...memory(), tidyTagsProposals: "review" } })).not.toThrow();
  });

  test("a value that is neither is refused by its key, naming the two it takes", () => {
    expect(() => validateMemory({ memory: { ...memory(), tidyTagsProposals: "sometimes" as never } })).toThrow('[memory] tidy_tags_proposals must be one of apply, review, got "sometimes"');
  });
});
