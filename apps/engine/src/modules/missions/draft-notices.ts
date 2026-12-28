/**
 * A draft's one notice in its chat. Sent when the draft is made, with Start it and Drop it under it; when the draft
 * changes, that message is rewritten where it stands, what is under it kept, on a connection that can rewrite one. Where it cannot,
 * or the message is not known any more (a restart, a notice that went out in parts), the chat gets one line saying
 * what changed, and the draft whole is on its page. Once it is started or dropped, wherever that was said, its notice
 * says so and its buttons go.
 *
 * Every change used to send the whole draft again. An agent tidies a draft two or three times in its first minutes,
 * and a person's chat held the same goal three times, each a notification on their phone: fifteen of them in two
 * weeks on the live box, beside fourteen drafts.
 */

import type { Said } from "./deps.ts";

interface Where {
  gatewayId: string;
  chatId: string;
}

/** A message of a draft's: the one its buttons are under, and whether that is the whole of what was sent. */
interface Posted extends Where {
  messageId: string;
  buttons: boolean;
  whole: boolean;
}

/** The chat as these notices reach it: what was posted, by its message ids; a message rewritten with what is under it. */
export interface DraftChat {
  ask(to: Where, said: Said): Promise<{ ids: string[]; buttons: boolean } | null>;
  /** `carried`: whether the message has its buttons, as it was posted. */
  rewrite(to: Where, messageId: string, said: Said, carried: boolean): Promise<boolean>;
}

export class DraftNotices {
  /** Each draft's messages, the newest last: that one is rewritten at a change, and every one once it is over. */
  private readonly sent = new Map<string, Posted[]>();
  /** What is being said of each draft: a start finds the notice that was still on its way. */
  private readonly saying = new Map<string, Promise<unknown>>();

  constructor(private readonly chat: DraftChat) {}

  /** The draft made: its notice. */
  made(missionId: string, to: Where, whole: Said): Promise<void> {
    return this.inTurn(missionId, () => this.post(missionId, to, whole));
  }

  /** The draft changed: its notice rewritten in place, or one line where it cannot be. Which of the two, for the record. */
  changed(missionId: string, to: Where, whole: Said, line: Said): Promise<"rewritten" | "said"> {
    return this.inTurn(missionId, async () => {
      const known = this.sent.get(missionId)?.at(-1);
      if (known?.whole && known.gatewayId === to.gatewayId && known.chatId === to.chatId && (await this.chat.rewrite(to, known.messageId, whole, known.buttons))) return "rewritten";
      await this.post(missionId, to, line);
      return "said";
    });
  }

  /**
   * The draft started or was dropped: its messages say so, their buttons gone. `on`: the one whose button was pressed,
   * which the answer to the press rewrites. Whether the chat has it by then.
   */
  over(missionId: string, said: Said, on?: string): Promise<boolean> {
    return this.inTurn(missionId, async () => {
      const posted = this.sent.get(missionId) ?? [];
      this.sent.delete(missionId);
      const rewritten = await Promise.all(posted.filter((one) => one.messageId !== on).map((one) => this.chat.rewrite(one, one.messageId, said, false)));
      return on !== undefined || rewritten.includes(true);
    });
  }

  get size(): number {
    return this.sent.size;
  }

  private async post(missionId: string, to: Where, said: Said): Promise<void> {
    const posted = await this.chat.ask(to, said);
    // The buttons are under the last part of what was sent.
    const messageId = posted?.ids.at(-1);
    if (posted && messageId) this.sent.set(missionId, [...(this.sent.get(missionId) ?? []), { ...to, messageId, buttons: posted.buttons, whole: posted.ids.length === 1 }]);
  }

  /** One thing said of a draft after another. */
  private async inTurn<T>(missionId: string, say: () => Promise<T>): Promise<T> {
    const next = (this.saying.get(missionId) ?? Promise.resolve()).then(say, say);
    this.saying.set(missionId, next);
    try {
      return await next;
    } finally {
      if (this.saying.get(missionId) === next) this.saying.delete(missionId);
    }
  }
}
