/**
 * `send` with `to` — post into another chat this agent knows, and have that chat remember it (0.7.23).
 *
 * Found on the live box. Asked in a Telegram DM to "send it to the WhatsApp group", an agent with no way to do that read
 * the daemon's SQLite file with python to find the group's id, then made a one-shot cron job with `--text` to post it.
 * It arrived — and the group's conversation never learned it had been said, so when somebody there answered it, the
 * agent in that chat had no idea what they were answering.
 *
 * So two halves, and the second is the one that matters:
 *
 * - **Addressing without ids.** `to` is a person (their key or name: their one-to-one chat), a group's name, or
 *   `gateway:chat` from the list this tool gives back. The agent never needs the database, and the prompt says not to
 *   read it.
 * - **The message lands in that chat's conversation.** After the platform takes it, it is appended to this agent's
 *   conversation there as its own words, after a `[system]` line saying where it was sent from — so the next turn in
 *   that chat has it in its history (`pipeline/send-message.ts`).
 *
 * Only chats this agent can reach, through connections that are its own: one it owns (`[gateways.*] agent`), or one
 * with no owner where it already has a conversation. Another agent's bot is never used — that would be speaking with
 * somebody else's face. Never the chat it is in: that is an answer, not a message.
 *
 * Asked like any tool that changes something, at the agent's approval level — it speaks to people outside this
 * conversation. In a scheduled job's run that is the level the run is at: the job was turned on by a person, and
 * nothing more is asked for where it sends. An unknown or ambiguous `to` is refused before anybody is asked, with the
 * chats it can reach.
 *
 * **In a mission's turn the list knows the chat that mission reports to** (`reportsTo`). A mission's own conversation
 * is nobody's chat, so "never the chat it is in" left its person's chat as one line among twenty. A mission on the live
 * box had a question for its person, was given three chats with their name and none marked, and sent it to a dashboard
 * chat nobody had open; the answer could not have come back to it from there either. That chat is now the list's first
 * line and said to be the mission's, and a send from a mission to any other chat says so in its result. Nothing is
 * redirected: where a message goes is what `to` says.
 *
 * **The list has a call of its own: no `to` and no file.** Nothing is sent and nobody is asked. An unknown `to` used to be the only
 * way to see the chats, and the schema said so; agents on two different models then made a recipient up to get the
 * list (`to: "list"`, `text: "test"`), in a chat and at the start of a scheduled job's run. Each was a failed step on
 * the person's page, and a message waiting for the chat that would one day carry that name.
 *
 * **A file goes where a message goes: `path`, `paths`.** Asked in the dashboard to send a PDF to a WhatsApp group, an
 * agent had no way to: a file reached the chat its call was in and no other, which is why that send asks nobody. It
 * made a one-off scheduled job to carry the file, and the run put it in the run's own chat. A file for another
 * chat rides here, under the words as its caption, at this send's own approval: the same destinations, the same
 * question to a person. It is read by the one reader of sent files (`filesToSend`: the agent's folders, the size cap,
 * a credential's file or value refused), before anybody is asked, so a person is never asked about a file that cannot
 * go. A send with no `to` asks nobody, and never reaches another chat.
 */

import { basename } from "@nouride/runtime";
import type { Attachment, GateDecision, Tool, ToolContext, ToolResult } from "@nouride/shared";

/** A chat this agent may send into — what `to` is resolved against, and what an error lists. */
export interface ReachableChat {
  gatewayId: string;
  chatId: string;
  /** The id it had, where its platform gave it another: an address an agent kept from then is this chat's. */
  otherId?: string;
  /** The platform, for a person reading the list: "telegram". */
  platform: string;
  kind: "dm" | "group";
  /** A group's name, where it has one (`roomName`): a dashboard room's title, the operator's rename, its platform's name. */
  title?: string;
  /** In a one-to-one, the person on the other end; in a group, who has spoken there lately. */
  people: { key?: string; name: string }[];
  /** When this agent's conversation there last moved; 0 for a person's chat it has never used. */
  lastActive: number;
}

export interface SendTargets {
  /** Most recently active first. */
  chats: ReachableChat[];
  /** Connections that are another agent's own: never sent through, and `to` naming one is refused as such. */
  othersGateways: string[];
}

