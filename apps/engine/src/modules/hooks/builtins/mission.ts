/**
 * `/mission` — a person's side of missions in the chat. `/mission <goal>` asks the agent addressed to draft one from
 * that goal, since every mission an agent starts is a draft first: a turn of its own that reads what it needs, writes
 * the brief and checks, or asks in the chat first when the goal is unclear; `/mission` lists what has not ended, as the board has it: *Needs you*, Working, Backlog;
 * `/mission stop|pause|continue|accept <id>` and `/mission answer <id> <text>` act on one; `/mission tell <id> <words>` (0.8.10)
 * gives it words while it works. Most missions are started by the agent without a command — this is the explicit way, and
 * the way back in.
 */

import { clip } from "@nouride/shared";
import type { Missions } from "@/modules/missions/missions.ts";
import { doneWhen, shortId } from "@/modules/missions/page.ts";
import { isDraft } from "@/modules/missions/drafts.ts";
import { missionOffFor, missionOffRefusal } from "@/modules/missions/start.ts";
import { inChat, isFinal, seenAs, type Mission } from "@/modules/missions/types.ts";
import type { Hook, HookContext } from "../types.ts";
import { agentNamed, uses } from "../format.ts";

/** What `/mission` reaches of the missions. */
export type MissionCommands = Pick<Missions, "start" | "stop" | "pause" | "continueMission" | "answer" | "accept" | "acceptOutside" | "tell" | "bringing" | "find" | "forChat" | "openFor" | "now" | "limitsLine" | "forStatus" | "load" | "running" | "retryAttempt" | "queuedFor">;

const VERBS = ["stop", "pause", "continue", "accept", "answer", "tell", "show"] as const;

/** How a mission is asked for: the one use an empty list says. */
const ASK = uses([["/mission <goal>", "this agent drafts one from your goal; it runs once you start it, and reports here"]]);

const USAGE = [
  ASK,
  uses([
    ["/mission", "what needs you, what is at work and the backlog"],
    ["/mission show <id>", "one in full, an ended one too"],
    ["/mission accept <id>", "start a draft, or accept one that waits as it is"],
    ["/mission answer <id> <answer>", "answer its question"],
    ["/mission tell <id> <words>", "tell it something while it works; read before its next step, never a new goal. A picture or file sent with it, or replied to, goes along"],
    ["/mission pause <id>", "stop its work for now and keep everything"],
    ["/mission continue <id>", "go on from its checklist, whenever you like"],
    ["/mission continue <id> <what is missing>", "open one that has ended again: it goes on where it left off"],
    ["/mission stop <id>", "end it"],
    ['/mission accept <id> --outside "<note>"', "done another way, closed as accepted without its checks"],
  ]),
].join("\n");

/** One mission in full: what decides it is done, where it stands, and the whole of what it asks. */
function show(mission: Mission, limits: string, nameOf: (agentId: string) => string): string {
  const lines = [
    `${mission.title} · ${shortId(mission.id)} · ${nameOf(mission.agentId)} · ${state(mission)}`,
    `Goal: ${mission.goal}`,
    `Done when: ${doneWhen(mission)}.`,
    `Limits: ${limits}`,
  ];
  const asked = mission.answers.at(-1);
  if (mission.status === "waiting" && mission.waitKind === "input" && asked) lines.push(`Asks: ${asked.question}`);
  else if (mission.status === "waiting" && mission.waitKind === "paused") lines.push(`Paused by ${mission.pausedBy ?? "someone"}: /mission continue ${shortId(mission.id)} goes on from its checklist.`);
  else if (mission.reason) lines.push(`${mission.status === "waiting" ? "Waiting for" : "Why"}: ${mission.reason}`);
  if (mission.report) lines.push(`Report: ${mission.report}`);
  const told = mission.told.at(-1);
  if (told) lines.push(`Told while it worked: ${mission.told.length}. Latest, ${told.read === undefined ? "not read yet" : `read in turn ${told.read}`}: "${clip(told.text, 200)}"`);
  return lines.join("\n");
}

/**
 * What the agent's turn is asked for `/mission <goal>`: the goal as the person wrote it, and a draft made of it, never
 * a mission started. The words that carry the rule are asserted by a test. Both languages are said here: these words
 * stand where a person's message does, and a model answered an Indonesian goal in the language of the words around it;
 * told only that what it writes to them is in theirs, it wrote the goal in Indonesian, which is refused.
 */
export function draftAsked(goal: string): string {
  return (
    `The person sent /mission with this goal: "${goal}"\n\n` +
    "Draft a mission for it with the `mission` tool, action \"start\": read what you need first, then write its title, " +
    "goal, brief and checks in English, and its summary in the language they wrote the goal in. If the goal is unclear, " +
    "ask in this chat first and draft once it is clear. The draft runs only when the person starts it. What you write to " +
    "them here is in their language too."
  );
}

