/**
 * Scheduled work an agent proposes, and a person turns on (0.8.0).
 *
 * An agent asked for "every Monday at 9, sum up the customer mail for the team" used to run `nouride cron add …` and a
 * person approved a raw command line. Now it proposes: a job written whole and kept off, and a card in the chat that
 * says what it does, when, and where it reports — with Turn on and Discard. An agent proposes and never turns on,
 * widens or edits one that runs: a change is a new proposal naming the job it replaces, which keeps its history.
 *
 * Every kind goes this way — a reminder, a script, an agent's turn, a mission — so a person sees each in words before
 * it runs with nobody there.
 */

import { oneLine, type CommandRuns, type Job, type JobDelivery, type JobPayload, type JobProposal, type JobStep, type JobTarget, type MessageButton, type StepGo, type TogetherStep } from "@nouride/shared";
import { variableOf } from "@/modules/tools/exec-secrets.ts";
import { deliveryTarget } from "./addressing.ts";
import type { CronPort, JobInput } from "./cron.store.ts";
import { CronValidationError } from "./validate.ts";
import { lastsWords } from "./parse.ts";

/** Proposals an agent may have waiting at once: past it, the oldest is the person's to answer first. */
const OPEN_PROPOSALS = 10;

/** What a press on a card carries: `job:on:<id>` or `job:no:<id>`, well under Telegram's 64 bytes. */
const PRESS = /^job:(on|no):(cron_[A-Za-z0-9]+)$/;

type NameOf = (agentId: string) => string;

export function proposalButtons(id: string): MessageButton[] {
  return [
    { label: "Turn on", data: `job:on:${id}`, style: "positive" },
    { label: "Discard", data: `job:no:${id}`, style: "negative" },
  ];
}

export function proposalPressed(data: string): { id: string; on: boolean } | null {
  const match = PRESS.exec(data);
  return match ? { on: match[1] === "on", id: match[2]! } : null;
}

/**
 * What a job does, in a line a person decides on — the command written out whole, since it runs with no model. A job
 * of several steps says each on a line of its own, numbered, in the order they run, with where the run goes from it
 * when that is not simply the next step: every one is read before a yes. `nameOf`: its agents by name; by id without.
 */
export function doesLine(agentId: string, payload: JobPayload | JobStep | TogetherStep, nameOf: NameOf = (id) => id): string {
  switch (payload.kind) {
    case "systemEvent":
      return `sends the text "${payload.text}"`;
    case "agentTurn":
      return `${nameOf(("agentId" in payload && payload.agentId) || agentId)} works on: "${payload.message}"`;
    case "command":
      return payload.script ? scriptLine(payload) : `runs \`${payload.argv.join(" ")}\` on this machine, with no model`;
    case "mission": {
      const checks = payload.checks?.length ? `, done when \`${payload.checks.join("`, `")}\` pass` : "";
      const review = payload.review === false && payload.checks?.length ? ", no reviewer" : ", then a reviewer agrees";
      // A draft starts nothing: said first, since it is what the person turning this on would be surprised by.
      const what = payload.draft ? "drafts a mission, which waits in the Backlog until a person starts it, for" : "a mission for";
      return `${what} ${nameOf(("agentId" in payload && payload.agentId) || agentId)}: "${payload.goal}"${checks}${review}`;
    }
    case "approval":
      return `waits for a person's yes to: "${payload.ask}"`;
    case "parallel":
      return ["at the same time, their words joined:", ...payload.steps.map((part) => `   - ${doesLine(agentId, part, nameOf)}`)].join("\n");
    case "steps": {
      const lines = payload.steps.map((step, index) => stepLine(agentId, step, index, payload.steps, nameOf));
      // A list of one is that one thing, said as it is: a watch is a single script, and its card read "in order,
      // each handed what the one before said: 1." with nothing before it and nothing after.
      return lines.length === 1 ? lines[0]! : ["in order, each handed what the one before said:", ...lines.map((line, index) => `${index + 1}. ${line}`)].join("\n");
    }
  }
}

