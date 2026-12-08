/**
 * Whether an agent's prompt and tools leave its model's window any room for a conversation, and what is done where
 * they do not.
 *
 * The prompt and the tool schemas are sent whole with every request, and nothing a turn does makes them smaller. On
 * a model whose window they fill, an agent used to run all the same: every request overflowed what the window was
 * planned for, the history was cut to nothing, and the turn's tool output was cleared each round. It read as a model
 * that forgets what it just did. So a turn on a window known to be too small is refused before it starts, with the
 * numbers, and the same numbers are kept for the agent's page and `nouride doctor`.
 *
 * Only a window somebody stated: the pack, the gateway, or the table of known models. One nobody knows is budgeted at
 * a guess, and refusing an agent over a guess would stop one that answers today on a model larger than the guess.
 */

import { NourideError } from "@nouride/shared";

/** One agent's prompt against its model's window, in tokens: the window's are the provider's, the rest estimates. */
export interface WindowFit {
  model: string;
  /** The model's window, and whether somebody stated it (`contextWindowFor`): a guess is never refused over. */
  window: number;
  stated: boolean;
  /** What a request may use of it (`[llm.context] max_context_ratio`). */
  usable: number;
  /** The system prompt, with what rides at the end of every request. */
  prompt: number;
  /** The tool schemas as sent. */
  tools: number;
  /** The room planned for a reply. */
  reply: number;
  /** What is left for the conversation: negative where the prompt, the tools and a reply are already over. */
  room: number;
  /**
   * Whether these are the compact profile's numbers: the whole prompt left this window no room for a conversation, so
   * the turn is planned with the short harness and the core tools (`executor/profile.ts`).
   */
  compact: boolean;
  /**
   * Whether anything is left. Not a comfortable room: an agent with little of it answers short messages, and is
   * cramped rather than broken, so it is not stopped. One with none sends every request over what its window was
   * planned for.
   */
  fits: boolean;
}

export function windowFit(of: { model: string; window: number; stated: boolean; maxContextRatio: number; promptTokens: number; toolsTokens: number; replyTokens: number; compact?: boolean }): WindowFit {
  const usable = Math.floor(of.window * of.maxContextRatio);
  const room = usable - of.promptTokens - of.toolsTokens - of.replyTokens;
  return { model: of.model, window: of.window, stated: of.stated, usable, prompt: of.promptTokens, tools: of.toolsTokens, reply: of.replyTokens, room, compact: of.compact === true, fits: room >= 0 };
}

const count = (tokens: number): string => tokens.toLocaleString("en-US");

/** The numbers in one sentence, for whoever runs the daemon: the agent's page, `doctor`, the log. */
function windowFitWords(fit: WindowFit): string {
  return (
    `its instructions (about ${count(fit.prompt)} tokens) and tools (about ${count(fit.tools)}), with ${count(fit.reply)} kept for a reply, ` +
    `need ${count(fit.prompt + fit.tools + fit.reply)} of the ${count(fit.usable)} tokens a request may use on ${fit.model} (a window of ${count(fit.window)})${fit.compact ? ", on the compact profile" : ""}`
  );
}

/** The refusal of a turn on a window too small, said to the person with the numbers. */
export function windowTooSmall(agentId: string, fit: WindowFit): NourideError {
  return new NourideError(
    "window_too_small",
    `${agentId} refused on ${fit.model}: ${windowFitWords(fit)}`,
    `I cannot answer on ${fit.model}: its context window is ${count(fit.window)} tokens, and my instructions and tools alone${fit.compact ? ", at their shortest," : ""} take about ` +
      `${count(fit.prompt + fit.tools)} of the ${count(fit.usable)} I may use, before the ${count(fit.reply)} kept for a reply. ` +
      "That leaves no room for a conversation. An admin can give me a model with a larger window, or fewer tools.",
  );
}

/**
 * A turn's prompt held against its window as it is planned: the numbers kept for the agent's page, and the turn
 * refused where the window is stated and too small. Before anything is asked of a model.
 */
export function holdToWindow(fits: WindowFits | undefined, agentId: string, of: Parameters<typeof windowFit>[0]): void {
  const fit = windowFit(of);
  fits?.note(agentId, fit);
  if (fit.stated && !fit.fits) throw windowTooSmall(agentId, fit);
}

/**
 * What each agent's last turn measured, kept while the daemon runs: the agent's page and `doctor` say a refusal with
 * its numbers, where a line in the log would be read by nobody. An agent that has had no turn since the start has
 * nothing here: its prompt is measured when a turn is planned, by the same code that sends it.
 */
export class WindowFits {
  private readonly last = new Map<string, WindowFit>();

  note(agentId: string, fit: WindowFit): void {
    this.last.set(agentId, fit);
  }

  of(agentId: string): WindowFit | undefined {
    return this.last.get(agentId);
  }
}
