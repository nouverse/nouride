/**
 * Nouride's tools, lent to an external agent's CLI over MCP while its turn runs: every tool the agent's own toolset
 * holds, and the agent's MCP servers from its library, proxied, their credentials staying in the daemon. What the CLI
 * has no way to do itself (ask another agent, search what the household remembers, keep the conversation's plan and
 * notes, schedule, a mission's own tools), and Nouride's own shell, files and web beside the CLI's (`BESIDE_ITS_OWN`).
 *
 * Each call runs as one of the turn's own: the turn's toolset, so the per-agent tool choice holds and a mission's
 * tools are there only in a mission; the executor's own `ToolCaller`, so the gate, the approval, the second look and
 * the audit are the ones any call meets. A CLI's session gets a token when it opens (`session/new`'s `mcpServers`),
 * good for that conversation of that agent — or, for a CLI that reads its MCP headers from its environment, the
 * agent's own token, in that environment, and the conversation named beside it. A call that arrives while no turn of
 * that conversation runs is refused: there is nothing to answer it as.
 *
 * Each is derived from the install's own key (`lentToolsKey`), so a conversation's token and name are the same after a
 * restart. Antigravity names a lent tool by its server's name and settings: a session resumed after a restart with a new
 * token had its tools renamed, called them by the old names in its history, was told there was no such tool, and said
 * Nouride's tools were gone until the conversation began again. For the same reason its server is named for the
 * conversation (`serverName`).
 */

import { deriveKey, fileExistsSync, join, randomBytes, readBytesSync, writeBytesSync } from "@nouride/runtime";
import type { ToolDefinition, ToolResult } from "@nouride/shared";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import { MAX_TOOL_RESULT_TOKENS, type ExecutorDeps, type TurnRequest } from "@/modules/llm/executor/types.ts";
import { FOREGROUND_WAIT_MS } from "@/modules/tools/builtins/wait-then-move.ts";
import { foldDefinitions, openFolded, retiredToolAnswer, unfoldCall } from "@/modules/tools/fold.ts";
import { isMcpToolName } from "@/modules/tools/mcp-tools.ts";
import { maskedArguments } from "./kept-masked.ts";

/**
 * Nouride's own shell, files and web, lent beside the ones a CLI has of its own. They were left out as what the CLI
 * does as well itself, and it does not: a credential kept for some commands is handed to a command by `exec` alone (a
 * CLI's process starts with those kept for every command and no other), and so is a credential sent in chat; a job or
 * a service that outlives the turn and wakes the agent is the daemon's; `session` holds a program that asks something
 * back; `web_search` asks the service this install is set up with, by a key the daemon holds; and each of them masks
 * what it hands back and is held to the roots, the blocked patterns and the approval level the agent's pack names. An
 * agent moved from a model to a coding CLI kept its bindings and its switches, and none of them did anything.
 */
const BESIDE_ITS_OWN = ["exec", "session", "read", "write", "edit", "glob", "grep", "web_fetch", "web_search"];

/**
 * The built-ins a CLI is lent: Nouride's own reach, and its shell, files and web (`BESIDE_ITS_OWN`). Every one, since
 * the daemon's own update is a command of the lent `nouride` tool (which waits for the CLI's turn to end). Of `work`,
 * its `status` stays a Nouride agent's: it reports the Nouride model's session, none of it the CLI's, so a lent call
 * is told so (`work.ts`).
 */
const LENT = new Set([
  "ask_agent",
  // The agents its situation does not name: found here, asked with `ask_agent`.
  "agent_search",
  "delegate",
  "memory",
  "memory_analyze",
  "memory_write",
  "person",
  "notes",
  "schedule",
  "mission",
  "work",
  "send",
  "ask_choice",
  // Its own model and effort (0.8.7): asked to think harder, a CLI agent had no way to — its config is not its user's.
  "agent_configure",
  // Its own persona (0.8.8): the pack is the daemon's, so a change it proposes goes to an admin, as an internal agent's does.
  "persona",
  // Its own skill roots (0.8.24), asked of an admin as its persona is: the pack is the daemon's to write.
  "skill_root",
  // A folder outside its own: its CLI's own tools meet the operating system there, and only Nouride can let it in.
  "folder",
  // Another agent's sign-in or file, as a copy: the other's private folder is closed to its CLI, and the asking is Nouride's.
  "agent_copy",
  // What a Nouride agent did that a CLI could not (0.8.11, §C.5). A new agent's pack and a skill in the one pool are the
  // daemon's files: a skill a CLI wrote in its own skills folder was its alone — not on the Skills tab, not checked as a
  // draft, in no other agent's pool. The hubs' queue is the daemon's; a credential sent in chat is in the daemon's memory, never the CLI's; and the index of
  // the conversation's files is the daemon's. Each is lent only where the agent's own toolset holds it.
  "agent_create",
  "skill_write",
  "skill_search",
  "skill_install",
  "secret_save",
  "attachment_read",
  // Nouride's own command line, lent as the rest are: where the agent's own toolset holds it. It was the orchestrator's
  // alone, and the tool switched on for any other agent on a coding CLI did nothing, with the skill that needs it shown
  // as on. Its restart and its update wait for the turn that asked to end, what would stop the CLI under its own turn
  // the tool holds to that end, and the programs every agent runs stay the orchestrator's, whichever agent asks
  // (`tools/builtins/nouride-cli.ts`).
  "nouride",
  // A later word to the agent that asked (`pipeline/ask-update.ts`), held by an asked turn's toolset alone. Left out, an
  // agent on a coding CLI asked to send one answered that the tool was not there, and stopped.
  "tell_asker",
  ...BESIDE_ITS_OWN,
]);

