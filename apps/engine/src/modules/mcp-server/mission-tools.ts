/**
 * `missions` and `missions:start`: long work that one of the connection's agents does on its own and proves done.
 *
 * An app sees of it what its person sees, and may draft one. A draft runs nothing: its person is told of it in their
 * own chat, with the app named, and starts it there, as one an agent proposes. Starting one is a permission of its own:
 * it is their yes, given beforehand.
 */

import { relative } from "@nouride/runtime";
import { clip, MISSION_TITLE_MAX } from "@nouride/shared";
import type { MissionWaitKind } from "@nouride/wire";
import { openQuestion } from "@/modules/missions/asking.ts";
import { isDraft } from "@/modules/missions/drafts.ts";
import { CHECKS_MAX, GOAL_MAX } from "@/modules/missions/limits.ts";
import { questionAlone } from "@/modules/missions/options.ts";
import { doneWhen } from "@/modules/missions/page.ts";
import { isFinal, type Mission } from "@/modules/missions/types.ts";
import { type AppCaller, asText, firstOf, iso, type PersonTool, personTools, type PersonToolSources } from "./person-tools.ts";
import { agentNamed, type AgentSource, answered, type CallResult, refused, type ToolGroup } from "./tool-group.ts";

/** What an app writes of a mission it drafts. */
export interface AppDraft {
  agentId: string;
  title: string;
  goal: string;
  /** What the work is, for the person who decides on it. */
  gist: string;
  brief?: string;
  checks: string[];
  /** The reviewer's criteria, or false for no reviewer: the checks alone then say when it is done. */
  review?: string | false;
  workdir?: string;
}

interface Step {
  text: string;
  state: string;
  note?: string;
}

/** The missions of a connection's agents, as its person sees and starts them (`boot/app-work.ts`). */
export interface AppMissions {
  /** Every one of theirs that is open, and what ended in the last days: what needs them first. */
  list(caller: AppCaller): Mission[];
  /** One by its id, or the start of it; null for one that is not theirs to know of. */
  find(caller: AppCaller, id: string): Mission | null;
  /** Its checklist, as far as it has written one. */
  steps(mission: Mission): readonly Step[];
  /** Its page on the dashboard, for a person who has an account there. */
  page(caller: AppCaller, mission: Mission): string | null;
  /** Kept as a draft and told to its person, in their chat where they have one up: or why not. */
  draft(caller: AppCaller, draft: AppDraft): Promise<{ refused: string } | { mission: Mission; inChat: boolean; briefFailed: string | null }>;
  /** A draft started as its person's own yes starts it: or why not. */
  start(caller: AppCaller, draft: Mission): { refused: string } | { mission: Mission };
}

const LONGEST_BRIEF = 100_000;
/** How much of why it waits a list says, and of its report a read. */
const WHY_LISTED = 300;
const REPORT_READ = 40_000;

const NOT_HERE = "There is no such mission. missions_list has the ones this app may see.";
const mission = { type: "string", description: "The mission's id, as missions_list gives it." };
const line = (description: string) => ({ type: "string", description });

type State = "draft" | "queued" | "working" | "checking" | "waiting" | "paused" | "done" | "failed" | "stopped";

function stateOf(one: Mission): State {
  if (isDraft(one)) return "draft";
  if (one.status === "waiting") return one.waitKind === "paused" ? "paused" : "waiting";
  return one.status === "running" ? "working" : one.status;
}

/** Whom or what one that waits is waiting for, by the kind of its wait. */
const WAITS_FOR: Record<MissionWaitKind, string> = {
  approval: "its owner's yes to something it wants to do",
  input: "its owner's answer to its question",
  accept: "its owner to accept the result",
  limit: "its owner to let it go on past a limit it reached",
  stuck: "its owner: it is stuck",
  unknown_outcome: "its owner to look: a restart cut it off in the middle of something",
  after: "its owner to start it anyway or drop it: the one it was to follow did not end done",
  retry: "nobody: it was held up, and tries again by itself",
  paused: "somebody to let it go on",
};

/**
 * What it waits for and why, or why it ended. A queued one's reason is not given: it names what else is at work here,
 * which may be somebody else's.
 */
function standing(one: Mission): { waits_for?: string; why?: string } {
  if (isDraft(one)) return { waits_for: "its owner to start it" };
  if (one.status === "queued") return { waits_for: "its turn: other missions are at work" };
  const why = one.reason?.trim() && (one.status === "waiting" || isFinal(one.status)) ? { why: one.reason.trim() } : {};
  return one.status === "waiting" && one.waitKind ? { waits_for: WAITS_FOR[one.waitKind], ...why } : why;
}

