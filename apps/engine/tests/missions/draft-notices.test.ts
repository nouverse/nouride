/**
 * A draft's one notice in its chat (`draft-notices.ts`). Every change of a draft sent the whole draft again, each a
 * notification on a person's phone; and four hours on, "is still waiting for you: not started" reminded them of a
 * draft they had meant to leave. Now the notice is rewritten where it stands, a draft is reminded of by nothing, and
 * once it is started or dropped its buttons go.
 */

import { describe, expect, test } from "bun:test";
import type { MessageButton } from "@nouride/shared";
import type { Said } from "@/modules/missions/deps.ts";
import type { DraftCard, DraftCardsPort } from "@/modules/missions/draft-cards.store.ts";
import { DraftNotices, type DraftChat } from "@/modules/missions/draft-notices.ts";
import { FOLLOW_UP_MS } from "@/modules/missions/limits.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import type { ToolContext } from "@nouride/shared";
import { missionsHarness } from "./harness.ts";

const TG = { gatewayId: "telegram:nix", chatId: "8142" };
const BUTTONS: MessageButton[] = [{ label: "Start it", data: "m:start" } as MessageButton, { label: "Drop it", data: "m:drop" } as MessageButton];

/** A draft's words as its notice says them, with the buttons it is started and dropped by. */
const notice = (text: string): Said => ({ text, buttoned: `${text}\nOr tap a button below.`, buttons: BUTTONS });
const line = (text: string): Said => ({ text, buttoned: text, buttons: BUTTONS });
/** What is said of one that is over: nothing is left to press. */
const over = (text: string): Said => ({ text });

/** Which messages are a draft's, kept: what a daemon started again reads. The real one is `draft-cards.test.ts`'s. */
function keptCards(): DraftCardsPort {
  const all = new Map<string, DraftCard[]>();
  return { of: (id) => all.get(id) ?? [], add: (id, card) => void all.set(id, [...(all.get(id) ?? []), card]), drop: (id, card) => void all.set(id, (all.get(id) ?? []).filter((one) => one !== card)), forget: (id) => void all.delete(id) };
}

/** A chat that notes what it was asked: `rewrites` as a platform that can rewrite a message, `ids` as what each send posts in turn, one message where it is not said, `sending` what a send waits for, `cards` as an earlier daemon left them. */
function chat(how: { rewrites?: boolean; ids?: string[][]; buttons?: boolean; sending?: () => Promise<void>; cards?: DraftCardsPort } = {}) {
  const cards = how.cards ?? keptCards();
  const asked: string[] = [];
  let posts = 0;
  const drawn = (said: Said, carried: boolean) => `${carried ? said.buttoned : said.text} [${(said.buttons ?? []).map((one) => one.label).join(", ")}]`;
  const port: DraftChat = {
    ask: async (to, said) => {
      const carried = how.buttons !== false && (said.buttons ?? []).length > 0;
      await how.sending?.();
      asked.push(`ask ${to.chatId}: ${drawn(said, carried)}`);
      posts += 1;
      return { ids: how.ids?.[posts - 1] ?? [`m${posts}`], buttons: carried };
    },
    rewrite: async (to, messageId, said, carried) => {
      asked.push(`rewrite ${to.chatId} ${messageId}: ${drawn(said, carried)}`);
      return how.rewrites !== false;
    },
  };
  return { asked, cards, notices: new DraftNotices(port, cards) };
}

