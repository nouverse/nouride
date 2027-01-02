/**
 * A chat its platform gave another id, moved: what is kept of it under the id it had is kept under the one it has. A
 * Telegram group that becomes a supergroup goes on as it was: the same conversation, settings, schedules and memory.
 *
 * Until this has run the chat is filed under the id it had, and the connection reads the two as one (`MovedChats`).
 * So nothing is moved under a daemon at work, where a turn, a question or a queue holds the id it began with: it is
 * moved at the start after, before anything is read from it.
 *
 * In order, for each move with something left to do:
 *
 * 1. Every row that names the chat, the daemon's own states among them, and which id it is filed under: one
 *    transaction, all of it or none (`db/chat-move.ts`). Left undone, the chat goes on under its old id as before.
 * 2. What lies beside the database and is kept by the chat's id: its files, its tools' long output, its notes.
 * 3. The memory vault, which the index is rebuilt from.
 * 4. What the config names it in: where alerts go, and the chats an agent is bound to, before the packs load.
 *
 * Each step finds nothing once it is done, so a start that stopped halfway, or a file that could not be read or written,
 * is taken up by the next start. None stops this one. And once the rows have moved, what fails holds back nothing else:
 * the chat goes by its new id then, and a binding left under the old one binds nobody.
 */

import { dirname, ensureDir, entriesIn, isThere, join, parseToml, removeEmptyDir, renamePath, type SqliteDb } from "@nouride/runtime";
import { isPackName } from "@nouride/persona";
import { createLogger, sessionIdFor, type GlobalConfig } from "@nouride/shared";
import type { StateRows } from "@/commons/daemon-state.store.ts";
import { moveChatInState } from "@/commons/daemon-state-chats.ts";
import { conversationsIn, moveChatRows } from "@/db/chat-move.ts";
import { attachmentsOf } from "@/modules/attachments/store.ts";
import { editDaemonConfig, editPackFile } from "@/modules/config/config-file.ts";
import { upsertTomlTable } from "@/modules/config/edit.ts";
import type { ChatMovesPort, PlatformMove } from "@/modules/gateways/chat-moves.store.ts";
import { spillFolder } from "@/modules/llm/spill.ts";
import { applyVaultRename, planVaultRename, vaultAt, type ChatRename } from "@/modules/memory/index.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import type { KeptFolders } from "./kept-folders.ts";
import { MovedPaths } from "./moved-paths.store.ts";

const log = createLogger("daemon");

interface MoveInput {
  config: GlobalConfig;
  configPath: string;
  db: SqliteDb;
  state: StateRows;
  moves: ChatMovesPort;
  kept: Pick<KeptFolders, "attachments" | "toolOutput">;
}

/** Move what is kept of every chat that has another id now. Answers how many were finished. */
export async function carryMovedChats(input: MoveInput): Promise<number> {
  let finished = 0;
  for (const move of input.moves.unfinished()) {
    const at = { platform: move.platform, from: move.from, to: move.to };
    try {
      const rows = input.db.transaction(() => {
        moveChatInState(input.state, move);
        input.moves.filedUnderNew(move);
        return moveChatRows(input.db, move);
      });
      const left: string[] = [];
      for (const step of stepsOf(input, move)) await step().catch((err: unknown) => left.push(String(err)));
      if (left.length > 0) throw new Error(left.join("; "));
      input.moves.finished(move);
      finished += 1;
      log.info("what is kept of a chat was moved to the id it has now", { ...at, rows });
    } catch (err) {
      log.error("what is kept of a chat could not all be moved to the id it has now: it is tried again at the next start", { ...at, error: String(err) });
    }
  }
  return finished;
}

/** Memory's key of the chat, on any of its platform's connections. */
function chatRenamed({ platform, from, to }: PlatformMove): ChatRename {
  return (chat) => (chat.startsWith(`${platform}:`) && chat.split(":").slice(2).join(":") === from ? `${chat.slice(0, -from.length)}${to}` : chat);
}

/** Everything beside the database, a step for each thing that is moved by itself. */
function stepsOf(input: MoveInput, move: PlatformMove): (() => Promise<void>)[] {
  return [
    ...whoTalked(input, move.platform, move.to).flatMap((who) => filesOf(input, move, who)),
    async () => applyVaultRename(await planVaultRename(vaultAt(input.config.memory.dir), chatRenamed(move))),
    () => renameInConfig(input, move),
  ];
}

/**
 * What an agent has on disk for its conversation in the chat: the files sent there and its tools' long output, each in
 * a folder named after the conversation, and its notes. The rows that name a file there are renamed before its folder
 * is, so a folder still under the old id is the sign of a move that stopped.
 */
