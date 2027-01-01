/**
 * What a message answers: the message it replies to, and where several were folded into one (`mergeEnvelopes`), what
 * each of them replied to. It is kept apart from the words (`MessageEnvelope.quotedText`): a quote in them would be read
 * as the person's own by the command parser, the router and the model.
 */

import type { FoldedReply, MessageEnvelope } from "@nouride/shared";
import type { QuotedMessage } from "@nouride/wire";
import { keptQuotes, quoteBlock } from "@/commons/quoted-messages.ts";
import { messageAttachmentRefs } from "@/modules/attachments/chat-attachments.store.ts";

/** What one message replied to. */
export type Replied = Omit<FoldedReply, "words">;

/** The platform's word that the message answered is this bot's own is enough by itself: with neither its id nor its words, whom the reply is for is known. */
const isReply = (one: Replied): boolean => Boolean(one.replyTo || one.repliesToSelf || one.quotedText?.trim());

/** Everything `envelope` replies to, in the order it was said. Empty for a message that replies to nothing. */
export function repliesIn(envelope: MessageEnvelope): Replied[] {
  return [envelope, ...(envelope.alsoReplied ?? [])].filter(isReply);
}

/** What it replies to, as it is kept beside its words: with the message in a room, and with the turn that answers it. */
export function quotedOf(envelope: MessageEnvelope): QuotedMessage[] {
  return keptQuotes(
    repliesIn(envelope).map(({ replyTo, quotedSender, quotedAgent, quotedText }) => ({
      ...(replyTo ? { id: replyTo } : {}),
      ...(quotedSender ? { name: quotedSender } : {}),
      ...(quotedAgent ? { agentId: quotedAgent } : {}),
      text: quotedText ?? "",
    })),
  );
}

/** The files on every message `envelope` replies to, by ref: the first `each` of each. */
export function quotedRefs(envelope: MessageEnvelope, each: number): string[] {
  return repliesIn(envelope).flatMap((reply) => (reply.replyTo ? messageAttachmentRefs(envelope, reply.replyTo, each) : []));
}

/**
 * What `next`, folded into `base`, answers beside what `base` does. Left out where it answers the very message the one
 * before it does: the quote stands over both already.
 */
export function foldReplies(base: MessageEnvelope, next: MessageEnvelope): FoldedReply[] {
  const { replyTo, quotedText, quotedSender, quotedAgent, repliesToSelf, text } = next;
  // Folded itself, its own words are those before the first reply it took in.
  const taken = next.alsoReplied?.[0];
  const own: FoldedReply = { replyTo, quotedText, quotedSender, quotedAgent, repliesToSelf, words: taken ? text.slice(0, wordsAt(text, taken.words)) : text };
  const folded = [...(base.alsoReplied ?? [])];
  for (const reply of [own, ...(next.alsoReplied ?? [])].filter(isReply)) {
    const before = folded.at(-1) ?? base;
    if (reply.replyTo !== before.replyTo || reply.quotedText !== before.quotedText || Boolean(reply.repliesToSelf) !== Boolean(before.repliesToSelf)) folded.push(reply);
  }
  return folded;
}

/**
 * What the model sees: the quoted message, then what the person actually wrote.
 *
 * Quoted lines are marked with `> ` so the two cannot be confused — "what about this?" and the message it points at are
 * different claims, and a model that merges them answers the wrong one. Of several messages folded into one, each quote
 * stands over the words that answered it: over all of them, "yes, go ahead" is read as said of a message it never was.
 */
export function withQuotedContext(envelope: MessageEnvelope, text: string): string {
  let before = text;
  const after: string[] = [];
  // The last first: each one's words are looked for in what was said up to there.
  for (const reply of [...(envelope.alsoReplied ?? [])].reverse()) {
    const block = quoteBlock(reply.quotedText, reply.quotedSender);
    if (!block) continue;
    const at = wordsAt(before, reply.words);
    after.unshift(block, before.slice(at));
    before = before.slice(0, at).trimEnd();
  }
  return [quoteBlock(envelope.quotedText, envelope.quotedSender), before, ...after].filter((part) => part.trim()).join("\n\n");
}

/**
 * Where a folded message's words begin in the one text: its last paragraphs that say just that. A message with no words,
 * a picture sent as a reply, goes at the end, over the note of its file. Words that are not there any more, as where a
 * command left the agent others, have their quote in front.
 */
function wordsAt(text: string, words: string): number {
  const said = words.trim();
  if (!said) return text.length;
  let at = text.lastIndexOf(said);
  while (at > 0 && !(paragraphEnds(text, at, -1) && paragraphEnds(text, at + said.length, 1))) at = text.lastIndexOf(said, at - 1);
  return Math.max(at, 0);
}

/**
 * Whether a paragraph ends at `at`, looking one way from there: an empty line comes before any word does, and at the end of
 * the text there is nothing left to come. Read sign by sign and no further than that, since a short word may stand in a
 * long text thousands of times.
 */
function paragraphEnds(text: string, at: number, way: 1 | -1): boolean {
  let breaks = 0;
  for (let i = way === 1 ? at : at - 1; i >= 0 && i < text.length; i += way) {
    const sign = text[i]!;
    if (sign === "\n" && (breaks += 1) === 2) return true;
    if (sign !== "\n") breaks = 0;
    if (/\S/.test(sign)) return false;
  }
  return way === 1;
}
