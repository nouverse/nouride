/**
 * The tools that show an app something of its person's beside its own conversations, or do something in their place:
 * their missions, their automations, what waits for their yes. Each names the scope that brings it, and is called with
 * who asks: the person the connection acts for, as People knows them now, and the agents it still has.
 */

import type { Person } from "@nouride/shared";
import { appNameOf } from "./app-name.ts";
import { type AppPerson, appPerson, NO_PERSON } from "./app-person.ts";
import type { Scope } from "./scopes.ts";
import { type AgentSource, agentsOf, type CallResult, can, namingAgents, type OfferedTool, refused, type ToolGroup } from "./tool-group.ts";

/** Who asks through a connection, and for whom. */
export interface AppCaller {
  /** The connection, by its id: which conversations are its own. */
  connection: string;
  person: AppPerson;
  /** The connection's agents that are still here: what is another agent's is not there for it. */
  agents: string[];
  /** The app by the name its person knows it by, and by the label every record of what it did carries. */
  app: string;
  label: string;
}

export interface PersonTool extends OfferedTool {
  scope: Scope;
  /** What an app without that scope may not do, after "This app may not". */
  without: string;
  /** It takes an `agent`: which ones it may name is said in it. */
  namesAgent?: true;
  run(caller: AppCaller, args: Record<string, unknown>): CallResult | Promise<CallResult>;
}

export interface PersonToolSources {
  people: () => readonly Person[];
  agents: AgentSource;
}

/** The group those tools make. `reach`: what each scope brings, as the app's model is told when it connects. */
export function personTools(tools: readonly PersonTool[], from: PersonToolSources, reach: Partial<Record<Scope, string>>): ToolGroup {
  return {
    reach: (token) => Object.entries(reach).flatMap(([scope, said]) => (can(token, scope as Scope) ? [said] : [])),

    tools: (token, agents) =>
      tools
        .filter((tool) => can(token, tool.scope))
        .map(({ scope: _scope, without: _without, namesAgent, run: _run, ...offered }) => (namesAgent ? namingAgents(offered, agents, from.agents) : offered)),

    async call(token, name, args) {
      const tool = tools.find((one) => one.name === name);
      if (!tool) return null;
      if (!can(token, tool.scope)) return refused(`This app may not ${tool.without}. Its owner can allow it on Nouride's Connected apps page.`);
      const person = appPerson(from.people(), token);
      if (!person) return refused(NO_PERSON);
      return await tool.run({ connection: token.id, person, agents: agentsOf(token, from.agents), app: appNameOf(token), label: token.label }, args);
    },
  };
}

/** At most this many in a list, the first of them. */
const LISTED = 50;

/** A list as an app is given it, and that it goes on where it does. */
export const firstOf = <T, R>(all: readonly T[], row: (one: T) => R): { rows: R[]; more?: true } => ({ rows: all.slice(0, LISTED).map(row), ...(all.length > LISTED ? { more: true as const } : {}) });

export const asText = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
export const iso = (at: number): string => new Date(at).toISOString();
