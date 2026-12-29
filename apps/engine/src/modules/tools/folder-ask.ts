/**
 * An agent asks for a folder outside its own: by its file tools, when one is refused at a path there, and by `folder`,
 * when a command of its was. One question for the call, naming each folder it needs (the repository's root where a
 * path is in one), never one per file: "Nouva asks to read and write /home/peb/projects." Asked at every level,
 * `trusted` too, and answered by an admin (`HardlineClass` `folder`), wherever approvals are answered. A yes gives
 * exactly the folders that question named, and only where the answer found is that question's own; the agent then
 * makes its call again, which is gated as any call is. A no is not asked again in the conversation.
 *
 * Before, a refused path told the agent to read it with `exec`, which met the same wall where the agent is its own
 * user, and the agent then wrote the person paragraphs on how to change the folder's permissions.
 */

import { lookedUpWithin, resolveWithin } from "@nouride/runtime";
import type { ApprovalRequest, Tool, ToolContext, ToolResult } from "@nouride/shared";
import type { Folders } from "@/modules/setup/folders.ts";
import type { FolderAccess } from "@/modules/setup/folder-words.ts";
import { askSentence, refusalOf } from "@/modules/setup/folder-words.ts";
import { expandAgentHome, rootsFor } from "./builtins/files.ts";

/** How long a person's no stands in a chat: a conversation's day. */
const DENIAL_HOLDS_MS = 24 * 60 * 60_000;
/** The most paths outside its folders one call may ask about: each is looked up by the root helper before its gate. */
const MOST_PATHS = 3;
/** How long a lookup is kept: the gate and the call it lets through ask about the same path, a moment apart. */
const LOOK_HOLDS_MS = 30_000;
const LOOKS_KEPT = 256;
/** How long a path a call names may take to look up before the call is refused: a drive there may not be answering. */
const PATH_LOOKUP_MS = 3_000;

/** What an agent is told when a folder it was given opens for writing only after Nouride's restart. */
export const AFTER_RESTART = "Nothing more can be written there before then: end your turn with what you have done. Once Nouride is back you are told, and go on where you stopped.";

/** And at another agent's private folder, which is never given: what of it can be had. */
const COPY_INSTEAD = "For a copy of a file there, or of that agent's sign-in to a site, ask with `agent_copy`.";

/** What an agent is told once its folders are given: the call it asked with is still to be made, and is gated as any call is. */
const GO_ON = "This call has not run yet: make it again now.";

type FolderWant = { path: string; access: FolderAccess };
export type FolderQuestion = { folders: { folder: string; access: FolderAccess }[]; reason: string };

export interface FolderAsks {
  /**
   * The folder each path is in, looked up for `toAsk` before the gate (`Tool.beforeGate`), never holding anything else
   * up while the root helper looks: a mount that hangs held every conversation for as long as the lookup waited.
   */
  prepare(ctx: Pick<ToolContext, "agentId">, wants: readonly FolderWant[]): Promise<void>;
  /** The question for paths refused to the agent, or why none is asked: at once, from what `prepare` found. */
  toAsk(ctx: Pick<ToolContext, "agentId" | "gatewayId" | "chatId">, wants: readonly FolderWant[]): FolderQuestion | { refused: string };
  /**
   * The folders `question` names, given, where the answer the call carries (`ctx.approved`) is an admin's yes to that
   * very question: its agent, its class and its sentence. Said back in one line, or why not in one; `opens` where
   * Nouride's own service sees one read-only until the restart it has asked for.
   */
  give(ctx: ToolContext, question: FolderQuestion): Promise<{ ok: true; said: string; opens: boolean } | { ok: false; error: string }>;
  /** The call's context with the folders the agent's settings name now: one given earlier in the turn is in them. */
  current(ctx: ToolContext): ToolContext;
  /** Whether a path answered its lookup in time, asked without holding the daemon (`lookedUpWithin`). */
  answers(path: string): Promise<boolean>;
}

export interface FolderAsksDeps {
  folders: Pick<Folders, "look" | "add" | "nameOf" | "held">;
  /** The questions of this class a person said no to in a chat since then, by their sentence. */
  denied?: (gatewayId: string, chatId: string, sinceMs: number) => readonly string[];
  /** A question as it stands, by its id: what a yes is checked against. */
  approval: (id: string) => Pick<ApprovalRequest, "agentId" | "status" | "hardlineClass" | "reason"> | null;
  /** How a path is looked up off the daemon's thread. Absent: `realpath`, given `PATH_LOOKUP_MS`. */
  lookUp?: (path: string) => Promise<unknown>;
}