function state(mission: Mission): string {
  // A draft waits for its start, not on anybody: "needs you (accept)" read as a result to accept.
  if (isDraft(mission)) return "draft";
  if (mission.status === "waiting" && mission.waitKind === "paused") return "paused";
  // Held up for its model: it tries again by itself, and nothing is asked of anybody.
  if (mission.status === "waiting" && mission.waitKind === "retry") return "held up, tries again by itself";
  return seenAs(mission.status) === "needs_you" ? `needs you (${mission.waitKind ?? "?"})` : mission.status;
}

/** Whether this sender may act on this mission from here: its chat, and in a room the person who started it or an admin. */
function mayAct(ctx: HookContext, mission: Mission): boolean {
  if (mission.gatewayId !== ctx.gatewayId || mission.chatId !== ctx.chatId) return false;
  return ctx.envelope.chatType === "dm" || mission.startedBy === ctx.senderId || ctx.deps.isAdmin?.(ctx.envelope) === true;
}

/** The board's three stages, in the order a chat reads them: what waits on a person first. */
const STAGES = [
  { id: "needs", title: "Needs you" },
  { id: "working", title: "Working" },
  { id: "backlog", title: "Backlog" },
] as const;
type Stage = (typeof STAGES)[number]["id"];

/**
 * The stage a mission that has not ended is in, as the dashboard's board has it: a draft is the backlog, whoever
 * drafted it; one held up for its model tries again by itself and asks nothing of anybody, so it is at work.
 */
export function stageOf(mission: Pick<Mission, "status" | "waitKind" | "startedAt">): Stage {
  if (isDraft(mission)) return "backlog";
  if (mission.status === "waiting" && mission.waitKind !== "retry") return "needs";
  return "working";
}

/**
 * What `/mission` lists. In a room, the room's missions, as before. In a direct chat, the agent's own wherever each was
 * started, for whoever may see them: the chat's and the ones this person started, and all of them for an admin. A
 * mission's title can say what another chat asked for, so it is not shown to whoever writes to the agent.
 */
function listed(missions: MissionCommands, ctx: HookContext): Mission[] {
  const here = missions.forChat(ctx.gatewayId, ctx.chatId).filter((mission) => !isFinal(mission.status));
  if (ctx.envelope.chatType !== "dm") return here;
  const admin = ctx.deps.isAdmin?.(ctx.envelope) === true;
  const elsewhere = missions
    .openFor(ctx.agent.config.id)
    .filter((mission) => !here.some((one) => one.id === mission.id))
    .filter((mission) => admin || (mission.gatewayId === ctx.gatewayId && mission.startedBy === ctx.senderId));
  return [...here, ...elsewhere];
}

/**
 * The list a chat reads: what has not ended, by stage, a stage with nothing in it left out. Ended ones are not listed.
 * A stage's name stands out and a blank line parts the stages; a mission is one line that leads with its name, the
 * words a person knows it by, then its id and where it stands. `whose` names its agent: a room holds several agents'.
 */
export function missionsSaid(open: readonly Mission[], isHere: (mission: Mission) => boolean, whose?: (agentId: string) => string): string {
  // How one is asked for, and no more: the whole usage under an empty list was six long lines about missions there are none of.
  if (open.length === 0) return `No mission is in the backlog, at work or waiting here.\n\n${ASK}`;
  const stages: string[] = [];
  for (const stage of STAGES) {
    const inIt = open.filter((mission) => stageOf(mission) === stage.id).sort((a, b) => b.createdAt - a.createdAt);
    if (inIt.length === 0) continue;
    // A draft started from here is started from here; the way is said once, beside the stage's name.
    const start = stage.id === "backlog" && inIt.some(isHere) ? " · /mission accept <id> starts one" : "";
    const lines = inIt.map((mission) => `• ${mission.title.trim() || "untitled"} · \`${shortId(mission.id)}\`${whose ? ` · ${whose(mission.agentId)}` : ""} · ${state(mission)}${isHere(mission) ? "" : " · started in another chat"}`);
    stages.push([`**${stage.title}** (${inIt.length})${start}`, ...lines].join("\n"));
  }
  return stages.join("\n\n");
}

function list(missions: MissionCommands, ctx: HookContext): string {
  return missionsSaid(listed(missions, ctx), (mission) => mission.gatewayId === ctx.gatewayId && mission.chatId === ctx.chatId, ctx.envelope.chatType === "dm" ? undefined : agentNamed(ctx));
}

