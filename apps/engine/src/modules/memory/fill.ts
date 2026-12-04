/**
 * The archive filled from what an install kept before it had one: once, at the first start that has an archive.
 *
 * 1. Every finished turn, ask and room line still in the logs (up to `session_days`, 30 on a default install), written
 *    through the archive as the pipeline writes them now (`archive.ts`), under the same sources: a message already
 *    written is written once, and a run cut short and run again fills only what is missing.
 * 2. Each chat's rows then go where they belong: before where a conversation was deleted (`deleted.ts`) and in no
 *    episode, out again; in the span of an episode, filed into it; before the chat's latest episode and in none, read
 *    and in none (`adopt.ts`). What is left is the talk not cut yet, which the next cut files.
 * 3. Every episode in the vault the logs no longer hold a word of: its transcript, or the archived copy of a compacted
 *    one, read into rows filed into it. Its messages were cut to 6,000 characters when it was cut, and stay as cut:
 *    what was cut out before the log was swept is nowhere to come back from.
 *
 * Nothing here asks a model, and nothing old is removed: the turn log is swept as it was, the vault keeps its files.
 */

import { gunzipText, readFileBytes } from "@nouride/runtime";
import type { ChatType, Person } from "@nouride/shared";
import { atLocal, localTime } from "@/commons/clock.ts";
import { memoryChatKey } from "./access.ts";
import { adoptFiled } from "./adopt.ts";
import { messageSource, turnSource, type Archive } from "./archive.ts";
import { deletedUpTo } from "./deleted.ts";
import { parseEpisode, WITHIN_THE_SECOND_MS, type Episode } from "./episode.ts";
import { episodeFiles, readEpisode } from "./episodes.ts";
import type { MemoryIndexPort } from "./memory-index.store.ts";
import type { MemoryMessagesPort } from "./memory-messages.store.ts";
import { messagesOfTranscript } from "./reading.ts";
import { ftsDoc } from "./terms.ts";
import type { Vault } from "./vault.ts";

/** A finished turn as the turn log keeps it: a question and its answer, or a command and the reply it had. */
export interface KeptTurn {
  id: string;
  agentId: string;
  gatewayId: string;
  chatId: string;
  /** The platform's id of the message it answered, where it had one. */
  messageId?: string;
  /** The person who said it; none for a turn the daemon started. */
  senderId?: string;
  prompt: string;
  reply: string;
  /** A model's answer, or a command's reply with no model. */
  kind: "reply" | "note";
  startedAt: number;
  endedAt: number;
}

/** An ask answered in a chat, by the agent asked. */
export interface KeptAsk {
  id: string;
  agentId: string;
  by?: string;
  gatewayId: string;
  chatId: string;
  task: string;
  answer: string;
  endedAt: number;
}

/** A line a room heard. */
export interface KeptLine {
  id: string;
  gatewayId: string;
  chatId: string;
  senderId: string;
  senderName?: string;
  text: string;
  at: number;
}

export interface KeptTalk {
  turns: readonly KeptTurn[];
  asks: readonly KeptAsk[];
  lines: readonly KeptLine[];
}

/** What a fill wrote, and from where: the line the log says. */
export interface FillReport {
  fromTurns: number;
  fromAsks: number;
  fromRooms: number;
  /** Episodes the logs held nothing of, and the messages read from their files. */
  fromVault: { episodes: number; messages: number };
  /** Rows of conversations deleted before, left out again. */
  leftOut: number;
  chats: number;
  days: number;
}

export interface FillDeps {
  archive: Pick<Archive, "said">;
  messages: MemoryMessagesPort;
  index: Pick<MemoryIndexPort, "lastEndedAt" | "spansIn">;
  vault: Vault;
  people: readonly Person[];
  timeZone: string;
}

/** The commands that end a conversation: where it is cut, never a line of it (`pipeline/archive-said.ts`). */
const ENDING = /^\/(?:new|reset)(?:@\S+)?(?:\s|$)/i;

