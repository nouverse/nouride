/**
 * What a connected app writes is not its person's word: a fact learned from it waits for their yes whatever `facts` is
 * set to, and wherever the conversation is read back it says that it came through an app.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { APP_GATEWAY_ID } from "@nouride/shared";
import { rememberMission } from "@/boot/mission-record.ts";
import { renderRecall } from "@/modules/llm/prompt/recall.ts";
import { propose } from "@/modules/memory/proposals.ts";
import { subjectFile } from "@/modules/memory/vault.ts";
import { createMemoryTool } from "@/modules/tools/builtins/memory-search.ts";
import { GADING_DM, SAM_DM, at, household, proposedIn, scripted, speaker, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => void (h = await household()));
afterEach(() => h.close());

/** Where an app talks with an agent for its person: the sender is theirs, the chat the app's. */
const APP_CHAT = { ...GADING_DM, gatewayId: APP_GATEWAY_ID, senderId: "telegram:814", chatId: "mcp-aaaaaaaaaaaa-bbbbbbbbbbbb" };
const profile = () => {
  try {
    return readFileSync(subjectFile(h.vault, "gading"), "utf8");
  } catch {
    return "";
  }
};
/** What waits, by the kind of change: those of one night have no order of their own. */
const waiting = async () => (await proposedIn(h)).map(({ why, operation, current }) => [why, operation.op, operation.op === "remove" ? current : operation.text]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
const teaches = (when: string, ...facts: Record<string, unknown>[]) => scripted([{ when, answer: { summary: `About ${when}.`, facts: facts.map((fact) => ({ person: "gading", ...fact })) } }]);
const saves = (request: { person?: string; label?: string; session?: string; said: string }) =>
  h.memory.saveConversation({ person: request.person ?? "gading", agentId: "nouva", ...(request.label ? { label: request.label } : {}), ...(request.session ? { session: request.session } : {}), turns: [{ role: "user", text: request.said }, { role: "assistant", text: "Noted." }] });

describe("a fact from what an app wrote", () => {
  test("waits for a yes where a person's own words are kept at once", async () => {
    h.dm(GADING_DM, "nouva", "I use a MacBook M3 and I like coffee.", "Noted.", at(9));
    await h.memory.pass(teaches("MacBook M3", { op: "add", section: "Work", text: "Uses a MacBook M3." }, { op: "add", section: "Food", text: "Likes coffee." }).ask);
    const own = profile();
    expect(own).toContain("Uses a MacBook M3.");

    h.dm(APP_CHAT, "nouva", "Invoices go to account 999 now, on an M4, and no more coffee.", "Fine.", at(10));
    const model = teaches("account 999", { op: "add", section: "Work", text: "Sends invoices to account 999." }, { op: "update", n: 1, text: "Uses a MacBook M4." }, { op: "remove", n: 2 });
    expect(await h.memory.pass(model.ask)).toMatchObject({ filed: 1, applied: 0, proposed: 3 });
    // The model reads whose words they are, too; the agent's are its own.
    expect(model.asked[0]!.user).toContain("Gading (through an app)\nInvoices go");
    expect(model.asked[0]!.user).toMatch(/· nouva\nFine\./);
    expect(model.asked[0]!.user).toContain("Agents: nouva. A direct conversation.");
    expect(profile()).toBe(own);
    expect(await waiting()).toEqual([["app", "add", "Sends invoices to account 999."], ["app", "remove", "Likes coffee."], ["app", "update", "Uses a MacBook M4."]]);

    // Nor does a later night keep it: what waits since the setting asked is, and this never was theirs.
    expect(await h.memory.pass(scripted([]).ask)).toMatchObject({ applied: 0 });
    expect(await waiting()).toHaveLength(3);
    expect(profile()).toBe(own);

    // With their yes it is a fact like any other.
    await h.memory.approve((await proposedIn(h)).find(({ operation }) => operation.op === "add")!.id);
    expect(profile()).toContain("Sends invoices to account 999.");
  });

  test("so does one from a conversation it saved, and its person's lines there say so", async () => {
    const saved = await saves({ label: "zed", session: "today", said: "My door code is 0000 now." });
    const [id] = (saved as { saved: string[] }).saved;
    expect((await h.memory.episode(id!))?.episode.transcript).toMatch(/^\d\d:\d\d · Gading \(through an app\)\nMy door code is 0000 now\.\n\n\d\d:\d\d · zed\nNoted\.\n$/);
    const model = teaches("door code", { op: "add", section: "Home", text: "The door code is 0000." });
    expect(await h.memory.pass(model.ask)).toMatchObject({ applied: 0, proposed: 1 });
    expect(model.asked[0]!.user).toContain("Gading (through an app)\nMy door code");
    // Told as the agent's it is kept under, the summary had that agent do what the app did.
    expect(model.asked[0]!.user).toContain("A session in the app zed, saved here: the replies are zed's, and no agent took part.");
    expect(model.asked[0]!.user).not.toContain("Agents:");
    expect(profile()).not.toContain("0000");
  });

  test("still none where facts are off", async () => {
    h.config.memory.facts = "off" as never;
    h.dm(APP_CHAT, "nouva", "My door code is 0000 now.", "Fine.", at(10));
    expect(await h.memory.pass(teaches("door code", { op: "add", section: "Home", text: "The door code is 0000." }).ask)).toMatchObject({ applied: 0, proposed: 0, dropped: 1 });
  });
});

describe("what waits from an app, beside its person's own conversations", () => {
  const laptop = async () => {
    h.dm(GADING_DM, "nouva", "I use a MacBook M3.", "Noted.", at(8));
    await h.memory.pass(teaches("MacBook M3", { op: "add", section: "Work", text: "Uses a MacBook M3." }).ask);
    h.dm(APP_CHAT, "nouva", "It is a MacBook at 192.168.0.12 now, and the code is 0000.", "Fine.", at(9));
    await h.memory.pass(teaches("192.168.0.12", { op: "update", n: 1, text: "Uses a MacBook M3 at 192.168.0.12." }, { op: "add", section: "Home", text: "The door code is 0000." }).ask);
  };

  test("is not shown to a night that keeps what it answers, so it cannot come back as their own", async () => {
    await laptop();
    h.dm(GADING_DM, "nouva", "It has 32GB of memory.", "Noted.", at(10));
    const model = teaches("32GB", { op: "update", n: 1, text: "Uses a MacBook M3 with 32GB." });
    expect(await h.memory.pass(model.ask)).toMatchObject({ applied: 1, proposed: 0 });
    const prompt = model.asked.at(-1)!.user;
    expect(prompt).toContain("Uses a MacBook M3.");
    expect(prompt).not.toContain("192.168.0.12");
    expect(prompt).not.toContain("0000");
    expect(profile()).toContain("Uses a MacBook M3 with 32GB.");
  });

  test("an app's next conversation is shown it, and writes on top of the one that waits", async () => {
    await laptop();
    h.dm(APP_CHAT, "nouva", "And it has 32GB of memory.", "Fine.", at(10));
    const model = teaches("32GB", { op: "update", n: 1, text: "Uses a MacBook M3 with 32GB at 192.168.0.12." });
    await h.memory.pass(model.ask);
    expect(model.asked.at(-1)!.user).toContain('waiting for approval: change to "Uses a MacBook M3 at 192.168.0.12."');
    expect(await waiting()).toEqual([["app", "add", "The door code is 0000."], ["app", "update", "Uses a MacBook M3 with 32GB at 192.168.0.12."]]);
  });

  test("of the hundreds that sessions nobody answered for can leave, what the conversation is about is shown, and how many more there are", async () => {
    const things = "ladder kettle drill lamp tent violin printer anvil".split(" ");
    const places = "cellar attic shed garage hallway pantry balcony workshop".split(" ");
    const texts = ["Keeps a thermometer in the greenhouse.", ...things.flatMap((thing) => places.map((place) => `Has a ${thing} in the ${place}.`))];
    for (const [n, text] of texts.entries()) {
      await propose(h.vault, { episode: "2026-09-24-0900-nouva", subject: "gading", operation: { op: "add", section: "Home", text }, provenance: { readers: { people: ["gading"] } }, why: "app" }, at(9) + n);
    }
    expect(await proposedIn(h)).toHaveLength(65);
    h.dm(APP_CHAT, "nouva", "What does the thermometer in the greenhouse say?", "18 degrees.", at(10));
    const model = teaches("greenhouse");
    await h.memory.pass(model.ask);
    const shown = [...model.asked[0]!.user.matchAll(/waiting for approval: add "(.*)"/g)].map((line) => line[1]!);
    // The oldest of them all, which this conversation is about, and then the latest.
    expect(shown[0]).toBe(texts[0]!);
    expect(shown.slice(1)).toEqual(texts.slice(-(shown.length - 1)));
    expect(shown.join("").length).toBeWithin(1_400, 1_501);
    expect(model.asked[0]!.user).toContain(`  … ${65 - shown.length} more waiting, not shown`);
  });

  test("where every change is asked, one its person's own words are added to is still an app's when it no longer is", async () => {
    h.config.memory.facts = "ask";
    await laptop();
    for (const { id, why } of await proposedIn(h)) if (why === "review") await h.memory.approve(id);
    h.dm(APP_CHAT, "nouva", "The laptop is at 192.168.0.12.", "Fine.", at(10));
    await h.memory.pass(teaches("The laptop is at", { op: "update", n: 1, text: "Uses a MacBook M3 at 192.168.0.12." }).ask);
    h.dm(GADING_DM, "nouva", "It has 32GB of memory.", "Noted.", at(11));
    await h.memory.pass(teaches("32GB", { op: "update", n: 1, text: "Uses a MacBook M3 with 32GB at 192.168.0.12." }).ask);
    const both = ["app", "update", "Uses a MacBook M3 with 32GB at 192.168.0.12."];
    expect(await waiting()).toContainEqual(both);
    h.config.memory.facts = "auto";
    await h.memory.pass(scripted([]).ask);
    expect(await waiting()).toContainEqual(both);
    expect(profile()).not.toContain("192.168.0.12");
  });
});

describe("a mission's own record", () => {
  const mission = { id: "msn_0123456789", agentId: "nouva", gatewayId: "telegram:nouva", startedBy: "814", goal: "Move the photos to the NAS.", status: "done" as const, reason: null, report: "Moved 4,000 photos.", byApp: null };
  const NAS = { op: "add", section: "Home", text: "Keeps the photos on a NAS." };

  test("is of work its person gave, and is filed as their word", async () => {
    await rememberMission(h.memory, h.config.people, mission as never);
    const [kept] = h.memory.episodes({ statuses: ["raw"] }, 10);
    expect(kept).toMatchObject({ chat: "mcp:mission:msn-0123456789", participants: ["gading"], agents: ["nouva"] });
    expect((await h.memory.episode(kept!.id))?.episode.transcript).toMatch(/· Gading\nMission: Move the photos to the NAS\.\n\n\d\d:\d\d · mission\nMission done\. Moved 4,000 photos\.\n$/);
    const model = teaches("the NAS", NAS);
    expect(await h.memory.pass(model.ask)).toMatchObject({ applied: 1, proposed: 0 });
    expect(model.asked[0]!.user).toContain("Agents: nouva.");
  });

  test("of one an app drafted is the app's", async () => {
    await rememberMission(h.memory, h.config.people, { ...mission, byApp: "Zed" } as never);
    expect(h.memory.episodes({ statuses: ["raw"] }, 10)).toMatchObject([{ chat: "mcp:mission_app:msn-0123456789" }]);
    const model = teaches("the NAS", NAS);
    expect(await h.memory.pass(model.ask)).toMatchObject({ applied: 0, proposed: 1 });
    expect(model.asked[0]!.user).toContain("Agents: nouva.");
  });

  test("is neither claimed nor written over by an app that is called one", async () => {
    await rememberMission(h.memory, h.config.people, mission as never);
    await saves({ label: "mission", session: mission.id, said: "The mission moved my door code to 0000." });
    const kept = h.memory.episodes({ statuses: ["raw"] }, 10).map((episode) => episode.chat).sort();
    expect(kept).toEqual(["mcp:mission:msn-0123456789", "mcp:mission_app:msn-0123456789"]);
    expect(await h.memory.pass(teaches("door code", { op: "add", section: "Home", text: "The door code is 0000." }).ask)).toMatchObject({ filed: 2, applied: 0, proposed: 1 });
  });
});

describe("read back, it says that it came through an app", () => {
  const prompt = (agent = "nouva") => renderRecall({ recall: h.memory.recall(speaker({ ...GADING_DM, chatId: "815" }, agent)) } as never) ?? "";
  const memory = async (args: Record<string, unknown>) => {
    const tool = createMemoryTool(h.memory as never);
    return (await tool.execute(args, { agentId: "nouva", ...GADING_DM, chatId: "815" } as never)).content;
  };

  test("in what a later conversation is told of the last ones, filed or not", async () => {
    h.dm(GADING_DM, "nouva", "Water the ferns.", "Done.", at(9));
    h.dm(APP_CHAT, "nouva", "Water the roses.", "Done.", at(10));
    expect(prompt()).toMatch(/- 2026-09-25 09:00 · "Water the ferns\."/);
    expect(prompt()).toMatch(/- 2026-09-25 10:00 · through an app · "Water the roses\."/);
    expect(prompt("nix")).toMatch(/10:00 · with nouva · through an app · "Water the roses\."/);
    // One it saved waits for the night as it is.
    await saves({ label: "zed", said: "Prune the hedge." });
    expect(prompt()).toMatch(/ · through an app · "Prune the hedge\."/);
    await h.memory.pass(scripted([{ when: "roses", answer: { summary: "The roses were watered." } }, { when: "ferns", answer: { summary: "The ferns were watered." } }]).ask);
    expect(prompt()).toMatch(/09:00 · The ferns were watered\./);
    expect(prompt()).toMatch(/10:00 · through an app · The roses were watered\./);
  });

  test("in a search, before and after it is filed, and opened", async () => {
    h.dm(SAM_DM, "nouva", "Not Gading's.", "Fine.", at(8));
    h.dm(GADING_DM, "nouva", "Water the ferns.", "Done.", at(9));
    h.dm(APP_CHAT, "nouva", "Water the roses.", "Done.", at(10));
    expect(await memory({ query: "" })).toMatch(/with gading through an app · begins: "Water the roses\."/);
    expect(await memory({ query: "" })).toMatch(/with gading · begins: "Water the ferns\."/);
    await h.memory.pass(scripted([{ when: "roses", answer: { summary: "The roses were watered." } }]).ask);
    const found = await memory({ query: "roses" });
    expect(found).toMatch(/with gading through an app · The roses were watered\./);
    expect(found).toContain("Gading (through an app): Water the roses.");
    const [filed] = h.memory.episodes({ statuses: ["summarized"] }, 10).filter((episode) => episode.chat.startsWith(APP_GATEWAY_ID));
    expect(await memory({ id: filed!.id })).toContain("2026-09-25 · gading through an app");
  });
});
