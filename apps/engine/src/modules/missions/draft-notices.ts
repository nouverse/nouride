/**
 * A draft's one notice in its chat. Sent when the draft is made, with Start it and Drop it under it; when the draft
 * changes, that message is rewritten where it stands, what is under it kept, on a connection that can rewrite one. Where it cannot,
 * or the notice went out in parts, the chat gets one line saying what changed, and the draft whole is on its page. Once
 * it is started or dropped, wherever that was said, its notice says so and its buttons go. Which messages are its own is
 * kept with it (`draft-cards.store.ts`), so a restart in between changes none of this.
 *
 * Every change used to send the whole draft again. An agent tidies a draft two or three times in its first minutes,
 * and a person's chat held the same goal three times, each a notification on their phone: fifteen of them in two
 * weeks on the live box, beside fourteen drafts.
 *
 * What a started mission asks is kept the same way, by its buttons (`asked`): answered on the dashboard, it went on
 * asking in the chat, with buttons that did nothing.
 */

import type { Said } from "./deps.ts";
import type { DraftCardsPort } from "./draft-cards.store.ts";

interface Where {
  gatewayId: string;
  chatId: string;
}

/** The chat as these notices reach it: what was posted, by its message ids; a message rewritten with what is under it. */
export interface DraftChat {
  ask(to: Where, said: Said): Promise<{ ids: string[]; buttons: boolean } | null>;
  /** `carried`: whether the message has its buttons, as it was posted. */
  rewrite(to: Where, messageId: string, said: Said, carried: boolean): Promise<boolean>;
}

export class DraftNotices {
  /** What is being said of each draft: a start finds the notice that was still on its way. */
  private readonly saying = new Map<string, Promise<unknown>>();

  /** `cards`: each draft's messages. The newest is rewritten at a change, and every one once it is over. */
  constructor(
    private readonly chat: DraftChat,
    private readonly cards: DraftCardsPort,
  ) {}

  /** The draft made: its notice. */
  made(missionId: string, to: Where, whole: Said): Promise<void> {
    return this.inTurn(missionId, () => this.post(missionId, to, whole));
  }

  /** The draft changed: its notice rewritten in place, or one line where it cannot be. Which of the two, for the record. */
  changed(missionId: string, to: Where, whole: Said, line: Said): Promise<"rewritten" | "said"> {
    return this.inTurn(missionId, async () => {
      const known = this.cards.of(missionId).at(-1);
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
      const posted = this.cards.of(missionId);
      this.cards.forget(missionId);
      const rewritten = await Promise.all(posted.filter((one) => one.messageId !== on).map((one) => this.chat.rewrite(one, one.messageId, said, false)));
      return on !== undefined || rewritten.includes(true);
    });
  }

  /** A started mission asks its person something: kept where its buttons are drawn, by what they answer (`asks`). */
  asked(missionId: string, to: Where, said: Said, asks: string): Promise<void> {
    return this.inTurn(missionId, () => this.post(missionId, to, said, asks));
  }

  /** The mission moved on: `takes` says what takes the place of a message that asks what is no longer asked, null for one that still is. `on` as for `over`. */
  async answered(missionId: string, takes: (asks: string) => Said | null, on?: string): Promise<void> {
    // One still on its way is found once it is there.
    if (!this.saying.has(missionId) && !this.cards.of(missionId).some(({ asks }) => asks && takes(asks))) return;
    await this.inTurn(missionId, async () => {
      for (const card of this.cards.of(missionId)) {
        const said = card.asks ? takes(card.asks) : null;
        if (!said) continue;
        this.cards.drop(missionId, card);
        if (card.messageId !== on) await this.chat.rewrite(card, card.messageId, said, false);
      }
    });
  }

  private async post(missionId: string, to: Where, said: Said, asks?: string): Promise<void> {
    const posted = await this.chat.ask(to, said);
    // The buttons are under the last part of what was sent.
    const messageId = posted?.ids.at(-1);
    if (!posted || !messageId || (asks && !posted.buttons)) return;
    this.cards.add(missionId, { ...to, messageId, buttons: posted.buttons, whole: posted.ids.length === 1, ...(asks ? { asks } : {}) });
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