function filesOf({ config, db, kept }: MoveInput, { from, to }: PlatformMove, { agentId, gatewayId }: Omit<Conversation, "chatId">): (() => Promise<void>)[] {
  const [was, now] = [from, to].map((chatId) => ({ agentId, gatewayId, chatId })) as [Conversation, Conversation];
  const folder = (folderOf: (key: Conversation) => string) => async () => {
    const [old, own] = [folderOf(was), folderOf(now)];
    if (!isThere(old)) return;
    new MovedPaths(db).rename(old, own);
    moveInto(old, own);
  };
  return [
    folder((key) => attachmentsOf(kept.attachments, key)),
    folder((key) => spillFolder(kept.toolOutput, { agentId, sessionId: sessionIdFor(key) })),
    () => new NotesStore(join(config.daemon.dataDir, "notes")).moveChat(was, now),
  ];
}

interface Conversation {
  agentId: string;
  gatewayId: string;
  chatId: string;
}

/**
 * Whose files and notes to look for: of who has a conversation in the chat, and of each agent there is on each of the
 * platform's connections, whose notes are kept for longer than a conversation nobody goes on with.
 */
function whoTalked({ config, db }: MoveInput, platform: string, chatId: string): Omit<Conversation, "chatId">[] {
  const connections = config.gateways.filter((gateway) => gateway.platform === platform);
  const may = packsOf(config).flatMap((agentId) => connections.map(({ id }) => ({ agentId, gatewayId: id })));
  return [...new Map([...conversationsIn(db, platform, chatId), ...may].map((one) => [`${one.agentId} ${one.gatewayId}`, one])).values()];
}

/** The agents there are, by their packs' folders: none of them has loaded yet. */
const packsOf = ({ daemon: { agentsDir } }: GlobalConfig): string[] => entriesIn(agentsDir).filter((entry) => entry.isDirectory && isPackName(entry.name)).map((entry) => entry.name);

/** A folder's files in another, each under its own name: one that is there by that name already is the same file, and stays. */
function moveInto(from: string, to: string): void {
  if (!isThere(to)) {
    ensureDir(dirname(to));
    renamePath(from, to);
    return;
  }
  for (const entry of entriesIn(from)) {
    const [one, there] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory) moveInto(one, there);
    else if (!isThere(there)) renamePath(one, there);
  }
  removeEmptyDir(from);
}

/** The chat by its new id in `config.toml` and in every pack: each that can be written, and throws with the others. */
async function renameInConfig({ config, configPath }: MoveInput, move: PlatformMove): Promise<void> {
  const written = async (path: string, edit: () => Promise<{ ok: boolean }>) => ((await edit().catch(() => ({ ok: false }))).ok ? [] : [path]);
  const packs = packsOf(config).map((agentId) => join(config.daemon.agentsDir, agentId, "config.toml"));
  const inPack = async (path: string) => (isThere(path) ? editPackFile({ path, edit: (source) => bindingsMoved(source, move), reload: async () => {} }) : { ok: true });
  const unwritten = [
    await written(configPath, () => editDaemonConfig(configPath, config, (source) => alertsMoved(source, move))),
    ...(await Promise.all(packs.map((path) => written(path, () => inPack(path))))),
  ].flat();
  if (unwritten.length > 0) throw new Error(`could not be written: ${unwritten.join(", ")}`);
}

/** The daemon's config with the chat its alerts go to under its new id; the same text where that is another chat. */
export function alertsMoved(source: string, { platform, from, to }: PlatformMove): string {
  const alerts = parseToml<{ alerts?: { gateway?: unknown; chat_id?: unknown } }>(source).alerts;
  if (typeof alerts?.gateway !== "string" || !alerts.gateway.startsWith(`${platform}:`) || alerts.chat_id !== from) return source;
  return upsertTomlTable(source, "alerts", { chat_id: to });
}

/** A pack's config with each chat it is bound to (`[channels]`) under the id it has now; the same text where it names none. */
export function bindingsMoved(source: string, { platform, from, to }: PlatformMove): string {
  const channels = parseToml<{ channels?: Record<string, unknown> }>(source).channels ?? {};
  const moved = Object.entries(channels).flatMap(([gatewayId, chats]) =>
    gatewayId.startsWith(`${platform}:`) && Array.isArray(chats) && chats.includes(from) ? [[gatewayId, [...new Set(chats.map((chat: unknown) => (chat === from ? to : chat)))]] as const] : [],
  );
  return moved.length > 0 ? upsertTomlTable(source, "channels", Object.fromEntries(moved) as Record<string, string[]>) : source;
}
