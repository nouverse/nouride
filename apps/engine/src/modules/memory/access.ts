/**
 * Who may see what — `docs/SPEC.md` §12.3. One rule for conversations and for the facts learned
 * from them, decided by who was in the conversation and never by a model:
 *
 * - **A DM with P** sees what P took part in, on any agent, from before they were in People too.
 * - **A group** sees what was said in that group.
 *
 * A fact carries its source conversation's audience (`profile.ts`, `Readers`), so it is readable
 * exactly where that conversation is. A fact a person wrote by hand has none, and is readable wherever
 * its subject is present.
 *
 * - **A person's own facts go with them** (`followsItsPerson`): on a turn they are the one speaking in a group, what
 *   their direct chat reads about them is read there too. Not on anyone else's turn, not with `[memory]
 *   private_in_groups` off, and not a fact its person kept to their direct chats.
 *
 * The owner is not special here: their DM reaches their own conversations across agents, the same as
 * anyone's, and never someone else's DM.
 *
 * Pure.
 */

import { APP_GATEWAY_ID, type ChatType } from "@nouride/shared";
import type { Readers } from "./profile.ts";

export type Audience =
  /**
   * One person. `person` is their identity: a person key, or a platform id. `accounts` are those People has as theirs:
   * what they said before it did is filed under the account they wrote from (`identityOf`).
   */
  | { kind: "dm"; chat: string; person: string; accounts?: readonly string[] }
  /**
   * A group: its chat, and the people known to be speaking in it. `speaker` is whose turn this is, by the identity
   * the platform's sender id gives, where there is a turn: what the group may read never depends on it.
   */
  | { kind: "group"; chat: string; present: readonly string[]; speaker?: string };

/**
 * The chat as memory records it. One spelling, so an episode and an audience always compare.
 *
 * Not the approval floor's `chatKey`, which is length-prefixed: this one is stored with every episode, so it keeps its
 * `gateway:chat` encoding and a name that cannot be auto-imported in its place.
 */
export function memoryChatKey(gatewayId: string, chatId: string): string {
  return `${gatewayId}:${chatId}`;
}

/** The gateway a saved conversation is kept under, `mcp:<what saved it>` (`saved.ts`): an app's name, or this for a mission's own record. */
export const SAVED_GATEWAY = "mcp";
export const MISSION_RECORD = "mission";

/**
 * Whether a connected app wrote what stands under its person's name in this chat: one it had with an agent, or one it
 * saved. They did not say it themselves, so it is marked wherever it is read back (`cut.ts`), and what it would teach
 * waits for their yes (`pass.ts`).
 */
export function writtenByApp(chat: string): boolean {
  if (chat.startsWith(`${APP_GATEWAY_ID}:`)) return true;
  return chat.startsWith(`${SAVED_GATEWAY}:`) && !chat.startsWith(`${SAVED_GATEWAY}:${MISSION_RECORD}:`);
}

export function audienceOf(input: { chat: string; chatType: ChatType; person: string; accounts?: readonly string[]; present?: readonly string[] }): Audience {
  if (input.chatType === "dm") return { kind: "dm", chat: input.chat, person: input.person, ...(input.accounts?.length ? { accounts: input.accounts } : {}) };
  return { kind: "group", chat: input.chat, present: [...new Set([input.person, ...(input.present ?? [])])] };
}

/** Everything one person's conversations may be filed under. */
function filedUnder(audience: Extract<Audience, { kind: "dm" }>): string[] {
  return [audience.person, ...(audience.accounts ?? [])];
}

export function canSeeEpisode(episode: { chat: string; people: readonly string[] }, audience: Audience): boolean {
  if (episode.chat === audience.chat) return true;
  return audience.kind === "dm" && filedUnder(audience).some((who) => episode.people.includes(who));
}

/**
 * The same rule as `canSeeEpisode`, as the index is asked it: episodes of this chat, and in a DM also
 * those this person took part in. A query over thousands of episodes filters in SQL with this; the
 * tests hold the two to the same answers.
 */
export interface EpisodeScope {
  chat: string;
  /** One person, by everything their conversations may be filed under. */
  participants?: readonly string[];
}

export function scopeOf(audience: Audience): EpisodeScope {
  return audience.kind === "dm" ? { chat: audience.chat, participants: filedUnder(audience) } : { chat: audience.chat };
}

export function canSeeFact(fact: { readers?: Readers }, subject: string, audience: Audience): boolean {
  if (!fact.readers) return audience.kind === "dm" ? audience.person === subject : audience.present.includes(subject);
  const { people, chat } = fact.readers;
  return audience.kind === "dm" ? filedUnder(audience).some((who) => people.includes(who)) : chat === audience.chat;
}

/**
 * Whether a fact about `subject` is one they bring into this group: theirs, read because they are the one speaking.
 *
 * A fact said in a direct chat was read in every direct chat with its person and in no group, whoever spoke there. So a
 * person who had an agent keep their car's fuel code asked for it in a group a minute later and was not known. What
 * their own direct chat reads now goes where they speak, and the turn of anyone else in the group is as it was: who is
 * speaking is the sender id the platform gave, never something a message says.
 *
 * Never true of what the group reads anyway (`canSeeFact`), so the two never show a fact twice.
 */
export function followsItsPerson(fact: { readers?: Readers }, subject: string, audience: Audience): boolean {
  if (audience.kind !== "group" || audience.speaker !== subject) return false;
  if (fact.readers?.direct) return false;
  return canSeeFact(fact, subject, { kind: "dm", chat: "", person: subject }) && !canSeeFact(fact, subject, audience);
}

/** The audience an episode's facts are stamped with: who took part, and the chat when it was a group. */
export function readersOf(episode: { kind: string; chat: string; people: readonly string[] }): Readers {
  return { people: [...episode.people], ...(episode.kind === "group" ? { chat: episode.chat } : {}) };
}
