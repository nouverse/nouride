/**
 * A skill's draft answered with a press (`modules/reflection/draft-cards.ts`): Approve, Deny and Show under the notice
 * of a draft, under `/drafts` and under a draft shown, in place of three commands typed with the skill's name.
 *
 * Each case is a way the buttons must behave where the commands already did, or must not behave at all: answering for
 * somebody the daemon never let in, deciding twice, leaving buttons under a draft already decided elsewhere, naming a
 * command where a button stands, or carrying a button where the connection has none.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NOT_LOADED_AFTER_APPROVAL, type ButtonPress } from "@nouride/shared";
import { Notifier } from "@/commons/notify.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import { draftHooks } from "@/modules/hooks/builtins/drafts.ts";
import type { HookContext } from "@/modules/hooks/types.ts";
import { DraftCards, listButtons } from "@/modules/reflection/draft-cards.ts";
import type { SkillDraft } from "@/modules/reflection/types.ts";
import { eventually, FakeGateway } from "../helpers.ts";
import { createAnswer, learning, recovered, removeTempDirs, SKILL_ANSWER, type HarnessOptions } from "./harness.ts";

afterEach(removeTempDirs);

/** The chat the harness's turns happen in, and so where a draft's notice goes. */
const CHAT = "123";
const ANN = { senderId: "100", senderName: "Ann" };

/** A second skill's answers, so a second look is a second draft and not the first one rewritten. */
const CERTS_TRIAGE = JSON.stringify({ decision: "create", name: "rotate-the-certs", description: "Use when the certificate is about to expire.", closest: "none", why_not_update: "n/a", why: "a fix that worked" });
const CERTS = JSON.stringify({ name: "rotate-the-certs", description: "Use when the certificate is about to expire.", requires: "", body: "## Procedure\n1. renew it" });

/** Learning over a chat whose connection carries buttons (or not), with the cards wired as boot wires them. */
function bench(options: HarnessOptions & { buttons?: boolean; known?: (press: Pick<ButtonPress, "senderId">) => boolean } = {}) {
  const gateway = new FakeGateway("telegram:nouva");
  gateway.buttons = options.buttons ?? true;
  const notifier = new Notifier({ gateways: new Map([[gateway.id, gateway]]) });
  const cards: DraftCards = new DraftCards({ notifier, drafts: () => h.engine, mayAnswer: (press) => (options.known ?? (() => true))(press), nameOf: (id) => (id === "nouva" ? "Nouva" : id) });
  const h = learning({ ...options, notifier, cards });
  routePresses([gateway], [cards]);
  const press = (messageId: string, verb: "yes" | "no" | "show", draft: Pick<SkillDraft, "id">, who = ANN) =>
    gateway.press({ chatId: CHAT, chatType: "dm", messageId, data: `draft:${verb}:${draft.id}`, ...who });
  return { ...h, gateway, cards, press };
}

/** A kind of work seen a second time, which is when its skill is written: the first sighting is only held. */
async function seenTwice(b: ReturnType<typeof bench>, session: string, userText?: string) {
  await b.engine.observe(recovered(`${session}-before`, userText));
  await b.engine.observe(recovered(session, userText));
}

/** One draft raised and told to its chat: the draft, and the id of the message that told of it. */
async function drafted(b: ReturnType<typeof bench>, session = "s1") {
  await seenTwice(b, session);
  const draft = b.engine.pending()[0]!;
  return { draft, notice: `${b.gateway.id}#${b.gateway.sent.length}` };
}

const labels = (message: { buttons?: { label: string }[] } | undefined) => (message?.buttons ?? []).map((button) => button.label);

