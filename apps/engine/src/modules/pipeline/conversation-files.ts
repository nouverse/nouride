/**
 * The files sent in a conversation, gone with it when it is deleted (`ENDS.delete` in `conversation-end.ts`): what its
 * agent was handed (`attachments/store.ts`), the copy of each in the folder of an agent on a coding CLI
 * (`attachments/agent-folder.ts`), what the dashboard uploaded, and the chat's list of them.
 *
 * In two steps. What is there is taken stock of first, in one go and before the conversation's turn is stopped: a
 * message that waited behind that turn is answered still, and its files come while this conversation is being deleted.
 * They are removed last, when nothing of the conversation itself names them any more.
 *
 * A file something else names stays: another conversation, a schedule, a mission and its brief, an artifact. The name
 * looked for is the start of the one it is stored by, which no other file has (`AttachmentStore.store`), and never its
 * whole path: the same file is written as the store's path, as that of its copy in the agent's folder, and from a page
 * as `../../attachments/…`. Where one of the places cannot be read nothing is removed, and the files go with their age.
 *
 * In a chat with several of our agents the list of files is everybody's: what it names stays until the last
 * conversation there is deleted, or the dashboard's room.
 */

import { basename, closeBeneath, join, listDir, namesIn, openBeneath, readBeneath, readBeneathLater, wordsHeldAsAgent } from "@nouride/runtime";
import { privateWorkspace } from "@nouride/persona";
import { createLogger, ToolError, type SessionKey } from "@nouride/shared";
import { removeCopies } from "@/modules/attachments/agent-folder.ts";
import { ownAttachmentRefs } from "@/modules/attachments/chat-attachments.store.ts";
import type { KeptFile } from "@/modules/attachments/store.ts";
import { ownFolderOf } from "@/modules/missions/worktree.ts";
import { looksBinary } from "@/modules/tools/builtins/document-kind.ts";
import type { PipelineDeps } from "./deps.ts";
import type { FilesChat } from "./named-files.store.ts";

const log = createLogger("pipeline.conversation-files");

/**
 * The start of a stored file's name: an agent's own copy of another's file has the room's in front (`copyFor`), and is
 * a file of its own. And an upload's, by its id.
 */
const NAME = /(?:room-[0-9a-f]{12}-)?\d{6}-[0-9a-f]{4}-\d{2}-|up_[0-9a-f]{20}-/g;

/** What a file is known by wherever it is written down: from before a stored file had a name of its own, its place. */
function nameOf(path: string): string {
  const name = basename(path).match(NAME)?.[0];
  return name && basename(path).startsWith(name) ? name : path.split("/").slice(-3).join("/");
}

/** Which of these names any text it is shown holds. */
class Sought {
  readonly found = new Set<string>();
  private readonly places: string[];

  constructor(readonly names: ReadonlySet<string>) {
    this.places = [...names].filter((name) => name.includes("/"));
  }

  readonly in = (text: string): void => {
    for (const [name] of text.matchAll(NAME)) if (this.names.has(name)) this.found.add(name);
    for (const place of this.places) if (text.includes(place)) this.found.add(place);
  };
}

/** What a deleted conversation leaves to be removed, as it was when it ended. */
interface Stock {
  chat: FilesChat;
  /** The agent whose conversation ended; none for a whole room. */
  agentId?: string;
  /** Another conversation is in the chat still, so what was said there is not gone. */
  goesOn: boolean;
  files: KeptFile[];
  uploads: string[];
}

type Deps = Pick<PipelineDeps, "config" | "gateways" | "rooms" | "inbox" | "notes"> & Required<Pick<PipelineDeps, "attachments" | "attachmentIndex" | "uploads" | "namedFiles">>;

export class ConversationFiles {
  constructor(
    private readonly deps: Deps,
    private readonly isGroup: (gatewayId: string, chatId: string) => boolean,
    private readonly platformOf: (gatewayId: string) => string,
  ) {}

  /** The files of a conversation that ends now; what it answers removes them. */
  ofConversation({ agentId, gatewayId, chatId }: SessionKey, sessionId: string): () => Promise<void> {
    const chat = this.chatOf(gatewayId, chatId, this.isGroup(gatewayId, chatId));
    const goesOn = (this.deps.rooms?.get(gatewayId, chatId) ?? null) !== null || this.deps.namedFiles.goesOn(chat, sessionId);
    if (goesOn) return () => this.remove({ chat, agentId, goesOn, files: this.deps.attachments.takeStock([{ agentId, gatewayId, chatId }]), uploads: [] });
    const { stock } = this.takeAll(chat);
    return () => this.remove({ ...stock, agentId });
  }

  /** Every file sent in a dashboard's room, whoever it was sent to, removed after the room; how many its list had. */
  async ofRoom(gatewayId: string, chatId: string): Promise<number> {
    const { stock, listed } = this.takeAll(this.chatOf(gatewayId, chatId, true));
    await this.remove(stock);
    return listed;
  }

  /** A chat nobody is in any more: its list, but for what came with a message that still waits, and every agent's files. */
  private takeAll(chat: FilesChat): { stock: Stock; listed: number } {
    const { attachments, attachmentIndex, inbox, uploads } = this.deps;
    const waiting = chat.gatewayIds.flatMap((id) => inbox?.queuedIn(id, chat.chatId) ?? []).flatMap((envelope) => ownAttachmentRefs(envelope));
    const rows = attachmentIndex.deleteForChat({ gateway: chat.platform, gatewayId: chat.gatewayIds[0]!, chatId: chat.chatId, chatType: chat.group ? "group" : "dm" }, waiting);
    const connections = [...new Set([...chat.gatewayIds, ...rows.map((row) => row.gatewayId)])];
    const files = attachments.takeStock(attachments.agents().flatMap((agentId) => connections.map((gatewayId) => ({ agentId, gatewayId, chatId: chat.chatId }))));
    const sent = rows.flatMap(({ handle }) => (handle?.url && uploads.holds(handle.url) ? [handle.url] : []));
    return { stock: { chat, goesOn: false, files, uploads: sent }, listed: rows.length };
  }