/** A line with what is said of it after: a full stop between them where the line does not end in one, inside a quote or not. */
const withSaid = (line: string, said: readonly string[]): string => (said.length === 0 ? line : `${line}${/[.!?]["”]?$/.test(line) ? "" : "."} ${said.join(" ")}`);

/**
 * A step of a list on the card: what it does, then what is said of the step itself (that it goes on only when it
 * differs, where the run goes from it). For a script those come before its text: a sentence after the end of a
 * fence is no sentence to a chat app, and every script in a list lost its paths that way.
 */
function stepLine(agentId: string, step: JobStep, index: number, steps: readonly JobStep[], nameOf: NameOf): string {
  const said = [...(step.onlyChanged ? ["It goes on only when this differs from the last run."] : []), ...exitsOf(step, index, steps)];
  if (step.kind === "command" && step.script) return scriptLine(step, said);
  if (step.kind !== "parallel") return withSaid(doesLine(agentId, step, nameOf), said);
  // Said of all of them, so on their heading: after the last of them it read as that one's alone.
  const [heading, ...each] = doesLine(agentId, step, nameOf).split("\n");
  return [said.length > 0 ? withSaid(heading!.replace(/:$/, ""), said) : heading!, ...each].join("\n");
}

/** The most of a script's text a card holds: a chat's message is a few thousand characters, and the card says the rest. */
const SCRIPT_SHOWN = 2_400;

/** A fence inside a script's text would end the card's own: said with straight quotes there, on the card only. */
const FENCE = "```";

/**
 * A script on a card: what it is said to do, then what the daemon knows without being told (the program, how long the
 * text is, which secrets it is handed, by the variables they arrive as), then the text whole. A text too long for a
 * message is not shown in part: the part left out would be the part nobody read before saying yes.
 */
function scriptLine(command: Pick<CommandRuns, "argv" | "script">, said: readonly string[] = []): string {
  const script = command.script!;
  const lines = script.text.trimEnd().split("\n").length;
  const secrets = script.secrets?.length ? `, handed ${script.secrets.map((name) => `$${variableOf(name)}`).join(", ")}` : "";
  const facts = `a script run by \`${command.argv.join(" ")}\` on this machine, with no model: ${lines} ${lines === 1 ? "line" : "lines"}${secrets}`;
  const text =
    script.text.length <= SCRIPT_SHOWN
      ? `${FENCE}\n${script.text.split(FENCE).join("'''").trimEnd()}\n${FENCE}`
      : "(Its text is too long for a message: read it on the Automations page before you turn it on.)";
  return `${withSaid(oneLine(script.about), said)}\n   ${facts}\n${text}`;
}

/** Where a run goes from a step, a sentence each, said only where it is not what a person would expect of a list. */
function exitsOf(step: JobStep, index: number, steps: readonly JobStep[]): string[] {
  const place = (go: StepGo): string => (go === "end" ? "the run ends there" : `the run goes to step ${go === "next" ? index + 2 : steps.findIndex((one) => one.id === go.to) + 1}`);
  const last = index === steps.length - 1;
  const said: string[] = [];
  if (step.then !== undefined && step.then !== "next" && !last) said.push(`Once done, ${place(step.then)}.`);
  if (step.kind === "approval") {
    said.push(step.whenFailed === undefined || step.whenFailed === "end" || last ? "On a no, or no answer, the run ends." : `On a no, or no answer, ${place(step.whenFailed)}.`);
    return said;
  }
  if (step.whenFailed !== undefined && step.whenFailed !== "end" && !last) said.push(`If it fails, ${place(step.whenFailed)}.`);
  if (step.kind === "command" || step.kind === "agentTurn" || step.kind === "parallel") {
    said.push(step.whenEmpty === undefined || step.whenEmpty === "end" || last ? "With nothing to say, the run ends there." : `With nothing to say, ${place(step.whenEmpty)}.`);
  }
  return said;
}

/** Where each run's result goes, as the card says it: a change of an automation that tells nobody, or another app, keeps it so. */
function resultsSaid(mode: Job["delivery"]["mode"], elsewhere: string | undefined): string {
  if (mode === "none") return "kept with each run, and nothing is sent";
  if (mode === "webhook") return "sent to another app, as they are now";
  return elsewhere ? `sent to ${elsewhere}, not here` : "here";
}