export function createFolderAsks(deps: FolderAsksDeps): FolderAsks {
  type Found = Awaited<ReturnType<FolderAsksDeps["folders"]["look"]>>;
  const looks = new Map<string, { at: number; found: Found }>();
  const keyOf = (agentId: string, want: FolderWant) => `${agentId}\u0000${want.access}\u0000${want.path}`;
  const known = (agentId: string, want: FolderWant): Found | null => {
    const kept = looks.get(keyOf(agentId, want));
    return kept && Date.now() - kept.at < LOOK_HOLDS_MS ? kept.found : null;
  };
  return {
    answers: (path) => lookedUpWithin(path, PATH_LOOKUP_MS, deps.lookUp),
    async prepare(ctx, wants) {
      if (new Set(wants.map((want) => want.path)).size > MOST_PATHS) return;
      await Promise.all(
        wants.map(async (want) => {
          if (known(ctx.agentId, want)) return;
          const found = await deps.folders.look(ctx.agentId, want.path, want.access);
          const key = keyOf(ctx.agentId, want);
          looks.delete(key);
          looks.set(key, { at: Date.now(), found });
          if (looks.size > LOOKS_KEPT) looks.delete(looks.keys().next().value!);
        }),
      );
    },
    toAsk(ctx, wants) {
      const paths = new Set(wants.map((want) => want.path));
      if (paths.size > MOST_PATHS) return { refused: `That call names ${paths.size} paths outside your folders: ask for the folder they are in with \`folder\` first.` };
      const folders: FolderQuestion["folders"] = [];
      for (const want of wants) {
        const found = known(ctx.agentId, want);
        // Looked up before the gate, always; not found here, it was not, and nothing is asked on a guess.
        if (!found) return { refused: `The folder ${want.path} is in was not looked up yet: make the same call again.` };
        if ("refused" in found) return { refused: refusalOf(found.error, want.path).kind === "private" ? `${found.error} ${COPY_INSTEAD}` : found.error };
        // One it reads and now writes too is asked for whole again, read and write.
        const access: FolderAccess = found.has === "write" || want.access === "write" ? "write" : "read";
        const same = folders.find((one) => one.folder === found.folder);
        if (same) same.access = same.access === "write" ? "write" : access;
        else folders.push({ folder: found.folder, access });
      }
      const name = deps.folders.nameOf(ctx.agentId);
      const reason = askSentence(name, folders);
      // A no to the question, or to one of its folders asked alone.
      const denied = deps.denied?.(ctx.gatewayId, ctx.chatId, Date.now() - DENIAL_HOLDS_MS) ?? [];
      const said = denied.includes(reason) ? folders : folders.filter((one) => denied.includes(askSentence(name, [one])));
      if (said.length > 0) {
        return { refused: `A person said no to ${said.map((one) => one.folder).join(" and ")} earlier in this conversation. Do without it, or ask them in words why it is needed.` };
      }
      return { folders, reason };
    },
    async give(ctx, question) {
      const answered = ctx.approved ? deps.approval(ctx.approved.id) : null;
      const theirs = answered?.status === "approved" && answered.agentId === ctx.agentId && answered.hardlineClass === "folder" && answered.reason === question.reason;
      if (!theirs) return { ok: false, error: "Nothing was given: no admin's yes to this question was found. Ask again." };
      const said: string[] = [];
      let opens = false;
      for (const { folder, access } of question.folders) {
        const given = await deps.folders.add({
          agentId: ctx.agentId,
          path: folder,
          access,
          actor: `agent:${ctx.agentId}`,
          details: { via: "folder", approval: ctx.approved!.id },
          ...(ctx.gatewayId && ctx.chatId ? { followUp: { gatewayId: ctx.gatewayId, chatId: ctx.chatId } } : {}),
        });
        if (!given.ok) return { ok: false, error: said.length > 0 ? `${said.join(" ")} ${given.error}` : `Nothing was given: ${given.error}` };
        said.push(given.said);
        opens ||= given.opens;
      }
      return { ok: true, said: said.join(" "), opens };
    },
    current(ctx) {
      const held = deps.folders.held(ctx.agentId);
      const write = held.write.filter((path) => !ctx.workspaceRoots.includes(path));
      const read = held.read.filter((path) => !(ctx.readOnlyRoots ?? []).includes(path));
      if (write.length === 0 && read.length === 0) return ctx;
      return {
        ...ctx,
        workspaceRoots: [...ctx.workspaceRoots, ...write],
        ...(ctx.ownFolders ? { ownFolders: [...ctx.ownFolders, ...write] } : {}),
        readOnlyRoots: [...(ctx.readOnlyRoots ?? []), ...read],
      };
    },
  };
}

/** Each path a file tool's call names, and whether it writes there: `read`'s `paths`, `glob`'s folder. */
const PATHS: Record<string, { keys: readonly string[]; access: FolderAccess }> = {
  read: { keys: ["path", "paths"], access: "read" },
  glob: { keys: ["path"], access: "read" },
  grep: { keys: ["path"], access: "read" },
  write: { keys: ["path"], access: "write" },
  edit: { keys: ["path"], access: "write" },
};

/** The file tools that ask for a folder when refused at one. */
export const ASKING_TOOLS: readonly string[] = Object.keys(PATHS);