/** Whether a CLI is lent this tool of Nouride's. */
export const lends = (name: string): boolean => LENT.has(name) || isMcpToolName(name);

export interface Session {
  agentId: string;
  key: string;
}

/**
 * How long a lent call waits on a person's answer to its approval before it is answered itself: what `ask_agent` and
 * `delegate` give work they handed over, for the same reason. A coding CLI's MCP client gives one call 60 seconds by
 * default. A question still open then left the CLI telling its model the call had timed out, the model free to try
 * again and be asked again, and the first question's yes running the tool with nobody to read what it said.
 */
const APPROVAL_WAIT_MS = FOREGROUND_WAIT_MS;

/** Where a CLI that reads its MCP headers from its environment (`mcpEnvHeaders`) finds the agent's token. */
const MCP_TOKEN_ENV = "NOURIDE_MCP_TOKEN";
/** The header naming the conversation beside an agent's token: nothing without the token, so in the open. */
export const CONVERSATION_HEADER = "x-nouride-conversation";

interface Running {
  req: TurnRequest;
  caller: ToolCaller;
  /** Its CLI sends every lent schema with each request (`CliRow.mcpEverySchema`): it is listed the tools folded. */
  folded: boolean;
}

/**
 * What a lent call made that a dashboard page follows: a page of its own (`ToolResult.page`), a change to what the
 * person has open (`ToolResult.liveEdit`). A model of ours has them written on its call's `tool_done` by the executor;
 * a CLI's steps are its own to say (`UpdateReader`), and its result went back over MCP with neither. Asked to change
 * the automation open on a page, an agent on a coding CLI answered that it was drawn there, and nothing was drawn.
 */
export interface LentMade {
  page?: string;
  liveEdit?: string;
}

/** The key's file, in the data folder, which no agent reads: outside the database, so no snapshot or export carries it. */
const KEY_FILE = ".lent-tools-key";

