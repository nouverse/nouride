/**
 * `mission` — the agent's side of missions: one tool, its `action` deciding which fields count.
 *
 * Two shapes, handed per turn (`ToolsetDeps.missionTool`). In a chat it offers `start` and `edit`: the agent decides
 * when work is mission-sized and drafts it, and the person starts it (0.8.11, `missions/drafts.ts`) — nobody has to type
 * `/mission`. Inside a mission's turn it adds what the mission says about itself: `done`, `ask`, `fail` — each ends the
 * turn there, and is acted on then. A question leaves at the call (`missions/asking.ts`), and with `keep_working` the
 * turn goes on.
 */

import { given } from "@/modules/tools/arguments.ts";
import { resolveWithin, statFile } from "@nouride/runtime";
import { clip, createLogger, MISSION_TITLE_MAX, type Tool, type ToolContext, type ToolResult } from "@nouride/shared";
import { pagePath, type LinkFor } from "@/modules/web/links.ts";
import type { AuditPort } from "@/commons/audit.store.ts";
import { isMissionChat } from "@/modules/missions/gateway.ts";
import { BRIEF_FILE, isDraft, signedOffBy, type DraftChange } from "@/modules/missions/drafts.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import { LIMIT_FIELDS, LIMIT_KEYS, type StartRequest } from "@/modules/missions/start.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { openQuestion, type AnswerReach } from "@/modules/missions/asking.ts";
import { MAX_OPTIONS } from "@/modules/missions/options.ts";
import { doneWhen, shortId } from "@/modules/missions/page.ts";
import { SENT_MAX } from "@/modules/missions/results.ts";
import { INPUTS_DIR, type GivenFile } from "@/modules/missions/inputs.ts";
import type { ChatAttachment } from "@/modules/attachments/chat-attachments.store.ts";
import type { OpenedAttachment } from "@/modules/tools/builtins/attachment.ts";
import type { MissionFile } from "@nouride/wire";

/**
 * How joint work is shaped (0.8.7), in the start's description: one owner. Two missions on one piece of work each merged
 * their half, and nobody owned the whole.
 */
const ONE_OWNER =
  "Related pieces of work go in one parent mission, with isolated helpers or sub-missions; the parent merges them.";

/**
 * What a mission is for, the words that carry the rule (asserted by a test), in the tool's description, the harness's
 * "Who does the work" (`harness-work.ts`) and a coding CLI's instructions (`external-agents/instruction.ts`).
 *
 * 0.8.11 dropped minutes ("more than about ten minutes" was a guess made before the work showed its size) for examples,
 * and "many steps or items" among them drafted missions for work of ten minutes, which a helper in the background does
 * without a tap. 0.8.17: more than about an hour, the hour a reply and a background helper have,
 * so work that may run past it is the one kind that cannot finish there; and what a mission gives, said: it keeps going
 * on its own and proves itself done.
 */
export const MISSION_IS_FOR =
  "Long work, more than about an hour, that goes on with little from the person goes to a mission: long development, a " +
  "deep analysis, a long scan or sweep, research across many sources, a migration, anything that waits on CI or a long " +
  "command, or work that should go on while the person is away. A mission keeps this chat free, survives restarts, keeps " +
  "going on its own (it works around what fails and proves itself done with checks) and is signed off.";

/**
 * How one starts from a chat: always a draft the person starts. An agent never starts one itself; asked to "just run
 * it", it drafts and says the person's Start runs it, or starts its own draft with `work` on the person's word.
 *
 * And the word a person has for where a draft waits: the board's first column is "Backlog", and "put it in the
 * backlog" was answered as a note to self or a memory, with no mission drafted.
 */
export const MISSION_DRAFT =
  "From a chat, `mission` makes a draft, which runs once the person starts it; say what it will do and how it will be " +
  "judged done. A draft waits in the person's Backlog: asked to put something in the backlog, draft it. " +
  "What other harnesses call `/goal` is a mission here.";

/**
 * What the tool is, in its own description. When work is a mission's and who signs it off are said where that is
 * decided, before the tool is reached for: the harness's "Who does the work" and its `mission` line, and a coding
 * CLI's instructions. The description said both again, word for word, on every request of every agent that holds
 * the tool: about 1,100 characters that an agent of either kind had already read.
 */
