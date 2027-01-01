/**
 * What a mission's page decides about its Follow-up, apart from drawing it: what waits for the reader, the tab it opens
 * on, and its history, one list of the questions its agent asked, the notes it was given and the yeses it wanted, with
 * who said each and whether it was read. Pure, so each is tested on its own (`tests/mission-follow-up.test.ts`).
 */

import type { ApprovalPreview, ApprovalRequest, MissionAnswered, MissionDetail, MissionSettled, MissionTold, MissionView } from "@nouride/wire";
import { asksSetting, type AskedFor, yesTo } from "@/commons/lib/asked-as";
import { openQuestion } from "@/commons/lib/mission-waits";
import { questionLine } from "@/commons/lib/question";

/** The page's parts, in order, by what the address calls them (`?tab=`). */
const MISSION_TABS = ["progress", "follow-up", "details"] as const;
export type MissionTab = (typeof MISSION_TABS)[number];

export const isMissionTab = (tab: unknown): tab is MissionTab => (MISSION_TABS as readonly unknown[]).includes(tab);

export interface Waits {
  /** The one question it asked that nobody has answered. */
  question: MissionAnswered | null;
  /** What its agent wants a yes for before it does it. */
  approvals: ApprovalRequest[];
  /** How many in all: the tab's count. */
  n: number;
}

/** What waits for the reader: nothing for one who may not answer it, to whom an open question is a line of the history. */
export function waitsOf(detail: Pick<MissionDetail, "mission" | "parked">, mayAnswer: boolean): Waits {
  const question = mayAnswer ? openQuestion(detail.mission) : null;
  const approvals = mayAnswer ? detail.parked : [];
  return { question, approvals, n: (question ? 1 : 0) + approvals.length };
}

/** The tab a page opens on, where its address names none: Follow-up with something waiting there, else Progress. */
export const openingTab = (waits: Pick<Waits, "n">): MissionTab => (waits.n > 0 ? "follow-up" : "progress");

/** One line of the history. `key` names it on the page: a question by when it was asked, the others by their id. */
export type Entry =
  | { kind: "question"; key: string; at: number; asked: MissionAnswered }
  | { kind: "note"; key: string; at: number; note: MissionTold }
  | { kind: "yes"; key: string; at: number; settled: MissionSettled };

export const questionKey = (asked: Pick<MissionAnswered, "at">): string => `question-${asked.at}`;
export const noteKey = (note: Pick<MissionTold, "id">): string => `note-${note.id}`;
export const yesKey = (asked: Pick<MissionSettled, "id">): string => `yes-${asked.id}`;

/**
 * All that was said, newest first: a question by its answer once it has one, since that is when something happened to
 * it. `onTop`: the open question where its own card shows it, so it is not here a second time.
 */
export function historyOf(detail: Pick<MissionDetail, "mission" | "settled">, onTop: MissionAnswered | null): Entry[] {
  const { answers, told } = detail.mission;
  return [
    ...answers.filter((asked) => asked !== onTop).map((asked) => ({ kind: "question" as const, key: questionKey(asked), at: asked.answeredAt ?? asked.at, asked })),
    ...told.map((note) => ({ kind: "note" as const, key: noteKey(note), at: note.at, note })),
    ...detail.settled.map((settled) => ({ kind: "yes" as const, key: yesKey(settled), at: settled.at, settled })),
  ].sort((one, other) => other.at - one.at);
}

/** How many of the history show before "Show N earlier". */
export const ENTRIES_SHOWN = 4;

/** Who said a thing, as the daemon sends it. */
type Said = { by?: string | undefined; mine?: true | undefined };

/** The command line, which has nobody's name: whoever holds the machine's own token. */
const TERMINAL = "cli";

/** Whose words they are: an agent, kept as "agent <id>", by the name it goes by. Null where nobody's name is known. */
function nameOf(said: Said, agentName: (id: string) => string): string | null {
  if (!said.by || said.by === TERMINAL) return null;
  const agent = /^agent (\S+)$/.exec(said.by)?.[1];
  return agent ? agentName(agent) : said.by;
}

const fromTerminal = (said: Said): string => (!said.mine && said.by === TERMINAL ? " from the command line" : "");

/** "Your note to Nix", "Rina's note to Nix". */
export function noteTitle(note: Said, agent: string, agentName: (id: string) => string): string {
  const name = note.mine ? null : nameOf(note, agentName);
  return `${note.mine ? "Your" : name ? `${name}'s` : "A"} note to ${agent}${fromTerminal(note)}`;
}

/** "You answered", "Rina answered"; or `did` something else ("You agreed"). */
export function answerTitle(answer: Said, agentName: (id: string) => string, did = "answered"): string {
  const name = answer.mine ? "You" : nameOf(answer, agentName);
  return name ? `${name} ${did}` : `${did.charAt(0).toUpperCase()}${did.slice(1)}${fromTerminal(answer)}`;
}

/** Whether its agent has read it: once the mission ended, what was not read will not be. */
export function readSaid(said: { read?: number | undefined }, agent: string, ended: boolean): string {
  if (said.read !== undefined) return `${agent} has read it`;
  return ended ? `${agent} did not read it` : "Not read yet";
}

/** The same for an answer. Null for one given before its reading was kept: nothing is known of it. */
export function answerReadSaid(asked: Pick<MissionAnswered, "answeredAt" | "read">, agent: string, ended: boolean): string | null {
  return asked.answeredAt === undefined && asked.read === undefined ? null : readSaid(asked, agent, ended);
}