/**
 * Whether a change leaves its results in the chat where the job it would rewrite sends them. It is then not named, on
 * the card or to the agent: it can be another person's, and this one is asked for and read where that job is not to be
 * seen. No yes to it is asked either, since it stays as it is.
 */
export function leavesResults(store: Pick<CronPort, "get">, job: Job): boolean {
  const replaced = job.proposal?.replaces ? store.get(job.proposal.replaces) : null;
  if (!replaced) return false;
  const [now, then] = [deliveryTarget(replaced), deliveryTarget(job)];
  return now.gatewayId === then.gatewayId && now.chatId === then.chatId;
}

/** The card: who proposes what, when it runs, and where it reports — and how to answer it without buttons. */
export function proposalCard(job: Job, when: string, shown: { buttons: boolean; nameOf: NameOf; /** Where its results go when not here, in words. */ results?: string | undefined }): string {
  const change = job.proposal?.replaces ? ` (a change to job ${job.proposal.replaces})` : "";
  const lines = [
    `📋 **${shown.nameOf(job.proposal?.by ?? job.agentId)}** proposes ${job.trigger.kind === "webhook" ? "a webhook" : job.trigger.kind === "manual" ? "work started by hand" : "a scheduled job"}: **${job.name}**${change}`,
    `When: ${job.trigger.kind === "webhook" ? "a request to its own URL, shown once it is on" : job.trigger.kind === "manual" ? "when somebody presses Run now" : when}`,
    `Does: ${doesLine(job.agentId, job.payload, shown.nameOf)}`,
    // Read in the person's own chat, where they asked for nothing.
    ...(job.proposal?.app ? [`Asked for ${job.proposal.app}, a connected app.`] : []),
    // Named on the card a person turns on, since that is their yes to it: results sent elsewhere are not asked about again.
    `Results: ${resultsSaid(job.delivery.mode, shown.results)}`,
    ...(job.delivery.once ? ["Tells once: after the first run that tells you something, it turns itself off."] : []),
    ...(job.delivery.lasts !== undefined ? [`Lasts: ${lastsWords(job.delivery.lasts)} from when it is turned on. Then it turns itself off and says so${job.delivery.once ? ", if it has told nothing by then" : ""}.`] : []),
    "It stays off until somebody turns it on.",
  ];
  if (!shown.buttons) lines.push(`Turn on: /schedule on ${job.id}, or /schedule discard ${job.id}`);
  return lines.join("\n");
}

export function settledCard(job: Pick<Job, "name">, on: boolean, who: string): string {
  return on ? `✅ **${job.name}** turned on by ${who}.` : `🗑 **${job.name}** discarded by ${who}.`;
}

/** Why an agent may not propose this now, or null: too many waiting, or a change to a job that is not there to change. */
export function proposalRefusal(store: Pick<CronPort, "list" | "get">, agentId: string, input: Pick<JobInput, "trigger">, replaces?: string): string | null {
  const replaced = replaces === undefined ? null : store.get(replaces);
  if (replaces !== undefined && !replaced) return `There is no job ${replaces} to change.`;
  if (replaced?.proposal && replaced.proposal.by !== agentId) return `${replaces} is ${replaced.proposal.by}'s proposal, still waiting: only ${replaced.proposal.by} changes it.`;
  // By who proposed, not by who would run it: counted by the runner, an agent proposing for another had no ceiling. A
  // change to one of its own waiting proposals rewrites that one, so it adds none.
  const waiting = store.list({ includeDisabled: true }).filter((job) => job.proposal?.by === agentId).length;
  if (!replaced?.proposal && waiting >= OPEN_PROPOSALS) return `${OPEN_PROPOSALS} of your proposals are waiting already. A person answers those first.`;
  if (!replaced) return null;
  // A webhook keeps its URL and a schedule its clock: one cannot become the other in place.
  if ((replaced.trigger.kind === "webhook") !== (input.trigger.kind === "webhook")) {
    return "A change keeps the job's trigger a webhook, or a schedule, as it was: propose a new job for the other.";
  }
  return null;
}

