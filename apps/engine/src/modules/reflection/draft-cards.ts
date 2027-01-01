/**
 * A skill's draft answered with a press: Approve, Deny and Show under the notice of a draft, under `/drafts` and under
 * a draft shown. Each was a command typed with the skill's name, three of them at the end of every notice, and on a
 * phone the name was typed wrong or the notice was left unanswered.
 *
 * A press answers for whoever the typed command answers for, and for nobody else: anybody in a room can press a button
 * under a bot's message, a person this daemon never let in too, so a press is asked what a message is asked at the
 * door (`DraftCardsDeps.mayAnswer`).
 *
 * A message that carries a draft's buttons is rewritten once the draft is decided, wherever that was: a press here,
 * the command, the dashboard, the CLI. Buttons left under a decided draft are pressed by the next person to read it.
 * Which messages those are is kept in memory: after a restart a press still answers and rewrites the message pressed,
 * and the draft's other messages keep their buttons, each saying "already decided" to a press.
 */

import { beingDecided, type DiscardOutcome } from "./decisions.ts";
import { approvedSentence, createLogger, type ButtonPress, type MessageButton, type PressAnswer } from "@nouride/shared";
import type { ChatTarget, Notifier } from "@/commons/notify.ts";
import type { SkillDraft } from "./types.ts";

const log = createLogger("reflection.cards");

/** What a press carries: `draft:yes:<id>`, `draft:no:<id>`, `draft:show:<id>`, well under Telegram's 64 bytes. */
const PRESS = /^draft:(yes|no|show):(dft_[A-Za-z0-9]+)$/;
/** What a press is told where the skill was written and the agents could not be loaded again: short, as a press's answer is. */
const NOT_LOADED_PRESSED = "Approved, but the agents could not be loaded again: none has it until Nouride is restarted.";

/**
 * How many of a list's drafts get a number to press. Discord draws twenty-five buttons under a message at most, five
 * rows of five, and refuses the whole message for one more; the drafts past it are reached by name.
 */
const LIST_BUTTONS = 25;

/** Show: the draft in full, under the message pressed. `label` where a list numbers its drafts. */
export function shownButton(draft: Pick<SkillDraft, "id">, label = "Show"): MessageButton {
  return { label, data: `draft:show:${draft.id}` };
}

/** Approve and Deny, and Show where the message is not the draft itself. */
export function draftButtons(draft: Pick<SkillDraft, "id">, show = true): MessageButton[] {
  return [
    { label: "Approve", data: `draft:yes:${draft.id}`, style: "positive" },
    { label: "Deny", data: `draft:no:${draft.id}`, style: "negative" },
    ...(show ? [shownButton(draft)] : []),
  ];
}

/**
 * The buttons under `/drafts`. One draft waiting: its own three. Several: a number for each, in the list's order,
 * that shows that draft with Approve and Deny under it. A row of names would not fit a phone, and a row of three
 * buttons a draft would be as long as the list.
 */
export function listButtons(pending: readonly Pick<SkillDraft, "id">[]): MessageButton[] {
  if (pending.length === 1) return draftButtons(pending[0]!);
  return pending.slice(0, LIST_BUTTONS).map((draft, index) => shownButton(draft, String(index + 1)));
}

/** One draft in full, as `/drafts show` and a press on Show say it: what it is, who drafted it and why, then its text. */
export function draftInFull(draft: Pick<SkillDraft, "name" | "description" | "requires" | "body" | "agentId" | "triggerReason">, nameOf: (agentId: string) => string): string {
  return [
    `**${draft.name}**`,
    draft.description,
    ...(draft.requires ? [`Needs: ${draft.requires}`] : []),
    `Drafted by ${nameOf(draft.agentId)}: ${draft.triggerReason}`,
    "",
    "---",
    "",
    draft.body,
  ].join("\n");
}

/** What a draft's message is rewritten to once it is decided: the skill, what became of it, and who said so when known. */
function decidedLine(draft: SkillDraft, how: "approved" | "denied", by?: string): string {
  if (how === "denied") return `🗑️ **${draft.name}**: discarded${by ? ` by ${by}` : ""}. The draft and its transcript are gone.`;
  return `✅ **${draft.name}** ${approvedSentence(draft)}.${by ? ` Approved by ${by}.` : ""}`;
}

export interface DraftCardsDeps {
  notifier: Pick<Notifier, "ask" | "settle">;
  /** The drafts as a person decides them: read when a press comes, since the engine is built with these cards. */
  drafts: () => {
    get(id: string): SkillDraft | null;
    approve(id: string, by: string): Promise<{ ok: true; path: string; notLoaded?: string } | { ok: false; error: string }>;
    deny(id: string, by: string): DiscardOutcome;
  };
  /** Whether this person's typed `/drafts` would be taken: an admin, or somebody the door lets in to type commands. */
  mayAnswer: (press: Pick<ButtonPress, "gatewayId" | "chatId" | "senderId" | "senderAlso">) => boolean;
  /** An agent's name, for the draft shown whole. */
  nameOf: (agentId: string) => string;
}

interface Posted {
  gatewayId: string;
  chatId: string;
  messageId: string;
}

export class DraftCards {
  /** Each waiting draft's messages that carry its buttons, by the draft's id. */
  private readonly posted = new Map<string, Posted[]>();

