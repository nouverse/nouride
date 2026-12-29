/**
 * A mission's messages that ask its person something, once it is asked no more: answered on the dashboard or in words,
 * or over by itself. Each says what came of it in place of its question, and its buttons go. They stayed, and a person
 * who had answered on the page read the same question in their chat again; pressed, it did nothing.
 */

import { clip, type MessageButton } from "@nouride/shared";
import { openQuestion } from "./asking.ts";
import { pressedCard } from "./cards.ts";
import type { MissionsDeps, Said } from "./deps.ts";
import { called } from "./notices.ts";
import { optionsOf, questionOver } from "./options.ts";
import { settledIn } from "./telling.ts";
import { isFinal, questionId, type Mission } from "./types.ts";

/** An answer in the chat is known by its first words: the whole of it is on the mission's page. */
const ANSWER_CHARS = 300;

const ANSWERS = /^mission:answer:[^:]+:([0-9a-z]+):/;
const DOES = /^mission:do:[^:]+:[a-z]+:([a-z_]+)$/;

/** What a message asks, by what its buttons answer: a question, by its id, or a wait, by its kind. Null for one that asks nothing. */
export function asksOf(buttons: readonly MessageButton[] = []): string | null {
  const data = buttons[0]?.data ?? "";
  const question = ANSWERS.exec(data)?.[1];
  const wait = DOES.exec(data)?.[1];
  return question ? `question:${question}` : wait ? `wait:${wait}` : null;
}

/** What takes the place of a message that asked this, or null while the mission asks it still. */
export function noLongerAsked(deps: Pick<MissionsDeps, "pageOf">, mission: Mission, asks: string): Said | null {
  const page = deps.pageOf?.(mission) ?? null;
  const open = openQuestion(mission);
  const said = ({ settled }: { settled?: string }): Said => ({ text: settled ?? "", ...(page?.link ? { link: page.link } : {}) });
  if (asks === `wait:${mission.status === "waiting" ? mission.waitKind : ""}` || (open && asks === `question:${questionId(open)}`)) return null;
  const name = called(mission);
  const asked = mission.answers.find((one) => asks === `question:${questionId(one)}`);
  if (asked?.answer !== undefined) {
    const by = asked.by ?? "its person";
    // A press answers with its button's letter in front, which the list went with.
    const answer = optionsOf(asked).find(({ key, text }) => asked.answer === `${key}) ${text}`)?.text ?? clip(asked.answer.trim(), ANSWER_CHARS);
    return said(questionOver(page, mission, `Answered by ${by}: ${answer}`, `❓ ${name}, answered by ${by}: ${answer}`, asked));
  }
  const state = isFinal(mission.status) ? "Has ended" : mission.status === "waiting" ? "Waits for something else now" : "Goes on";
  return said(settledIn(page, `${name}: ${state[0]!.toLowerCase()}${state.slice(1)}.`, pressedCard(mission, "▶", state)));
}
