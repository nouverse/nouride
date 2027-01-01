/**
 * Chats a platform gave another id: a Telegram group that became a supergroup.
 *
 * The two ids are one chat here. What is kept of it lies under the id it is known as, which stays the same for as long
 * as the daemon runs, so nothing that waits on the chat loses it; what is sent to it goes where it is now. The start
 * after that moves what is kept to the new id (`boot/chat-moves.ts` in the engine).
 */

/** One chat's move: the id it had, the id it has on its platform now, and which of the two it is filed under here. */
export interface ChatMove {
  from: string;
  to: string;
  knownAs: string;
}

/** The moves of one platform, shared by all its connections: each bot of a group is told of the same move. */
export class MovedChats {
  /** By either id. */
  private readonly moves = new Map<string, ChatMove>();

  /**
   * `known` is what was told before. `keep` is asked once for each move that is new, before anything goes by it, and
   * answers which of its two ids the chat is filed under: the one it had, unless the new one is in use already.
   */
  constructor(
    known: readonly ChatMove[] = [],
    private readonly keep: (from: string, to: string) => string = (from) => from,
  ) {
    for (const move of known) this.remember(move);
  }

  /** The platform said a chat goes on under another id. Said again, by it or to another bot, it changes nothing. */
  told(from: string, to: string): void {
    if (from === to || this.moves.has(from) || this.moves.has(to)) return;
    this.remember({ from, to, knownAs: this.keep(from, to) });
  }

  /** The id a chat is filed under here: the same for both of a moved chat's. */
  knownAs(chatId: string): string {
    return this.moves.get(chatId)?.knownAs ?? chatId;
  }

  /** The id what is sent to a chat goes to. */
  sendTo(chatId: string): string {
    return this.moves.get(chatId)?.to ?? chatId;
  }

  /** A moved chat's other id, the one it is not filed under here: an address from before the move may name it so. */
  otherId(chatId: string): string | undefined {
    const move = this.moves.get(chatId);
    return move && (move.knownAs === move.to ? move.from : move.to);
  }

  private remember(move: ChatMove): void {
    this.moves.set(move.from, move);
    this.moves.set(move.to, move);
  }
}

/**
 * A message's id as it is kept: its number, where it is filed under the chat it is in. Where that chat goes by its
 * other id here, the id names the chat too, `<chat>~<number>`: a moved chat counts its messages from 1 again, so one
 * number is two messages.
 */
export function messageIdIn(filedUnder: string, chatId: string, number: number | string): string {
  return filedUnder === chatId ? String(number) : `${chatId}${NAMES}${number}`;
}

/** Where the platform has a message that is kept under `chatId`: its chat there, and its number in it. */
export function placeOfMessage(chatId: string, messageId: string): { chatId: string; messageId: string } {
  const named = NAMES_ITS_CHAT.exec(messageId);
  return named ? { chatId: named[1]!, messageId: named[2]! } : { chatId, messageId };
}

/** Between a chat's id and a message's: a character an address holds as it is, since a message's id is part of some. */
const NAMES = "~";
const NAMES_ITS_CHAT = /^(-?\d+)~(.+)$/;
