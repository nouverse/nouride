/**
 * What one call of the nightly pass reads of a conversation, and how many calls a long one takes.
 *
 * A conversation is kept whole (`cut.ts`): a pasted log of 200 KB is in the archive as it was sent. A model call is
 * not: what it reads is bounded, and here is where the bounds are, and only here. A message is read by its head and
 * tail (`MESSAGE_READ_CHARS`): the middle of a long log is not what anyone remembers, and what is kept still has it. A
 * conversation longer than one call reads (`CALL_READ_CHARS`) is read in parts, split between messages, one call each;
 * their answers are put together as the conversation's (`mergeAnswers`).
 */

import { keepEnds } from "@nouride/shared";
import type { PassAnswer } from "./pass-prompt.ts";
import type { ReadMessage } from "./reading.ts";

/** Characters of one message a call reads: its head and tail. */
const MESSAGE_READ_CHARS = 6_000;
/** Characters of transcript one call reads, at most. */
const CALL_READ_CHARS = 24_000;

/** A conversation as the calls that read it: each a transcript of whole messages, each message by its ends. */
export function passParts(messages: readonly ReadMessage[]): string[] {
  const parts: string[] = [];
  let current: string[] = [];
  let size = 0;
  for (const message of messages) {
    const block = `${message.time} · ${message.name}\n${keepEnds(message.text, MESSAGE_READ_CHARS)}`;
    if (current.length && size + block.length + 2 > CALL_READ_CHARS) {
      parts.push(`${current.join("\n\n")}\n`);
      current = [];
      size = 0;
    }
    current.push(block);
    size += block.length + 2;
  }
  if (current.length) parts.push(`${current.join("\n\n")}\n`);
  return parts;
}

/**
 * The answers to each part of one conversation, as one answer: the summaries in order, every tag, fact and mention
 * once, and the importance of the part that mattered most. One part's answer is itself.
 */
export function mergeAnswers(answers: readonly PassAnswer[]): PassAnswer {
  if (answers.length === 1) return answers[0]!;
  const once = <T>(values: readonly T[]) => [...new Set(values)];
  const newTag = answers.find((answer) => answer.newTag)?.newTag;
  return {
    summary: answers.map((answer) => answer.summary.trim()).join(" "),
    tags: once(answers.flatMap((answer) => answer.tags)),
    ...(newTag ? { newTag } : {}),
    importance: Math.max(...answers.map((answer) => answer.importance)),
    mentions: once(answers.flatMap((answer) => answer.mentions)),
    facts: answers.flatMap((answer) => answer.facts),
    shared: answers.flatMap((answer) => answer.shared),
    still: answers.flatMap((answer) => answer.still),
    dropped: answers.flatMap((answer) => answer.dropped),
  };
}
