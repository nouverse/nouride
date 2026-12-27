/**
 * `memory` and `memory:write`: what the token's person would be told, and a client's own conversation kept.
 *
 * - `memory`: `memory`, `memory_analyze`. The agents' own tools, called with a context that is the token's person in a
 *   DM, so a client gets what that person would get asking the agent, filtered by the same rule, with no second
 *   implementation to drift.
 * - `memory:write`: `memory_save_conversation`. The client's conversation, condensed by its model to what is worth
 *   remembering, kept as a transcript like any other and filed by tonight's pass.
 */

import type { GatewayName, LoadedAgent, Tool, ToolContext, ToolDefinition } from "@nouride/shared";
import { isDocumentId, SAVED_MAX_CHARS, type Memory, type SavedTurn } from "@/modules/memory/index.ts";
import { agentAsked, agentsOf, can, readsOnly, refused, withAgent, type AgentSource, type CallResult, type OfferedTool, type ToolGroup } from "./tool-group.ts";
import type { McpToken } from "./tokens.store.ts";

/** The agents' tools that are offered, all of them reads. */
const READ_TOOLS = ["memory", "memory_analyze"] as const;
type ReadTool = (typeof READ_TOOLS)[number];
const isReadTool = (name: string): name is ReadTool => (READ_TOOLS as readonly string[]).includes(name);

/**
 * The parameters a client is offered, per tool — what a call means with no conversation around it. `memory`'s
 * `earlier` reads back archived parts of the calling chat, which a client does not have: offered, it was a
 * parameter that answered nothing. A parameter the agents' tool gains is not offered until it is named here, for
 * this is a contract with MCP clients (`docs/contracts/mcp-surface.json`), not a mirror of the agents' prompt.
 */
const PARAMETERS: Record<ReadTool, readonly string[]> = {
  memory: ["query", "id", "page", "related", "since", "until", "people", "limit", "agents", "kind"],
  memory_analyze: ["intent", "field", "value", "period", "since", "until", "limit", "agents"],
};

/**
 * A parameter as a client is told of it, where the agents' own words speak of what a client has not: a prompt that
 * holds the agent's notes, an archived part of the calling chat.
 */
const CLIENT_WORDS: Record<string, Record<string, string>> = {
  memory: {
    query: "English keywords for what to find, e.g. `laptop` or `summer trip`, not a sentence. Try other words if nothing comes back. Empty lists the last day's talk in other chats, then the newest conversations.",
    id: "Instead of `query`, what to open: a conversation's id, e.g. 2026-09-25-0459-nouva, or a document section's, e.g. knowledge:homelab/runbook.md#3; end it with #all instead of the number for the whole document. Or MEMORY.md, the agent's own notes.",
  },
};

const SAVE: ToolDefinition = {
  name: "memory_save_conversation",
  description:
    "Save this conversation to Nouride's memory, as a transcript the agent will remember. Do NOT dump the chat verbatim: " +
    "condense it into the points worth remembering (decisions, conclusions, what was done, action items, technical details that " +
    "will matter later). Leave out greetings, filler, back-and-forth debugging and repetition. Call it when asked to save, or at the " +
    "end of a working session if your instructions say so; pass the same `session` each time to update one conversation " +
    `instead of adding another. At most ${SAVED_MAX_CHARS} characters in all.`,
  parameters: {
    type: "object",
    properties: {
      turns: {
        type: "array",
        description: "The condensed conversation, in order: at least one user and one assistant turn.",
        items: { type: "object", properties: { role: { type: "string", enum: ["user", "assistant"] }, text: { type: "string" } }, required: ["role", "text"] },
      },
      session: {
        type: "string",
        description: "Any stable id you choose for this working session. Reuse it on every save to update the same conversation; omit it and each save adds a new one.",
      },
    },
    required: ["turns"],
  },
};

export interface MemoryToolsSources {
  memory: Pick<Memory, "speakerFor" | "read" | "saveConversation">;
  tools: ReadonlyMap<string, Tool>;
  agents: AgentSource;
}

/** `turns` as the client sent them, or null when it is not a list of {role, text}. */
function turnsOf(value: unknown): SavedTurn[] | null {
  if (!Array.isArray(value)) return null;
  const turns: SavedTurn[] = [];
  for (const item of value) {
    const { role, text } = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof text !== "string") return null;
    turns.push({ role, text });
  }
  return turns;
}