describe("a draft's notice", () => {
  test("is sent once, and a change rewrites that message where it stands, its buttons kept: nothing new in the chat", async () => {
    const { asked, notices } = chat();
    await notices.made("msn_1", TG, notice("📝 Draft msn_1 · nix: first"));
    expect(await notices.changed("msn_1", TG, notice("✎ Draft msn_1 changed: goal.\n\n📝 Draft msn_1 · nix: second"), line("✎ Draft msn_1 changed: goal."))).toBe("rewritten");
    expect(await notices.changed("msn_1", TG, notice("✎ Draft msn_1 changed: checks (2).\n\n📝 Draft msn_1 · nix: third"), line("✎ Draft msn_1 changed: checks (2)."))).toBe("rewritten");
    expect(asked).toEqual([
      "ask 8142: 📝 Draft msn_1 · nix: first\nOr tap a button below. [Start it, Drop it]",
      "rewrite 8142 m1: ✎ Draft msn_1 changed: goal.\n\n📝 Draft msn_1 · nix: second\nOr tap a button below. [Start it, Drop it]",
      "rewrite 8142 m1: ✎ Draft msn_1 changed: checks (2).\n\n📝 Draft msn_1 · nix: third\nOr tap a button below. [Start it, Drop it]",
    ]);
  });

  test("where the chat cannot rewrite a message, a change is one line, never the whole draft again", async () => {
    const { asked, notices } = chat({ rewrites: false, buttons: false });
    await notices.made("msn_1", TG, notice("📝 Draft msn_1 · nix: first"));
    expect(await notices.changed("msn_1", TG, notice("✎ Draft msn_1 changed: goal.\n\n📝 Draft msn_1 · nix: second"), line("✎ Draft msn_1 changed: goal."))).toBe("said");
    expect(asked.at(-1)).toBe("ask 8142: ✎ Draft msn_1 changed: goal. [Start it, Drop it]");
    expect(asked.filter((one) => one.startsWith("ask") && one.includes("📝"))).toHaveLength(1);
  });

  test("a notice that went out in parts, one in another chat, and one nothing was kept of are not rewritten: the line is said", async () => {
    const parts = chat({ ids: [["m1", "m2"], ["m3"]] });
    await parts.notices.made("msn_1", TG, notice("a long draft"));
    expect(await parts.notices.changed("msn_1", TG, notice("whole"), line("the line"))).toBe("said");
    expect(parts.asked.some((one) => one.startsWith("rewrite"))).toBe(false);
    // The line is the newest of its messages now, and one that can be rewritten.
    expect(await parts.notices.changed("msn_1", TG, notice("whole again"), line("another line"))).toBe("rewritten");
    // Over, its buttons go: those of a notice in parts are under the last of them.
    await parts.notices.over("msn_1", over("▶ Started by Sam"));
    expect(parts.asked.slice(2)).toEqual(["rewrite 8142 m3: whole again\nOr tap a button below. [Start it, Drop it]", "rewrite 8142 m2: ▶ Started by Sam []", "rewrite 8142 m3: ▶ Started by Sam []"]);

    const moved = chat();
    await moved.notices.made("msn_1", TG, notice("a draft"));
    expect(await moved.notices.changed("msn_1", { ...TG, chatId: "999" }, notice("whole"), line("the line"))).toBe("said");
    expect(moved.asked.at(-1)).toBe("ask 999: the line [Start it, Drop it]");

    // A draft older than what keeps its messages. The line is what is rewritten from then on.
    const after = chat();
    expect(await after.notices.changed("msn_1", TG, notice("whole"), line("the line"))).toBe("said");
    expect(await after.notices.changed("msn_1", TG, notice("whole again"), line("another line"))).toBe("rewritten");
    expect(after.asked).toEqual(["ask 8142: the line [Start it, Drop it]", "rewrite 8142 m1: whole again\nOr tap a button below. [Start it, Drop it]"]);
  });

  test("a restart in between changes nothing: a change is rewritten where it stands, and one that is over loses its buttons", async () => {
    const { cards, notices } = chat();
    await notices.made("msn_1", TG, notice("a draft"));
    const changed = chat({ cards });
    expect(await changed.notices.changed("msn_1", TG, notice("whole"), line("the line"))).toBe("rewritten");
    expect(changed.asked).toEqual(["rewrite 8142 m1: whole\nOr tap a button below. [Start it, Drop it]"]);
    const ended = chat({ cards });
    expect(await ended.notices.over("msn_1", over("▶ Started by Sam"))).toBe(true);
    expect(ended.asked).toEqual(["rewrite 8142 m1: ▶ Started by Sam []"]);
  });
});

describe("a draft that is over", () => {
  test("says so on every message of its own, their buttons gone, and is let go", async () => {
    const { asked, cards, notices } = chat();
    await notices.made("msn_1", TG, notice("a draft"));
    // Said in another chat since: the first message still has its buttons.
    await notices.changed("msn_1", { ...TG, chatId: "999" }, notice("whole"), line("the line"));
    await notices.made("msn_2", TG, notice("another draft"));
    expect(await notices.over("msn_1", over("▶ Started by Sam"))).toBe(true);
    expect(asked.slice(-2).sort()).toEqual(["rewrite 8142 m1: ▶ Started by Sam []", "rewrite 999 m2: ▶ Started by Sam []"]);
    // The other draft's notice is still its own.
    expect(cards.of("msn_1")).toEqual([]);
    expect(cards.of("msn_2")).toEqual([{ ...TG, messageId: "m3", buttons: true, whole: true }]);
    expect(await notices.over("msn_1", over("again"))).toBe(false);
  });

  test("the message a button was pressed on is left to the answer to the press; a press is said, wherever it was", async () => {
    const { asked, notices } = chat();
    await notices.made("msn_1", TG, notice("a draft"));
    await notices.changed("msn_1", { ...TG, chatId: "999" }, notice("whole"), line("the line"));
    expect(await notices.over("msn_1", over("✗ Dropped by Sam"), "m1")).toBe(true);
    expect(asked.filter((one) => one.startsWith("rewrite"))).toEqual(["rewrite 999 m2: ✗ Dropped by Sam []"]);
    // Pressed on a message nothing was kept of.
    expect(await chat().notices.over("msn_1", over("✗ Dropped by Sam"), "m9")).toBe(true);
  });

  test("where the chat rewrites nothing, it is not said there yet", async () => {
    const { cards, notices } = chat({ rewrites: false, buttons: false });
    await notices.made("msn_1", TG, notice("a draft"));
    expect(await notices.over("msn_1", over("✗ Dropped by Sam"))).toBe(false);
    expect(cards.of("msn_1")).toEqual([]);
  });

  test("over while its notice is on its way: that notice says so once it is there", async () => {
    let there = () => {};
    const { asked, notices } = chat({ sending: () => new Promise((resolve) => (there = resolve)) });
    const made = notices.made("msn_1", TG, notice("a draft"));
    const done = notices.over("msn_1", over("▶ Started by Sam"));
    await Promise.resolve();
    there();
    await made;
    expect(await done).toBe(true);
    expect(asked).toEqual(["ask 8142: a draft\nOr tap a button below. [Start it, Drop it]", "rewrite 8142 m1: ▶ Started by Sam []"]);
  });

  test("a notice that could not be sent holds nothing up", async () => {
    let fails = true;
    const { asked, notices } = chat({ sending: async () => { if (fails) { fails = false; throw new Error("the chat is gone"); } } });
    const made = notices.made("msn_1", TG, notice("a draft"));
    const changed = notices.changed("msn_1", TG, notice("whole"), line("the line"));
    await expect(made).rejects.toThrow("the chat is gone");
    expect(await changed).toBe("said");
    expect(asked).toEqual(["ask 8142: the line [Start it, Drop it]"]);
  });
});

