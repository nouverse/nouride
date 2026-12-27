/**
 * A background job's title: a few words its agent's small model gives it as it starts, as on a to-do list. A list said
 * the opening words of each brief, and helpers briefed alike for one piece of work could not be told apart in it.
 *
 * - Every kind: a helper's from its brief, an ask's from its task, a command's from its line and the message it was run
 *   for.
 * - Asked as a conversation's name is (`conversation-name.ts`), under the turn that started the work. Nobody waits for
 *   it: a row is listed by its opening words until it comes, and stays so where none does.
 * - Work started again after a restart is the same work, and keeps the title it had.
 */

import type { AgentRegistry } from "@nouride/persona";
import { sessionIdFor, type GlobalConfig } from "@nouride/shared";
import { askedWith } from "@/commons/quoted-messages.ts";
import type { JobRecord, JobsPort } from "@/modules/jobs/jobs.store.ts";
import type { TurnsPort } from "@/modules/turns/turns.store.ts";
import { askForName, type NamingDeps } from "./conversation-name.ts";

/** How long a title may be: two lines of a list's row on a phone. */
const TITLE_CHARS = 80;
/** How much of each part of the work the model reads: enough to say what it is for. */
const READ_CHARS = 1_000;

/** What the model is asked, as its system prompt: also how a test's provider tells this call from a turn's. */
export const JOB_NAMING_ASK = [
  "Give this piece of background work a title of 3 to 9 words, as on a to-do list: it starts with a verb, in the language the work is written in.",
  "Say what the work is for, not how it is done: of a command, what running it makes or finds out.",
  "Do not do the work and do not answer it. Answer with the title alone: no quotes, no full stop, no emoji.",
].join(" ");

export interface JobNamerDeps extends Omit<NamingDeps, "config"> {
  registry: Pick<AgentRegistry, "get">;
  /** Read as each job starts: `[llm]` is reloadable. */
  config: () => GlobalConfig;
  jobs: Pick<JobsPort, "get" | "entitle">;
  turns: Pick<TurnsPort, "get">;
}

/** What gives each job its title as it starts (`JobStore.setOnStarted`). It returns at once, and never throws. */
export function jobNamer(deps: JobNamerDeps): (job: JobRecord) => void {
  return (job) => {
    const before = job.again ? deps.jobs.get(job.again)?.title : undefined;
    if (before) return deps.jobs.entitle(job.id, before);
    const agent = deps.registry.get(job.agentId);
    if (!agent) return;
    void askForName(
      { providers: deps.providers, config: deps.config(), ...(deps.usage ? { usage: deps.usage } : {}) },
      { agent, what: "job", ask: JOB_NAMING_ASK, read: workOf(job, deps.turns), max: TITLE_CHARS, sessionId: sessionIdFor(job), about: { job: job.id }, ...(job.turnId ? { turnId: job.turnId } : {}) },
    ).then((title) => void (title && deps.jobs.entitle(job.id, title)));
  };
}

/** The work, as the model reads it: what it was given to do, and of a command the person's message it was run for. */
function workOf(job: JobRecord, turns: Pick<TurnsPort, "get">): string {
  const part = (head: string, text: string | null | undefined) => (text?.trim() ? [`${head}:\n${text.trim().slice(0, READ_CHARS)}`] : []);
  if (job.brief) return [...part("The work", job.brief.goal), ...part("What it was told", job.brief.context)].join("\n\n");
  if (job.ask) return part("The work", job.ask.task).join("");
  const turn = job.turnId ? turns.get(job.turnId) : null;
  // A turn the daemon started has no message of a person's: what it says is the daemon's own.
  return [...part("The command", job.command), ...part("It was run while answering", turn && !turn.cause ? askedWith(turn) : null), ...part("When it ends", job.onComplete)].join("\n\n");
}