describe("the notice of a draft", () => {
  test("carries Approve, Deny and Show, and names no command", async () => {
    const b = bench();
    const { draft } = await drafted(b);
    const said = b.gateway.sent.at(-1)!;
    expect(said.chatId).toBe(CHAT);
    expect(said.buttons).toEqual([
      { label: "Approve", data: `draft:yes:${draft.id}`, style: "positive" },
      { label: "Deny", data: `draft:no:${draft.id}`, style: "negative" },
      { label: "Show", data: `draft:show:${draft.id}` },
    ]);
    expect(said.text).toContain("drafted a new skill, **restart-stuck-ingress**");
    expect(said.text).not.toContain("/drafts");
    // What a press carries fits what Telegram takes.
    for (const button of said.buttons!) expect(new TextEncoder().encode(button.data).length).toBeLessThanOrEqual(64);
  });

  test("names the three commands, and carries no button, where the connection has none", async () => {
    const b = bench({ buttons: false });
    await drafted(b);
    const said = b.gateway.sent.at(-1)!;
    expect(said.buttons).toBeUndefined();
    expect(said.text).toContain("`/drafts approve restart-stuck-ingress`   ·   `/drafts deny restart-stuck-ingress`   ·   `/drafts show restart-stuck-ingress`");
  });

  test("of a skill kept without asking carries Show alone, and Show finds the draft though it waits no more", async () => {
    const b = bench({ mode: "auto" });
    await seenTwice(b, "s1");
    expect(b.engine.pending()).toHaveLength(0);
    const said = b.gateway.sent.at(-1)!;
    expect(said.text).toContain("kept it as a skill: **restart-stuck-ingress**");
    expect(said.text).toContain("`nouride skills off restart-stuck-ingress <agent>` takes it back out");
    expect(said.text).not.toContain("/drafts show");
    expect(labels(said)).toEqual(["Show"]);

    const kept = b.drafts.recent()[0]!;
    const answer = await b.press(`${b.gateway.id}#1`, "show", kept);
    expect(answer).toEqual({ notice: "Shown below." });
    const shown = b.gateway.sent.at(-1)!;
    expect(shown.text).toContain("## Procedure");
    expect(shown.text).toEndWith("Already approved.");
    expect(shown.buttons).toBeUndefined();
    // Told, not asked: the notice keeps its one button.
    expect(labels(b.gateway.sent[0])).toEqual(["Show"]);
  });

  test("of a skill kept without asking names `/drafts show` where no button goes", async () => {
    const b = bench({ mode: "auto", buttons: false });
    await seenTwice(b, "s1");
    expect(b.gateway.sent.at(-1)!.text).toContain("`/drafts show restart-stuck-ingress`   ·   `nouride skills off restart-stuck-ingress <agent>` takes it back out");
  });
});