/** The paths a file tool's call names, as given. */
function namedPaths(name: string, args: Record<string, unknown>): string[] {
  const of = PATHS[name];
  if (!of) return [];
  return of.keys.flatMap((key) => (typeof args[key] === "string" ? [args[key]] : Array.isArray(args[key]) ? (args[key] as unknown[]).filter((one): one is string => typeof one === "string") : []));
}

/**
 * The paths of a call that took too long to look up, from the lookup made before its gate (`lookedUpWithin`): kept by
 * the call, so its gate and its run refuse it at once and never look again on the daemon's own thread.
 */
const slowPaths = new Map<string, string[]>();

/**
 * The call's key: its id, or where it has none, its session, tool and paths. Without one a slow path was never kept, and
 * the gate and the run looked it up on the daemon's own thread all the same.
 */
const callKey = (name: string, args: Record<string, unknown>, ctx: ToolContext) => ctx.callId ?? `${ctx.sessionId}\u0000${name}\u0000${namedPaths(name, args).join("\u0000")}`;

/** Each path of the call looked up without holding the daemon, before anything here looks it up as it runs. */
async function lookUpLater(name: string, args: Record<string, unknown>, ctx: ToolContext, asks: FolderAsks): Promise<void> {
  const paths = namedPaths(name, args).filter((raw) => raw.trim());
  const answered = await Promise.all(paths.map((raw) => asks.answers(expandAgentHome(ctx, raw))));
  const slow = paths.filter((_, index) => !answered[index]);
  const key = callKey(name, args, ctx);
  if (slow.length > 0) slowPaths.set(key, slow);
  else slowPaths.delete(key);
  if (slowPaths.size > LOOKS_KEPT) slowPaths.delete(slowPaths.keys().next().value!);
}

/** Why a call is refused when a path it names did not answer its lookup; null where every path did. */
function tooSlow(name: string, args: Record<string, unknown>, ctx: ToolContext): string | null {
  const slow = slowPaths.get(callKey(name, args, ctx));
  return slow ? `\`${slow[0]}\` did not answer a lookup within ${PATH_LOOKUP_MS / 1000} seconds, or one beside it has not yet, so nothing was done with it: a drive there may not be answering.` : null;
}

/** The paths of a call that its agent's folders do not hold, as given. */
function outside(name: string, args: Record<string, unknown>, ctx: ToolContext): FolderWant[] {
  const of = PATHS[name];
  if (!of) return [];
  const given = namedPaths(name, args);
  const roots = rootsFor(ctx, of.access === "write" ? "write" : "read");
  const held = (raw: string) =>
    roots.some((root) => {
      try {
        resolveWithin(root, expandAgentHome(ctx, raw));
        return true;
      } catch {
        return false;
      }
    });
  return given.filter((raw) => raw.trim() && !held(raw)).map((path) => ({ path: expandAgentHome(ctx, path), access: of.access }));
}

/**
 * A file tool that, refused at a folder outside the agent's own, puts the question itself: on the fixed list for that
 * call, before anything the tool itself would ask, so the turn's approval asks it as any is asked. Answered yes, the
 * folders it named are given and the agent makes the call again; a path no folder can be asked for is refused with
 * why, in one sentence. A folder given earlier in the turn is the agent's for the rest of it.
 */
export function withFolderAsk(name: string, tool: Tool, asks: FolderAsks): Tool {
  return {
    ...tool,
    async beforeGate(args, given) {
      const ctx = asks.current(given);
      await lookUpLater(name, args, ctx, asks);
      if (tooSlow(name, args, ctx)) return;
      const wants = outside(name, args, ctx);
      if (wants.length > 0) await asks.prepare(ctx, wants);
      await tool.beforeGate?.(args, ctx);
    },
    fixedList(args, given) {
      const ctx = asks.current(given);
      if (tooSlow(name, args, ctx)) return null;
      const wants = outside(name, args, ctx);
      if (wants.length === 0) return tool.fixedList?.(args, ctx) ?? null;
      const question = asks.toAsk(ctx, wants);
      return "folders" in question ? { class: "folder", reason: question.reason } : null;
    },
    async execute(args, given): Promise<ToolResult> {
      const ctx = asks.current(given);
      const slow = tooSlow(name, args, ctx);
      if (slow) return { content: slow, isError: true };
      const wants = outside(name, args, ctx);
      if (wants.length === 0) return tool.execute(args, ctx);
      await asks.prepare(ctx, wants);
      const question = asks.toAsk(ctx, wants);
      const first = wants[0]!.path;
      if ("refused" in question) return { content: `${first} is outside your folders. ${question.refused}`, isError: true };
      // Asked of a person by `fixedList`; given here only on the yes to that question.
      if (!ctx.approved) return { content: `${first} is outside your folders. Ask for it with \`folder\`.`, isError: true };
      const answered = await asks.give(ctx, question);
      if (!answered.ok) return { content: answered.error, isError: true };
      return { content: `${answered.said} ${answered.opens ? AFTER_RESTART : GO_ON}`, isError: false, metadata: { folderGiven: true } };
    },
  };
}
