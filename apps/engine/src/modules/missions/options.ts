/**
 * The answers a mission's question offers to pick from, a button each (0.8.7): the person taps one rather than typing
 * `/mission answer msn_… B`, and a free answer still works the way it always did.
 *
 * The agent names them, as the `mission` tool's `options`; nothing reads them out of the question's words (0.8.22).
 * Read from its lines since 0.8.7, numbered ones too since 0.8.12, the four steps Nix numbered for the owner to follow
 * went out as four buttons above the question it actually asked ("on the charger or not?"), where a tap would have
 * answered it with a step (live, 2026-11-07). A numbered list is as often what to do as what to choose, and no rule
 * over the words tells them apart.
 */

import { type ButtonPress, clip, type MessageButton, type PressAnswer } from "@nouride/shared";
import { pressRefusal } from "./actions.ts";
import { openQuestion } from "./asking.ts";
import { pressedCard } from "./cards.ts";
import { AGREE, withoutChange } from "./check-change.ts";
import type { MissionsDeps } from "./deps.ts";
import type { Missions } from "./missions.ts";
import { called } from "./notices.ts";
import { settledIn } from "./telling.ts";
import { inChat, questionId, type Answered, type Mission } from "./types.ts";

export interface AnswerOption {
  key: string;
  text: string;
}

/** At most this many: a row of buttons past it is a menu nobody reads on a phone. */
export const MAX_OPTIONS = 6;
const LABEL_CHARS = 40;

function letter(index: number): string {
  return String.fromCharCode(65 + index);
}

/**
 * The question as the person reads it: its options listed under it, lettered as their buttons are. Where a chat has no
 * buttons the list is how they are seen, a typed "B" names one, and the agent reads its own question back with them.
 */
export function withOptions(question: string, options: readonly string[]): string {
  return options.length === 0 ? question : `${question.trim()}${listed(options)}`;
}

function listed(options: readonly string[]): string {
  return `\n\n${options.map((text, index) => `${letter(index)}) ${text}`).join("\n")}`;
}

/** The question alone, without that list: for a page, which draws the options as buttons of its own beside it. */
export function questionAlone(asked: Pick<Answered, "question" | "options" | "check">): string {
  if (asked.check) return withoutChange(asked.question, asked.check);
  const list = asked.options?.length ? listed(asked.options) : "";
  return list && asked.question.endsWith(list) ? asked.question.slice(0, -list.length) : asked.question;
}

/** A question's options, lettered from A: none for a free answer, or one asked before the agent named them. */
export function optionsOf(asked: Pick<Answered, "options">): AnswerOption[] {
  return (asked.options ?? []).map((text, index) => ({ key: letter(index), text }));
}

/**
 * Mission, question (when it was asked, base 36), letter. A number is a button drawn before 0.8.22 from a numbered
 * line: pressed now, it finds no option on its question and its buttons go, rather than reading as a mission no longer
 * there.
 */
const DATA = /^mission:answer:(msn_[A-Za-z0-9]+):([0-9a-z]+):([A-F1-6])$/;

/**
 * A button per option, naming the question it answers by when it was asked: named by the letter alone, a button left
 * under an earlier question answered the one asked after it with that one's option of the same letter.
 */
export function optionButtons(missionId: string, options: readonly AnswerOption[], asked: Pick<Answered, "at" | "check">): MessageButton[] {
  return options.map((option) => {
    // Agree and Refuse say what they do, and no list above letters them.
    const label = asked.check ? option.text : `${option.key}: ${option.text}`;
    return { label: clip(label, LABEL_CHARS), data: `mission:answer:${missionId}:${questionId(asked)}:${option.key}` };
  });
}

/** The buttons under a question's notice: one per option it names, none for a free answer. */
export function buttonsOf(missionId: string, asked: Pick<Answered, "options" | "at" | "check">): MessageButton[] | undefined {
  const options = optionsOf(asked);
  return options.length > 0 ? optionButtons(missionId, options, asked) : undefined;
}

export interface OptionPressDeps {
  missions: Pick<Missions, "get" | "answer">;
  /** An admin by People: in a room, who besides the person who started it may answer. */
  isAdmin: (who: { gatewayId: string; senderId: string }) => boolean;
  /** Whether the mission's page opens from its chat: the answered question goes on opening it (`MissionsDeps.pageOf`). */
  pageOf?: MissionsDeps["pageOf"];
}