describe("a press", () => {
  test("on Approve writes the skill, records who said yes by their id, and rewrites the notice with their name", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    const answer = await b.press(notice, "yes", draft);

    expect(answer.notice).toBe("Approved.");
    expect(answer.settled).toBe("✅ **restart-stuck-ingress** is in the pool, on for nouva from the next message (`nouride skills on restart-stuck-ingress <agent>` gives it to another). Approved by Ann.");
    expect(b.engine.pending()).toHaveLength(0);
    expect(existsSync(join(b.agentsDir, "skills", "restart-stuck-ingress", "SKILL.md"))).toBe(true);
    expect(b.audited.at(-1)).toMatchObject({ action: "skill_draft_approved", actor: "100" });
    // Rewritten once, by the answer to the press, and its buttons gone.
    expect(b.gateway.settled).toEqual([{ messageId: notice, text: answer.settled! }]);
    expect(b.gateway.sent.at(-1)!.buttons).toBeUndefined();
  });

  test("on Deny discards the draft and says who did", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    const answer = await b.press(notice, "no", draft);

    expect(answer).toEqual({ notice: "Discarded.", settled: "🗑️ **restart-stuck-ingress**: discarded by Ann. The draft and its transcript are gone." });
    expect(b.engine.get(draft.id)).toBeNull();
    expect(existsSync(join(b.agentsDir, "skills", "restart-stuck-ingress"))).toBe(false);
    expect(b.audited.at(-1)).toMatchObject({ action: "skill_draft_denied", actor: "100" });
    expect(b.gateway.settled).toEqual([{ messageId: notice, text: answer.settled! }]);
  });

  test("by somebody the daemon never let in decides nothing, shows nothing, and leaves the buttons for who may", async () => {
    const b = bench({ known: (press) => press.senderId === ANN.senderId });
    const { draft, notice } = await drafted(b);
    const stranger = { senderId: "666", senderName: "Somebody" };
    for (const verb of ["yes", "no", "show"] as const) {
      expect(await b.press(notice, verb, draft, stranger)).toEqual({ notice: "Only a person this Nouride has let in can answer this one." });
    }
    expect(b.engine.pending()).toHaveLength(1);
    expect(b.gateway.sent).toHaveLength(1);
    expect(b.gateway.settled).toEqual([]);
    expect(labels(b.gateway.sent[0])).toEqual(["Approve", "Deny", "Show"]);
    // And the person who may still can.
    expect((await b.press(notice, "yes", draft)).notice).toBe("Approved.");
  });

  test("after the draft was approved says so, takes the buttons away, and approves nothing twice", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    await b.press(notice, "yes", draft);
    const written = b.audited.length;

    for (const verb of ["yes", "no"] as const) {
      expect(await b.press(notice, verb, draft)).toEqual({ notice: "restart-stuck-ingress was already approved.", settled: "⌛ **restart-stuck-ingress**: already approved." });
    }
    expect(b.audited).toHaveLength(written);
    expect(existsSync(join(b.agentsDir, "skills", "restart-stuck-ingress", "SKILL.md"))).toBe(true);
  });

  test("after the draft was discarded says it waits no more", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    await b.press(notice, "no", draft);
    expect(await b.press(notice, "yes", draft)).toEqual({ notice: "That draft is no longer waiting.", settled: "⌛ No longer waiting." });
    expect(await b.press(notice, "show", draft)).toEqual({ notice: "That draft is no longer kept." });
    expect(existsSync(join(b.agentsDir, "skills", "restart-stuck-ingress"))).toBe(false);
  });

  test("on Approve that cannot be carried out says why and keeps every button", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    // A skill of that name written by somebody while the draft waited: the draft's own is refused, and nothing is written.
    const taken = join(b.agentsDir, "skills", draft.name);
    mkdirSync(taken, { recursive: true });
    writeFileSync(join(taken, "SKILL.md"), `---\nname: ${draft.name}\ndescription: A person's own.\n---\n\n## Procedure\n1. theirs\n`);
    const answer = await b.press(notice, "yes", draft);

    expect(answer.notice).toStartWith("Could not approve it: ");
    expect(answer.notice).toContain(draft.name);
    expect(answer.settled).toBeUndefined();
    expect(b.gateway.settled).toEqual([]);
    expect(labels(b.gateway.sent[0])).toEqual(["Approve", "Deny", "Show"]);
    expect(b.engine.pending()).toHaveLength(1);
    // Decided elsewhere after that: the notice, kept through the failed press, is still rewritten.
    expect(b.engine.deny(draft.id, "cli")).toEqual({ ok: true });
    await eventually(() => b.gateway.settled.length === 1);
    expect(b.gateway.settled[0]!.messageId).toBe(notice);
  });

  /** The agents' folder unreadable after the skill is written: the one way a reload throws. Its reason names a folder. */
  const cannotLoad = { reloadAll: async () => { throw new Error("EACCES: permission denied, scandir '/srv/nouride/.nouride/agents'"); } };

  test("on Approve whose skill is written while the agents cannot be loaded again: the draft is decided, the press is told, a second press too", async () => {
    const b = bench(cannotLoad);
    const { draft, notice } = await drafted(b);
    const answer = await b.press(notice, "yes", draft);

    expect(answer.notice).toBe("Approved, but the agents could not be loaded again: none has it until Nouride is restarted.");
    // A press's answer is a line: the reason, with the folder it names, is the log's.
    expect(answer.notice).not.toContain("/srv/");
    expect(answer.settled).toStartWith("✅ **restart-stuck-ingress**");
    expect(b.engine.pending()).toEqual([]);
    expect(existsSync(join(b.agentsDir, "skills", "restart-stuck-ingress", "SKILL.md"))).toBe(true);
    // It waited beside its own skill before, and this press was refused for the skill being there.
    expect(await b.press(notice, "yes", draft)).toEqual({ notice: "restart-stuck-ingress was already approved.", settled: "⌛ **restart-stuck-ingress**: already approved." });
  });

  test("approved from anywhere while the agents cannot be loaded again, the outcome is a yes that says why they were not", async () => {
    const b = bench(cannotLoad);
    const { draft, notice } = await drafted(b);
    const outcome = await b.engine.approve(draft.id, "cli");

    expect(outcome).toMatchObject({ ok: true, notLoaded: "Error: EACCES: permission denied, scandir '/srv/nouride/.nouride/agents'" });
    expect(b.engine.pending()).toEqual([]);
    // Written down as approved, with why nobody has it yet: what somebody reads to put it right.
    expect(b.audited.at(-1)).toMatchObject({ action: "skill_draft_approved", actor: "cli", details: { agents_not_loaded: "Error: EACCES: permission denied, scandir '/srv/nouride/.nouride/agents'" } });
    // Its notice loses its buttons as any decided draft's does.
    await eventually(() => b.gateway.settled.length === 1);
    expect(b.gateway.settled[0]!.messageId).toBe(notice);
    expect(await b.engine.approve(draft.id, "cli")).toEqual({ ok: false, error: 'draft "restart-stuck-ingress" was already approved' });
  });

  test("that carries no draft's data is answered as a button not known", async () => {
    const b = bench();
    const { notice } = await drafted(b);
    expect(await b.gateway.press({ chatId: CHAT, chatType: "dm", messageId: notice, data: "draft:yes:not-an-id", ...ANN })).toEqual({ notice: "That button is not one I know any more." });
  });
});