describe("a draft, made and changed by its agent", () => {
  const person = () => ({ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", senderId: "8142" }) as ToolContext;

  test("is told as its one notice: whole when it is made, and at a change whole with the one line beside it, for the chat to choose by", async () => {
    const told: { whole: string; line: string | null; buttons: string[] }[] = [];
    const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, tellDraft: async (_mission, whole, changed) => void told.push({ whole: whole.text, line: changed?.text ?? null, buttons: (whole.buttons ?? []).map((one) => one.label) }) });
    const tools = createMissionTools(h.missions, { audit: { record: () => {} } });
    await tools.chat.execute({ action: "start", title: "A test mission", goal: "Revise the RFC to the owner's answers", checks: ["test -s RFC.md"] }, person());
    await h.settle();
    const draft = h.store.open()[0]!;
    const id = draft.id.slice(0, 10);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ line: null, buttons: ["Start it", "Drop it"] });
    expect(told[0]!.whole).toStartWith(`📝 Draft ${id}`);

    const answer = await tools.chat.execute({ action: "edit", id: draft.id, checks: ["test -s RFC.md", "bun run check-paths"] }, person());
    expect(answer.content).toBe(`Draft ${id} changed: checks (2). Its notice in this chat says so now: it was rewritten where it stands, or one line was added under it.`);
    expect(told).toHaveLength(2);
    expect(told[1]!.whole).toStartWith(`✎ Draft ${id} changed: checks (2).\n\n📝 Draft ${id}`);
    expect(told[1]!.line).toBe(`✎ Draft ${id} changed: checks (2). Start it: /mission accept ${id} · drop it: /mission stop ${id}`);
    expect(told[1]!.buttons).toEqual(["Start it", "Drop it"]);
    // Not said a second way as well: the draft's notice is the one thing its chat is told.
    expect(h.told.filter((one) => one.text.includes("Draft"))).toEqual([]);
  });

  test("is reminded of by nothing, however long it waits; a result waiting for its accept still is, once", async () => {
    const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
    const draft = await h.start("an idea", { startedBy: "nouride:system", byAgent: "nova", proposed: true });
    const before = h.told.length;
    for (const wait of [FOLLOW_UP_MS + 60_000, 3 * FOLLOW_UP_MS, 30 * 24 * 3_600_000]) {
      h.tick(wait);
      h.missions.tick();
    }
    expect(h.told.slice(before).filter((one) => one.mission === draft.id)).toEqual([]);
    expect(h.store.get(draft.id)).toMatchObject({ status: "waiting", waitKind: "accept", followedUpAt: null });

    // One that ran and waits for its person's accept is theirs to answer: named again once, as before.
    h.reviewerDown();
    const ran = await h.start("a report", { agentId: "nox" });
    h.turn(ran, { worked: 1 }, () => h.missions.claim(ran.id, { kind: "done", summary: "Done.", report: "Done.", files: [] }));
    await h.settle();
    expect(h.store.get(ran.id)).toMatchObject({ status: "waiting", waitKind: "accept" });
    const told = h.told.length;
    h.tick(FOLLOW_UP_MS + 60_000);
    h.missions.tick();
    expect(h.told.slice(told).filter((one) => one.mission === ran.id && one.text.includes("still waiting for you"))).toHaveLength(1);
  });
});