/** The install's key for the lent tools' tokens: read, or made once, readable by the daemon's own user alone. */
export function lentToolsKey(dataDir: string): Uint8Array {
  const path = join(dataDir, KEY_FILE);
  if (fileExistsSync(path)) {
    const kept = readBytesSync(path);
    if (kept.length >= 32) return kept;
  }
  const key = new Uint8Array(randomBytes(32));
  writeBytesSync(path, key, 0o600);
  return key;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * The lent tools whose call is the agent's own work, taken as it was given: a command, and a file's path and content,
 * which its CLI's own shell and file tools write the same. Every other tool keeps or sends the words it is handed, and
 * is handed them masked (`maskedArguments`).
 */
const AS_GIVEN = new Set(["exec", "session", "read", "write", "edit", "glob", "grep"]);

export class LentTools {
  /**
   * `key`: the install's (`lentToolsKey`). None, a test's: each token is random, for this object's life.
   * `known`: every credential an agent's CLI could have met, by name (`kept-masked.ts`), read at each call.
   */
  constructor(
    private readonly key?: () => Uint8Array | undefined,
    private readonly known?: (agentId: string) => Record<string, string>,
  ) {}

  /** A token or name for one use and one owner: the same for them at every start where the key is kept. */
  private derived(use: string, owner: string): string {
    const key = this.key?.();
    return hex(key ? deriveKey(key, `nouride-lent-tools|${use}|${owner}`) : new Uint8Array(randomBytes(32)));
  }

  private readonly tokens = new Map<string, Session>();
  private readonly byConversation = new Map<string, string>();
  /** The agents' own tokens, and the conversations named beside them. */
  private readonly agentTokens = new Map<string, string>();
  private readonly byAgent = new Map<string, string>();
  private readonly named = new Map<string, Session>();
  private readonly names = new Map<string, string>();
  private readonly running = new Map<string, Running>();
  /** What was lent the last turn, for a CLI that lists its tools between turns. */
  private readonly lastLent = new Map<string, ToolDefinition[]>();
  /** The conversations whose CLI is listed its lent tools folded, kept past the turn as `lastLent` is. */
  private readonly foldedFor = new Set<string>();
  /** What the running turn's lent calls made, by conversation, until the CLI's step that made it ends (`takeMade`). */
  private readonly made = new Map<string, LentMade>();
  private calls = 0;

  /** The bearer a conversation's session carries to `/mcp/agent`: the same one for its every session. */
  tokenFor(agentId: string, key: string): string {
    const conversation = `${agentId}|${key}`;
    const known = this.byConversation.get(conversation);
    if (known) return known;
    const token = `nagt_${this.derived("conversation", conversation)}`;
    this.tokens.set(token, { agentId, key });
    this.byConversation.set(conversation, token);
    return token;
  }

  /**
   * The name a conversation's server is given: `nouride`, or where the CLI shares one connection per server name among
   * its sessions (`CliRow.mcpSharedServers`) one of the conversation's own, the same at every start, so no two conversations' servers share a name
   * for the CLI to tell apart its own way, and the tools in a conversation's history keep their names. Eight hex
   * characters after `nouride_`, the form Antigravity gives a name it tells apart, which `lentToolNamed` reads.
   */
  serverName(agentId: string, key: string, shared: boolean): string {
    if (!shared) return "nouride";
    return `nouride_${this.derived("server", `${agentId}|${key}`).slice(0, 8)}`;
  }

  /**
   * The agent's own bearer, for a CLI that reads it from its environment: one for all its conversations, so it can be
   * there when the CLI starts — before any conversation is.
   */
  agentToken(agentId: string): string {
    const known = this.byAgent.get(agentId);
    if (known) return known;
    const token = `nagt_${this.derived("agent", agentId)}`;
    this.agentTokens.set(token, agentId);
    this.byAgent.set(agentId, token);
    return token;
  }

  /** A conversation's name beside the agent's token. Unguessable: what it names is the agent's to know, not the box's. */
  conversationFor(agentId: string, key: string): string {
    const conversation = `${agentId}|${key}`;
    const known = this.names.get(conversation);
    if (known) return known;
    const name = `conv_${this.derived("name", conversation)}`;
    this.named.set(name, { agentId, key });
    this.names.set(conversation, name);
    return name;
  }

  /**
   * The headers a conversation's session is given `/mcp/agent` with. To a CLI that fills them from its environment, the
   * bearer is only named — it is in `env` — since the headers reach its command line, which any user on the box reads.
   */
  headers(agentId: string, key: string, fromEnv: boolean): { name: string; value: string }[] {
    if (!fromEnv) return [{ name: "Authorization", value: `Bearer ${this.tokenFor(agentId, key)}` }];
    return [
      { name: "Authorization", value: `Bearer \${${MCP_TOKEN_ENV}}` },
      { name: CONVERSATION_HEADER, value: this.conversationFor(agentId, key) },
    ];
  }

  /** What such a CLI starts with in its environment: the agent's own bearer. */
  env(agentId: string): Record<string, string> {
    return { [MCP_TOKEN_ENV]: this.agentToken(agentId) };
  }

  /** Whose call this is: a conversation's own bearer, or an agent's with one of its own conversations named. */
  resolve(bearer: string, conversation?: string): Session | null {
    const own = this.tokens.get(bearer);
    if (own) return own;
    const agentId = this.agentTokens.get(bearer);
    const named = conversation ? this.named.get(conversation) : undefined;
    return agentId && named?.agentId === agentId ? named : null;
  }

  /** The turn now running in this conversation, whose toolset and context its calls are answered with; returns its end. */
  begin(agentId: string, key: string, req: TurnRequest, deps: ExecutorDeps, folded = false): () => void {
    const conversation = `${agentId}|${key}`;
    const running = { req, caller: new ToolCaller(deps), folded };
    this.running.set(conversation, running);
    this.lastLent.set(conversation, req.toolset.definitions.filter((definition) => lends(definition.name)));
    if (folded) this.foldedFor.add(conversation);
    else this.foldedFor.delete(conversation);
    return () => {
      if (this.running.get(conversation) !== running) return;
      this.running.delete(conversation);
      // What no step of the turn took is not the next turn's.
      this.made.delete(conversation);
    };
  }

  /**
   * The conversation is over: what was kept to answer and list its calls goes, a helper's with its one turn. Not from
   * under a turn that is running, whose session still calls with the bearer it was given. The same bearer and name are
   * derived again should the conversation open another session.
   */
  forget(agentId: string, key: string): void {
    const conversation = `${agentId}|${key}`;
    if (this.running.has(conversation)) return;
    this.tokens.delete(this.byConversation.get(conversation) ?? "");
    this.byConversation.delete(conversation);
    this.named.delete(this.names.get(conversation) ?? "");
    this.names.delete(conversation);
    this.lastLent.delete(conversation);
    this.foldedFor.delete(conversation);
    this.made.delete(conversation);
  }

  /**
   * What this conversation's lent calls made since it was last asked, handed over once: the step the CLI says has
   * ended is written with it, so the page under the chat follows a CLI's call as it does a model's.
   */
  takeMade(agentId: string, key: string): LentMade | null {
    const conversation = `${agentId}|${key}`;
    const made = this.made.get(conversation) ?? null;
    this.made.delete(conversation);
    return made;
  }

  /**
   * The conversation's running turn read outside content with a tool of the CLI's own, which no gate of Nouride's saw
   * (`UpdateReader`): its lent calls from here on are calls after it, as a model's are after its own fetch. A credential
   * sent in chat asks before a command uses it, and a write every later prompt reads waits for a person. Nothing
   * where no turn of the conversation runs: no lent call is answered then either.
   */
  readOutside(agentId: string, key: string, what: string): void {
    const running = this.running.get(`${agentId}|${key}`);
    running?.caller.readOutside(running.req, what);
  }

  definitions(session: Session): ToolDefinition[] {
    const conversation = `${session.agentId}|${session.key}`;
    const running = this.running.get(conversation);
    return running ? running.req.toolset.definitions.filter((definition) => lends(definition.name)) : (this.lastLent.get(conversation) ?? []);
  }

  /**
   * What the CLI's MCP client is listed: every lent tool by name, or, for a CLI that sends every schema with each of
   * its requests, the ones a coding CLI calls most by name and every other behind one entry (`tools/fold.ts`, `"lent"`).
   * The same list on every request of a conversation, so what the CLI caches of it holds.
   */
  listed(session: Session): ToolDefinition[] {
    const lent = this.definitions(session);
    return this.foldedFor.has(`${session.agentId}|${session.key}`) ? foldDefinitions(lent, "lent") : lent;
  }

  /**
   * Whether a call, by the name its CLI makes it under, is to what this conversation is lent: a lent tool, or the entry
   * its CLI is listed the others behind. A CLI's question about a call names what it calls, so one about a tool behind
   * the entry names the entry: read as no tool of Nouride's, it went to a person before an agent could look for
   * another agent, and with nobody there the call failed when its wait ended.
   */
  lendsCall(session: Session, called: string): boolean {
    return [...this.definitions(session), ...this.listed(session)].some((definition) => definition.name === called);
  }

  async call(session: Session, called: string, given: Record<string, unknown>): Promise<ToolResult> {
    const running = this.running.get(`${session.agentId}|${session.key}`);
    if (!running) return { content: `${called}: no turn of this conversation is running, and Nouride's tools answer inside one`, isError: true };
    this.calls += 1;
    let call = { id: `lent_${this.calls}`, name: called, arguments: given };
    if (running.folded) {
      // The entry's call is the call of the tool it names, by what this CLI was listed: asked with the tool alone it
      // is answered with what that tool takes, and a tool that is not lent is no more reached through it than by name.
      const lent = this.definitions(session);
      call = unfoldCall(call, lent, "lent");
      const opened = openFolded(call, lent, "lent");
      if (opened) return opened;
    }
    const { name } = call;
    if (!lends(name)) {
      // A name a tool had before (a CLI's own memory of a session, a skill a person wrote) is answered with what does
      // its work now, as this CLI is listed it: "not lent" alone reads as a tool taken away, and the CLI stops there.
      const listed = this.definitions(session);
      return { content: retiredToolAnswer(name, listed, running.folded ? "lent" : false) ?? `${name} is not one of the tools Nouride lends`, isError: true };
    }
    if (!AS_GIVEN.has(name)) call = { ...call, arguments: maskedArguments(call.arguments, this.known?.(session.agentId) ?? {}) };
    const conversation = `${session.agentId}|${session.key}`;
    const result = await running.caller.run(running.req, call, MAX_TOOL_RESULT_TOKENS, undefined, { lent: true, approvalWaitMs: APPROVAL_WAIT_MS });
    // Kept only while the turn that made it still runs: one that ended meanwhile has no step left to say it on.
    if (!result.isError && (result.page || result.liveEdit) && this.running.get(conversation) === running) {
      this.made.set(conversation, { ...this.made.get(conversation), ...(result.page ? { page: result.page } : {}), ...(result.liveEdit ? { liveEdit: result.liveEdit } : {}) });
    }
    return result;
  }
}