describe("Show", () => {
  test("puts the draft in full under the message pressed, with Approve and Deny, and leaves the notice as it was", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    const answer = await b.press(notice, "show", draft);

    expect(answer).toEqual({ notice: "Shown below." });
    const shown = b.gateway.sent.at(-1)!;
    expect(shown.replyTo).toBe(notice);
    expect(shown.text).toStartWith("**restart-stuck-ingress**\nUse when the ingress answers 502 after a node reboot.\nNeeds: kubectl\nDrafted by Nouva: ");
    expect(shown.text).toContain("## Procedure");
    expect(shown.text).not.toContain("/drafts");
    expect(labels(shown)).toEqual(["Approve", "Deny"]);
    expect(labels(b.gateway.sent[0])).toEqual(["Approve", "Deny", "Show"]);
    expect(b.gateway.settled).toEqual([]);
  });

  test("then Approve under the shown draft rewrites it and the notice alike, each once", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    await b.press(notice, "show", draft);
    const shown = `${b.gateway.id}#2`;
    const answer = await b.press(shown, "yes", draft);

    await eventually(() => b.gateway.settled.length === 2);
    expect(b.gateway.settled.map((one) => one.messageId).sort()).toEqual([notice, shown]);
    for (const one of b.gateway.settled) expect(one.text).toBe(answer.settled!);
    expect(answer.settled).toEndWith("Approved by Ann.");
    for (const message of b.gateway.sent) expect(message.buttons).toBeUndefined();
  });

  test("then Deny under the shown draft rewrites the notice too", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    await b.press(notice, "show", draft);
    const answer = await b.press(`${b.gateway.id}#2`, "no", draft);

    await eventually(() => b.gateway.settled.length === 2);
    expect(b.gateway.settled.map((one) => one.messageId).sort()).toEqual([notice, `${b.gateway.id}#2`]);
    for (const one of b.gateway.settled) expect(one.text).toBe(answer.settled!);
    expect(answer.settled).toContain("discarded by Ann");
  });
});

describe("where the connection has no buttons", () => {
  test("a decision rewrites nothing: the notice carried none, and its words stay as they were said", async () => {
    const b = bench({ buttons: false });
    const { draft } = await drafted(b);
    const said = b.gateway.sent[0]!.text;
    expect((await b.engine.approve(draft.id, "dashboard")).ok).toBe(true);
    b.hours(1);
    await b.engine.observe(recovered("later", "something else entirely"));
    expect(b.gateway.settled).toEqual([]);
    expect(b.gateway.sent[0]!.text).toBe(said);
  });
});

describe("a draft decided somewhere else", () => {
  test("approved on the dashboard: every message with its buttons says so, with no account's name in the chat", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    await b.press(notice, "show", draft);

    expect((await b.engine.approve(draft.id, "account@example.com")).ok).toBe(true);
    await eventually(() => b.gateway.settled.length === 2);
    for (const one of b.gateway.settled) {
      expect(one.text).toBe("✅ **restart-stuck-ingress** is in the pool, on for nouva from the next message (`nouride skills on restart-stuck-ingress <agent>` gives it to another).");
    }
    for (const message of b.gateway.sent) expect(message.buttons).toBeUndefined();
  });

  test("denied from a terminal: the notice says it was discarded", async () => {
    const b = bench();
    const { draft, notice } = await drafted(b);
    expect(b.engine.deny(draft.id, "cli")).toEqual({ ok: true });
    await eventually(() => b.gateway.settled.length === 1);
    expect(b.gateway.settled[0]).toEqual({ messageId: notice, text: "🗑️ **restart-stuck-ingress**: discarded. The draft and its transcript are gone." });
  });
});