/** How it stands, in a sentence after its name. */
function sentence(one: Mission): string {
  const state = stateOf(one);
  if (state === "waiting") return `waits for ${standing(one).waits_for}`;
  return { draft: "is a draft, for its owner to start", queued: "waits its turn", working: "is at work", checking: "says it is done, and is being checked", paused: "is paused", done: "is done", failed: "failed", stopped: "was stopped" }[state];
}

/** What it asks its person and has no answer to yet. */
function question(one: Mission): { question?: { text: string; choices: string[] } } {
  const open = openQuestion(one);
  return open ? { question: { text: questionAlone(open).trim(), choices: open.options ?? [] } } : {};
}

/** What it handed back, once that stands: while its checks still judge it, or it works again, what it last said is not its result. */
function handedBack(one: Mission): Record<string, unknown> {
  const accepted = one.status === "done" || one.waitKind === "accept";
  if (isDraft(one) || (!accepted && !isFinal(one.status))) return {};
  const report = one.report?.trim() ?? "";
  return {
    ...(accepted && one.summary ? { result: one.summary } : {}),
    ...(report ? { report: clip(report, REPORT_READ), ...(report.length > REPORT_READ ? { report_goes_on: true } : {}) } : {}),
    ...(one.files.length > 0 ? { files: one.files.map((file) => relative(one.workdir, file.path)) } : {}),
  };
}

export function missionTools(missions: AppMissions, from: PersonToolSources): ToolGroup {
  const settled = (steps: readonly Step[]): number => steps.filter((step) => step.state === "done" || step.state === "skipped").length;
  const page = (caller: AppCaller, one: Mission) => ((link) => (link ? { page: link } : {}))(missions.page(caller, one));
  const named = (one: Mission) => ({ mission: one.id, title: one.title, agent: one.agentId, state: stateOf(one) });

  const row = (caller: AppCaller) => (one: Mission) => {
    const { why, ...rest } = standing(one);
    const steps = missions.steps(one);
    return {
      ...named(one),
      ...rest,
      ...(why ? { why: clip(why, WHY_LISTED) } : {}),
      ...(steps.length > 0 ? { steps: `${settled(steps)} of ${steps.length} done` } : {}),
      updated: iso(one.updatedAt),
      ...page(caller, one),
    };
  };

  const whole = (caller: AppCaller, one: Mission) => {
    const steps = missions.steps(one);
    return {
      ...named(one),
      ...standing(one),
      ...question(one),
      ...(one.gist ? { about: one.gist } : {}),
      goal: one.goal,
      done_when: doneWhen(one),
      ...(steps.length > 0 ? { steps: steps.map(({ text, state, note }) => ({ text, state, ...(note ? { note } : {}) })) } : {}),
      ...(one.lastCheck && !isFinal(one.status) ? { last_check_failed: one.lastCheck } : {}),
      ...handedBack(one),
      ...(one.startedAt === null ? {} : { started: iso(one.startedAt) }),
      ...(one.endedAt === null ? {} : { ended: iso(one.endedAt) }),
      updated: iso(one.updatedAt),
      ...page(caller, one),
    };
  };

  async function draft(caller: AppCaller, args: Record<string, unknown>): Promise<CallResult> {
    const asked = draftOf(caller, args, from.agents);
    if ("refused" in asked) return refused(asked.refused);
    const kept = await missions.draft(caller, asked);
    if ("refused" in kept) return refused(kept.refused);
    const { mission: one, inChat, briefFailed } = kept;
    return answered({
      ...named(one),
      ...standing(one),
      told: inChat ? "Its owner was sent it in their own chat, and starts it from there or from its page." : "Its owner has no chat connected here: it waits in the Backlog on their Missions page.",
      ...(briefFailed ? { brief_failed: briefFailed } : {}),
      ...page(caller, one),
    });
  }

  const tools: PersonTool[] = [
    {
      scope: "missions",
      without: "see missions",
      name: "missions_list",
      description: "The missions of the agents you may ask: long work one does on its own and proves done. What waits for its owner comes first, then what is at work, then what ended in the last week.",
      parameters: { type: "object", properties: {} },
      readOnly: true,
      run: (caller) => {
        const { rows, more } = firstOf(missions.list(caller), row(caller));
        return answered({ missions: rows, ...(more ? { more } : {}) });
      },
    },
    {
      scope: "missions",
      without: "see missions",
      name: "mission_read",
      description: "One mission: its goal and what shows it is done, its checklist, what it waits for or asks its owner, and its result and report once it has them.",
      parameters: { type: "object", properties: { mission }, required: ["mission"] },
      readOnly: true,
      run: (caller, args) => {
        const found = missions.find(caller, asText(args.mission));
        return found ? answered(whole(caller, found)) : refused(NOT_HERE);
      },
    },
    {
      scope: "missions",
      without: "draft missions",
      name: "mission_draft",
      description:
        "Draft a mission: long work for one agent to do on its own, for hours if it takes them, until it is proved done. For a question or a short task use agent_ask. " +
        "Nothing runs until its owner starts it: they are sent the draft in their own chat. The agent has seen nothing of this chat, so what it must know goes in `goal` and `brief`.",
      namesAgent: true,
      parameters: {
        type: "object",
        properties: {
          agent: line("Which agent."),
          title: line(`What the work is called, in a few words for its owner: at most ${MISSION_TITLE_MAX} characters.`),
          goal: line(`What must be true once it is done, at most ${GOAL_MAX} characters. The detail goes in \`brief\`.`),
          summary: line("What its owner decides on: two to four sentences in their language, saying what they get and what it takes."),
          brief: line("All the agent needs to do it well: the context, what was settled, where things are, what to leave alone. Markdown."),
          checks: { type: "array", items: { type: "string" }, description: `Commands that pass only once the work is done, at most ${CHECKS_MAX}, run in its folder. Each only reads what is there: one that would need somebody's yes is refused.` },
          review: line("What a reviewer judges the result by, in words. Left out, the checks alone decide; with no checks, a reviewer goes by the goal."),
          workdir: line("The folder to work in, as an absolute path on the machine Nouride runs on, a repository say. Left out, it gets a folder of its own."),
        },
        required: ["agent", "title", "goal", "summary"],
      },
      run: draft,
    },
    {
      scope: "missions:start",
      without: "start missions",
      name: "mission_start",
      description: "Start a draft in its owner's place. Only when they told you to: from then on it works on its own, and uses what that takes.",
      parameters: { type: "object", properties: { mission }, required: ["mission"] },
      run: (caller, args) => {
        const found = missions.find(caller, asText(args.mission));
        if (!found) return refused("There is no such mission for this app to start.");
        if (!isDraft(found)) return refused(`That mission is no draft: it is ${stateOf(found)}.`);
        const started = missions.start(caller, found);
        return "refused" in started ? refused(started.refused) : answered({ ...named(started.mission), ...standing(started.mission), ...page(caller, started.mission) });
      },
    },
  ];
  return personTools(
    tools,
    from,
    {
      missions: "the missions of those agents, and drafting one, which its owner starts (`mission_draft`)",
      "missions:start": "starting a draft for its owner (`mission_start`)",
    },
    {
      scope: "missions",
      tell: (caller, happened) => {
        const one = happened.kind === "mission" ? missions.find(caller, happened.id) : null;
        if (!one) return null;
        const needsSomebody = one.status === "failed" || (one.status === "waiting" && one.waitKind !== "retry");
        return { level: needsSomebody ? "notice" : "info", data: { event: "mission", text: `The mission "${one.title}" ${sentence(one)}.`, ...named(one), ...standing(one), ...page(caller, one) } };
      },
    },
  );
}

