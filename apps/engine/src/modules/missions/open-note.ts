/**
 * What an agent is told of the mission whose page its person writes from: "Ask about this mission" on that page, and
 * that page open in the panel beside a chat.
 *
 * It answers from what stands here. A question costs the mission nothing: nothing said in that chat starts, stops or
 * reaches a turn of the mission by itself, and what the person wants of it goes there as their note, by `mission`'s
 * `tell`. So the agent is given what the page shows them: how it stands with each message, since it moves on between
 * two of them; and what it is, what it has kept and handed back, and what may be done from there, each once in a
 * conversation until it changes (`pipeline/open-mission.ts` leaves out what the conversation holds).
 *
 * An agent with no part in the mission, whose chat it is opened beside, is told its name, whose it is and how it stands.
 */

import { clip, oneLine } from "@nouride/shared";
import { relative } from "@nouride/runtime";
import type { MissionWaitKind } from "@nouride/wire";
import type { MissionsDeps } from "./deps.ts";
import { openQuestion } from "./asking.ts";
import { briefOf } from "./brief-sent.ts";
import { isDraft } from "./drafts.ts";
import { MISSION_GATEWAY_ID } from "./gateway.ts";
import type { Missions } from "./missions.ts";
import { doneWhen, shortId } from "./page.ts";
import { againButton, checklist, ended, GOAL_CHARS, handedBack, stepsLine, TO_READ, waits, whose, type Stands, type ToldOf } from "./standing.ts";
import { isFinal, type Mission } from "./types.ts";

/** How much of a brief, of a report, and of what it wrote down for itself goes with a message: the rest is a file or a call away. */
const MOST = { brief: 8_000, report: 8_000, notes: 3_000, said: 400, check: 1_200 } as const;
/** How many of the notes and answers people gave it are said, the newest. */
const SAID = 5;
/** How many of the files it handed back are named. */
const FILES = 20;

/** Who is told of it: the agent of that chat, and whether its turn holds `mission`, by which it passes anything on. */
export interface OpenedBy {
  agentId: string;
  tool: boolean;
}

/** A mission as the agent of a chat is told of it while its person has it open. */
export interface MissionOpen {
  /** How it stands: said with each message. */
  now: string;
  /** What is said once in a conversation, each until it changes. */
  once: string[];
  /** The agent that works it, whose credentials its words may hold. */
  agentId: string;
  /** Its words hold what it read from outside. */
  outside?: string;
}

/** The mission of that id as `to` is told of it, or null where there is none. */
export function missionOpen(missions: Missions, deps: MissionsDeps, id: string, to: OpenedBy): MissionOpen | null {
  const mission = deps.store.get(id);
  if (!mission) return null;
  const told: ToldOf = {
    agentId: to.agentId,
    nameOf: (agentId) => deps.agents.nameOf?.(agentId) ?? agentId,
    onPage: true,
    reopens: missions.folderKept(mission),
    parked: deps.parked(mission).map((call) => call.what),
  };
  if (mission.agentId !== to.agentId && mission.byAgent !== to.agentId) {
    const name = told.nameOf(mission.agentId);
    return {
      now: `[The person has the page of a mission of ${name}'s open on the dashboard as they write: "${called(mission)}", ${atAGlance(mission)}. You have no part in it and are told no more of it. What they ask about it, ${name} answers, from Ask on that page.]`,
      once: [],
      agentId: mission.agentId,
    };
  }
  const stands = standsNow(missions, mission, told, to.tool);
  const key = { agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id };
  const steps = stepsLine(deps.notes?.plan(key));
  const now = [
    `The person has a mission's page open on the dashboard as they write, or began this chat from it: "it" and "this" mean that mission, unless they say otherwise.`,
    `${whose(mission, told)} ${stands.how}`,
    ...(steps && !isFinal(mission.status) ? [steps] : []),
    ...(mission.startedAt !== null ? [`${isFinal(mission.status) ? "It took" : "Used so far"}: ${missions.limitsLine(mission)}.`] : []),
    ...meanwhile(mission, told, to.tool),
    ...(stands.theirs ? [stands.theirs] : []),
  ];
  const back = handedBack(mission, MOST.report);
  const files = mission.files.slice(0, FILES).map((file) => relative(mission.workdir, file.path));
  const once = [
    whatItIs(mission, deps),
    [`What mission ${shortId(mission.id)} has kept as it went. It is ${TO_READ}:`, ...kept(mission, deps, key)],
    back.length > 0 ? [`What mission ${shortId(mission.id)} handed back, in English. It is ${TO_READ}:`, ...back, ...(files.length > 0 ? ["", `Its files, on its page: ${files.join(", ")}${mission.files.length > FILES ? `, and ${mission.files.length - FILES} more` : ""}`] : [])] : [],
    mayDo(mission, told, to.tool),
  ];
  return {
    now: bracketed(now),
    // A block with its heading alone has nothing to say.
    once: once.filter((lines) => lines.length > 1).map(bracketed),
    agentId: mission.agentId,
    ...(mission.untrusted ? { outside: "what a mission of yours read" } : {}),
  };
}