describe("/drafts", () => {
  const hook = draftHooks[0]!;
  const ctx = (b: ReturnType<typeof bench>, args: string[], buttons: boolean): HookContext => ({ senderId: "100", args, buttons, deps: { drafts: b.engine, registry: { get: () => ({ config: { displayName: "Nouva" } }) } } }) as unknown as HookContext;

  /** Two drafts waiting, of two skills. */
  async function two(b: ReturnType<typeof bench>) {
    await seenTwice(b, "s1");
    b.hours(1);
    await seenTwice(b, "s2", "the certificate is about to expire");
    expect(b.engine.pending().map((draft) => draft.name)).toEqual(["rotate-the-certs", "restart-stuck-ingress"]);
  }
  // Each skill's work is looked at twice before it is written: two triage answers a skill, one writing.
  const answers = { triage: [createAnswer(), createAnswer(), CERTS_TRIAGE], written: [SKILL_ANSWER, CERTS] };

  test("approve, with the agents not loaded again after it: the skill is kept and the reply says what to do, once, with no folder named", async () => {
    const stale = { reloadAll: async () => { throw new Error("EACCES: permission denied, scandir '/srv/nouride/.nouride/agents'"); } };
    const one = bench(stale);
    await seenTwice(one, "s1");
    const named = (await hook.handler(ctx(one, ["approve", "restart-stuck-ingress"], true))).reply ?? "";
    expect(named).toStartWith("✅ **restart-stuck-ingress**");
    expect(named).toEndWith(`⚠️ ${NOT_LOADED_AFTER_APPROVAL}`);
    expect(named).not.toContain("EACCES");
    expect(one.engine.pending()).toEqual([]);
    // Decided: a second command finds nothing waiting under the name, where it was refused before for the skill being there.
    expect((await hook.handler(ctx(one, ["approve", "restart-stuck-ingress"], true))).reply ?? "").not.toContain("✅");

    const both = bench({ ...stale, ...answers });
    await two(both);
    const all = (await hook.handler(ctx(both, ["approve"], true))).reply ?? "";
    expect(all).toStartWith("✅ Approved 2 drafts: ");
    expect(all.split(NOT_LOADED_AFTER_APPROVAL)).toHaveLength(2);
    expect(both.engine.pending()).toEqual([]);
  });

  test("with one draft waiting carries its three buttons, and no command to type", async () => {
    const b = bench();
    const { draft } = await drafted(b);
    const result = await hook.handler(ctx(b, [], true));
    expect(result.buttons).toEqual([
      { label: "Approve", data: `draft:yes:${draft.id}`, style: "positive" },
      { label: "Deny", data: `draft:no:${draft.id}`, style: "negative" },
      { label: "Show", data: `draft:show:${draft.id}` },
    ]);
    expect(result.reply).toContain("• **restart-stuck-ingress**");
    expect(result.reply).not.toContain("/drafts");
    expect(result.reply).toEndWith("Nothing expires. They wait until you decide.");
  });

  test("with several numbers them, a number to press for each in the list's order, and says the one thing no button does", async () => {
    const b = bench(answers);
    await two(b);
    const [newest, oldest] = b.engine.pending();
    const result = await hook.handler(ctx(b, [], true));

    expect(result.buttons).toEqual([
      { label: "1", data: `draft:show:${newest!.id}` },
      { label: "2", data: `draft:show:${oldest!.id}` },
    ]);
    expect(result.reply).toContain("1. **rotate-the-certs**");
    expect(result.reply).toContain("2. **restart-stuck-ingress**");
    expect(result.reply).toContain("Press a number to read that draft, with Approve and Deny under it.");
    expect(result.reply).toContain("`/drafts approve`: add all 2");
    expect(result.reply).not.toContain("/drafts show");
    expect(result.reply).not.toContain("/drafts deny");
    // A list's numbers decide nothing: there is nothing of it to rewrite when a draft is decided.
    expect(result.sent).toBeUndefined();
  });

  test("where no button goes says the commands, as it did, and carries none", async () => {
    const b = bench(answers);
    await two(b);
    const result = await hook.handler(ctx(b, [], false));
    expect(result.buttons).toBeUndefined();
    expect(result.reply).toContain("• **rotate-the-certs**");
    expect(result.reply).not.toContain("1. ");
    for (const use of ["`/drafts show <name>`: read one", "`/drafts approve <name>`: add it to the skills", "`/drafts deny <name>`: drop it", "`/drafts approve`: add all 2"]) expect(result.reply).toContain(use);
  });

  test("a number for each draft up to what a message carries, and the rest reached by name", () => {
    const many = Array.from({ length: 30 }, (_, index) => ({ id: `dft_${index}` }));
    const buttons = listButtons(many);
    expect(buttons).toHaveLength(25);
    expect(buttons.at(-1)).toEqual({ label: "25", data: "draft:show:dft_24" });
  });

  test("show: the draft with Approve and Deny under it, and the commands only where no button goes", async () => {
    const b = bench();
    const { draft } = await drafted(b);
    const withButtons = await hook.handler(ctx(b, ["show", "restart-stuck-ingress"], true));
    expect(labels(withButtons)).toEqual(["Approve", "Deny"]);
    expect(withButtons.buttons![0]!.data).toBe(`draft:yes:${draft.id}`);
    expect(withButtons.reply).toContain("## Procedure");
    expect(withButtons.reply).not.toContain("/drafts");

    const without = await hook.handler(ctx(b, ["show", "restart-stuck-ingress"], false));
    expect(without.buttons).toBeUndefined();
    expect(without.reply).toContain("`/drafts approve restart-stuck-ingress`: add it to the skills");
    expect(without.reply).toContain("`/drafts deny restart-stuck-ingress`: drop it");
  });

  test("a reply that left with a draft's buttons is rewritten when the draft is decided elsewhere", async () => {
    const b = bench();
    const { draft } = await drafted(b);
    const result = await hook.handler(ctx(b, ["show", draft.name], true));
    // As the pipeline does once the reply has left: where it went, and under which id.
    await b.gateway.send({ gatewayId: b.gateway.id, chatId: CHAT, text: result.reply!, buttons: result.buttons! });
    result.sent!(b.gateway.id, CHAT, [`${b.gateway.id}#2`]);

    b.engine.deny(draft.id, "cli");
    await eventually(() => b.gateway.settled.length === 2);
    expect(b.gateway.settled.map((one) => one.messageId).sort()).toEqual([`${b.gateway.id}#1`, `${b.gateway.id}#2`]);
  });

  test("show by name, of a skill decided more than once, reads the newest", async () => {
    const b = bench();
    const { draft } = await drafted(b);
    await b.engine.approve(draft.id, "dashboard");
    b.hours(2);
    const later = b.drafts.create({ agentId: "nouva", triggerKind: "user_request", triggerReason: "a step was missing", name: draft.name, description: draft.description, requires: "", body: "## Procedure\n1. the newer text", target: draft.name });
    b.drafts.markApproved(later.id, "dashboard", "");
    const result = await hook.handler(ctx(b, ["show", draft.name], false));
    expect(result.reply).toContain("1. the newer text");
    expect(result.reply).toEndWith("Already approved.");
  });

  test("show by name finds a skill kept without asking, which waits no more", async () => {
    // The notice of a kept skill names `/drafts show <name>`, and by name the command found pending drafts only.
    const b = bench({ mode: "auto", buttons: false });
    await seenTwice(b, "s1");
    const result = await hook.handler(ctx(b, ["show", "restart-stuck-ingress"], false));
    expect(result.reply).toContain("## Procedure");
    expect(result.reply).toEndWith("Already approved.");
    expect(result.reply).not.toContain("/drafts approve");
    expect(result.buttons).toBeUndefined();
    // Approve and deny by that name still find nothing waiting.
    expect((await hook.handler(ctx(b, ["approve", "restart-stuck-ingress"], false))).reply).toContain("No draft called `restart-stuck-ingress` is waiting");
  });
});