/** A draft as the call wrote it, or what is missing from it. What makes a mission no mission is the missions' own to say. */
function draftOf(caller: AppCaller, args: Record<string, unknown>, from: AgentSource): AppDraft | { refused: string } {
  const agentId = agentNamed(caller.agents, args.agent, from);
  if (!agentId) return { refused: `This app may draft for ${caller.agents.join(", ") || "no agent"}.` };
  const [title, goal, gist, brief, review, workdir] = [args.title, args.goal, args.summary, args.brief, args.review, args.workdir].map(asText) as [string, string, string, string, string, string];
  for (const [name, given, is] of [["title", title, "what the work is called"], ["goal", goal, "what must be true once it is done"], ["summary", gist, "what the work is, for its owner to decide on"]] as const) {
    if (!given) return { refused: `\`${name}\` is ${is}: a draft needs one.` };
  }
  if (brief.length > LONGEST_BRIEF) return { refused: `That brief is too long: at most ${LONGEST_BRIEF} characters.` };
  if (args.checks !== undefined && !(Array.isArray(args.checks) && args.checks.every((check) => typeof check === "string"))) return { refused: "`checks` is a list of commands, each a string." };
  const checks = ((args.checks ?? []) as string[]).map((check) => check.trim()).filter(Boolean);
  return { agentId, title, goal, gist, checks, ...(brief ? { brief } : {}), ...(review ? { review } : checks.length > 0 ? { review: false as const } : {}), ...(workdir ? { workdir } : {}) };
}