export interface SendMessageOptions {
  /** The chats this agent can reach from where it is, read per call — conversations start while the daemon runs. */
  targets(ctx: Pick<ToolContext, "agentId">): SendTargets;
  /** The files a call names, each read through the checks of every sent file (`filesToSend`): all of them, or why none. */
  readFiles(paths: readonly string[], ctx: ToolContext): Promise<{ files: Attachment[] } | { error: string }>;
  /**
   * Put the text on the wire with the files it carries, and into that chat's conversation once it landed.
   * `textArrived`: the words are there and the files are not.
   */
  post(ctx: ToolContext, chat: ReachableChat, text: string, files: readonly Attachment[]): Promise<{ ok: true } | { ok: false; reason: string; textArrived?: true; partly?: true; underWay?: true }>;
  /** In a mission's turn, the chat that mission reports to, where its person is; null in any other turn. */
  reportsTo?(ctx: Pick<ToolContext, "gatewayId" | "chatId">): ChatAt | null;
}

/** A chat by where it is: its connection and its id there. */
type ChatAt = { gatewayId: string; chatId: string };

/** How many chats an error lists — the most recently active. Enough for a household; not a page of ids. */
const LISTED = 20;

/** A conversation's address, as `to` takes it and the list shows it. */
function chatAddress(chat: { gatewayId: string; chatId: string }): string {
  return `${chat.gatewayId}:${chat.chatId}`;
}

/**
 * Lower case, accents off, everything else a dash: "Keluarga Besar" and "keluarga-besar" are one name. A vowel written as
 * a mark, as in Thai and Hindi, is a part of the name: without it another person's is the same.
 */
function fold(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u20d0-\u20ff\ufe00-\ufe0f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|(?<!-)-+$/g, "");
}

/**
 * The chats a name means: those whose name folds to the same, and of groups alone the ones that write it so. With a
 * one-to-one among them how a name is written decides nothing, and they are listed: a stranger who calls themselves
 * "Rina" writes it so, and the person on the People list whose key is `rina` does not.
 */
function chatsNamed(wanted: string, chats: readonly ReachableChat[]): ReachableChat[] {
  const namesOf = (chat: ReachableChat): string[] =>
    chat.kind === "group" ? [chat.title ?? ""] : chat.people.flatMap((person) => [person.key ?? "", person.name]);
  const written = chats.filter((chat) => namesOf(chat).some((one) => one.trim() === wanted));
  const name = fold(wanted);
  if (!name) return written;
  const folded = chats.filter((chat) => namesOf(chat).some((one) => fold(one) === name));
  return written.length > 0 && folded.every((chat) => chat.kind === "group") ? written : folded;
}

/** One chat, in words: "the telegram one-to-one with Sam", "the whatsapp group "keluarga"". */
function describeChat(chat: ReachableChat): string {
  // The platform as the daemon names it, lower case: a label table would be one more list of platforms to keep.
  const platform = chat.platform;
  if (chat.kind === "dm") return `the ${platform} one-to-one with ${chat.people[0]?.name ?? chat.chatId}`;
  const named = chat.title ? ` "${chat.title}"` : "";
  const present = chat.people.length > 0 ? ` (${chat.people.map((person) => person.name).join(", ")})` : "";
  return `the ${platform} group${named}${present}`;
}

/** A chat by its address, in the words `to` resolves to: where a scheduled job's results go, on its card. The address when it is not one of these. */
export function describeAddress(targets: SendTargets, chat: { gatewayId: string; chatId: string }): string {
  const found = targets.chats.find((one) => chatAddress(one) === chatAddress(chat));
  return found ? describeChat(found) : chatAddress(chat);
}

