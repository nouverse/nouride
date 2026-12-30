/**
 * A sender as a person writes one down, read as the platform's own messages carry them: a phone number on WhatsApp, an
 * id or a username on Telegram and Discord.
 *
 * One reader for every place that takes one by hand: letting somebody in, a list of them, an id in a config file, an
 * account under People. Letting one person in kept the number as it was typed while a list turned it into WhatsApp's
 * address, so somebody was said to be let in and was ignored for two days.
 *
 * Apart from the adapters, which load their platform's SDK: a config file is read before any connection is made.
 */

import type { ConfigurableGatewayName } from "@nouride/shared";

/**
 * A number as a person writes it, as WhatsApp addresses it. With its country code, 8 to 15 digits (E.164), whatever
 * `+`, spaces, dashes, dots and brackets it is written with; an address WhatsApp's own (`…@s.whatsapp.net`,
 * `…@lid`) as it is. A number written the local way, from 0, is nobody's: which country's is not ours to guess.
 */
function whatsappSender(written: string): string | null {
  if (/^\d+@(s\.whatsapp\.net|lid)$/.test(written)) return written;
  if (!/^\+?[\d\s().-]+$/.test(written)) return null;
  const digits = written.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0") ? `${digits}@s.whatsapp.net` : null;
}

/**
 * A Telegram account as a person writes it: its numeric id as it is, or its username (`@name`, `name`, `t.me/name`) as
 * `@name` in lower case, which is what a message from it carries beside the id. Not a phone number: Telegram shows a
 * bot nobody's.
 */
function telegramSender(written: string): string | null {
  if (/^\d{1,20}$/.test(written)) return written;
  const name = /^(?:@|(?:https?:\/\/)?t\.me\/)?([A-Za-z][A-Za-z0-9_]{3,31})$/.exec(written)?.[1];
  return name ? `@${name.toLowerCase()}` : null;
}

/** A Discord account as written: its id (a snowflake) as it is, or its username as `@name`, lower case; else nobody. */
function discordSender(written: string): string | null {
  if (/^\d{15,21}$/.test(written)) return written;
  const name = /^@?([A-Za-z0-9_.]{2,32})$/.exec(written)?.[1];
  return name && !/^\d+$/.test(name) ? `@${name.toLowerCase()}` : null;
}

interface Written {
  read: (written: string) => string | null;
  /** What to write instead of `written`, which is nobody here: a sentence of its own, after what was written. */
  instead: (written: string) => string;
}

const NUMBER = "+62 812 3456 7890";

const PLATFORMS: Record<ConfigurableGatewayName, Written> = {
  whatsapp: {
    read: whatsappSender,
    instead: (written) =>
      /^[\s(]*0[\d\s().-]+$/.test(written) ? `has no country code. Write the number with it, as in ${NUMBER}.` : `is no WhatsApp number. Write one with its country code, as in ${NUMBER}.`,
  },
  telegram: { read: telegramSender, instead: () => "is no Telegram account. Write its @username, or its id in digits. A phone number cannot be used: Telegram shows a bot nobody's." },
  discord: { read: discordSender, instead: () => "is no Discord account. Write its username, or its id in digits." },
};

/** The platform's row, by a connection's id (`whatsapp:main`) or the platform's name alone. */
const platformOf = (connection: string): Written | undefined => {
  const platform = connection.split(":")[0]!;
  return Object.hasOwn(PLATFORMS, platform) ? PLATFORMS[platform as ConfigurableGatewayName] : undefined;
};

/**
 * `written` as a message on this connection carries its sender, or null where it can be nobody there. `connection` is
 * a connection's id or a platform's name. Where a connection's ids have no written form of their own, one is as written.
 */
export function senderIdWritten(connection: string, written: string): string | null {
  const said = written.trim();
  const platform = platformOf(connection);
  if (platform) return platform.read(said);
  return /^\S+$/.test(said) ? said : null;
}

/** Why `written` is nobody on this connection, and what to write instead: words for whoever typed it. */
export function senderRefused(connection: string, written: string): string {
  return `"${written.trim().slice(0, 60)}" ${platformOf(connection)?.instead(written) ?? "is no sender's id: one has no spaces in it."}`;
}

/** A sender's id in the form a person knows: the number behind WhatsApp's address of it, anything else as it is. */
export function senderShown(senderId: string): string {
  const number = /^(\d+)@s\.whatsapp\.net$/.exec(senderId)?.[1];
  return number ? `+${number}` : senderId;
}