/** The three that say something to a mission, which take the files of their message with them. */
const SAYING = ["tell", "answer", "continue"] as const;

/** `Hook.readsFiles`: a goal is its agent's to read with what was sent beside it, and those three hand files on. */
function readsFiles([first]: readonly string[]): boolean {
  const verb = VERBS.find((one) => one === first?.toLowerCase());
  return first !== undefined && (verb === undefined || SAYING.some((one) => one === verb));
}

/**
 * Words to a mission, with the files of the command's own message and of the one it replies to: a note, an answer, what
 * is wanted as it goes on. Said back where they went and what went with them; continue and answer otherwise go on quietly.
 */
async function say(missions: MissionCommands, ctx: HookContext, mission: Mission, verb: (typeof SAYING)[number], words: string): Promise<string | undefined> {
  const given = (await ctx.deps.filesWith?.(ctx.agent.config.id, ctx.envelope)) ?? [];
  if ("error" in given) return `Nothing was sent: ${given.error}`;
  const as = { gatewayId: ctx.gatewayId, senderId: ctx.senderId };
  const who = inChat(ctx.envelope.senderName || ctx.senderId, as);
  const said =
    verb === "tell"
      ? await missions.bringing(mission.id, given, (came) => missions.tell(mission.id, words, who, came))
      : verb === "answer"
        ? await missions.bringing(mission.id, given, (came) => missions.answer(mission.id, words, who, came))
        : await missions.bringing(mission.id, given, (came) => missions.continueMission(mission.id, who, { note: words, as, ...came }), true);
  if ("refused" in said) return said.refused;
  // One opened again after its end says itself that it goes on, or what it waits for.
  return said.said ?? (isFinal(mission.status) ? undefined : `Mission ${shortId(mission.id)} goes on.`);
}

/**
 * `/mission`, and `/goal` as other harnesses name it (0.8.10): one objective worked turn after turn — Codex CLI, Letta
 * Code and others have it. Here it is a mission, signed off by its checks, a reviewer or a person; `/goal` got "Unknown
 * command", a dead end for a habit. Hidden, as `/daemon_restart` is: `/help` and the menus keep one name.
 */
const missionHook: Hook = {
  command: "/mission",
  description: "Long work it carries on alone: ask for one, or see what has not ended",
  readsFiles,
  handler: async (ctx) => {
    const missions = ctx.deps.missions;
    if (!missions) return { handled: true, reply: "Missions are not run in this process." };
    const [first, second, ...rest] = ctx.args;
    if (!first) return { handled: true, reply: list(missions, ctx) };
    const verb = VERBS.find((one) => one === first.toLowerCase());
    // An agent whose list leaves `mission` out drafts none: said here, before a turn that could only say it cannot.
    const off = verb ? null : missionOffFor(ctx.agent);
    if (off) return { handled: true, reply: missionOffRefusal(off) };
    if (!verb) return { handled: false, prompt: draftAsked(ctx.args.join(" ")) };
    if (!second) return { handled: true, reply: `Which mission?\n\n${USAGE}` };
    const mission = missions.find(second);
    if (!mission || !mayAct(ctx, mission)) return { handled: true, reply: `No mission ${second} here that you can act on.` };
    if (verb === "show") return { handled: true, reply: show(mission, missions.limitsLine(mission), agentNamed(ctx)) };
    // Words for it, while it works or as it waits: the answer says where they went, and what moves it if it is waiting.
    const saying = SAYING.find((one) => one === verb);
    if (saying) {
      const reply = await say(missions, ctx, mission, saying, rest.join(" "));
      return { handled: true, ...(reply === undefined ? {} : { reply }) };
    }
    const by = ctx.envelope.senderName || ctx.senderId;
    // `--outside "<note>"`: done another way, closed as accepted without its checks (0.8.7).
    const outside = verb === "accept" && rest[0] === "--outside";
    if (outside) {
      const note = rest.slice(1).join(" ").replace(/^["“]|["”]$/g, "").trim();
      const closed = missions.acceptOutside(mission.id, note, by);
      return { handled: true, ...("refused" in closed ? { reply: closed.refused } : {}) };
    }
    // These three are answered by the mission's own notice.
    const acted =
      verb === "stop"
        ? missions.stop(mission.id, by)
        : verb === "pause"
          ? missions.pause(mission.id, by)
          : missions.accept(mission.id, by, { gatewayId: ctx.gatewayId, senderId: ctx.senderId });
    return { handled: true, ...("refused" in acted ? { reply: acted.refused } : {}) };
  },
};

export const missionHooks: Hook[] = [missionHook, { ...missionHook, command: "/goal", hidden: true }];
