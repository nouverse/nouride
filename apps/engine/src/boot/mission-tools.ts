/**
 * The two tools boot makes of the missions (`boot/missions.ts`): `mission`, an agent's own missions answered from the
 * daemon's table, and `work`, its jobs, its approvals and the session it answers in. Each is bound here to the daemon's
 * parts; what exists only once the pipeline does is asked of `late` when a call comes.
 */

import type { GlobalConfig } from "@nouride/shared";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { JobsPort } from "@/modules/jobs/jobs.store.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import type { NotesPort } from "@/modules/notes/store.ts";
import { personFor } from "@/modules/pipeline/known-rooms.ts";
import type { PlaceForApp } from "@/modules/tools/app-place.ts";
import type { ApprovalGate } from "@/modules/tools/approval.ts";
import type { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import type { FileChecks } from "@/modules/tools/builtins/local-file.ts";
import { pathToGive } from "@/modules/tools/builtins/mission-given.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createWorkTool } from "@/modules/tools/builtins/work.ts";
import type { LinkFor } from "@/modules/web/links.ts";
import type { MissionsLate } from "./missions.ts";

export function missionTools(
  missions: Missions,
  params: {
    config: () => GlobalConfig;
    notes: NotesPort;
    jobs: JobsPort;
    approvals: () => Pick<ApprovalGate, "pending"> & Pick<SqliteApprovalGate, "settled" | "get">;
    linkFor?: LinkFor;
    forApp?: PlaceForApp;
    audit?: Pick<AuditPort, "record">;
    fileChecks: () => FileChecks;
  },
  late: () => Pick<MissionsLate, "files" | "isAdmin" | "mayNot" | "status"> | undefined,
) {
  const link = params.linkFor ? { linkFor: params.linkFor } : {};
  return {
    // `mission`, an agent's own missions among its actions, answered from the daemon's table.
    ...createMissionTools(missions, {
      ...link,
      ...(params.forApp ? { forApp: params.forApp } : {}),
      ...(params.audit ? { audit: params.audit } : {}),
      files: {
        find: (ctx, ref) => late()?.files?.find(ctx, ref) ?? null,
        open: async (ctx, file) => (await late()?.files?.open(ctx, file)) ?? { error: "this daemon is still starting" },
        at: (ctx, path) => pathToGive(path, ctx, params.fileChecks()),
      },
      plan: (mission) => params.notes.plan({ agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id }),
      // Who a note or an answer it passes on is from: their People name, their id where People does not know them; and
      // whether they may, by the rule of the mission's page.
      speaker: (who) => ({ name: personFor(params.config().people, who.gatewayId, who.senderId)?.name, admin: late()?.isAdmin(who) === true }),
      mayNot: (who, mission) => {
        // Before the pipeline is there nobody can be told apart, so nobody may.
        const known = late();
        return known ? known.mayNot(who, mission) : "not-theirs";
      },
      orchestrator: () => params.config().daemon.orchestrator,
    }),
    // An agent's own jobs and approvals, and the session it answers in, from the daemon's tables.
    work: createWorkTool({
      ...link,
      now: () => missions.now(),
      jobs: params.jobs,
      approvals: { pending: (agentId) => params.approvals().pending(agentId), settled: (options) => params.approvals().settled(options), get: (id) => params.approvals().get(id) },
      status: (ctx) => late()?.status(ctx),
    }),
  };
}
