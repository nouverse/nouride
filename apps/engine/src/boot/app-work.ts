/**
 * What a connected app sees and does of its person's beside its own conversations (`modules/mcp-server`): their
 * missions, their automations, and what waits for their yes.
 *
 * Each is asked as that person's own pages ask it (`web/control/whose.ts`): what they may see, what is theirs to start,
 * which question is theirs to answer. Always as the one person, an admin too: an app an admin connected reaches what is
 * the admin's, never everybody's. And only of the agents the connection has.
 */

import { APP_GATEWAY_ID, type GlobalConfig } from "@nouride/shared";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { CronPort } from "@/modules/cron/cron.store.ts";
import type { AppApprovals } from "@/modules/mcp-server/approval-tools.ts";
import type { AppMissions } from "@/modules/mcp-server/mission-tools.ts";
import type { AppCaller } from "@/modules/mcp-server/person-tools.ts";
import type { AppSchedules } from "@/modules/mcp-server/schedule-tools.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { byNeed, listed, LISTED_DAYS } from "@/modules/missions/listed.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import type { NotesPort } from "@/modules/notes/store.ts";
import type { SessionsPort } from "@/modules/sessions/sessions.store.ts";
import type { AppPlace } from "@/modules/tools/app-place.ts";
import type { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { toldForApp } from "@/modules/tools/builtins/mission-drafted.ts";
import type { ApprovalReach } from "@/modules/tools/reachability.ts";
import type { UsersPort } from "@/modules/users/users.store.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { type KindSources, mayAnswerHere, type Reader, thingOfJob, thingOfMission, Things } from "@/modules/web/control/whose.ts";
import { type DashboardPage, dashboardLink } from "@/modules/web/links.ts";

export interface AppWorkDeps extends Pick<ControlDeps, "rooms" | "roomMessages"> {
  config: GlobalConfig;
  sessions: SessionsPort;
  pipeline: NonNullable<KindSources["pipeline"]>;
  approvals: Pick<SqliteApprovalGate, "pending" | "resolve">;
  reach: Pick<ApprovalReach, "notePoll">;
  audit: Pick<AuditPort, "record">;
  users: Pick<UsersPort, "byId"> | undefined;
  missions?: Missions | undefined;
  notes?: Pick<NotesPort, "plan"> | undefined;
  cron?: CronPort | undefined;
  /** Where what is made for a person's app is told, and whose it is (`person-chat.ts`). */
  placeFor: (owner: string, app: string) => AppPlace;
  /** Why an agent takes no work from this person, where it takes none: what their own message to it would meet. */
  notTaken: (caller: AppCaller, agentId: string) => string | null;
}

/** The ended missions read for a list, before those that are not this person's are left out: what the page reads. */
const ENDED_READ = 500;

export function appWork(deps: AppWorkDeps): { missions: AppMissions | null; schedules: AppSchedules | null; approvals: AppApprovals } {
  const { config, missions, cron } = deps;
  const sources: KindSources = {
    ...(deps.rooms ? { rooms: deps.rooms } : {}),
    ...(deps.roomMessages ? { roomMessages: deps.roomMessages } : {}),
    sessions: deps.sessions,
    pipeline: deps.pipeline,
    ...(missions ? { missions } : {}),
    ...(cron ? { cron: { store: cron } } : {}),
  };
  const reader = ({ person }: AppCaller): Reader => {
    const username = person.id.startsWith("web:") ? deps.users?.byId(person.id.slice("web:".length))?.username : undefined;
    return { everyone: false, ids: person.ids, ...(username ? { username } : {}) };
  };
  const things = (caller: AppCaller): Things => new Things(sources, reader(caller), config.people);
  /** A page of the dashboard, for somebody who can open it. */
  const page = ({ person }: AppCaller, to: DashboardPage): string | null => (person.id.startsWith("web:") ? dashboardLink(config.dashboard, to) : null);
  /** Who acted, as a record and as a chat say it. */
  const actor = ({ label }: AppCaller): string => `mcp:${label}`;
  const through = ({ person, app }: AppCaller): string => `${person.name}, through ${app}`;

  return {
    missions: missions ? ofMissions(missions) : null,
    schedules: cron ? ofSchedules(cron) : null,
    approvals: {
      pending: (caller) => {
        const asking = reader(caller);
        return deps.approvals.pending().filter((request) => caller.agents.includes(request.agentId) && mayAnswerHere(sources, asking, request));
      },
      answer: (caller, request, allow) => deps.approvals.resolve(request.id, allow ? "allow-once" : "deny", { id: actor(caller), name: through(caller) }),
      watched: () => deps.reach.notePoll(),
    },
  };

  function ofMissions(service: Missions): AppMissions {
    const theirs = (caller: AppCaller) => {
      const seen = things(caller);
      return (mission: Parameters<typeof thingOfMission>[0] & { agentId: string }) => caller.agents.includes(mission.agentId) && seen.sees(thingOfMission(mission));
    };
    return {
      list: (caller) => listed(service, { limit: ENDED_READ, days: LISTED_DAYS.usual }).filter(theirs(caller)).sort(byNeed),
      find: (caller, id) => ((mission) => (mission && theirs(caller)(mission) ? mission : null))(service.find(id)),
      steps: ({ agentId, id }) => deps.notes?.plan({ agentId, gatewayId: MISSION_GATEWAY_ID, chatId: id })?.steps ?? [],
      page: (caller, { id }) => page(caller, { kind: "mission", id }),

      async draft(caller, { agentId, ...asked }) {
        const no = deps.notTaken(caller, agentId);
        if (no) return { refused: no };
        const place = deps.placeFor(caller.person.id, caller.app);
        // What an app writes may be what a page or a document told it to write: marked so, as its messages to an agent are.
        const started = service.start({ agentId, ...asked, ...toldForApp(place), proposed: true, untrusted: true });
        if ("refused" in started) return started;
        const { mission } = started;
        deps.audit.record({ action: "mission_drafted", actor: actor(caller), agentId, details: { mission: mission.id } });
        const briefFailed = (await started.drafted) ?? null;
        return { mission, inChat: place.chat !== null, briefFailed };
      },

      start(caller, draft) {
        const no = deps.notTaken(caller, draft.agentId);
        if (no) return { refused: no };
        if (!things(caller).changes(thingOfMission(draft))) return { refused: `That draft is not ${caller.person.name}'s to start.` };
        const acted = service.accept(draft.id, through(caller), { gatewayId: APP_GATEWAY_ID, senderId: caller.person.id });
        if ("refused" in acted) return { refused: acted.refused };
        deps.audit.record({ action: "mission_started", actor: actor(caller), agentId: draft.agentId, details: { mission: draft.id } });
        return { mission: acted.mission };
      },
    };
  }

  function ofSchedules(store: CronPort): AppSchedules {
    const theirs = (caller: AppCaller) => {
      const seen = things(caller);
      return (job: Parameters<typeof thingOfJob>[0] & { agentId: string }) => caller.agents.includes(job.agentId) && seen.sees(thingOfJob(job));
    };
    return {
      list: (caller) => store.list({ includeDisabled: true }).filter(theirs(caller)),
      find: (caller, id) => ((job) => (job && theirs(caller)(job) ? job : null))(store.get(id)),
      runs: (job, atMost) => store.runs(job.id, atMost),
      page: (caller, job) => page(caller, { kind: "schedule", job: job.id }),
      timezone: () => config.daemon.timezone,
    };
  }
}