/** A tool's definition with only the parameters a client is offered, each in a client's words. */
function offeredOf(definition: ToolDefinition, names: readonly string[]): OfferedTool {
  const parameters = definition.parameters as { properties?: Record<string, unknown>; required?: string[] };
  const kept = (name: string) => names.includes(name);
  const told = (name: string, schema: unknown) => (CLIENT_WORDS[definition.name]?.[name] ? { ...(schema as object), description: CLIENT_WORDS[definition.name]![name] } : schema);
  return {
    ...definition,
    parameters: {
      ...parameters,
      properties: Object.fromEntries(Object.entries(parameters.properties ?? {}).filter(([name]) => kept(name)).map(([name, schema]) => [name, told(name, schema)])),
      ...(parameters.required ? { required: parameters.required.filter(kept) } : {}),
    },
    readOnly: true,
  };
}

export function memoryTools(deps: MemoryToolsSources): ToolGroup {
  /** The token's person in a DM with `agent`: what the agents' tools filter by. */
  function context(token: McpToken, agent: LoadedAgent): ToolContext | null {
    const speaker = deps.memory.speakerFor(token.person, agent.config.id, token.label);
    if (!speaker) return null;
    return {
      agentId: agent.config.id,
      sessionId: `mcp:${token.id}`,
      chatId: speaker.chatId,
      gateway: speaker.gatewayId.split(":")[0] as GatewayName,
      gatewayId: speaker.gatewayId,
      senderId: speaker.senderId,
      chatType: "dm",
      workspaceDir: agent.dir,
      agentDir: agent.dir,
      workspaceRoots: [],
      signal: AbortSignal.timeout(60_000),
    };
  }

  async function read(token: McpToken, agent: LoadedAgent, name: ReadTool, args: Record<string, unknown>): Promise<CallResult> {
    if (!can(token, "memory")) return refused("This token may not read memory.");
    // What is not offered is not taken by name either.
    const given = Object.fromEntries(Object.entries(args).filter(([key]) => PARAMETERS[name].includes(key)));
    const tool = deps.tools.get(name);
    const ctx = context(token, agent);
    if (!tool || !ctx) return refused(`${name} is not available.`);
    const agents = agentsOf(token, deps.agents);

    // A conversation outside the token's agents is not the token's to read, whoever took part in it.
    const conversation = name === "memory" && typeof given.id === "string" && given.id.trim() !== "MEMORY.md" && !isDocumentId(given.id) ? given.id.trim() : "";
    if (conversation) {
      const episode = await deps.memory.read({ agentId: agent.config.id, gatewayId: ctx.gatewayId, senderId: ctx.senderId, chatId: ctx.chatId, chatType: "dm" }, conversation);
      if ("refused" in episode || !episode.episode.agents.some((id) => agents.includes(id))) return refused(`No conversation "${conversation}" this token may read.`);
    }
    const asked = Array.isArray(given.agents) ? given.agents.filter((id): id is string => typeof id === "string" && agents.includes(id)) : [];
    const result = await tool.execute({ ...given, agents: asked.length ? asked : agents }, ctx);
    return { text: result.content, isError: result.isError };
  }

  async function save(token: McpToken, agent: LoadedAgent, args: Record<string, unknown>): Promise<CallResult> {
    if (!can(token, "memory:write")) return refused("This token may not write.");
    const turns = turnsOf(args.turns);
    if (!turns) return refused("`turns` is a list of {role: user or assistant, text}.");
    const result = await deps.memory.saveConversation({
      person: token.person,
      agentId: agent.config.id,
      label: token.label,
      ...(typeof args.session === "string" && args.session.trim() ? { session: args.session.trim() } : {}),
      turns,
    });
    if ("refused" in result) return refused(result.refused);
    return { text: `${result.replaced ? "Updated" : "Saved"} (${result.saved.join(", ")}). Nouride files it overnight.`, isError: false };
  }

  return {
    reach: (token) => [
      ...(can(token, "memory") ? ["past conversations and what is known about people"] : []),
      ...(can(token, "memory:write") ? ["saving a condensed version of this conversation (`memory_save_conversation`), which Nouride files overnight"] : []),
    ],

    tools: (token, agents) => [
      ...(can(token, "memory") ? READ_TOOLS : []).flatMap((name) => {
        const tool = deps.tools.get(name);
        return tool ? [withAgent(offeredOf(tool.definition, PARAMETERS[name]), agents)] : [];
      }),
      ...(can(token, "memory:write") ? [withAgent(SAVE, agents)] : []),
    ],

    async call(token, name, args) {
      if (!isReadTool(name) && name !== SAVE.name) return null;
      const agent = agentAsked(token, args, deps.agents);
      if (!agent) return readsOnly(token, deps.agents);
      const { agent: _agent, ...rest } = args;
      return isReadTool(name) ? await read(token, agent, name, rest) : await save(token, agent, rest);
    },
  };
}