  private chatOf(gatewayId: string, chatId: string, group: boolean): FilesChat {
    const platform = this.platformOf(gatewayId);
    const { config, gateways } = this.deps;
    const others = group ? [...gateways.keys(), ...config.gateways.map((one) => one.id)].filter((id) => this.platformOf(id) === platform) : [];
    return { platform, chatId, group, gatewayIds: [...new Set([gatewayId, ...others])] };
  }

  /** What nothing names any more, off the disk. Never throws: the conversation is deleted by now. */
  private async remove(stock: Stock): Promise<void> {
    const { attachments, config, uploads } = this.deps;
    if (stock.files.length + stock.uploads.length === 0) return;
    try {
      const named = await this.named(stock);
      const files = stock.files.filter(({ path }) => !named.has(nameOf(path)));
      await removeCopies(files, (agentId) => privateWorkspace(config.daemon.workspaceDir, agentId));
      attachments.remove(files);
      uploads.remove(stock.uploads.filter((path) => !named.has(nameOf(path))).map((url) => ({ url })));
      log.info("a deleted conversation's files are gone", { files: files.length, still_named: stock.files.length - files.length });
    } catch (err) {
      log.warn("a deleted conversation's files stay until their age takes them: what else names them could not be read", { files: stock.files.length, error: String(err) });
    }
  }

  /** The names among these files' that something else still holds. */
  private async named(stock: Stock): Promise<ReadonlySet<string>> {
    const { config, namedFiles, notes } = this.deps;
    const sought = new Sought(new Set([...stock.files.map(({ path }) => path), ...stock.uploads].map(nameOf)));
    const gone = stock.goesOn ? null : stock.chat;
    for (const read of [(after: number) => namedFiles.contexts(after), (after: number) => namedFiles.turns(after), (after: number) => namedFiles.lines(after, gone)]) {
      for (let page = read(0); page.length > 0; page = read(page.at(-1)!.at)) {
        for (const { text } of page) sought.in(text);
        await breathe();
      }
    }
    const missions = namedFiles.missions();
    for (const text of [...namedFiles.rest(stock), ...missions.map((one) => one.text), ...(notes?.written() ?? [])]) sought.in(text);
    // By their folders: an agent whose pack does not load has its artifacts still.
    const folders = join(config.daemon.workspaceDir, "private");
    const agents = namesIn(folders);
    if (!agents) throw new Error(`${folders} could not be read`);
    for (const agentId of agents) {
      const own = privateWorkspace(config.daemon.workspaceDir, agentId);
      const briefs = missions.filter((one) => one.agentId === agentId).flatMap(({ id }) => filesIn(ownFolderOf(own, id)));
      for (const { path, closed } of [...filesIn(join(own, "artifacts"), true), ...briefs]) await (closed ? throughClosed(path, agentId, sought) : through(path, own, agentId, sought));
    }
    return sought.found;
  }
}

const breathe = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * The files of a folder, and with `deep` of the folders in it: no link, no hidden folder, none of a package's own. A
 * folder the daemon may not list stands for what is in it, `closed`.
 */
function filesIn(folder: string, deep = false): { path: string; closed: boolean }[] {
  if (namesIn(folder) === null) return [{ path: folder, closed: true }];
  return listDir(folder).flatMap(({ name, isFile, isDirectory }) => {
    if (isFile) return [{ path: join(folder, name), closed: false }];
    return deep && isDirectory && !name.startsWith(".") && name !== "node_modules" ? filesIn(join(folder, name), true) : [];
  });
}

/** A folder its agent keeps to itself, looked through as that agent. One neither may open could name anything: nothing is removed then. */
async function throughClosed(folder: string, agentId: string, sought: Sought): Promise<void> {
  const held = await wordsHeldAsAgent(agentId, folder, [...sought.names]);
  if (held === null) throw new Error(`${folder} could not be read`);
  sought.in(held);
}

/** So much of a file is read at once. The next piece begins `OVERLAP` before this one ends: a name on the border is whole in one. */
const PIECE = 1024 * 1024;
const OVERLAP = 512;
const HEAD = 4096;

/**
 * A file of an agent's, looked through a piece at a time: it names nothing where it is no text, or gone by now. One its
 * agent keeps to itself is looked through as that agent. One neither may open is a page nobody can be shown.
 */
async function through(path: string, own: string, agentId: string, sought: Sought): Promise<void> {
  let opened: ReturnType<typeof openBeneath>;
  try {
    opened = openBeneath([own], path);
  } catch (err) {
    if (!(err instanceof ToolError)) throw err;
    return sought.in((await wordsHeldAsAgent(agentId, path, [...sought.names])) ?? "");
  }
  if (typeof opened === "string") return;
  try {
    if (looksBinary(readBeneath(opened, 0, Math.min(HEAD, opened.size)))) return;
    const decoder = new TextDecoder();
    for (let at = 0; at < opened.size; at += PIECE - OVERLAP) sought.in(decoder.decode(await readBeneathLater(opened, at, PIECE)));
  } finally {
    closeBeneath(opened);
  }
}
