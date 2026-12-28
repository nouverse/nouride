/**
 * The wake-ups that wait for a turn to end before they enter the queue, each with the chat it is for: until it is in
 * there, neither that chat nor the daemon is idle.
 */

interface Chat {
  gatewayId: string;
  chatId: string;
}

/** What a chat's messages are kept in order by. */
export const chatKey = ({ gatewayId, chatId }: Chat): string => `${gatewayId}:${chatId}`;

export class WaitingWakes {
  private readonly waiting = new Map<Promise<void>, string>();

  add(chat: Chat, wake: Promise<void>): void {
    this.waiting.set(wake, chatKey(chat));
    void wake.then(() => this.waiting.delete(wake));
  }

  /** Resolves once those of one chat, or all of them, are in the queue. */
  async queued(chat?: Chat): Promise<void> {
    await Promise.all([...this.waiting].flatMap(([wake, key]) => (!chat || key === chatKey(chat) ? [wake] : [])));
  }
}