const MISSION_TOOL =
  "Long work, drafted as a mission for the person to start: it runs on its own, proves itself done with checks and is " +
  "signed off. When work is a mission's and who signs it off are in your instructions.";

/** The whole rule, where it is read alone: a coding CLI's instructions. */
export const WHEN_TO_START =
  `${MISSION_IS_FOR} Shorter work is not a mission's: a few minutes is done here; longer, it goes to a helper or another ` +
  `agent in the background. ${MISSION_DRAFT}`;

/**
 * Who signs a draft's result off, chosen by who is there: a person following the work reads it sooner than a
 * reviewer's ten minutes a pass. Both wrong guesses are harmless — gone, it waits at Accept; there, the reviewer runs.
 * Said where the rule is read — the harness's TOOLS and a coding CLI's instructions — as well as here: in the
 * description alone, Nouva (live, 2026-10-31) drafted with the reviewer for a person who had just asked in the chat. And
 * said by the fields it is chosen with: `no_review` read "Skip the reviewer: the checks are the whole answer", which no
 * check of a translation is, so Nouva, with the rule in front of it in both places, still drafted with the reviewer.
 */
export const WHO_SIGNS =
  "Who signs it off: the person in this chat following the work gets checks, then `accept`, with `no_review`; the person " +
  "away or leaving (\"do it, I'm off to sleep\") gets checks and the reviewer.";

/**
 * What starts a mission, as the model reads it. A worktree is for code in a git repository (0.8.11): asked to audit a
 * spreadsheet, Nouva (live, 2026-10-31) ran `git init` in the folder holding it a minute before starting — the checks
 * said "prove an artifact here: a commit is on a local branch" — and the mission then worked on a branch of a copy,
 * committed the file there to satisfy its page, and told a person on WhatsApp the branch's name. A folder git does not
 * track gets no branch, and needs none.
 */
const START_FIELDS = {
  title: { type: "string", description: `Its name for the person, in English, at most ${MISSION_TITLE_MAX} characters: what the work is called ("The viewers for 0.8.39"), not what to do.` },
  goal: { type: "string", description: "What must be true when it is done, in English, and whole: each turn starts from it, not from this conversation. Its detail goes in `brief`, never in a file of your own that the goal points at." },
  checks: {
    type: "array",
    items: { type: "string" },
    description:
      "Read-only commands that exit 0 only when it is really done: read the result back, count, test. They run in the mission's folder, with nobody to ask and none of your credentials. " +
      "Prove what the work leaves (the file holds what it should, or in a repository a commit on its branch), never outside state that can change, such as \"the PR is open\".",
  },
  review: { type: "string", description: "What a fresh reviewer should verify, in English. Default: the goal." },
  no_review: { type: "boolean", description: "No reviewer: the person following the work in this chat accepts it (`accept`), or the checks are the whole answer." },
  accept: { type: "boolean", description: "The person accepts after the checks pass: the sign-off when they follow the work in this chat." },
  agent: { type: "string", description: "Another agent to do it." },
  workdir: { type: "string", description: "Absolute path of an existing folder. Code in a git repository gets a worktree on its own branch; a person's documents are worked on where they are. Never make a repository for a mission." },
  branch: { type: "string", description: "Its worktree's new branch: code in a git `workdir` only. Default: mission/<id>." },
} as const;

/**
 * A draft's own limits, the words that carry the rule (asserted by a test): left out is the rule, so a model that fills
 * every field it is offered does not give each draft numbers of its own; and the person sees them, so one that asks for
 * more knows it is asking.
 */
export const OWN_LIMITS =
  "A draft may carry its own limits (`limit_hours`, `limit_turns`, `limit_tokens`), where it stops to ask the person " +
  "whether to go on. Leave them out to follow the person's setting, right for most work; name one when they asked, or " +
  "the work is known to need more or less. The draft's notice shows them to the person.";

/**
 * What a brief is, as the model reads it in both tools. That the person is sent it is said, so an agent neither pastes
 * it into the chat as well nor keeps it in a file of its own, whose path was all the person then saw of it.
 */