function listing(chats: readonly ReachableChat[], heading: string, home: ChatAt | null = null): string {
  // The People list by its name: `[[people]]` sent a model to look for a table in config.toml, which 0.8.18 moved out.
  if (chats.length === 0) return `${heading} There are none: you can only send into a chat you have already talked in, or to a person on the People list through a connection of your own.`;
  // The chat a mission reports to first, and said to be it: among several chats with one person it is the one they read.
  const mine = home ? chats.find((chat) => chatAddress(chat) === chatAddress(home)) : undefined;
  const ordered = mine ? [mine, ...chats.filter((chat) => chat !== mine)] : chats;
  const lines = ordered.slice(0, LISTED).map((chat) => {
    const keys = chat.kind === "dm" ? chat.people.flatMap((person) => (person.key ? [person.key] : [])) : [];
    return `- \`${chatAddress(chat)}\`: ${describeChat(chat)}${keys.length ? ` · to: "${keys[0]}"` : ""}${chat === mine ? MISSIONS_CHAT : ""}`;
  });
  const more = chats.length > LISTED ? `\n(${chats.length - LISTED} less recent not shown.)` : "";
  return `${heading} Give \`to\` one of these addresses, a person's key, or a group's name:\n${lines.join("\n")}${more}`;
}

/** The mark on the line of the chat a mission reports to, the words a test holds. */
const MISSIONS_CHAT = " · this mission reports here, and its person reads it";

/**
 * What a send from a mission's turn to another chat than its own is told: the message is in that chat, the mission is
 * not, and what its person answers there reaches the agent's conversation in that chat and never the mission.
 */
function notTheMissionsChat(targets: SendTargets, home: ChatAt): string {
  return ` This mission reports to ${describeAddress(targets, home)}, not there: an answer in that chat does not come back to the mission. A question for its person goes through \`mission\` action "ask".`;
}

/** How several groups with one name come down to one, in order: this connection, this platform, a chat you have talked in. */
const NARROWERS: ((chat: ReachableChat, here: { gatewayId: string; gateway: string }) => boolean)[] = [
  (chat, here) => chat.gatewayId === here.gatewayId,
  (chat, here) => chat.platform === here.gateway,
  (chat) => chat.lastActive > 0,
];

type Resolved = { ok: true; chat: ReachableChat } | { ok: false; reason: string };

/** `to` named the chat the call is in: words there are the reply, and a file goes there with no `to`. */
const IS_HERE = "that is the chat you are in: answer there in your reply, and send a file there with no `to`";

/**
 * Which chat `to` means, or why it means none — pure, so every branch is a table row in a test.
 *
 * The rule, in order:
 * 1. An address, `gateway:chat`, is that chat — if it is one this agent can reach. Also by the id it had before its
 *    platform gave it another.
 * 2. Otherwise a name: a person's key or name means their one-to-one chat; a group's name means that group. Case,
 *    accents and signs are set aside, and among groups the one that writes it so is meant. A name of emoji alone is
 *    empty then, and is matched as it is written: or words for one group went to another.
 * 3. A person with more than one one-to-one — a Telegram and a WhatsApp, two accounts — is not guessed at: nothing is
 *    sent, and the answer lists them, so the agent picks the one that was asked for. Live, "to my WhatsApp" went to
 *    the operator's second Telegram account because it shared the connection the request came in on.
 * 4. Several groups of one name are narrowed, each step keeping what it can: the connection this conversation is on,
 *    then the same platform, then a chat this agent has already talked in. Still several, or none, and nothing is
 *    sent — the answer lists what there is.
 *
 * The chat this turn is in is never a match: that is a reply, and it goes out as one.
 */