export async function fillArchive(deps: FillDeps, kept: KeptTalk): Promise<FillReport> {
  const report: FillReport = { fromTurns: 0, fromAsks: 0, fromRooms: 0, fromVault: { episodes: 0, messages: 0 }, leftOut: 0, chats: 0, days: 0 };
  const rooms = new Set(kept.lines.map((line) => memoryChatKey(line.gatewayId, line.chatId)));
  const kindOf = (gatewayId: string, chatId: string): ChatType => (rooms.has(memoryChatKey(gatewayId, chatId)) ? "group" : "dm");
  // The chats and days written to, for the line the log says.
  const chats = new Set<string>();
  const days = new Set<string>();
  const wrote = (id: number | null, where: { gatewayId: string; chatId: string; at: number }) => {
    if (id === null) return 0;
    chats.add(memoryChatKey(where.gatewayId, where.chatId));
    days.add(localTime(where.at, deps.timeZone).day);
    return 1;
  };

  // The logs' rows in one commit: a commit a row was most of what a fill cost.
  deps.messages.inOneWrite(() => {
    for (const line of kept.lines) {
      report.fromRooms += wrote(deps.archive.said({ gatewayId: line.gatewayId, chatId: line.chatId, chatType: "group", at: line.at, source: messageSource(line.gatewayId, line.chatId, line.id), text: line.text, by: { person: line.senderId, ...(line.senderName ? { name: line.senderName } : {}) } }), line);
    }
    for (const turn of kept.turns) {
      const chatType = kindOf(turn.gatewayId, turn.chatId);
      // A group's people are the room's lines, once each; a direct chat's are its turns' questions, as they were recorded.
      if (chatType === "dm" && turn.senderId && turn.prompt.trim() && !ENDING.test(turn.prompt.trim())) {
        const source = turn.messageId ? messageSource(turn.gatewayId, turn.chatId, turn.messageId) : turnSource(turn.id, "prompt");
        report.fromTurns += wrote(deps.archive.said({ gatewayId: turn.gatewayId, chatId: turn.chatId, chatType, at: turn.startedAt, source, text: turn.prompt, by: { person: turn.senderId }, with: turn.agentId }), { ...turn, at: turn.startedAt });
      }
      report.fromTurns += wrote(deps.archive.said({ gatewayId: turn.gatewayId, chatId: turn.chatId, chatType, at: turn.endedAt, source: turnSource(turn.id, turn.kind), text: turn.reply, by: { agent: turn.agentId } }), { ...turn, at: turn.endedAt });
    }
    for (const ask of kept.asks) {
      const text = `Asked by ${ask.by ?? "another agent"}: ${ask.task.trim()}\n\n${ask.answer}`;
      report.fromAsks += wrote(deps.archive.said({ gatewayId: ask.gatewayId, chatId: ask.chatId, chatType: kindOf(ask.gatewayId, ask.chatId), at: ask.endedAt, source: turnSource(ask.id, "ask"), text, by: { agent: ask.agentId }, ...(ask.by ? { with: ask.by } : {}) }), { ...ask, at: ask.endedAt });
    }
  });

  for (const { chat } of deps.messages.chatsUncut(Number.MAX_SAFE_INTEGER)) {
    const rows = deps.messages.uncut(chat, Number.MAX_SAFE_INTEGER);
    const deleted = await deletedUpTo(deps.vault, chat);
    const ended = deps.index.lastEndedAt(chat);
    const spans = deleted === null ? [] : deps.index.spansIn(chat, rows[0]?.at ?? 0, deleted);
    const gone = deleted === null ? [] : rows.filter((row) => row.at <= deleted && !spans.some((span) => row.at >= span.startedAt && row.at <= span.endedAt + WITHIN_THE_SECOND_MS));
    deps.messages.inOneWrite(() => {
      report.leftOut += deps.messages.deleteIds(gone.map((row) => row.id));
      if (ended !== null) adoptFiled(deps, chat, rows.filter((row) => !gone.includes(row)));
    });
  }

  for (const { id } of episodeFiles(deps.vault)) {
    if (deps.messages.ofEpisode(id).length) continue;
    const episode = await readEpisode(deps.vault, id);
    if (!episode) continue;
    const transcript = episode.transcript || (await archivedTranscript(deps.vault, id));
    const filed = deps.messages.inOneWrite(() => fileTranscript(deps, episode, transcript));
    if (filed === 0) continue;
    report.fromVault.episodes += 1;
    report.fromVault.messages += filed;
    chats.add(episode.chat);
    days.add(episode.day);
  }
  report.chats = chats.size;
  report.days = days.size;
  return report;
}

/** A compacted episode's transcript, from the copy kept before it was compacted; empty when there is none. */
async function archivedTranscript(vault: Vault, id: string): Promise<string> {
  try {
    const parsed = parseEpisode(gunzipText(await readFileBytes(vault.archive(id))), id);
    return "problem" in parsed ? "" : parsed.transcript;
  } catch {
    return "";
  }
}

/** An episode's transcript, a message a row, filed into it. Each by the time its line says, on the episode's day. */
function fileTranscript(deps: FillDeps, episode: Episode, transcript: string): number {
  const said = messagesOfTranscript(transcript);
  // A chat key is `<gatewayId>:<chatId>`, a gateway `<platform>:<name>`; a conversation saved over MCP is gateway `mcp`.
  const gateway = episode.chat.startsWith("mcp:") ? "mcp" : episode.chat.split(":").slice(0, 2).join(":");
  const ids: number[] = [];
  // The day's midnight found once: finding each line's moment by the clock's own walk took a minute of a start.
  const midnight = atLocal(episode.day, "00:00", deps.timeZone);
  for (const [n, message] of said.entries()) {
    // The minutes a transcript keeps, and the order: two messages in one minute keep theirs by a millisecond.
    const [hours = 0, minutes = 0] = message.time.split(":").map(Number);
    const at = midnight + (hours * 60 + minutes) * 60_000 + n;
    const agent = episode.agents.includes(message.name);
    const id = deps.messages.append(
      { chat: episode.chat, gateway, kind: episode.kind === "group" ? "group" : "dm", day: episode.day, at, sender: message.name, agent, ...(agent ? {} : { name: message.name }), text: message.text, source: `vault:${episode.id}:${n}` },
      ftsDoc({ body: message.text }),
    );
    if (id !== null) ids.push(id);
  }
  deps.messages.markCut(ids, episode.id);
  return ids.length;
}