const BRIEF_IS = "brief (what the work is, why, what to read, what done means), in English: kept as BRIEF.md in its folder, named to each turn, and sent to the person as a file under its notice";

/** A chat's own fields (0.8.11): a draft's brief, its own limits, and `edit`'s id. */
const CHAT_FIELDS = {
  brief: { type: "string", description: `start, edit: the mission's ${BRIEF_IS}. Change it with \`edit\`, which sends it again, not with your file tools.` },
  [LIMIT_FIELDS.hours]: { type: "number", description: "start, edit: its own limit in hours of work, 0.25 to 168. Left out: the setting." },
  [LIMIT_FIELDS.turns]: { type: "number", description: "start, edit: its own limit in turns, 1 to 1000. Left out: the setting." },
  [LIMIT_FIELDS.tokens]: { type: "number", description: "start, edit: its own limit in tokens, written whole: 250000000 is 250 million. Left out: the setting." },
  attachments: { type: "array", items: { type: "string" }, description: "start, edit: refs of this chat's files (`attachment_read`) to give it, kept in its folder and named in its brief." },
  after: { type: "string", description: "start, edit: id of a mission this starts after, queued until that one is done. \"\" in edit: none." },
  id: { type: "string", description: "edit: your draft's id." },
} as const;

const log = createLogger("tools.mission");

function ok(content: string): ToolResult {
  return { content, isError: false };
}

/**
 * A refused call, said in the log with the tool's own words. The agent reads them and tries again; nobody else did:
 * two of an agent's starts failed in a millisecond on a live box, the third went through, and why the first two did
 * was kept only in a turn journal that was gone by the time anyone asked. The words are the tool's own sentences,
 * an id or a path in the mission's folder at most, and the logger masks a credential besides.
 */
function said(answer: ToolResult, args: Record<string, unknown>, ctx: ToolContext): ToolResult {
  if (answer.isError) {
    log.info("mission call refused", {
      agent_id: ctx.agentId,
      chat_id: ctx.chatId,
      ...(ctx.turnId ? { turn_id: ctx.turnId } : {}),
      action: typeof args.action === "string" ? args.action : null,
      why: answer.content.length > 400 ? `${answer.content.slice(0, 399)}…` : answer.content,
    });
  }
  return answer;
}

function refused(content: string): ToolResult {
  return { content, isError: true };
}

/**
 * A claim ends the turn at once, its words the turn's reply (`ToolControl` "end"). Told "end your turn now", a model on
 * the live box went on for 30 more calls — re-claiming, reading the mission back, reading the logs — and a two-line
 * mission cost 1.3M tokens. What it is acted on with is the next turn's page, so nothing after the claim is wanted.
 */
