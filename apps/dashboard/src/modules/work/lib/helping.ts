/**
 * What is helping out, a card each: every helper, background job, ask and service running now, with what it is in a
 * line, whose it is, what it is for and how long it has been at it. Pure, so each kind is tested without a page.
 *
 * What it is for is read from where it reports: a mission's work reports to the mission's own chat, whose id is the
 * mission's, and anything else to the chat it was started from. A chat is said by its group's name or the person in
 * it where the install knows one, and as "a chat" where it does not: an admin is shown every job, another person's too,
 * so "your chat" would not always be true.
 */

import type { BackgroundJob, KnownChat, MissionView } from "@nouride/wire";
import type { Pose } from "@/commons/components/brand/Mascot";
import { howLong } from "@/commons/lib/format";
import { jobTitle, kindOf, ranFor, type JobKind } from "@/commons/lib/job-words";
import { missionName } from "@/commons/lib/mission-name";

/** A mission's turns, and what they leave running, report on this connection: the chat id is the mission's. */
const MISSION_GATEWAY = "web:mission";

type Kind = JobKind | "service";

/**
 * The cat on a card, by what the card is: typing at a laptop for a helper, an agent at work on a piece handed to it;
 * a coffee in hand for a command its agent left running and waits on; the paper plane for something asked of another
 * agent; headphones on at a laptop for a server kept up until it is stopped.
 */
const POSE: Record<Kind, Pose> = { helper: "working", command: "coffee", ask: "sent", service: "coding" };

export interface Helping {
  id: string;
  kind: Kind;
  pose: Pose;
  /** What it is, in a line: a helper's goal, what was asked, a command as it was run. */
  title: string;
  /** A command is set in the face for code. */
  code: boolean;
  /** "Nix's job · for the mission · 4 min". */
  line: string;
  /** The mission it is for, where it is one: its name, for a pointer's rest. */
  mission?: string;
}

export interface HelpingContext {
  nameOf: (agentId: string) => string;
  missions: readonly Pick<MissionView, "id" | "title" | "goal">[];
  chats: readonly KnownChat[];
  now?: number;
}

/** Running, with a process behind it: a row a stopped Nouride left saying "running" is helping nobody. */
export function runningNow(jobs: readonly BackgroundJob[]): BackgroundJob[] {
  return jobs.filter((job) => job.status === "running" && job.processAlive !== false);
}

const named = (name: string | undefined): name is string => name !== undefined && name.trim() !== "" && !/^[+\-\d\s]+$/.test(name);

function whatFor(job: BackgroundJob, context: HelpingContext): { words: string; mission?: string } {
  if (job.gatewayId === MISSION_GATEWAY) {
    const mission = context.missions.find((one) => one.id === job.chatId);
    return mission ? { words: "for the mission", mission: missionName(mission) } : { words: "for a mission" };
  }
  const chat = context.chats.find((one) => one.gatewayId === job.gatewayId && one.chatId === job.chatId);
  if (chat?.kind === "group") return { words: chat.title ? `for ${chat.title}` : "for a group chat" };
  const person = chat?.people.find(named);
  return { words: person ? `for a chat with ${person}` : "for a chat" };
}

function whose(job: BackgroundJob, kind: Kind, context: HelpingContext): string {
  const agent = context.nameOf(job.agentId);
  if (kind === "ask" && job.ask) return `${agent} asked ${context.nameOf(job.ask.agent)}`;
  return `${agent}'s ${kind === "command" ? "job" : kind}`;
}

export function helpingOut(jobs: readonly BackgroundJob[], context: HelpingContext): Helping[] {
  const now = context.now ?? Date.now();
  return runningNow(jobs).map((job) => {
    const kind: Kind = job.service ? "service" : kindOf(job);
    const reports = whatFor(job, context);
    const time = howLong(Math.max(0, ranFor(job, now)));
    return {
      id: job.id,
      kind,
      pose: POSE[kind],
      title: kind === "ask" && job.ask ? job.ask.task : jobTitle(job),
      code: kind === "command" || kind === "service",
      line: [whose(job, kind, context), reports.words, kind === "service" ? `up for ${time}` : time].join(" · "),
      ...(reports.mission ? { mission: reports.mission } : {}),
    };
  });
}
