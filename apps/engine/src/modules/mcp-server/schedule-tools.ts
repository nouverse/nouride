/**
 * `schedules`: the automations of the connection's agents, as its person sees them. Read only: an automation runs with
 * nobody there, so what one does is changed on its page, or proposed by an agent and turned on by a person.
 *
 * The address of a webhook is never told: whoever holds it can run the automation.
 */

import { clip, type Job, type JobRun } from "@nouride/shared";
import { describeTrigger } from "@/modules/cron/parse.ts";
import { doesLine } from "@/modules/cron/proposals.ts";
import { type AppCaller, asText, firstOf, iso, personTools, type PersonToolSources } from "./person-tools.ts";
import { answered, refused, type ToolGroup } from "./tool-group.ts";

/** The automations of a connection's agents, as its person sees them (`boot/app-work.ts`). */
export interface AppSchedules {
  /** The next to run first, then those with no time of their own. */
  list(caller: AppCaller): Job[];
  /** One by its id; null for one that is not theirs to know of. */
  find(caller: AppCaller, id: string): Job | null;
  /** Its last runs, the newest first. */
  runs(job: Job, atMost: number): JobRun[];
  page(caller: AppCaller, job: Job): string | null;
  /** The zone a time is read in where the automation names none. */
  timezone(): string;
}

const RUNS_READ = 5;
const DOES_READ = 4_000;
const SAID_READ = 1_000;

export function scheduleTools(schedules: AppSchedules, from: PersonToolSources): ToolGroup {
  const run = ({ startedAt, finishedAt, status }: JobRun) => ({ at: iso(startedAt), went: status, ...(finishedAt === undefined ? {} : { ended: iso(finishedAt) }) });

  const row = (caller: AppCaller) => (job: Job) => {
    const last = schedules.runs(job, 1)[0];
    const page = schedules.page(caller, job);
    return {
      schedule: job.id,
      name: job.name,
      agent: job.agentId,
      state: job.proposal ? "proposed" : job.enabled ? "on" : "off",
      when: describeTrigger(job.trigger, schedules.timezone()),
      ...(job.proposal ? { waits_for: "its owner to turn it on" } : {}),
      ...(!job.enabled && job.disabledReason ? { why: job.disabledReason } : {}),
      ...(job.enabled && job.nextRunAt !== undefined ? { next: iso(job.nextRunAt) } : {}),
      ...(last ? { last: run(last) } : {}),
      ...(page ? { page } : {}),
    };
  };

  return personTools(
    [
      {
        scope: "schedules",
        without: "see automations",
        name: "schedules_list",
        description: "The automations of the agents you may ask: work that runs at its time, every so often, or when something calls it. Each with when it runs next and how it went last.",
        parameters: { type: "object", properties: {} },
        readOnly: true,
        run: (caller) => {
          const { rows, more } = firstOf(schedules.list(caller), row(caller));
          return answered({ schedules: rows, ...(more ? { more } : {}) });
        },
      },
      {
        scope: "schedules",
        without: "see automations",
        name: "schedule_read",
        description: "One automation: when it runs, what it does, and what its last runs said. It is changed by its owner, on its page or by asking an agent.",
        parameters: { type: "object", properties: { schedule: { type: "string", description: "The automation's id, as schedules_list gives it." } }, required: ["schedule"] },
        readOnly: true,
        run: (caller, args) => {
          const job = schedules.find(caller, asText(args.schedule));
          if (!job) return refused("There is no such automation. schedules_list has the ones this app may see.");
          const runs = schedules.runs(job, RUNS_READ).map((one) => ({ ...run(one), ...(one.result?.trim() ? { said: clip(one.result.trim(), SAID_READ) } : {}) }));
          return answered({ ...row(caller)(job), does: clip(doesLine(job.agentId, job.payload), DOES_READ), runs });
        },
      },
    ],
    from,
    { schedules: "the automations of those agents, to read" },
  );
}