  constructor(private readonly deps: DraftCardsDeps) {}

  /** A press is this one's when its data is a draft's (`draft:yes:…`, `draft:no:…`, `draft:show:…`). */
  owns(data: string): boolean {
    return data.startsWith("draft:");
  }

  /**
   * Say something of a draft in a chat, with its buttons where the connection carries them: `text` is told whether
   * they go, so it names the commands where they do not. False when it could not be said there.
   */
  async post(target: ChatTarget, draft: SkillDraft, text: (buttons: boolean) => string, buttons: MessageButton[]): Promise<boolean> {
    const sent = await this.deps.notifier.ask(target, text, buttons);
    if (!sent) return false;
    const messageId = sent.buttons ? sent.ids.at(-1) : undefined;
    if (messageId) this.remember(draft.id, { gatewayId: target.gatewayId, chatId: target.chatId, messageId });
    return true;
  }

  /** A message somebody else sent with this draft's buttons, a command's reply: rewritten with the rest once decided. */
  remember(id: string, where: Posted): void {
    this.posted.set(id, [...(this.posted.get(id) ?? []), where]);
  }

  /** Decided: every message that still carries the draft's buttons says so, and its buttons go. */
  decided(draft: SkillDraft, how: "approved" | "denied", by?: string): void {
    const cards = this.posted.get(draft.id);
    if (!cards) return;
    this.posted.delete(draft.id);
    const line = decidedLine(draft, how, by);
    for (const card of cards) void this.deps.notifier.settle(card, card.messageId, line);
  }

  /** A press on a draft's button, `Gateway.onPress`. */
  async press(press: ButtonPress): Promise<PressAnswer> {
    const match = PRESS.exec(press.data);
    if (!match) return { notice: "That button is not one I know any more." };
    const verb = match[1] as "yes" | "no" | "show";
    const drafts = this.deps.drafts();
    const draft = drafts.get(match[2]!);
    if (!draft) {
      // Discarded, or replaced by a newer draft of the same work: the row is deleted, and nothing is left to name it by.
      return verb === "show" ? { notice: "That draft is no longer kept." } : { notice: "That draft is no longer waiting.", settled: "⌛ No longer waiting." };
    }
    if (!this.deps.mayAnswer(press)) return { notice: "Only a person this Nouride has let in can answer this one." };
    const who = press.senderName || press.senderId;
    if (verb === "show") return await this.show(press, draft);
    if (draft.status !== "pending") {
      return { notice: `${draft.name} was already ${draft.status}.`, settled: `⌛ **${draft.name}**: already ${draft.status}.` };
    }
    // Asked before the cards are taken: the decision under way rewrites them, and finds them where they were.
    if (beingDecided(draft.id)) return { notice: `${draft.name} is being decided right now.` };
    // The message pressed is rewritten by the answer to the press, and the draft's others by `decided` below, with the
    // name of who pressed: taken out first, so the decision's own call (`decisions.ts`) does not rewrite them nameless.
    const cards = this.posted.get(draft.id) ?? [];
    this.posted.delete(draft.id);
    const others = cards.filter((card) => !(card.messageId === press.messageId && card.chatId === press.chatId));
    if (verb === "no") {
      if (!drafts.deny(draft.id, press.senderId).ok) {
        return { notice: `${draft.name} was already decided.`, settled: `⌛ **${draft.name}**: already decided.` };
      }
      log.info("a draft discarded from a button", { draft: draft.id, by: press.senderId });
      this.settle(draft, others, "denied", who);
      return { notice: "Discarded.", settled: decidedLine(draft, "denied", who) };
    }
    // The sender's id, as the command records: the audit answers "who said yes" by something that names a person.
    const outcome = await drafts.approve(draft.id, press.senderId);
    if (!outcome.ok) {
      // Not approved: every message keeps its buttons, for when what stood in the way is put right.
      if (cards.length > 0) this.posted.set(draft.id, cards);
      return { notice: `Could not approve it: ${outcome.error}` };
    }
    log.info("a draft approved from a button", { draft: draft.id, by: press.senderId });
    this.settle(draft, others, "approved", who);
    // A press's answer is a line: the whole of it is in the log, and in what the dashboard and the command say.
    return { notice: outcome.notLoaded ? NOT_LOADED_PRESSED : "Approved.", settled: decidedLine(draft, "approved", who) };
  }

  private settle(draft: SkillDraft, cards: readonly Posted[], how: "approved" | "denied", by: string): void {
    const line = decidedLine(draft, how, by);
    for (const card of cards) void this.deps.notifier.settle(card, card.messageId, line);
  }

  /** Show: the draft in full under the message pressed, with Approve and Deny while it still waits. */
  private async show(press: ButtonPress, draft: SkillDraft): Promise<PressAnswer> {
    const waits = draft.status === "pending";
    const target = { gatewayId: press.gatewayId, chatId: press.chatId, replyTo: press.messageId };
    const whole = draftInFull(draft, this.deps.nameOf);
    const said = await this.post(target, draft, () => (waits ? whole : `${whole}\n\n---\n\nAlready ${draft.status}.`), waits ? draftButtons(draft, false) : []);
    return { notice: said ? "Shown below." : "Could not show it here." };
  }
}