export function resolveSendTarget(to: string, targets: SendTargets, here: { gatewayId: string; chatId: string; gateway: string }, home: ChatAt | null = null): Resolved {
  const wanted = to.trim();
  const isHere = (chat: { gatewayId: string; chatId: string }) => chat.gatewayId === here.gatewayId && chat.chatId === here.chatId;
  if (!wanted) return { ok: false, reason: listing(targets.chats, "`to` is empty.", home) };
  if (wanted === chatAddress(here)) return { ok: false, reason: IS_HERE };

  const exact = targets.chats.find((chat) => chatAddress(chat) === wanted || (chat.otherId !== undefined && chatAddress({ ...chat, chatId: chat.otherId }) === wanted));
  if (exact) return isHere(exact) ? { ok: false, reason: IS_HERE } : { ok: true, chat: exact };
  const others = targets.othersGateways.find((gatewayId) => wanted.startsWith(`${gatewayId}:`));
  if (others) return { ok: false, reason: `${others} is another agent's connection, and you only send through your own` };

  const named = chatsNamed(wanted, targets.chats);
  const matches = named.filter((chat) => !isHere(chat));
  if (matches.length === 0) {
    if (named.length > 0) return { ok: false, reason: IS_HERE };
    return { ok: false, reason: listing(targets.chats, `No chat you can reach is "${wanted}".`, home) };
  }
  if (matches.length === 1) return { ok: true, chat: matches[0]! };

  if (matches.some((chat) => chat.kind === "dm")) {
    return { ok: false, reason: listing(matches, `"${wanted}" has ${matches.length} chats you can reach. Give \`to\` the address of the one asked for.`, home) };
  }
  let left = matches;
  for (const narrower of NARROWERS) {
    const narrowed = left.filter((chat) => narrower(chat, here));
    if (narrowed.length === 1) return { ok: true, chat: narrowed[0]! };
    if (narrowed.length > 1) left = narrowed;
  }
  return { ok: false, reason: listing(left, `"${wanted}" could be ${left.length} chats.`, home) };
}

function textOf(args: Record<string, unknown>): string {
  return typeof args.text === "string" ? args.text.trim() : "";
}

/** The files a call names, in order: `path`, then `paths`. */
function pathsOf(args: Record<string, unknown>): string[] {
  const named = (one: unknown): one is string => typeof one === "string" && one.trim() !== "";
  return [args.path, ...(Array.isArray(args.paths) ? args.paths : [])].filter(named);
}

/** What a call sends, for the question a person is asked: "a message", "a message with `report.pdf`". */
function carried(args: Record<string, unknown>): string {
  const names = pathsOf(args).map((path) => `\`${basename(path)}\``);
  if (names.length === 0) return "a message";
  return names.length === 1 ? `a message with ${names[0]}` : `a message with ${names.length} files (${names.join(", ")})`;
}

/** No `to`: the call that asks which chats there are. With a `text` beside it, a send that forgot where: listed too. */
function asksForChats(args: Record<string, unknown>): boolean {
  return typeof args.to !== "string" || !args.to.trim();
}

/** A file named the way only this chat takes one: said before anybody is asked about a send that cannot be made. */
function hereOnly(args: Record<string, unknown>): string | null {
  const named = ["url", "document"].filter((key) => typeof args[key] === "string" && (args[key] as string).trim());
  return named.length ? `with \`to\`, a file goes as \`path\` or \`paths\`: \`${named.join("` and `")}\` reaches this chat only` : null;
}

/** A file with no words: refused, so it never lands in somebody's chat as a file nobody explains. */
const NO_CAPTION = "`text` is empty: a file goes with the words it arrives under";

/** What `send` does with a `to`: its gate, what it records, and the send. */
export type Elsewhere = Required<Pick<Tool, "auditArgs" | "beforeGate" | "sendsOut" | "execute">> & { gate(args: Record<string, unknown>, ctx: ToolContext): GateDecision };

