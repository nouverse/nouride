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
 * bot nobody's. Ids are at ten digits and growing, so eleven that begin with 10 or 11 are the next ones: no number
 * with its country code begins so, and any other eleven digits or more are a phone number somebody typed.
 */
function telegramSender(written: string): string | null {
  if (/^(?:\d{1,10}|1[01]\d{9})$/.test(written)) return written;
  const name = /^(?:@|(?:https?:\/\/)?t\.me\/)?([A-Za-z][A-Za-z0-9_]{3,31})$/.exec(written)?.[1];
  return name ? `@${name.toLowerCase()}` : null;
}

/** A Discord account as written: its id (a snowflake) as it is, or its username as `@name`, lower case; else nobody. */
function discordSender(written: string): string | null {
  if (/^\d{15,21}$/.test(written)) return written;
  const name = /^@?([A-Za-z0-9_.]{2,32})$/.exec(written)?.[1];
  return name && !/^\d+$/.test(name) ? `@${name.toLowerCase()}` : null;
}

/** What people know somebody by and no account keeps: once it is let go, the platform gives it to somebody else. */
type SenderNameKind = "username" | "number";

interface Written {
  read: (written: string) => string | null;
  /** Which such name an id is; null for an account's own id, which nobody else will ever have. */
  name: (id: string) => SenderNameKind | null;
  /** What to write instead of `written`, which is nobody here: a sentence of its own, after what was written. */
  instead: (written: string) => string;
}

const NUMBER = "+62 812 3456 7890";
const username = (id: string): SenderNameKind | null => (id.startsWith("@") ? "username" : null);

const PLATFORMS: Record<ConfigurableGatewayName, Written> = {
  whatsapp: {
    read: whatsappSender,
    name: (id) => (id.endsWith("@s.whatsapp.net") ? "number" : null),
    instead: (written) =>
      /^[\s(]*0[\d\s().-]+$/.test(written) ? `has no country code. Write the number with it, as in ${NUMBER}.` : `is no WhatsApp number. Write one with its country code, as in ${NUMBER}.`,
  },
  telegram: { read: telegramSender, name: username, instead: () => "is no Telegram account. Write its @username, or its id in digits. A phone number cannot be used: Telegram shows a bot nobody's." },
  discord: { read: discordSender, name: username, instead: () => "is no Discord account. Write its username, or its id in digits." },
};

/** The platform a connection is on: `whatsapp` for `whatsapp:main`. */
const platformName = (connection: string): string => connection.split(":")[0]!;

/** The platform's row, by a connection's id (`whatsapp:main`) or the platform's name alone. */
const platformOf = (connection: string): Written | undefined => {
  const platform = platformName(connection);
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

/**
 * Whether an id, as messages on this connection carry it, is a name that may be somebody else's one day, and which: a
 * username, or a phone number, which a message can also come under with nothing beside it. Null for an account's own id.
 */
export function senderNameKind(connection: string, id: string): SenderNameKind | null {
  return platformOf(connection)?.name(id) ?? null;
}

/** Why `written` is nobody on this connection, and what to write instead: words for whoever typed it. */
export function senderRefused(connection: string, written: string): string {
  return `"${written.trim().slice(0, 60)}" ${platformOf(connection)?.instead(written) ?? "is no sender's id: one has no spaces in it."}`;
}

/**
 * The platform somebody is on by what is written alone: a phone number with its `+`, or an address that is WhatsApp's
 * own. Digits, and a username, are said by several.
 */
export function platformMeant(written: string): string | undefined {
  return /^\+[\d\s().-]+$|^\d+@(?:s\.whatsapp\.net|lid)$/.test(written.trim()) ? "whatsapp" : undefined;
}

/** A sender's id in the form a person knows: the number behind WhatsApp's address of it, anything else as it is. */
export function senderShown(senderId: string): string {
  const number = /^(\d+)@s\.whatsapp\.net$/.exec(senderId)?.[1];
  return number ? `+${number}` : senderId;
}

/** Whether another platform among `connections` could mean somebody by `said`. */
const meantElsewhere = (connection: string, said: string, connections: readonly string[]): boolean =>
  connections.some((other) => platformName(other) !== platformName(connection) && platformOf(other)?.read(said));

/**
 * Who a list kept in a file names on `connection`, as messages there carry them: `[security.access] allowlist`, an
 * agent's `sender_allowlist`. An entry says where it counts (`whatsapp:main:+62 812…`, or `whatsapp:+62 812…` for every
 * connection of that platform), or it does not (`5550001111`), and counts on every connection.
 *
 * Each counts as it stands, and as it may be typed: one that does not say where, only where no other platform of this
 * install (`connections`) could mean somebody by it. Digits are a Telegram account's id and a phone number, and one
 * platform's username is a stranger's on another.
 */
export function listedOn(connection: string, entries: readonly string[], connections: readonly string[]): string[] {
  return entries.flatMap((entry) => {
    const written = entry.trim();
    const place = [connection, platformName(connection)].find((one) => written.startsWith(`${one}:`));
    const said = place ? written.slice(place.length + 1) : written;
    const read = !place && meantElsewhere(connection, said, connections) ? null : senderIdWritten(connection, said);
    return read === null || read === said ? [said] : [said, read];
  });
}

/**
 * Whether an entry of such a list is written so that no message on any of these connections can ever be from who it
 * names. Not said of one for a connection that is not here: it may have been one.
 */
export function listedNobody(entry: string, connections: readonly string[]): boolean {
  if (connections.length === 0) return false;
  if (/^[a-z]+:(?=[\w-]*:)[\d_-]*[a-z]/i.test(entry.trim()) && !connections.some((connection) => entry.trim().startsWith(`${connection}:`))) return false;
  return connections.every((connection) => listedOn(connection, [entry], connections).every((id) => senderIdWritten(connection, id) !== id));
}