/** How much of an answered question stays above its answer in the chat: enough to know which it was. */
const ASKED_CHARS = 300;

/** What stands in a question's place: a line, or the card it was, with what was asked and what came of it. */
export function questionOver(page: { link?: string } | null, mission: Mission, state: string, line: string, asked?: Pick<Answered, "question"> & Partial<Answered>): Pick<PressAnswer, "settled" | "links"> {
  const words = asked ? clip(questionAlone({ question: asked.question, ...(asked.options ? { options: asked.options } : {}) }).trim(), ASKED_CHARS) : "";
  return settledIn(page, line, pressedCard(mission, "❓", state, words));
}

/** A press on an option's button — `gateways/presses.ts` routes `mission:answer:…` here. */
export class OptionPresses {
  constructor(private readonly deps: OptionPressDeps) {}

  owns(data: string): boolean {
    return data.startsWith("mission:answer:");
  }

  async press(press: ButtonPress): Promise<PressAnswer> {
    const match = DATA.exec(press.data);
    const mission = match ? this.deps.missions.get(match[1]!) : null;
    if (!match || !mission) return { notice: "That mission is no longer on record." };
    // Where it was asked, by whom it may be answered: the one rule every mission button keeps (`actions.ts`).
    const refusal = pressRefusal(mission, press, this.deps.isAdmin);
    if (refusal) return { notice: refusal };
    // By its title, as its notices name it: this line takes the place of the question, which named it.
    const name = called(mission);
    const asked = mission.answers.at(-1);
    // Its own question, not one asked after it.
    if (!asked || questionId(asked) !== match[2]) return { notice: "It has asked another question since: answer that one.", ...this.settled(mission, "Asked something else since", `❓ ${name}: asked something else since.`) };
    if (asked.answer !== undefined) return { notice: "That question is already answered.", ...this.settled(mission, "Already answered", `❓ ${name}: already answered.`, asked) };
    // Closed or stopped since it asked (accepted from the chat, say): the buttons go, as an action button's do
    // (`actions.ts`), rather than staying under a question nobody can answer any more. A mission at work with its
    // question open is answered like one that waits.
    if (openQuestion(mission) !== asked) {
      const now = mission.status === "waiting" ? `waiting for ${mission.waitKind}` : mission.status;
      return { notice: `${name} has moved on (${now}), so this question no longer waits.`, ...this.settled(mission, `Moved on before this was answered (${now})`, `❓ ${name}: moved on before this was answered (${now}).`, asked) };
    }
    const option = optionsOf(asked).find((one) => one.key === match[3]);
    if (!option) return { notice: "That option is not on its question: answer it in your own words.", ...this.settled(mission, "Asks you", `❓ ${name}: that option is not on its question. Answer it in your own words.`, asked) };
    const acted = this.deps.missions.answer(mission.id, `${option.key}) ${option.text}`, inChat(press.senderName || press.senderId, press), { question: asked.at });
    if ("refused" in acted) return { notice: acted.refused };
    const who = press.senderName || press.senderId;
    // The line takes the place of the notice that named both checks, so it names the one that holds now.
    if (asked.check) {
      const agreed = option.text === AGREE;
      const holds = agreed ? asked.check.new : asked.check.old;
      const settled = this.settled(mission, `${who} ${agreed ? "agreed" : "refused"} to replace a check`, `❓ ${name}: ${who} ${agreed ? "agreed to replace a check, which is now" : "refused to replace a check, which stays"} \`${holds}\`.`, { question: `The check it is judged by: \`${holds}\`` });
      return { notice: acted.said ?? (agreed ? "Agreed." : "Refused."), ...settled };
    }
    // One that was not waiting for it says where the answer went, as a `tell` does.
    return { notice: acted.said ?? `Answered ${option.key}.`, ...this.settled(mission, `Answered by ${who}: ${option.text}`, `❓ ${name}, answered by ${who}: ${option.key}) ${option.text}`, asked) };
  }

  private settled(mission: Mission, state: string, line: string, asked?: Pick<Answered, "question"> & Partial<Answered>): Pick<PressAnswer, "settled" | "links"> {
    return questionOver(this.deps.pageOf?.(mission) ?? null, mission, state, line, asked);
  }
}
