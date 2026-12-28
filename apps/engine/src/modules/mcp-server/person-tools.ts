/**
 * The tools that show an app something of its person's beside its own conversations, or do something in their place:
 * their missions, their automations, what waits for their yes, a call made as one of their agents. Each names the scope
 * that brings it, and is called with who asks: the person the connection acts for, as People knows them now, and the
 * agents it still has.
 */

import type { Person } from "@nouride/shared";
import { appNameOf } from "./app-name.ts";
import { type AppPerson, appPerson, NO_PERSON } from "./app-person.ts";
import type { Happened, News } from "./news.ts";
import { ADMIN_SCOPES, type Scope } from "./scopes.ts";
import { type AgentSource, agentsOf, type CallHow, type CallResult, can, namingAgents, type OfferedTool, refused, type ToolGroup } from "./tool-group.ts";
import type { McpToken } from "./tokens.store.ts";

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
  /** Whether it may do what that scope brings, now: one of an admin's scopes only while its person is one. */
  may: (scope: Scope) => boolean;
}

export interface PersonTool extends OfferedTool {
  scope: Scope;
  /** What an app without that scope may not do, after "This app may not". */
  without: string;
  /** It takes an `agent`: which ones it may name is said in it. */
  namesAgent?: true;
  /** With `namesAgent`, which of them it can be made as: only those are named, and with none it is not offered. */
  can?: (agentId: string) => boolean;
  run(caller: AppCaller, args: Record<string, unknown>, how: CallHow): CallResult | Promise<CallResult>;
}

export interface PersonToolSources {
  people: () => readonly Person[];
  agents: AgentSource;
  /** Whether the person a connection acts for is an admin here. */
  isAdmin: (token: McpToken) => boolean;
}

/** What a scope lets an app be told as it happens. */
export interface PersonNews {
  scope: Scope;
  tell(caller: AppCaller, happened: Happened): News | null;
}

/** The group those tools make. `reach`: what each scope brings, as the app's model is told when it connects. */
export function personTools(tools: readonly PersonTool[], from: PersonToolSources, reach: Partial<Record<Scope, string>>, news?: PersonNews): ToolGroup {
  const may = (token: McpToken, scope: Scope): boolean => can(token, scope) && (!ADMIN_SCOPES.includes(scope) || from.isAdmin(token));
  const callerOf = (token: McpToken): AppCaller | null => {
    const person = appPerson(from.people(), token);
    return person && { connection: token.id, person, agents: agentsOf(token, from.agents), app: appNameOf(token), label: token.label, may: (scope) => may(token, scope) };
  };
  return {
    reach: (token) => Object.entries(reach).flatMap(([scope, said]) => (may(token, scope as Scope) ? [said] : [])),

    tools: (token, agents) =>
      tools
        .filter((tool) => may(token, tool.scope))
        .flatMap(({ scope: _scope, without: _without, namesAgent, can: able, run: _run, ...offered }) => {
          if (!namesAgent) return [offered];
          const named = able ? agents.filter(able) : agents;
          return able && named.length === 0 ? [] : [namingAgents(offered, named, from.agents)];
        }),

    async call(token, name, args, how) {
      const tool = tools.find((one) => one.name === name);
      if (!tool) return null;
      if (!can(token, tool.scope)) return refused(`This app may not ${tool.without}. Its owner can allow it on Nouride's Connected apps page.`);
      if (!may(token, tool.scope)) return refused(`Only an app that acts for an admin may ${tool.without}, and its owner is not one here.`);
      const caller = callerOf(token);
      return caller ? await tool.run(caller, args, how) : refused(NO_PERSON);
    },

    news(token, happened) {
      const caller = news && may(token, news.scope) ? callerOf(token) : null;
      return caller && news!.tell(caller, happened);
    },
  };
}

/** At most this many in a list, the first of them. */
const LISTED = 50;

/** A list as an app is given it, and that it goes on where it does. */
export const firstOf = <T, R>(all: readonly T[], row: (one: T) => R): { rows: R[]; more?: true } => ({ rows: all.slice(0, LISTED).map(row), ...(all.length > LISTED ? { more: true as const } : {}) });

export const asText = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
export const iso = (at: number): string => new Date(at).toISOString();
