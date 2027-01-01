/**
 * Hold a burst of media from one sender for a moment, then push it as one message.
 *
 * A phone sending four photos sends four events milliseconds apart, and four turns is the wrong
 * answer to one act — the model answers the first picture before it has seen the rest. Text with no
 * attachment is never held: waiting on it would add latency to every ordinary message to fix a case
 * that only arises with media.
 *
 * What is said right after a picture is about it, and is folded in. An edit is not, nor is a command (`joins`): either is
 * a message of its own, and what the burst held goes before it.
 */

import { contained, createLogger, isAppChat, type MessageEnvelope } from "@nouride/shared";
import { commandAddressed, type HookRegistry } from "@/modules/hooks/registry.ts";
import { mayCommand } from "./command-in.ts";
import { BATCH_WINDOW_MS } from "./deps.ts";
import { isEdit } from "./edit-rules.ts";
import { mergeEnvelopes } from "./messages.ts";

const log = createLogger("pipeline.batcher");

const hasFiles = (envelope: MessageEnvelope): boolean => (envelope.attachments?.length ?? 0) > 0;

export class Batcher {
  private readonly buffers = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; envelope: MessageEnvelope }
  >();

  /** `push` is the queue's, handed in rather than held: a batcher that could reach the queue's other
   * methods could drain it. */
  constructor(
    private readonly push: (envelope: MessageEnvelope) => void,
    private readonly commands: Pick<HookRegistry, "has" | "readsFiles">,
  ) {}

  accept(envelope: MessageEnvelope): void {
    const batchKey = `${envelope.gatewayId}:${envelope.chatId}:${envelope.senderId}`;
    const held = this.buffers.get(batchKey)?.envelope;

    // An edit is never folded into a burst: it is about another message, and in a merge it would read as one more thing
    // said. What the burst held goes first, in the order it was sent.
    if (held && (isEdit(envelope) || !this.joins(held, envelope))) this.release(batchKey);

    const existing = this.buffers.get(batchKey);
    // An app hands a message over whole, its files with it: none of a burst is still on its way, and its next call is
    // another message.
    if (isEdit(envelope) || isAppChat(envelope) || (!existing && !hasFiles(envelope))) {
      this.push(envelope);
      return;
    }

    if (existing) {
      clearTimeout(existing.timer);
      existing.envelope = mergeEnvelopes(existing.envelope, envelope);
      existing.timer = this.window(batchKey);
    } else {
      this.buffers.set(batchKey, { envelope, timer: this.window(batchKey) });
    }
  }

  /**
   * Whether `next` is one message with `before`, sent just ahead of it by the same person: here, and of what a restart
   * left waiting (`inbox-desk.ts`). A command is not: it is run, where the rest is read. Folded in, it was one more line
   * for the agent after a picture's words, and after a picture with none it took that picture to where nobody looked.
   *
   * Such a picture does go with a command that reads files (`/btw`, `/mission <goal>`), typed or the caption of its album.
   */
  joins(before: MessageEnvelope, next: MessageEnvelope): boolean {
    // What is said after a typed command is no more of its words. The same one sent again is run once.
    if (this.commandOf(before) && !hasFiles(before)) return before.text.trim() === next.text.trim();
    const command = this.commandOf(next);
    if (!command) return true;
    return before.text.trim() === "" && this.commands.readsFiles(command.command, command.args);
  }

  private commandOf(envelope: MessageEnvelope): ReturnType<typeof commandAddressed> {
    const written = mayCommand(envelope) ? commandAddressed(envelope.text) : null;
    return written && this.commands.has(written.command) ? written : null;
  }

  /** Push what is held, of one chat or all of it, now. Called before `idle()` and `drain()` so a held burst cannot be
   * mistaken for an empty queue. */
  flush(chat?: Pick<MessageEnvelope, "gatewayId" | "chatId">): void {
    for (const [key, { envelope }] of [...this.buffers]) if (!chat || (envelope.gatewayId === chat.gatewayId && envelope.chatId === chat.chatId)) this.release(key);
  }

  /** A burst still held whose message `match` picks — for an edit of it. The burst itself, so a change to it is what is pushed. */
  find(match: (envelope: MessageEnvelope) => boolean): MessageEnvelope | undefined {
    for (const entry of this.buffers.values()) if (match(entry.envelope)) return entry.envelope;
    return undefined;
  }

  /** One burst, to the queue now. */
  private release(batchKey: string): void {
    const entry = this.buffers.get(batchKey);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.buffers.delete(batchKey);
    this.push(entry.envelope);
  }

  /**
   * The burst's window: when it closes, what was held goes to the queue as one message.
   *
   * A push that throws — the queue refusing, a drop it could not write down — is logged with the burst. Out of the
   * timer it was an uncaught exception, and the daemon shuts down on one. The messages are in the inbox, still
   * queued, so a restart takes them up.
   */
  private window(batchKey: string): ReturnType<typeof setTimeout> {
    return setTimeout(
      contained(log, "could not hand a held burst of media to the queue", () => {
        const entry = this.buffers.get(batchKey);
        if (!entry) return;
        this.buffers.delete(batchKey);
        this.push(entry.envelope);
      }, { batch: batchKey }),
      BATCH_WINDOW_MS,
    );
  }
}