/** What its agent does until the answer comes, where that is known: at a limit, say, it does neither of the two. */
export function meanwhile(mission: Pick<MissionView, "seen" | "waitKind">, asked: MissionAnswered, agent: string): string {
  if (mission.seen === "working") return `${agent} works on the rest meanwhile.`;
  if (mission.waitKind !== "input") return "";
  return asked.finished ? `Everything else is done. ${agent} waits for your answer.` : `${agent} waits for your answer.`;
}

/** That its agent wants another check in place of one, or wanted to. */
export const wantsCheck = (agent: string, past = false): string => `${agent} ${past ? "wanted" : "wants"} to replace a check`;

/** The checks one that stands took the place of, the newest first, each with the word that changed it. */
export function stoodBefore(check: string, answers: readonly MissionAnswered[]): { old: string; asked: MissionAnswered }[] {
  const before: { old: string; asked: MissionAnswered }[] = [];
  let now = check;
  // Backwards, so that each change is read once: one put back later is not gone round for good.
  for (const asked of [...answers].reverse()) {
    if (!asked.check?.agreed || asked.check.new !== now) continue;
    now = asked.check.old;
    before.push({ old: now, asked });
  }
  return before;
}

/** What a yes would let happen, where what is shown of it says so: a tool's name says less, and each CLI has its own. */
const DOES: Partial<Record<ApprovalPreview["kind"], string>> = { command: "run a command", new_file: "write a new file", overwrite: "replace a file", edit: "change a file" };

/**
 * What its agent wants to do, or wanted to, before a yes: "Nix wants to run a command". A coding CLI's tool is asked
 * for under its CLI's name (`claude-code:WebFetch`), and a person knows it by its own.
 */
export function wantsSaid(wants: Omit<AskedFor, "reason">, agent: string, past = false): string {
  const want = `${agent} ${past ? "wanted" : "wants"}`;
  if (wants.hardlineClass === "folder") return `${want} to open a folder`;
  if (wants.hardlineClass === "agent-copy" && wants.tool === "agent_copy") return `${want} a copy of another agent's sign-in`;
  if (asksSetting(wants)) return `${want} to change a setting`;
  const does = wants.kind && DOES[wants.kind];
  if (does) return `${want} to ${does}`;
  return `${want} to use ${wants.tool.split(":").at(-1)?.trim() || wants.tool}`;
}

/**
 * What the agent itself says a command is for, where its coding CLI hands that over ("Restart the shop service"):
 * Claude Code's and Grok Build's `description`, Antigravity's `toolSummary`.
 */
export function commandFor(request: Pick<ApprovalRequest, "params" | "preview">): string | null {
  const said = request.params["description"] ?? request.params["toolSummary"];
  return request.preview?.kind === "command" && typeof said === "string" ? said.trim() || null : null;
}

/** Why it is asked, but where that says the card's own line again: "Claude Code asks to run this command". */
export function whyAsked(why: string | undefined, preview: ApprovalPreview | undefined): string | null {
  const again = preview?.kind === "command" ? " asks to run this command" : preview && "path" in preview ? ` asks to edit ${preview.path}` : null;
  return !why || (again && why.endsWith(again)) ? null : why;
}

/** A waiting yes on one line: what its command is for, the command or the file, or its question. */
function yesLine(request: ApprovalRequest): string {
  const said = commandFor(request);
  if (said) return said;
  const { preview, reason } = request;
  if (preview?.kind === "command") return preview.command.trim().split("\n")[0]!;
  if (preview && "path" in preview) return preview.path;
  return reason ?? request.tool;
}

/** What Progress says while something waits in Follow-up: the first of it, how many more there are, and its press. */
export function stripOf(waits: Waits, agent: string): { said: string; what: string; more: number; press: "Answer" | "Look" } | null {
  const first = waits.approvals[0];
  if (waits.question) {
    const [said, press] = waits.question.check ? ([`${wantsCheck(agent)}.`, "Look"] as const) : ([`${agent} asked a question.`, "Answer"] as const);
    return { said, what: questionLine(waits.question.question), more: waits.n - 1, press };
  }
  if (!first) return null;
  return { said: `${wantsSaid({ ...first, kind: first.preview?.kind }, agent)}.`, what: yesLine(first), more: waits.n - 1, press: "Look" };
}

const SETTLED: Record<Exclude<MissionSettled["answer"], "once">, string> = { always: "Always allowed", no: "Denied", nobody: "Nobody answered in time" };

/** What became of it. */
export const settledSaid = (settled: MissionSettled): string => (settled.answer === "once" ? yesTo(settled).done : SETTLED[settled.answer]);

/** An option picked and the words added to it, as the one answer they are: "A) Turn it on now. After ten, please". */
export function answerWords(option: string | null, words: string): string {
  const added = words.trim();
  if (!option || !added) return option ?? added;
  return `${option}${/[.!?…]$/.test(option) ? "" : "."} ${added}`;
}

/** A question's options, lettered as its buttons in a chat are and as the answer names them. */
export function lettered(options: readonly string[] | undefined): { letter: string; text: string; answer: string }[] {
  return (options ?? []).map((text, at) => {
    const letter = String.fromCharCode(65 + at);
    return { letter, text, answer: `${letter}) ${text}` };
  });
}