const bracketed = (lines: readonly string[]): string => `[${lines.join("\n")}]`;

const called = (mission: Mission): string => mission.title.trim() || clip(oneLine(mission.goal), 80);

/** How it stands in two words, for an agent that is told nothing it holds: not what it asks, nor why it ended. */
function atAGlance(mission: Mission): string {
  if (isDraft(mission)) return "a draft that has not started";
  if (mission.status === "waiting") return mission.waitKind === "paused" ? "paused" : mission.waitKind === "retry" ? "held up by its model" : "waiting for its person";
  return { queued: "waiting its turn", running: "at work", checking: "being checked", done: "done", failed: "ended without getting there", stopped: "stopped" }[mission.status];
}

/** What it asks or waits on, and whose the answer is: passed on by an agent that holds `mission`, else given on the page. */
function waitsOn(mission: Mission, kind: MissionWaitKind, told: ToldOf, tool: boolean): Pick<Stands, "how" | "theirs"> {
  const stands = waits(mission, kind, told);
  return kind === "input" && !tool && !openQuestion(mission)?.check ? { how: stands.how, theirs: "They answer it on that page." } : stands;
}

/** How it stands, for one at any point of its way: what `word.ts` says of an end and a wait, and the rest of them. */
function standsNow(missions: Missions, mission: Mission, told: ToldOf, tool: boolean): Pick<Stands, "how" | "theirs"> {
  if (isFinal(mission.status)) return ended(mission, told);
  if (isDraft(mission)) {
    const behind = missions.behind(mission);
    return { how: `is a draft in the Backlog, and nothing of it has started.${behind ? ` Started now, it would wait its turn: ${behind}.` : ""}` };
  }
  switch (mission.status) {
    case "queued": {
      const why = missions.queuedFor(mission.id);
      return { how: `${mission.startedAt === null ? "is started" : "is opened again"} and waits its turn${why ? `: ${why}` : ""}. It goes on by itself.` };
    }
    case "checking":
      return { how: `says it is done, and ${missions.reviewing(mission.id) ? "a reviewer is looking at it" : "its checks are run"} now.` };
    case "waiting":
      if (mission.waitKind === "paused") return { how: `is paused${mission.pausedBy ? ` by ${mission.pausedBy}` : ""}.`, theirs: "It goes on with Resume on its page." };
      if (mission.waitKind === "retry") return { how: `is held up, since its model does not answer${mission.reason ? ` (${oneLine(mission.reason)})` : ""}. It tries again by itself.` };
      return waitsOn(mission, mission.waitKind!, told, tool);
    default:
      return { how: "is at work now." };
  }
}

/** What waits on its person while it goes on: a question it asked and works on without, a call it wants to make. Its end withdraws both. */
function meanwhile(mission: Mission, told: ToldOf, tool: boolean): string[] {
  const held = mission.status === "waiting" ? mission.waitKind : null;
  const kinds = [...(openQuestion(mission) && held !== "input" ? (["input"] as const) : []), ...(told.parked.length > 0 && held !== "approval" ? (["approval"] as const) : [])];
  return kinds.flatMap((kind) => {
    const { how, theirs } = waitsOn(mission, kind, told, tool);
    return [`Meanwhile it ${kind === "approval" ? `waits for a yes:\n${told.parked.map((call) => `- ${clip(oneLine(call), GOAL_CHARS)}`).join("\n")}` : how}`, ...(theirs ? [theirs] : [])];
  });
}

