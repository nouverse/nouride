/**
 * What a connected app does by itself as one of its person's agents (`modules/mcp-server/direct-tools.ts`), over the
 * parts of a running daemon: the pipeline makes the call, and what is saved is asked of the settings, by name.
 *
 * Everything of one connection's calls for one person is in one place (`gateways/app.ts` `directChat`): the question a
 * call waits on, and the values the app sent for its calls, which last an hour there as a credential sent in a chat does.
 */

import { APP_GATEWAY_ID, entryOf, type GlobalConfig, type LoadedAgent } from "@nouride/shared";
import { envNamesFor, type TransientSecrets } from "@nouride/secrets";
import type { SettingsService } from "@/modules/config/settings/index.ts";
import { directChat } from "@/modules/gateways/app.ts";
import { approvalAsked, WAITS_FOR_A_YES } from "@/modules/mcp-server/approval-asked.ts";
import type { AppCalls } from "@/modules/mcp-server/direct-tools.ts";
import type { AppCaller } from "@/modules/mcp-server/person-tools.ts";
import type { WorkDoor } from "@/modules/mcp-server/work-door.ts";
import type { Pipeline } from "@/modules/pipeline/index.ts";
import type { SessionsPort } from "@/modules/sessions/sessions.store.ts";
import type { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { secretScope } from "@/modules/tools/held-secrets.ts";
import type { ApprovalReach } from "@/modules/tools/reachability.ts";

export interface AppCallsDeps {
  config: Pick<GlobalConfig, "providers">;
  registry: { get(id: string): LoadedAgent | undefined };
  pipeline: Pick<Pipeline, "agentHas" | "directCall">;
  sessions: Pick<SessionsPort, "keepOpened">;
  approvals: Pick<SqliteApprovalGate, "pending">;
  reach: Pick<ApprovalReach, "notePoll">;
  settings: Pick<SettingsService, "secretInventory" | "hasSecret">;
  /** The credentials people sent, held for their chats, and what an app sent for its calls beside them. */
  held: TransientSecrets;
  door: WorkDoor;
  maxWaitSeconds: number;
}

export function appCalls(deps: AppCallsDeps): AppCalls {
  const placeOf = ({ connection, person }: AppCaller) => ({ gatewayId: APP_GATEWAY_ID, chatId: directChat(connection, person.id) });
  return {
    has: (agentId, tool) => deps.pipeline.agentHas(agentId, tool),
    refusal: ({ connection, person }, agentId) => deps.door.refusal(connection, person, agentId, { answers: false }),

    async make(caller, { agentId, tool, args, approvalWaitMs, signal, say }) {
      const { person } = caller;
      const place = placeOf(caller);
      // Whose the place is, before anything is asked in it: a question there goes to that person's own chat and page.
      deps.sessions.keepOpened({ agentId, ...place }, person.id);
      // The app reads that a question waits, and says so: somebody is there to be asked.
      deps.reach.notePoll();
      const agent = deps.registry.get(agentId);
      const made =
        agent &&
        (await deps.pipeline.directCall({
          agent,
          chatId: place.chatId,
          person: { id: person.id, name: person.name },
          app: { name: caller.app, ...(caller.may("secrets") ? {} : { noSecrets: true as const }) },
          tool,
          args,
          approvalWaitMs,
          signal,
          ...(say ? { heard: (what, line) => say(what === "waiting" ? WAITS_FOR_A_YES : line) } : {}),
        }));
      if (!made) return { result: { content: "That agent cannot do this any more. Look at your tools again.", isError: true }, waits: null };
      if (made.leftOpen === null) return { result: made.result, waits: null };
      const asked = deps.approvals.pending(agentId).find(({ id }) => id === made.leftOpen);
      // Answered since the wait for it ended: the answer is there for the same call, whatever it says.
      return asked ? { result: made.result, waits: approvalAsked(asked) } : { result: { content: "Its owner has just answered. Make this same call again.", isError: true }, waits: null };
    },

    hold: (caller, value) => deps.held.hold(value, { scope: secretScope(placeOf(caller)), label: `a value from ${caller.app}`, from: caller.person.id }),

    secrets: ({ agents }) =>
      deps.settings.secretInventory().flatMap(({ name, origin, fields, givenTo = [], notHandedTo = [] }) => {
        const handed = givenTo.filter(({ agent }) => agents.includes(agent) && !notHandedTo.includes(agent));
        if (handed.length === 0) return [];
        return [{ secret: name, variable: `$${envNamesFor(name)[0]}`, ...(fields && Object.keys(fields).length ? { fields } : {}), saved: origin !== "missing", agents: handed }];
      }),

    known: { secret: (name) => deps.settings.hasSecret(name), provider: (name) => entryOf(deps.config.providers, name) !== undefined },

    maxWaitSeconds: deps.maxWaitSeconds,
  };
}
