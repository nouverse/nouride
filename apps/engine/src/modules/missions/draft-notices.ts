/**
 * A draft's one notice in its chat. Sent when the draft is made, with Start it and Drop it, or with Open; when the draft
 * changes, that message is rewritten where it stands, what is under it kept, on a connection that can rewrite one. Where it cannot,
 * or the message is not known any more (a restart, a notice that went out in parts), the chat gets one line saying
 * what changed, and the draft whole is on its page.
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

/** The chat as these notices reach it: what was posted, by its message ids; a message rewritten with what is under it. */
export interface DraftChat {
  ask(to: Where, said: Said): Promise<{ ids: string[]; buttons: boolean } | null>;
  /** `carried`: whether the message has its buttons, as it was posted. */
  rewrite(to: Where, messageId: string, said: Said, carried: boolean): Promise<boolean>;
  say(to: Where, said: Said): Promise<unknown>;
}

export class DraftNotices {
  private readonly sent = new Map<string, Where & { messageId: string; buttons: boolean }>();

  constructor(private readonly chat: DraftChat) {}

  /** The draft made: its notice, remembered when it is one message. */
  async made(missionId: string, to: Where, whole: Said): Promise<void> {
    const posted = await this.chat.ask(to, whole);
    if (posted && posted.ids.length === 1) this.sent.set(missionId, { ...to, messageId: posted.ids[0]!, buttons: posted.buttons });
    else this.sent.delete(missionId);
  }

  /** The draft changed: its notice rewritten in place, or one line where it cannot be. Which of the two, for the record. */
  async changed(missionId: string, to: Where, whole: Said, line: Said): Promise<"rewritten" | "said"> {
    const known = this.sent.get(missionId);
    if (known && known.gatewayId === to.gatewayId && known.chatId === to.chatId && (await this.chat.rewrite(to, known.messageId, whole, known.buttons))) return "rewritten";
    await this.chat.say(to, line);
    return "said";
  }

  /** The draft started, was dropped or ended: its notice is not rewritten again. */
  forget(missionId: string): void {
    this.sent.delete(missionId);
  }

  get size(): number {
    return this.sent.size;
  }
}
