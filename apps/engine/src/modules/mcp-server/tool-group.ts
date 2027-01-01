/**
 * What one permission of a connection brings: the tools it offers and what a call to one does. `surface.ts` puts the
 * groups together for a token; what each may reach is the group's own to ask, on every call.
 */

import { toJson, type LoadedAgent, type ToolDefinition } from "@nouride/shared";
import type { Happened, News } from "./news.ts";
import type { Scope } from "./scopes.ts";
import type { McpToken } from "./tokens.store.ts";

/** A file handed over after an answer's words, as MCP has one in a tool's result. */
export type CallPart =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "resource"; resource: { uri: string; mimeType: string; blob: string } };

/** What a call answers: its words, and the same as data for a client that reads it (`structuredContent`). */
export type CallResult = { text: string; isError: boolean; structured?: Record<string, unknown>; part?: CallPart };

/** What a call tells its client while it waits: a line, or for a program that reads the work the new rows of it (`events`). */
export type Say = (line?: string, rows?: readonly object[]) => void;

/** How a call is made, beside what it asks. */
export interface CallHow {
  /** The client let go of its request: a wait ends there, and what it waited for goes on. */
  signal: AbortSignal;
  /** The address the client reached this server by: a link to something here is one it can open. */
  address: string;
  /** Tell the client what goes on while its call waits. Absent for one that did not ask to hear it. */
  say?: Say;
}

/** A tool as a client is offered it. `readOnly`: a call changes nothing, so a client need not ask its person first. */
export interface OfferedTool extends ToolDefinition {
  readOnly?: true;
}

export interface ToolGroup {
  /** The tools this token is offered; none where it lacks the permission. */
  tools(token: McpToken, agents: string[]): OfferedTool[];
  /** What a call to `name` answers, or null where the name is none of this group's. Refuses a token without the permission. */
  call(token: McpToken, name: string, args: Record<string, unknown>, how: CallHow): Promise<CallResult | null>;
  /** What the token reaches here, as the client's model is told it when it connects. */
  reach(token: McpToken): string[];
  /** What the token is told of something that just happened, or null where that is not for it to know. */
  news?(token: McpToken, happened: Happened): News | null;
}

/** The agents as the groups read them: one by its id, where it is loaded. */
export interface AgentSource {
  get(id: string): LoadedAgent | undefined;
}

export const can = (token: McpToken, scope: Scope): boolean => token.scopes.includes(scope);
export const refused = (text: string): CallResult => ({ text, isError: true });

/** For one that was not given what it asks to do. `what`: after "may not". */
export const mayNot = (what: string): CallResult => refused(`This app may not ${what}. Its owner can allow it on Nouride's Connected apps page.`);
/** An answer of data: as such, and as text for a client that reads no data. */
export const answered = (data: Record<string, unknown>): CallResult => ({ text: toJson(data), isError: false, structured: data });
/** The token's agents that are still here: one removed since is offered no more. */
export const agentsOf = (token: McpToken, from: AgentSource): string[] => token.agents.filter((id) => from.get(id));

/** The one of `agents` a call names, by its id or by the name people call it. */
export function agentNamed(agents: readonly string[], asked: unknown, from: AgentSource): string | undefined {
  const wanted = typeof asked === "string" ? asked.trim().toLowerCase() : "";
  return agents.find((id) => id.toLowerCase() === wanted) ?? agents.find((id) => from.get(id)?.config.displayName?.toLowerCase() === wanted);
}

/** A tool with an `agent`, with this connection's agents named in it: a model that never lists them can still choose one. */
export function namingAgents(tool: OfferedTool, agents: string[], from: AgentSource): OfferedTool {
  const parameters = tool.parameters as { properties: Record<string, unknown> };
  const named = agents.map((id) => `${id} (${from.get(id)?.config.displayName || id})`).join(", ");
  // No empty list of choices: a client that reads the schema strictly refuses the tool, and with it every other one.
  return { ...tool, parameters: { ...parameters, properties: { ...parameters.properties, agent: { type: "string", ...(agents.length ? { enum: agents } : {}), description: `Which agent: ${named || "none"}.` } } } };
}

/** `definition` with `agent`: which agent a call is made as, whose memory, persona or notes it reads or keeps. */
export function withAgent(definition: OfferedTool, agents: string[]): OfferedTool {
  const parameters = definition.parameters as { type: string; properties?: Record<string, unknown>; required?: string[] };
  return {
    ...definition,
    parameters: {
      ...parameters,
      properties: {
        ...(parameters.properties ?? {}),
        agent: {
          type: "string",
          enum: agents,
          description:
            `Which agent this call is made as (whose memory, persona or notes). Default ${agents[0]}.` +
            (parameters.properties?.agents ? " To filter results by who took part, use `agents`." : ""),
        },
      },
    },
  };
}

/** The agent a call names, or the token's first where it names none; undefined for one the token does not reach. */
export function agentAsked(token: McpToken, args: Record<string, unknown>, from: AgentSource): LoadedAgent | undefined {
  const agents = agentsOf(token, from);
  const id = typeof args.agent === "string" ? args.agent : agents[0];
  return id && agents.includes(id) ? from.get(id) : undefined;
}

export const readsOnly = (token: McpToken, from: AgentSource): CallResult => refused(`This app may read ${agentsOf(token, from).join(", ") || "no agent"}.`);