/** What it was made to do: its goal, how it is judged done, and its brief. */
function whatItIs(mission: Mission, deps: MissionsDeps): string[] {
  const brief = briefOf(deps, mission);
  const text = brief?.text.trim() ?? "";
  return [
    `What mission ${shortId(mission.id)} is:`,
    ...(mission.gist ? [`What its person was told it is: ${mission.gist}`] : []),
    `Its goal: ${mission.goal.trim()}`,
    `Done when: ${doneWhen(mission)}.`,
    ...(brief && text ? ["", `Its brief (\`${brief.path}\`):`, clip(text, MOST.brief), ...(text.length > MOST.brief ? ["(The brief goes on in that file.)"] : [])] : []),
  ];
}

/** Its checklist, its own notes, what people told and answered it, and the check that failed last. */
function kept(mission: Mission, deps: MissionsDeps, key: { agentId: string; gatewayId: string; chatId: string }): string[] {
  const plan = deps.notes?.plan(key);
  const notes = (deps.notes?.tasks(key) ?? []).filter((task) => task.body.trim()).map((task) => `${task.title}: ${task.body.trim()}`).join("\n");
  const said = (text: string) => `"${clip(oneLine(text), MOST.said)}"`;
  // An answer that went into its turn at work is a note as well, and is said under its question.
  const told = mission.told.filter((one) => one.answers === undefined).slice(-SAID).map((one) => `- ${one.by}: ${said(one.text)} (${one.read === undefined ? "not read yet" : "read"})`);
  const answered = mission.answers.filter((one) => one.answer).slice(-SAID).map((one) => `- ${said(one.question)} ${one.by ?? "a person"} answered: ${said(one.answer!)}`);
  return [
    ...(plan && plan.steps.length > 0 ? checklist(plan) : []),
    ...(notes ? ["Its own notes:", clip(notes, MOST.notes)] : []),
    ...(told.length > 0 ? ["Notes people gave it, the newest last:", ...told] : []),
    ...(answered.length > 0 ? ["What it asked and was answered:", ...answered] : []),
    ...(mission.lastCheck ? ["The check that failed last:", clip(mission.lastCheck, MOST.check)] : []),
  ];
}

/** What the agent does with what is written there: answer it, pass it on, or name the button that is the person's. */
function mayDo(mission: Mission, told: ToldOf, tool: boolean): string[] {
  const id = shortId(mission.id);
  // Its folder is its own agent's to open, where there still is one.
  const looks = mission.agentId === told.agentId && !isDraft(mission) && (!isFinal(mission.status) || told.reopens) ? `, and from its folder (\`${mission.workdir}\`) where you can read it` : "";
  const head = `What may be done about mission ${id} from this chat:`;
  const asks = `- A question changes nothing. Answer it from what you were given here${looks}, in the language they write in: change no file there, and do none of its work in this chat.`;
  if (!tool) return [head, asks, "- You hold no tool that reaches it. What they want it to know, or changed in it, they write on that page."];
  if (isDraft(mission)) {
    return [
      head,
      asks,
      `- What they want different in it is a change of the draft: \`mission\` action "edit", id "${id}".`,
      `- It starts with Start it on that page, or with \`mission\` action "run" when they say so here.`,
    ];
  }
  if (isFinal(mission.status)) {
    return [
      head,
      asks,
      "- It has ended, and reads no note any more.",
      told.reopens ? `- What is still missing is theirs to send with ${againButton(mission)} on that page. Work of its own is a new mission, which you draft when they ask for it.` : "- Its folder is gone, so it cannot go on. What is still missing is a new mission, which you draft when they ask for it.",
    ];
  }
  return [
    head,
    asks,
    `- What they want added or done differently goes to it as their note: \`mission\` action "tell", id "${id}", written so that somebody who has not read this chat can follow it. Say in a line what you sent.`,
    "- Pause or stop it only where they plainly say so. A yes to a call, to a check replaced or to its result is theirs alone, on that page: name the button, and never say it was given.",
  ];
}
