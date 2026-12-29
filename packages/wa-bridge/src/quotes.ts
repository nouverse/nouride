/**
 * What a reply needs to quote a message, and a read receipt to name it: whose it is, which, and its first words. WhatsApp quotes what the sender hands
 * it, not an id it looks up, and this bridge keeps no store of messages. In memory alone, the newest few hundred: a
 * reply to one no longer known, or from before a restart, goes without a quote.
 */

import type { WAMessage } from "@whiskeysockets/baileys";

const KEPT = 500;
const WORDS = 200;

export class Quotes {
  private readonly kept = new Map<string, WAMessage>();

  keep(key: WAMessage["key"], words: string): void {
    this.kept.set(`${key.remoteJid} ${key.id}`, { key, message: { conversation: words.slice(0, WORDS).toWellFormed() } });
    if (this.kept.size > KEPT) this.kept.delete(this.kept.keys().next().value!);
  }

  of(chatId: string, id: string): WAMessage | undefined {
    return this.kept.get(`${chatId} ${id}`);
  }
}