/**
 * Why a person who is not an admin may not turn this change on, or null. A change keeps the job's agent, so one to
 * another agent's job — or to one reporting to another chat — would let an agent asked in one person's DM rewrite work
 * that runs as somebody else's agent, for readers who never saw the card.
 */
export function changeRefusal(store: Pick<CronPort, "get">, job: Job): string | null {
  const replaced = job.proposal?.replaces ? store.get(job.proposal.replaces) : null;
  if (!replaced) return null;
  if (replaced.agentId === job.proposal?.by && replaced.target.gatewayId === job.target.gatewayId && replaced.target.chatId === job.target.chatId) return null;
  return "It changes a job of another agent, or one that reports to another chat: only an admin can turn that on.";
}

/**
 * A change's delivery, said from the chat its job stands in. The change stands where it was asked for, which is where
 * its card is: written over the job, that chat became the job's own, and a run read and kept another conversation.
 */
function deliveryAt(change: Job, home: JobTarget): JobDelivery {
  const { gatewayId: _gateway, chatId: _chat, ...rest } = change.delivery;
  const to = deliveryTarget(change);
  return to.gatewayId === home.gatewayId && to.chatId === home.chatId ? rest : { ...rest, ...to };
}

/** What a person is told who says yes to a change of an automation that is not theirs. */
const NOT_THEIRS_TO_CHANGE = "It changes an automation that is someone else's: only they, or an admin, can turn that on.";

/**
 * A person's yes: the job is on, runs as them, and is theirs (`by.owner`, the person as People writes an id). A change takes the shape of the job it replaces — whose history
 * and URL it keeps — and the proposal goes.
 */
export function turnOnProposal(
  store: CronPort,
  id: string,
  by: { actor: string; as: string; owner?: string; /** Whether this person may change that job: its owner, or an admin. */ mayChange?: (job: Job) => boolean },
): { job: Job } | { refused: string } {
  const job = store.get(id);
  if (!job?.proposal) return { refused: "That proposal is no longer waiting." };
  // It waits as long as nobody answers it, past its own time too: turned on then, it would be said to be and never run.
  const passed = store.passed(job.trigger);
  if (passed) return { refused: passed };
  const replaces = job.proposal.replaces;
  // A change whose job was removed before this yes holds the whole automation: it is turned on as its own.
  const replaced = replaces ? store.get(replaces) : null;
  if (replaces && replaced) {
    // A change rewrites the job it replaces, so the yes is that job's owner's, or an admin's: anyone else who can see
    // the card would change another person's automation with one press.
    if (by.mayChange && !by.mayChange(replaced)) return { refused: NOT_THEIRS_TO_CHANGE };
    // Changed first, the proposal let go after: a change the store refuses leaves the proposal there to discard.
    let changed: Job | null;
    try {
      changed = store.update(replaces, { name: job.name, trigger: job.trigger, payload: job.payload, delivery: deliveryAt(job, replaced.target), session: job.session }, by.actor);
    } catch (err) {
      if (err instanceof CronValidationError) return { refused: err.message };
      throw err;
    }
    if (!changed) return { refused: `The job it would change, ${replaces}, is gone.` };
    // What it was allowed always was a yes to its old shape: the new one asks again.
    for (const grant of changed.allowed ?? []) store.disallow(replaces, grant.keys[0]!, by.actor);
    store.delete(id, by.actor);
    store.settleProposal(replaces, by.as, by.owner);
    // The card says it was turned on: one that was off, after its failures or its one run, is on again from this yes.
    if (!changed.enabled) store.setEnabled(replaces, true, by.actor);
    return { job: store.get(replaces)! };
  }
  store.settleProposal(id, by.as, by.owner);
  return { job: store.setEnabled(id, true, by.actor)! };
}

/** What a proposal is for, kept for whoever answers it: the agent, the chat its card went to, and who asked; the job it changes, and the app it was asked for through. */
export function proposalFor(agentId: string, where: { gatewayId: string; chatId: string; senderId: string }, at: number, more: Pick<JobProposal, "replaces" | "app"> = {}): JobProposal {
  return { by: agentId, gatewayId: where.gatewayId, chatId: where.chatId, for: where.senderId, at, ...more };
}