function claimed(content: string, reply: string): ToolResult {
  return { content, isError: false, metadata: { control: { finishTurn: "end", note: "mission_claim", reply } } };
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * What a turn is told after `ask` with `keep_working`: where the question is, what it may go on with, how the answer
 * will reach it, and how the mission comes to wait. The last by what its turn takes while it works: told "the answer
 * comes into your turn", a CLI that takes no words mid-prompt would wait in a turn the answer cannot enter.
 */
export function keepsWorking(reach: AnswerReach | null): string {
  const answer =
    reach === "after_prompt"
      ? "Your CLI takes no words while it works: the answer reaches you only once this turn has ended."
      : reach === null
        ? "The answer reaches this turn when they give it, or your next one."
        : "The answer comes into this turn as soon as they give it.";
  return (
    "Asked: the question is in their chat now, and this mission stays at work. Go on with what does not depend on the answer, and do nothing that does until it comes. " +
    `${answer} When nothing is left that can move without it, end your turn: the mission then waits for the answer.`
  );
}

/** `ask`'s options: none when left out or empty, null when they are not a pick a person can tap (one, too many, not text). */
function askOptions(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const options = value.map(text);
  if (options.length === 0) return [];
  return value.length >= 2 && value.length <= MAX_OPTIONS && options.every(Boolean) ? options : null;
}

/**
 * The limits a call names for its mission, by the settings' names — as written, for `limitsRefusal` to judge, but a
 * number sent as text, which some models do with every number. None named: undefined, and the settings hold.
 */
function limitsOf(args: Record<string, unknown>): StartRequest["limits"] {
  const named = LIMIT_KEYS.filter((key) => given(args[LIMIT_FIELDS[key]]) && args[LIMIT_FIELDS[key]] !== 0 && args[LIMIT_FIELDS[key]] !== "0");
  if (named.length === 0) return undefined;
  const number = (value: unknown): unknown => (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value);
  return Object.fromEntries(named.map((key) => [key, number(args[LIMIT_FIELDS[key]])])) as StartRequest["limits"];
}

/** What `start` asks for, from the call — who it runs as is the caller's to add. */
function startFields(args: Record<string, unknown>, ctx: ToolContext): Omit<StartRequest, "startedBy" | "gatewayId" | "chatId"> {
  const checks = strings(args.checks);
  const workdir = text(args.workdir);
  const branch = text(args.branch);
  const review = args.no_review === true ? false : text(args.review) || undefined;
  const title = text(args.title);
  const limits = limitsOf(args);
  return {
    agentId: text(args.agent) || ctx.agentId,
    ...(title ? { title } : {}),
    goal: text(args.goal),
    ...(checks ? { checks } : {}),
    ...(review !== undefined ? { review } : {}),
    ...(args.accept === true ? { accept: true } : {}),
    ...(workdir ? { workdir } : {}),
    ...(branch ? { branch } : {}),
    ...(limits ? { limits } : {}),
    ...(text(args.brief) ? { brief: text(args.brief) } : {}),
    byAgent: ctx.agentId,
    ...(ctx.untrustedRead && ctx.untrustedRead.length > 0 ? { untrusted: true } : {}),
  };
}

/** The agent's own draft, changed before it starts: its fields, and its brief written again. */
async function editOwn(missions: Missions, args: Record<string, unknown>, ctx: ToolContext, withFiles = false): Promise<ToolResult> {
  const id = text(args.id);
  const mission = id ? missions.find(id) : null;
  if (!mission || (mission.byAgent ?? mission.agentId) !== ctx.agentId) return refused(id ? `No draft ${id} of yours.` : "Name your draft: `id`.");
  const checks = strings(args.checks);
  const limits = limitsOf(args);
  const change: DraftChange = {
    ...(typeof args.title === "string" ? { title: args.title } : {}),
    ...(typeof args.goal === "string" ? { goal: args.goal } : {}),
    ...(checks ? { checks } : {}),
    ...(args.no_review === true ? { review: false } : typeof args.review === "string" ? { review: args.review } : args.no_review === false ? { review: true } : {}),
    ...(typeof args.accept === "boolean" ? { accept: args.accept } : {}),
    ...(typeof args.workdir === "string" ? { workdir: args.workdir } : {}),
    ...(typeof args.branch === "string" ? { branch: args.branch } : {}),
    ...(typeof args.brief === "string" ? { brief: args.brief.trim() } : {}),
    ...(limits ? { limits } : {}),
  };
  // Files alone are given by `keptGiven`: nothing else of the draft changes.
  if (withFiles && Object.keys(change).length === 0 && typeof args.after !== "string") return ok(`Draft ${shortId(mission.id)}:`);
  if (typeof args.after === "string") {
    const first = followed(missions, args.after);
    if (typeof first === "object") return first;
    change.after = first;
  }
  const edited = await missions.edit(mission.id, change, { byAgent: ctx.agentId });
  if ("refused" in edited) return refused(edited.refused);
  const brief = edited.briefFailed ? ` Its brief could not be written: ${edited.briefFailed}.` : "";
  return ok(`Draft ${shortId(mission.id)} changed: ${edited.changed.join(", ")}. Its notice in this chat says so now: it was rewritten where it stands, or one line was added under it.${brief}`);
}

/**
 * The mission a call names in `after`, by its whole id, from the id or the prefix the agent wrote; "" for none (an edit
 * that drops it), or the refusal when it names none the daemon has. Whether it may be followed is `afterRefusal`'s.
 */
function followed(missions: Missions, named: string): string | ToolResult {
  if (!named.trim()) return "";
  const first = missions.find(named);
  return first ? first.id : refused(`No mission ${named.trim()} to start after: name it by the id its notice or \`work\` gives.`);
}

/** The most files one mission hands back: a choice, so a result is something a person can look through. */
const FILES_MAX = 50;

/**
 * What `done` or `fail` hands back, each a file inside the mission's folder (a link out of it refused, by
 * `resolveWithin`), with whether its chat is sent it; or the refusal, while the agent can still name it right.
 */
function handedBack(value: unknown, workdir: string, action: "done" | "fail"): MissionFile[] | ToolResult {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return refused("`files` is a list, each `{ path, send }`.");
  if (value.length > FILES_MAX) return refused(`\`files\` names ${value.length}, and a mission hands back ${FILES_MAX} at most: name the ones that matter, or put the rest in a folder or an archive.`);
  const files: MissionFile[] = [];
  for (const entry of value) {
    const named = entry && typeof entry === "object" ? (entry as { path?: unknown; send?: unknown }) : null;
    if (!named || typeof named.path !== "string" || !named.path.trim()) return refused("Each of `files` is `{ path, send }`: `path` inside the mission's folder, `send: true` to send it to the person's chat too.");
    const file = named.path.trim();
    let path: string;
    try {
      path = resolveWithin(workdir, file);
    } catch {
      return refused(`${file} is not inside the mission's folder (${workdir}). Put it there first.`);
    }
    // Checked here, while the agent can still name it right: a video named as `worktree/apps/…` from inside the
    // worktree resolved to a path that was not there, and the person got "Not sent as files" (live, 0.8.12).
    const found = statFile(path);
    if (!found || found.isDirectory) {
      return refused(`${file} is not a file: ${path} ${found ? "is a folder" : "does not exist"}. Relative paths start at the mission's folder, ${workdir}. Name each file where it is, then call ${action} again.`);
    }
    files.push({ path, send: named.send === true });
  }
  return files;
}

/** Start it — once git has taken the branch it names, if it names one (`Missions.branchRefusal`). */
async function startChecked(missions: Missions, request: StartRequest, pageOf?: (id: string) => string | null): Promise<{ answer: ToolResult; mission: Mission | null }> {
  const refusal = await missions.branchRefusal(request);
  if (refusal) return { answer: refused(refusal), mission: null };
  const result = missions.start(request);
  // A draft's brief is written before its notice goes: what failed is said to the agent, which can write it again.
  const briefFailed = "drafted" in result && result.drafted ? await result.drafted : null;
  return { answer: started(missions, result, pageOf, briefFailed), mission: "mission" in result ? result.mission : null };
}

/** What the agent says it started or drafted — with the mission's page, where a link goes into its chat (0.8.11). */
function started(missions: Missions, result: ReturnType<Missions["start"]>, pageOf?: (id: string) => string | null, briefFailed: string | null = null): ToolResult {
  if ("refused" in result) return refused(result.refused);
  const { mission } = result;
  // Another of its missions in the same repository (0.8.7): two missions that each merge into one branch were how a
  // joint piece of work ended with two owners. Starting it separately is still the agent's call.
  const beside = missions.sameRepository(mission);
  const reminder = beside.length > 0 ? `\n${beside.map((one) => shortId(one.id)).join(", ")} ${beside.length === 1 ? "is" : "are"} still running in this repo; make it a sub-mission, or start separately? If it belongs to that work, stop this one (\`work\` stop) and hand it out from there.` : "";
  const id = shortId(mission.id);
  const page = pageOf?.(mission.id);
  const pageLine = page ? `\nPage: ${page}` : "";
  // The brief the person was sent, and where it is: its own, or a file its goal names, named by that file's own path.
  const sent = missions.brief(mission);
  if (isDraft(mission)) {
    const briefLine = briefFailed
      ? `\nIts brief could not be written: ${briefFailed}. Write it again with \`edit\`.`
      : sent
        ? `\nIts brief: ${sent.path}. The person was sent it as ${BRIEF_FILE} under the notice: do not paste it into the chat as well. Change it before it starts with \`edit\`, and they are sent it again.`
        : `\nIt has no brief. One given with \`edit\` is kept as ${missions.briefPath(mission)} and sent to the person.`;
    // What was taken of the limits it named, as the person reads them in the notice.
    const own = missions.ownLimits(mission);
    const limitsLine = own ? `\n${own}. The person sees this in its notice.` : "";
    return ok(
      `Drafted mission ${id}, "${mission.title}": ${mission.goal}\nDone when ${doneWhen(mission)}; signed off by ${signedOffBy(mission)}.${briefLine}${limitsLine}${pageLine}\n` +
        `Its notice is in this chat with Start it and Drop it. Nothing runs until the person starts it: their tap, /mission accept ${id}, the dashboard, ` +
        `or their "go" passed on with \`work\` action "start". Change it before then with \`mission\` action "edit". ` +
        `Tell the person what you drafted and how it will be judged done; do not do the work here as well.${reminder}`,
    );
  }
  const state = mission.status === "queued" ? "queued" : "started";
  // Why it waits is the dispatcher's own decision (`blockedBy`), not guessed again here.
  const waits = result.queued ? `\nIt waits because ${result.queued}; it starts by itself once that clears.` : "";
  const briefLine = briefFailed ? `\nIts brief could not be written (${briefFailed}): it starts from its goal alone.` : sent ? `\nIts brief is in its folder as ${BRIEF_FILE}, and the person is sent it under the notice that it started.` : "";
  return ok(`Mission ${id} ${state}, "${mission.title}": ${mission.goal}${waits}\nDone when ${doneWhen(mission)}.${briefLine}${pageLine}\nIt runs on its own and reports to this chat. Tell the person you started it; do not do the work here as well.${reminder}`);
}

/** This conversation's files, as `attachment_read` finds and opens them: what a draft is given by ref. */
export interface GivenFiles {
  find: (ctx: ToolContext, ref: string) => ChatAttachment | null;
  open: (ctx: ToolContext, file: ChatAttachment) => Promise<OpenedAttachment>;
}

/**
 * The files a call names by ref, opened: each one of this conversation's, and with bytes. A ref from another
 * conversation finds nothing, as `attachment_read` finds nothing for one.
 */
async function givenByRef(value: unknown, ctx: ToolContext, files: GivenFiles | undefined): Promise<GivenFile[] | ToolResult> {
  const refs = strings(value) ?? [];
  if (refs.length === 0) return [];
  if (!files) return refused("This daemon gives a mission no files from a chat.");
  const given: GivenFile[] = [];
  for (const ref of refs) {
    const file = files.find(ctx, ref.trim());
    if (!file) return refused(`No file ${ref} in this conversation: name it by the ref \`attachment_read\` lists.`);
    const opened = await files.open(ctx, file);
    if ("error" in opened) return refused(`${file.name} could not be read: ${opened.error}`);
    given.push({ name: file.name, bytes: opened.bytes });
  }
  return given;
}

/** The files given to a draft, kept: said to the agent, or why they were not. */
async function keptGiven(missions: Missions, id: string, given: readonly GivenFile[], drafted = false): Promise<string> {
  if (given.length === 0) return "";
  // With the draft it was just made with, its brief is not sent a second time: once is what a person reads.
  const kept = await missions.changeInputs(id, { add: given, quiet: drafted });
  return "refused" in kept ? `\nIts files were not given: ${kept.refused}` : `\nGiven: ${kept.inputs.map((input) => input.name).join(", ")}, in its folder's ${INPUTS_DIR}/ and named in its brief.`;
}

export function createMissionTools(missions: Missions, options: { linkFor?: LinkFor; audit?: Pick<AuditPort, "record">; files?: GivenFiles } = {}): { chat: Tool; inside: Tool } {
  const chat: Tool = {
    requiresApproval: false,
    definition: {
      name: "mission",
      description: `${MISSION_TOOL} ${ONE_OWNER} ${OWN_LIMITS} Action "start" drafts one; "edit" changes your draft before it starts.`,
      parameters: {
        type: "object",
        properties: { action: { type: "string", enum: ["start", "edit"] }, ...START_FIELDS, ...CHAT_FIELDS },
        required: ["action"],
      },
    },
    execute: async (args, ctx) => said(await startOrEdit(args, ctx), args, ctx),
  };

  async function startOrEdit(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    if (args.action === "edit") {
      const given = await givenByRef(args.attachments, ctx, options.files);
      if (!Array.isArray(given)) return given;
      const edited = await editOwn(missions, args, ctx, given.length > 0);
      return edited.isError || given.length === 0 ? edited : { ...edited, content: `${edited.content}${await keptGiven(missions, text(args.id), given)}` };
    }
    if (args.action !== "start") return refused('In a chat, `mission` drafts one (action "start") or changes your draft ("edit").');
    // Always a draft: the person's Start runs it. A model that still asks to run it at once is told so, rather than
    // having the word dropped and believing it started.
    if (args.now !== undefined || args.said !== undefined) {
      return refused("A mission you start is always a draft, which runs once the person starts it: call it again without `now` and `said`. If they asked for it to run now, say so: they press Start, or tell you in the chat and you start your draft with `work`.");
    }
    // The chat's task goes with it — its notes and its plan, the ones this turn wrote (`missions/carry.ts`).
    const from = { agentId: ctx.agentId, gatewayId: ctx.gatewayId, chatId: ctx.chatId, ...(ctx.turnId ? { turnId: ctx.turnId } : {}) };
    // A draft whose call names nobody to sign it off is the person's, after its checks — `WHO_SIGNS`'s own answer, as a
    // draft waits for them to start it. Left to the defaults, a model that fills no optional field (Nouva on Gemini
    // Flash, live, 2026-10-31) drafted every long job with the reviewer for the person following it in the chat. Started
    // at once, the person may be leaving: the reviewer, as before.
    const named = args.accept !== undefined || args.no_review !== undefined || text(args.review) !== "";
    const first = text(args.after) ? followed(missions, text(args.after)) : null;
    if (first && typeof first === "object") return first;
    // Read before anything is drafted: a ref that is not this conversation's drafts nothing.
    const given = await givenByRef(args.attachments, ctx, options.files);
    if (!Array.isArray(given)) return given;
    const request: StartRequest = {
      ...startFields(args, ctx),
      ...(first ? { after: first } : {}),
      startedBy: ctx.senderId,
      gatewayId: ctx.gatewayId,
      chatId: ctx.chatId,
      from,
      proposed: true,
      ...(named ? {} : { review: false as const, accept: true }),
    };
    const { answer, mission } = await startChecked(missions, request, (id) => options.linkFor?.(ctx, { kind: "mission", id }) ?? null);
    if (!mission) return answer;
    const keptLine = await keptGiven(missions, mission.id, given, true);
    return { ...answer, content: `${answer.content}${keptLine}`, page: pagePath({ kind: "mission", id: mission.id }) };
  }

  const inside: Tool = {
    requiresApproval: false,
    definition: {
      name: "mission",
      description:
        'This mission\'s own actions. "done": the goal is met, with its result as `summary`, its whole `report` and the `files` ' +
        'it hands back, inside its folder; the daemon then runs the checks. "ask": one `question` for the ' +
        'person, with `options` when the answer is a pick; it reaches them at once and the mission waits for the answer, ' +
        'or with `keep_working` goes on with what does not depend on it. "fail": it cannot be done, ' +
        'with the `reason`, a `report` of what is left and its `files`. ' +
        'Each ends this turn, but an `ask` with `keep_working`. "start": hand a separate piece to another agent as a mission ' +
        `of its own (one level: it starts none). ${ONE_OWNER}`,
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["done", "ask", "fail", "start"] },
          summary: { type: "string", description: "done: the result (what the mission achieved) in two or three sentences, the chat's message when it ends. In the person's language, in a formal register." },
          report: { type: "string", description: "done, fail: the whole account of the work, markdown, as long as it needs: what was done and how, what was checked, what was not done, what a person should look at. The person receives it whole as `report.md`. In the person's language, in a formal register." },
          files: {
            type: "array",
            items: { type: "object", properties: { path: { type: "string" }, send: { type: "boolean" } }, required: ["path"] },
            description:
              `done, fail: what you hand back, each a \`path\` inside the mission's folder. Every one is on the mission's page, where the report draws a picture by naming it. \`send: true\` also sends it to the person's chat: what they asked to receive ("send me screenshots", "a PDF report") and what the work was for (a document, an export, a finished picture). What you made to check your work (evidence, stills, an answer key) stays on the page unless they asked for it. Not the report, sent as \`report.md\` already. What git tracks in its worktree stays on its branch and is not sent. At most ${FILES_MAX}, ${SENT_MAX} sent.`,
          },
          question: { type: "string", description: "ask: one question for the person, in their language." },
          options: {
            type: "array",
            items: { type: "string" },
            description:
              `ask, when the answer is a pick: the answers the person can choose from, 2 to ${MAX_OPTIONS}, each a few words. Each ` +
              "becomes a button, and they are listed under the question: do not write them in it too. Leave it out for an open " +
              "answer. Steps for the person to follow, or any list to read, stay in the question and are never options.",
          },
          keep_working: { type: "boolean", description: "ask: true when work is left that does not depend on the answer. The question goes out now, you go on with that work, and the answer comes into your turn. Left out: the mission stops here and waits for the answer." },
          reason: { type: "string", description: "fail: why it cannot be done." },
          ...START_FIELDS,
          brief: { type: "string", description: `start: that mission's ${BRIEF_IS}.` },
        },
        required: ["action"],
      },
    },
    execute: async (args, ctx) => said(await insideAction(args, ctx), args, ctx),
  };

  async function insideAction(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const mission = isMissionChat(ctx) ? missions.get(ctx.chatId) : null;
    if (!mission) return refused("This turn is not a mission's.");
    switch (args.action) {
      case "done": {
        const summary = text(args.summary);
        if (!summary) return refused("`done` needs a `summary`: the result, in two or three sentences, for the chat.");
        const report = text(args.report);
        if (!report) return refused("`done` needs a `report`: the whole account of the work, which the person receives as `report.md`.");
        const files = handedBack(args.files, mission.workdir, "done");
        if (!Array.isArray(files)) return files;
        missions.claim(mission.id, { kind: "done", summary, report, files });
        // Its question still open: said now, while the agent that asked is the one reading.
        const open = openQuestion(missions.get(mission.id) ?? mission);
        if (open) {
          return claimed(
            `Noted, but your question has no answer yet: "${clip(open.question.trim(), 300)}". If the answer comes before this turn ends, the mission goes on to be checked. If not, the mission waits for the answer, this \`done\` is not kept, and the answer starts your next turn: do what it changes, then call done again.`,
            `Done: ${summary}`,
          );
        }
        return claimed(mission.checks.length > 0 ? `Noted. This turn ends here and the daemon runs the checks: ${mission.checks.join("; ")}.` : "Noted. This turn ends here and it goes to the person to accept.", `Done: ${summary}`);
      }
      case "ask": {
        const question = text(args.question);
        if (!question) return refused("`ask` needs one `question`.");
        const options = askOptions(args.options);
        if (options === null) return refused(`\`options\` are 2 to ${MAX_OPTIONS} answers to pick from, each a few words of text. Leave it out for an open answer.`);
        const asked = missions.ask(mission.id, { question, options, meanwhile: args.keep_working === true });
        if ("refused" in asked) return refused(asked.refused);
        if ("stuck" in asked) return claimed("You have asked this the same way three times in a row, so it was not sent again. This turn ends here, and a person decides how the mission goes on.", `Asked again: ${question}`);
        if (asked.meanwhile) return ok(keepsWorking(asked.reach));
        return claimed("Asked. This turn ends here and the mission waits for the answer; it comes back as the next turn.", `Asked: ${question}`);
      }
      case "fail": {
        const reason = text(args.reason);
        if (!reason) return refused("`fail` needs a `reason`.");
        const files = handedBack(args.files, mission.workdir, "fail");
        if (!Array.isArray(files)) return files;
        missions.claim(mission.id, { kind: "fail", reason, report: text(args.report), files });
        return claimed("Noted. This turn ends here and the mission ends as failed.", `Cannot be done: ${reason}`);
      }
      case "start":
        return (await startChecked(missions, { ...startFields(args, ctx), startedBy: mission.startedBy, owner: mission.owner, gatewayId: mission.gatewayId, chatId: mission.chatId, parentId: mission.id, ...(mission.untrusted ? { untrusted: true } : {}) })).answer;
      default:
        return refused('`action` is one of "done", "ask", "fail", "start".');
    }
  }

  return { chat, inside };
}