export function sendElsewhere(options: SendMessageOptions): Elsewhere {
  const homeOf = (ctx: ToolContext): ChatAt | null => options.reportsTo?.(ctx) ?? null;
  const resolve = (args: Record<string, unknown>, ctx: ToolContext): Resolved =>
    resolveSendTarget(typeof args.to === "string" ? args.to : "", options.targets(ctx), ctx, homeOf(ctx));
  /** Why a call's files cannot go, found before its gate (`beforeGate`) and held by the call's own arguments. */
  const unreadable = new WeakMap<Record<string, unknown>, string>();

  return {
    // Where it went, how long it was and the files it carried, by name. The words are in the chat they went to, and go
    // when that conversation does.
    auditArgs: (args, ctx) => {
      const found = resolve(args, ctx);
      const files = pathsOf(args).map((path) => basename(path));
      return { to: typeof args.to === "string" ? args.to : null, chat: found.ok ? chatAddress(found.chat) : null, chars: textOf(args).length, ...(files.length ? { files } : {}) };
    },

    // The files read first, through a sent file's checks: one that cannot go is the call's refusal, and nobody is asked.
    async beforeGate(args, ctx) {
      const paths = pathsOf(args);
      if (paths.length === 0 || asksForChats(args) || !textOf(args) || hereOnly(args) || !resolve(args, ctx).ok) return;
      const read = await options.readFiles(paths, ctx);
      if ("error" in read) unreadable.set(args, read.error);
    },

    gate(args, ctx) {
      // The list is read, and nothing leaves: nobody is asked.
      if (asksForChats(args)) return { action: "run", via: "ceiling" };
      const onlyHere = hereOnly(args);
      if (onlyHere) return { action: "refuse", reason: onlyHere };
      if (!textOf(args)) return { action: "refuse", reason: pathsOf(args).length ? NO_CAPTION : "`text` is empty" };
      const found = resolve(args, ctx);
      if (!found.ok) return { action: "refuse", reason: found.reason };
      const refused = unreadable.get(args);
      if (refused) return { action: "refuse", reason: refused };
      /**
       * The same question in a scheduled job's run as anywhere, answered by the level the run is at. A run used to be
       * held, at every level, for a send to any chat but the one its job reports to: a person who had asked for "a digest
       * on my WhatsApp every morning" and turned that job on themselves found each run held, for a yes they had given.
       * A job is turned on by a person, and that is their yes to what it sends.
       */
      return { action: "ask", grantable: false, reason: `it sends ${carried(args)} to ${describeChat(found.chat)}, outside this conversation` };
    },

    // Off the machine to someone, unless it is the chat a scheduled job's run reports to — a person named that one.
    sendsOut(args, ctx) {
      const found = resolve(args, ctx);
      if (!found.ok || (ctx.sendsTo && chatAddress(found.chat) === chatAddress(ctx.sendsTo))) return null;
      return { what: `sends ${carried(args)} to ${describeChat(found.chat)}`, to: [`chat:${chatAddress(found.chat)}`] };
    },

    async execute(args, ctx): Promise<ToolResult> {
      const home = homeOf(ctx);
      if (asksForChats(args)) return { content: listing(options.targets(ctx).chats, "Nothing was sent: there was no `to`.", home), isError: false };
      const onlyHere = hereOnly(args);
      if (onlyHere) return { content: `Nothing was sent: ${onlyHere}.`, isError: true };
      const text = textOf(args);
      const paths = pathsOf(args);
      if (!text) return { content: paths.length ? `${NO_CAPTION}.` : "`text` is empty.", isError: true };
      const found = resolve(args, ctx);
      if (!found.ok) return { content: found.reason, isError: true };
      // Read here, at the send: the bytes that go are the ones on disk now, checked now.
      const read = paths.length ? await options.readFiles(paths, ctx) : { files: [] };
      if ("error" in read) return { content: read.error, isError: true };
      const posted = await options.post(ctx, found.chat, text, read.files);
      const where = describeChat(found.chat);
      if (!posted.ok && posted.partly) return { content: `Sent to ${where} in part. ${posted.reason}`, isError: true };
      if (!posted.ok && posted.underWay) {
        const words = posted.textArrived ? `The message arrived in ${where} and is in your conversation there. ` : "";
        return { content: `${words}Not confirmed in ${where}. ${posted.reason}`, isError: true };
      }
      if (!posted.ok) {
        return {
          content: posted.textArrived
            ? `The message arrived in ${where} and is in your conversation there, and ${read.files.length === 1 ? "its file" : "its files"} did not: ${posted.reason}`
            : `Not sent to ${where}: ${posted.reason}`,
          isError: true,
        };
      }
      const elsewhere = home && chatAddress(found.chat) !== chatAddress(home) ? notTheMissionsChat(options.targets(ctx), home) : "";
      const names = read.files.map((file) => `\`${file.filename}\``).join(", ");
      const withFiles = read.files.length ? `, with ${names}` : "";
      const kept = read.files.length ? ` ${read.files.length === 1 ? "The file is" : "The files are"} kept with that chat's files, to open there.` : "";
      return {
        content: `Delivered to ${where}${withFiles}: the platform took it, so there is nothing to check. It is in your conversation there now, so you will have it when somebody answers.${kept}${elsewhere}`,
        isError: false,
      };
    },
  };
}
