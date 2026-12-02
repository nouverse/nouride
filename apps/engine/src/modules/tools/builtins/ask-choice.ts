/**
 * `ask_choice`: a question for the person in this chat, with the choices to pick from. A button each where the chat
 * draws buttons, a numbered list where it does not (`pipeline/choices.ts`). An agent that had to ask "which of these?"
 * wrote the list in its reply and waited for a typed number.
 *
 * It sends the question and ends. The pick comes back as the person's next message, a turn of its own: a person may
 * take an hour, and a coding CLI gives a lent tool a minute. So the turn ends with the call (`ToolControl` "end", no
 * words): asked to say something after it, a model said a second thing under the question. A coding CLI decides its own
 * turn's end, so it is told to end it; and a turn whose answer was the question is sent nothing more (`pipeline/turn.ts`).
 *
 * Asked of nobody: it speaks in the chat the turn is in, as the turn's answer does.
 */

import type { Tool, ToolContext, ToolResult } from "@nouride/shared";

/** At most five: one button to a row, and Discord takes five rows under a message. */
export const CHOICES_MAX = 5;
/** A choice is a button's words: what a full-width button on a phone shows whole. */
export const CHOICE_CHARS = 40;
const QUESTION_CHARS = 1_000;

export interface AskChoiceOptions {
  ask: (ctx: ToolContext, question: string, choices: readonly string[]) => Promise<{ buttons: boolean } | { refused: string }>;
}

/** The choices as given, or why they cannot be. */
function choicesOf(raw: unknown): string[] | string {
  if (!Array.isArray(raw) || !raw.every((choice) => typeof choice === "string")) return "`choices` is a list of the answers to pick from, each a few words";
  const choices = raw.map((choice) => choice.replace(/\s+/g, " ").trim());
  if (choices.length < 2 || choices.length > CHOICES_MAX) return `\`choices\` holds two to ${CHOICES_MAX} answers. For a question with no fixed answers, ask it in your reply`;
  const long = choices.find((choice) => choice.length > CHOICE_CHARS);
  if (long !== undefined) return `"${long}" is longer than a button holds (${CHOICE_CHARS} characters): a few words each, and the detail in the question`;
  if (choices.some((choice) => choice === "")) return "a choice cannot be empty";
  if (new Set(choices.map((choice) => choice.toLowerCase())).size < choices.length) return "two choices say the same";
  return choices;
}

export function createAskChoiceTool(options: AskChoiceOptions): Tool {
  return {
    definition: {
      name: "ask_choice",
      description:
        "Ask the person here a question with two to five answers to pick: buttons where the chat has them, else a " +
        "numbered list. Their pick comes as their next message: end your turn after asking, without repeating the " +
        "question. A question with open answers goes in your reply.",
      parameters: {
        type: "object",
        properties: {
          question: { type: "string" },
          choices: { type: "array", items: { type: "string" }, description: `Each a few words, at most ${CHOICE_CHARS} characters.` },
        },
        required: ["question", "choices"],
      },
    },
    requiresApproval: false,
    async execute(args, ctx): Promise<ToolResult> {
      const question = typeof args.question === "string" ? args.question.trim() : "";
      if (!question) return { content: "`question` is what you ask.", isError: true };
      if (question.length > QUESTION_CHARS) return { content: `\`question\` is at most ${QUESTION_CHARS} characters: a question, not a report.`, isError: true };
      const choices = choicesOf(args.choices);
      if (typeof choices === "string") return { content: `${choices}.`, isError: true };
      const outcome = await options.ask(ctx, question, choices);
      if ("refused" in outcome) return { content: `Not asked: ${outcome.refused}.`, isError: true };
      return {
        content: outcome.buttons
          ? "Asked, with a button for each answer. Their pick comes as their next message: end your turn now, and do not repeat the question."
          : "Asked, with the answers numbered: this chat has no buttons. Their answer, a number or words, comes as their next message: end your turn now, and do not repeat the question.",
        isError: false,
        metadata: { control: { finishTurn: "end", note: "asked_choice", reply: "" } },
      };
    },
  };
}
