/**
 * One tool call: the gate, the sandbox, the cap, and the two facts the turn needs afterwards.
 *
 * Its own object because of those two facts. `lastApprovalWaitMs` and `lastToolNotApproved` are read
 * by the loop immediately after each call. Fields are safe because no gated tool ever joins a parallel
 * group (the two conditions in `tool-batching.ts`), so only a call that runs alone can write them, and
 * the loop reads them only after a group of one. They are fields rather than a wider return type
 * because `run` returns a `ToolResult` that goes straight to the model, and neither of these is
 * something the model should see.
 */

import {
  buildApprovalPreview,
  createLogger,
  toUserMessage,
  type GateDecision,
  type SendsOut,
  type Tool,
  type ToolCall,
  type ToolContext,
  type ToolResult,
} from "@nouride/shared";
import { statFile } from "@nouride/runtime";
import { autoApprovable, skipsApproval, type HardlineVerdict } from "@nouride/policy";
import { resolveToolPath } from "@/modules/tools/builtins/files.ts";
import { coerceArguments } from "@/modules/tools/arguments.ts";
import { inFoldedWords, openFolded, retiredToolAnswer, unfoldCall } from "@/modules/tools/fold.ts";
import { logToolThrow } from "@/modules/tools/audited.ts";
import { reached } from "@/modules/tools/drives.ts";
import { resultCharsFor } from "@/modules/llm/spill.ts";
import { keepsNothing, withinRoom } from "./turn-only.ts";
import { compactResult } from "@/modules/llm/output-by-kind.ts";
import { sendsShortenedArgument } from "@/modules/llm/context.ts";
import { scratchpadFor } from "@nouride/persona";
import { countFileLines, folderContext } from "./workspace-view.ts";
import { arrivedEmpty, malformedArguments, withCutNote } from "./cut-off.ts";
import { notBegun, STOPPED_CALL_GRACE_MS, untilStopped } from "./stopped-call.ts";
import { installStepsFor } from "./install-steps.ts";
import { OutputLine, PrintedLines } from "@/commons/output-line.ts";
import type { ApprovalAsk, ApprovalOutcome } from "@/modules/tools/approval.ts";
import type { CallRan } from "@/modules/llm/project-notes.ts";
import type { CallRequest, ExecutorDeps, ToolControl } from "./types.ts";

const log = createLogger("llm.executor");

/**
 * How much of the turn's deadline is kept back when an approval is pending.
 *
 * One short provider call plus the message going out. Too small and the turn dies mid-sentence; too
 * large and it eats the operator's window to answer for no benefit.
 */
const APPROVAL_REPLY_RESERVE_MS = 45_000;

/**
 * How long a call waits on a person's answer: what its turn has left, less what is kept back to say something after;
 * no time at all for a parked one, which is asked and not waited on; with no end where the turn has none.
 *
 * `cap`: a coding CLI's call is waited on no longer than the CLI waits for it. Past that the CLI tells its model the
 * call timed out, while the question stood and its yes ran the tool for nobody. Stopped in time, the call answers that
 * the question is still open, and a later yes carries on as it does after any turn.
 */
function approvalWait(req: CallRequest, parked: boolean, cap: number | undefined): number | undefined {
  if (parked) return 0;
  const ends = Math.min(req.clock?.deadlineAt ?? Infinity, req.deadlineAt ?? Infinity);
  const wait = Math.min(ends - Date.now() - APPROVAL_REPLY_RESERVE_MS, cap ?? Infinity);
  return wait === Infinity ? undefined : wait;
}

/** A call no model of ours made, as `ToolCaller.run` is handed it. */
interface CallFrom {
  /** A coding CLI made it over MCP (`LentTools.call`): `ToolContext.lent`. */
  lent?: true;
  /** A connected app made it by itself (`pipeline/direct-call.ts`): `ToolContext.app`. */
  app?: NonNullable<ToolContext["app"]>;
  /** The longest it waits on a person's answer, since whoever made it gives the call only so long. */
  approvalWaitMs?: number;
}

/** A call whose lookup before its gate failed: refused in words, the detail in the log. */
const LOOKUP_FAILED = "Not run: what this call needs looked up before it is asked could not be found out. Make the same call again.";

/** What a call that nobody allowed answers with. `parked`: nobody waits for the answer, which is the approval `parkedAs`. */
function notAllowed(outcome: Exclude<ApprovalOutcome, { status: "approved" }>, parked: boolean, parkedAs: string | undefined): string {
  if (outcome.status === "unavailable") return outcome.reason;
  if (outcome.status === "denied") return `A human denied this call${outcome.reason ? `: ${outcome.reason}` : "."}`;
  if (!outcome.stillAnswerable) return "The approval request expired without an answer.";
  if (parked) {
    return (
      `Parked as approval #${parkedAs ?? "?"}: a person has been asked, and nobody waits for the answer. Go on ` +
      `with what does not depend on this call, or end your turn. Do not check on it: nothing changes until ` +
      `they answer, and their answer is the next turn of this mission. If they allow it, run the same call ` +
      `again then.`
    );
  }
  // The useful case, and the one the model has never seen before. It is not a no: it is "not yet", and the right move is
  // to get on with everything else and say so.
  return (
    `Nobody has answered the approval for this yet, and I stopped waiting so this turn ` +
    `could finish. It is still open: if they approve it, you will be asked to carry on ` +
    `from here. Do whatever else the request needs, then say plainly what is waiting on ` +
    `their approval and what you did without it.`
  );
}

/**
 * The answer to a call of a tool the agent does not hold. A name a tool had before (a session's own history, a skill a
 * person wrote) is said with how it is called now. Any other gets the list: models invent tool names, especially ones
 * they have seen elsewhere, and naming what is there turns a dead end into a mistake to recover from.
 */
function unknownTool(name: string, toolset: CallRequest["toolset"], byName: boolean): ToolResult {
  const names = toolset.definitions.map((definition) => definition.name);
  const retired = retiredToolAnswer(name, toolset.definitions, byName ? false : toolset.compact);
  return { content: retired ?? `Unknown tool "${name}". Available: ${names.join(", ") || "none"}.`, isError: true };
}

export class ToolCaller {
  constructor(private readonly deps: ExecutorDeps) {}

  /**
   * Per turn, the tools whose results carried content from outside (`ToolResult.untrusted`), handed to every
   * later call of that turn as `ToolContext.untrustedRead` — a memory write after a fetched page is marked as
   * one. Keyed by the turn's request, so it ends with the turn.
   */
  private readonly untrustedRead = new WeakMap<CallRequest, Set<string>>();

  /**
   * The turn read outside content, by `what`: a tool of this caller's whose result carried it, or a way that is no call
   * of its own, a coding CLI's own fetch (`LentTools.readOutside`). Every later call of the turn is handed it.
   */
  readOutside(req: CallRequest, what: string): void {
    this.untrustedRead.set(req, (this.untrustedRead.get(req) ?? new Set()).add(what));
  }

  /**
   * How long the last `run` call spent waiting on a human.
   *
   * The duration reported on a `tool_done` line was measured around the whole of `run`, and `run`
   * includes the approval gate — so a `write` the operator took thirteen seconds to approve was reported as
   * `write ok · 13319ms`. Thirteen seconds for a 5KB file write is alarming, and it sent them looking for a
   * performance problem in code that had taken four milliseconds.
   *
   * A field rather than a wider return type: `run` returns a `ToolResult` that goes straight to the
   * model, and timing is not something the model should see. Read immediately after the call, and safe
   * as a field only because a call that can reach the approval gate never runs in a parallel group —
   * see `tool-batching.ts` for the two conditions that guarantee it.
   */
  lastApprovalWaitMs = 0;

  /**
   * Did the tool that just ran fail to get past the approval gate?
   *
   * Same field-not-return-type reasoning as `lastApprovalWaitMs` above, and read on the same
   * sequential path. It exists so the turn's closing message can mention `nouride approvals` **only
   * when an approval is genuinely part of the story**. The version that assumed it — any turn with a
   * tool call in it — told a Discord channel an approval had timed out after twenty-two tool calls
   * that had all been approved, and sent the operator to an empty queue.
   */
  lastToolNotApproved = false;

  /**
   * The question the last call was left waiting on: its approval, still open once the call stopped waiting for it. The
   * same call made again waits on that question, or takes the answer it got meanwhile. For a caller that is no model
   * and says so to its own (`pipeline/direct-call.ts`); null for a call that ran, or was told no.
   */
  lastLeftOpen: string | null = null;

  /**
   * Did the gate answer for the operator on the call that just ran?
   *
   * Read on the same sequential path as the two fields above, and for a reason worth stating: this
   * used to be an activity line of its own — a second `tool` step carrying the same command with
   * `(auto)` on the end. The dashboard pairs a call with the result that follows it, so a call whose
   * next step was another *call* never got closed: it span forever, and the duplicate underneath it
   * carried the outcome. One live turn showed eleven stranded spinners on eleven successful writes.
   *
   * The marker is not dropped — a gate that was skipped silently is a gate nobody can audit. It moved
   * to the result line, which is the one row that call now has.
   */
  lastAutoApproved = false;

  /**
   * Should this `ask` be answered for the operator?
   *
   * By the approval level, over the fixed list's class (`skipsApproval`): `careful` answers nothing, `balanced`
   * everything but `BALANCED_ASKS`, `trusted` everything. Logged, and marked `(auto)` on the call's result line, because
   * a gate that was skipped silently is a gate nobody can audit afterwards.
   *
   * On the class alone, never on the `hardline` flag: the flag says a question cannot be remembered, the class says
   * which level answers it, and a guard that read one for the other went wrong once already — a grantable question
   * carrying a class was taken for one without.
   */
  private autoApprove(
    agentId: string,
    call: ToolCall,
    decision: { hardlineClass?: HardlineVerdict["class"]; reason?: string },
  ): boolean {
    const level = this.deps.approvalLevel?.() ?? "careful";
    if (!skipsApproval(level, decision.hardlineClass)) return false;

    log.info("auto-approved", {
      agent_id: agentId,
      tool: call.name,
      // Which level let it through, because "why was I not asked" is the question this line answers.
      level,
      reason: decision.reason,
    });
    this.lastAutoApproved = true;
    return true;
  }

  /**
   * The second look (0.8.0): in work nobody watches that has read outside content, an action that
   * sends something off the machine is weighed against what the work is for — by a model that sees the goal and the
   * action, never the content, so the content cannot argue with it. It may add a question, never remove one: a call the
   * gate refuses, or that a person will be asked about anyway, is left as it is.
   *
   * A refusal for want of anyone to ask is looked at when the level would answer its question: otherwise the look was
   * skipped exactly when no person is around. Held, it stays refused — there is still nobody to ask.
   */
  private async secondLookAt(req: CallRequest, call: ToolCall, tool: Tool, ctx: ToolContext, decision: GateDecision): Promise<GateDecision | null> {
    const look = this.deps.secondLook;
    if (!look || !req.unattended || !ctx.untrustedRead?.length) return null;
    const question = decision.action === "refuse" ? decision.unasked : decision.action === "ask" ? decision : undefined;
    if (decision.action === "refuse" && !question) return null;
    if (question && !skipsApproval(this.deps.approvalLevel?.() ?? "careful", question.hardlineClass)) return null;
    const action = tool.sendsOut?.(call.arguments, ctx);
    if (!action) return null;
    // Allowed always for this job (0.8.0): a person answered for exactly where it goes, so nothing is looked at again.
    if (action.to.length > 0 && action.to.every((key) => ctx.allowed?.includes(key))) return null;
    // An automation's work (its run, a helper of it, its mission) carries its job: a person turned that on.
    const held = await look({ goal: req.unattended.goal, action: `${call.name} (${action.what})`, turnedOn: req.unattended.jobId !== undefined });
    if (held === null) return null;
    log.info("the second look held a call", { agent_id: req.agent.config.id, turn_id: req.turnId, tool: call.name });
    if (decision.action === "refuse") return { action: "refuse", reason: `${unstopped(decision.reason)}. ${held}` };
    return { action: "ask", grantable: false, hardline: true, hardlineClass: "unwatched", reason: held };
  }

  /**
   * One tool call, and the single place a result is capped before it reaches the context.
   *
   * `maxResultTokens` is applied here rather than in each tool for the reason every choke point exists:
   * a per-tool cap is a rule twenty tools have to remember, and the one that forgets is the one that
   * ends a turn. `exec` is the obvious offender and it is not the only one — `read` at its 256KB limit,
   * a `web_fetch` of a generated page, an MCP server that returns a whole table.
   */
  async run(
    req: CallRequest,
    call: ToolCall,
    maxResultTokens: number,
    /** The reply carrying this call stopped at this output limit (`ChatResponse.cutAtLimit`) — see `cut-off.ts`. */
    cutAt?: number,
    /** Who made it, where that is no model of ours: a coding CLI, or a connected app. */
    from?: CallFrom,
  ): Promise<ToolResult> {
    this.lastApprovalWaitMs = 0;
    this.lastToolNotApproved = false;
    this.lastLeftOpen = null;
    this.lastAutoApproved = false;
    if (req.signal?.aborted) return notBegun();
    const seen: CallRan = {};
    const ran = await this.attempt(req, call, maxResultTokens, cutAt, from, seen);
    // A coding CLI is lent the tools by their own names, and an app's call names one; a model of ours is sent some as one entry.
    const { definitions, compact } = req.toolset;
    const result = from ? ran : { ...ran, content: inFoldedWords(unfoldCall(call, definitions, compact).name, ran.content, definitions, compact) };
    if (cutAt !== undefined && result.isError && arrivedEmpty(call)) return withCutNote(result, cutAt);
    // A project's own conventions, under the result of the first call that works in it (`project-notes.ts`).
    return this.deps.projects ? await this.deps.projects.noted(req, seen, result) : result;
  }

  private async attempt(
    req: CallRequest,
    call: ToolCall,
    maxResultTokens: number,
    cutAt: number | undefined,
    from?: CallFrom,
    seen: CallRan = {},
  ): Promise<ToolResult> {
    const { toolset, agent } = req;
    // The entry several tools are sent as (`tools/fold.ts`): its call is the call of the tool it names, and asked
    // with an action alone it answers with what that action takes. Here too, for a caller that did not unfold it.
    call = unfoldCall(call, toolset.definitions, toolset.compact);
    const opened = openFolded(call, toolset.definitions, toolset.compact);
    if (opened) return opened;
    const tool = toolset.get(call.name);

    if (!tool) return unknownTool(call.name, toolset, from !== undefined);

    // Arguments that are not one JSON object are answered with what went wrong, before any gate or approval: run,
    // the tool said a field was missing, and the model resent the same call to the iteration cap (`argumentsError`).
    if (call.argumentsError) return malformedArguments({ ...call, argumentsError: call.argumentsError }, cutAt);

    // The arguments the gate, the approval and the tool all see. See `coerceArguments`.
    call = { ...call, arguments: coerceArguments(call.arguments, tool.definition.parameters) };

    // Arguments the tool can say are wrong — an MCP tool, against its server's schema — likewise before any gate:
    // asked first, a person approved a call that then failed, and was asked again for the corrected one.
    const malformed = tool.checkArguments?.(call.arguments);
    if (malformed) return { content: malformed, isError: true };
    // What an old call's text was shortened to (`trimToolResults`), sent back as text: run, it is what the file holds.
    if (tool.bulkArguments && sendsShortenedArgument(call.arguments, tool.bulkArguments)) {
      return {
        content: "Not run: that is the note left in place of an earlier call's text, not the text. Read the file to see what it holds, then send the text itself.",
        isError: true,
      };
    }

    // Built before the gate runs, not after: the decision needs the resolved workspace roots to
    // work out which directory a command would run in, and that is the same context `execute`
    // gets. Two constructions would be two chances for them to disagree about the cwd.
    const whole: ToolContext = {
      agentId: agent.config.id,
      sessionId: req.sessionId,
      chatId: req.chatId,
      ...(req.turnId ? { turnId: req.turnId } : {}),
      callId: call.id,
      ...(req.clock ? { clock: req.clock } : {}), ...(req.deadlineAt === undefined ? {} : { deadlineAt: req.deadlineAt }),
      gateway: req.gateway,
      gatewayId: req.gatewayId,
      senderId: req.senderId,
      ...(req.senderAlso?.length ? { senderAlso: req.senderAlso } : {}),
      ...(req.senderName ? { senderName: req.senderName } : {}),
      ...(req.liveEdit ? { liveEdit: req.liveEdit } : {}),
      chatType: req.chatType,
      // The same values the prompt was built from, or for a coding CLI's agent its own folder first. See `folderContext`.
      ...folderContext(req, from?.lent === true || (from?.app !== undefined && agent.config.external !== undefined)),
      agentDir: agent.dir,
      ...(req.readOnlyRoots?.length ? { readOnlyRoots: req.readOnlyRoots } : {}),
      // Derived from the private directory rather than passed alongside it, so the path `exec` sets
      // as `TMPDIR` and the path the prompt names cannot drift apart.
      ...(req.privateDir ? { privateDir: req.privateDir, scratchpadDir: scratchpadFor(req.privateDir) } : {}),
      ...byLevel(this.deps, agent.config.id, req.privateDir),
      // Not for an agent open to everyone: nothing of its conversations is written to a file (`keepsNothing`).
      ...(this.deps.spill && !keepsNothing(agent) ? keptFor(this.deps.spill, { agentId: agent.config.id, sessionId: req.sessionId, callId: call.id }) : {}),
      ...(this.deps.spill ? { resultChars: resultCharsFor(maxResultTokens) } : {}),
      // Outside content: what the prompt carried, then what the turn's tools brought.
      ...untrustedFor(req.outsideContent, this.untrustedRead.get(req)),
      ...(req.unattended?.sendsTo ? { sendsTo: req.unattended.sendsTo } : {}),
      ...(req.unattended?.allowed?.length ? { allowed: req.unattended.allowed } : {}),
      ...(req.unattended
        ? { unattended: { goal: req.unattended.goal, ...(req.unattended.jobId ? { jobId: req.unattended.jobId } : {}), level: this.deps.approvalLevel?.() ?? "careful" } }
        : {}),
      signal: req.signal ?? new AbortController().signal,
      // Read here, before the gate and any wait for a person: a tool that waits takes what the call has left (`lentLeft`).
      ...(from?.lent ? { lent: true as const, lentSince: Date.now() } : {}), ...(from?.app ? { app: from.app } : {}),
    };

    // A drive that is away is asked for off the daemon's thread before anything here looks at a path on it.
    const onDrives = await reached(call.arguments, whole, this.deps.lookUp);
    if ("refused" in onDrives) return { content: `Not run: ${onDrives.refused}`, isError: true };
    const { ctx } = onDrives;

    // What the gate decided — or, for work nobody watches that would send something out after reading outside content,
    // the question the second look puts in its place (0.8.0).
    // What the gate needs found out first, asked without holding the daemon up: the gate itself answers at once.
    if (!(await this.lookedUpFirst(req, call, ctx))) return { content: LOOKUP_FAILED, isError: true };
    const decided = toolset.gate(call.name, call.arguments, ctx);
    const decision = (await this.secondLookAt(req, call, tool, ctx, decided)) ?? decided;

    /**
     * Refused only because nobody could be asked — and nobody would have been: the approval level answers
     * the question by itself. "Never ask" means never, whether or not a chat or a dashboard happens to be
     * connected; a call the level does not cover is still refused. Found because an agent set to never ask
     * had a `sudo` refused while every chat was disconnected, and run the moment a dashboard was opened.
     */
    const answeredUnasked =
      decision.action === "refuse" && decision.unasked !== undefined && this.autoApprove(agent.config.id, call, decision.unasked);

    if (decision.action === "refuse" && !answeredUnasked) {
      // Refused outright — over the ceiling, or blocked. Deliberately *not* routed to a human:
      // asking about something that would be refused whatever the answer trains an operator to
      // click through prompts, which is how the gate stops working.
      log.info("tool call refused by policy", {
        agent_id: agent.config.id, turn_id: req.turnId,
        tool: call.name,
        reason: decision.reason,
      });
      return { content: `Refused: ${unstopped(decision.reason)}.`, isError: true };
    }

    /** The request a person's yes answered, when one did — handed to the tool with what it showed (0.8.13). */
    let approved: ToolContext["approved"];
    // The approval level answers what it answers, so an `ask` becomes a run — except for what the level
    // still asks (`skipsApproval`). Written as an extra condition
    // rather than a branch inside the block below, so the approval path itself is untouched: it is
    // the part that must keep working exactly as it did.
    if (answeredUnasked || (decision.action === "ask" && this.autoApprove(agent.config.id, call, decision))) {
      // Falls through to the execution below, as though the gate had said run.
    } else if (decision.action === "ask") {
      /**
       * How long this turn is willing to block, which is not how long the question stays open.
       *
       * A slice is held back so the model can still say something after a refusal. It could not
       * before: the approval and the turn both default to 300s and the turn starts first, so the turn
       * was aborted at the top of the next loop iteration and the "here is a tool result you can adapt
       * to" path never ran. Live, that read as an agent going silent for five minutes.
       */
      // Parked: asked, and not waited on — a mission's turn goes on with what does not depend on it (0.8.0).
      const parked = req.parkApprovalsMs !== undefined;
      const waitMs = approvalWait(req, parked, from?.approvalWaitMs);
      if (!parked && waitMs !== undefined && waitMs <= 0) {
        // Not asked at all. A prompt with no time left to answer it is a question posted to nobody,
        // and the model is better served by a result it can still act on.
        log.info("skipped an approval with no turn left to wait in", {
          agent_id: agent.config.id, turn_id: req.turnId,
          tool: call.name,
        });
        this.lastToolNotApproved = true;
        return {
          content:
            `Not run: ${call.name} needs approval and this turn has no time left to wait for one. ` +
            `Say what you were about to do and let them ask again.`,
          isError: true,
        };
      }

      const approvalStartedAt = Date.now();
      const hint = this.deps.carefulHint?.();
      const jobGrant = jobGrantFor(req, decision, tool.sendsOut?.(call.arguments, ctx) ?? null);
      const runs = tool.runs?.(call.arguments);
      /** The approval this call waits on, once the gate has one — what a parked call is told, and one left waiting (`lastLeftOpen`). */
      let parkedAs: string | undefined;
      const outcome = await this.deps.approvals.request({
        agentId: agent.config.id,
        chatId: req.chatId,
        gateway: req.gateway,
        gatewayId: req.gatewayId,
        senderId: req.senderId,
        ...(req.turnId ? { turnId: req.turnId } : {}),
        tool: call.name,
        params: call.arguments, folder: ctx.workspaceDir,
        // *Always* is on offer for a job's guard too: it allows this one destination for that job, not the agent (0.8.0).
        grantable: decision.grantable || jobGrant !== undefined,
        ...(jobGrant ? { jobGrant } : {}),
        // Computed here, where the class is still in hand, and stored with the row: `/approvals balanced` drains
        // what is already waiting, and by then the argv has become a JSON blob nobody should have to
        // re-classify.
        autoCoverable: autoApprovable(decision.hardlineClass),
        // And the class itself, with the row: who may answer reads it — a change to People is an admin's alone (0.8.9).
        ...(decision.hardlineClass ? { hardlineClass: decision.hardlineClass } : {}),
        reason: decision.reason,
        ...(hint ? { hint } : {}),
        // The turn's deadline goes with the question. The loop only checks `aborted` at the top of an
        // iteration, so without this the turn is unbounded for as long as a human takes to answer —
        // and it holds its conversation's queue for all of it.
        ...(req.signal ? { signal: req.signal } : {}),
        ...(waitMs !== undefined ? { waitMs } : {}),
        ...(parked ? { answerableMs: req.parkApprovalsMs } : {}),
        ...(decision.grant ? { grant: decision.grant } : {}), ...(runs ? { runs } : {}),
        ...(decision.toolGrant ? { toolGrant: decision.toolGrant } : {}),
        /**
         * The `waiting` step, once the gate has a request for it to name (`approvalId`, stream 1.2) — and awaited by
         * the gate before the prompt goes out: see `onActivity`, the bubble is sealed above the question. Written
         * before the request existed, it could name the call and not the approval an editor answers.
         */
        asking: async (approvalId) => {
          parkedAs = approvalId;
          await this.deps.onActivity?.("waiting", `waiting for approval: ${call.name}`, { callId: call.id, name: call.name, approvalId });
        },
        // A tool's own, where the arguments' shape says too little — a persona change's diff (0.8.8).
        preview: tool.preview?.(call.arguments, ctx) ?? buildApprovalPreview(call.name, call.arguments, {
          // Resolved through the tool's own resolver, so the summary stats the file the write will
          // actually touch. A path that does not resolve is reported as a new file, which is the same
          // thing the write itself would refuse — and refusing is the tool's job, not the summary's.
          statFile: (path) => {
            try {
              const resolved = resolveToolPath(ctx, path, "path");
              const stat = statFile(resolved);
              if (!stat || stat.isDirectory) return null;
              return { lines: countFileLines(resolved, stat.size), bytes: stat.size };
            } catch {
              return null;
            }
          },
        }),
      });

      this.lastApprovalWaitMs = Date.now() - approvalStartedAt;

      if (outcome.status !== "approved") {
        log.info("tool call not approved", {
          agent_id: agent.config.id, turn_id: req.turnId,
          tool: call.name,
          outcome: outcome.status,
        });
        this.lastToolNotApproved = true;
        if (outcome.status === "expired" && outcome.stillAnswerable) this.lastLeftOpen = parkedAs ?? null;
        // Denial is a tool *result*, not an error: the model should adapt, and often can. A parked one says so, for the
        // rounds the turn has left after it (`index.ts`, `PARKED_ROUNDS`).
        return { content: notAllowed(outcome, parked, parkedAs), isError: true, ...(outcome.status === "expired" && outcome.stillAnswerable && parked ? { metadata: { parked: parkedAs ?? true } } : {}) };
      }
      // The request the yes answered, with what it showed, for a tool whose write depends on it (0.8.13): the persona tool.
      if (outcome.id) approved = { id: outcome.id, ...(this.deps.approvals.previewOf?.(outcome.id) ? { preview: this.deps.approvals.previewOf(outcome.id)! } : {}) };
    } else if (decision.action === "run" && decision.via === "grant") {
      // Counted so `nouride grants list` can distinguish a grant carrying daily work from one made
      // in a hurry and never used again — the only basis on which an operator can prune the list.
      this.deps.onGrantUsed?.(agent.config.id, decision.grantKey);
    }

    // The intent committed right before the tool runs — after the gate and any wait for a person — so a
    // crash can tell a call cut off while it ran from one that never began (`modules/turns/close.ts`).
    req.journal?.started([call.id]);
    const startedAt = Date.now();
    Object.assign(seen, { call, ctx, startedAt });
    const output = this.outputLineOf(call);
    try {
      // Raced against the turn's stop: a tool that ignores its signal no longer holds the chat (`stopped-call.ts`).
      const result = await untilStopped(
        tool.execute(call.arguments, { ...ctx, ...(approved ? { approved } : {}), ...(output ? { outputPiece: output.piece } : {}) }),
        req.signal,
        this.deps.stoppedCallGraceMs ?? STOPPED_CALL_GRACE_MS,
        { tool: call.name, agentId: agent.config.id, ...(req.turnId ? { turnId: req.turnId } : {}) },
      );
      if (result.untrusted) this.readOutside(req, call.name);

      log.debug("tool executed", {
        agent_id: agent.config.id, turn_id: req.turnId,
        tool: call.name,
        ms: Date.now() - startedAt,
        error: result.isError,
      });

      /**
       * The cap, applied to the one path that produces content worth capping.
       *
       * Not applied to the refusals and failures above: those are sentences, and a spill file holding
       * "Refused: …" would be a file per denied call for no reader. `isError` results from a tool that
       * *ran* do come through here — a failing build prints its log to stderr, and that log is the
       * whole reason anyone wants to see it.
       */
      if (!this.deps.spill) return result;
      // One person's own, for this turn: cut where it is too long, and written to no file a later turn could open.
      // An agent open to everyone's, the same cut: a file would be a stranger's words kept, named to a model by a path
      // of this server, for tools that search a file which it does not hold.
      if (result.turnOnly !== undefined || keepsNothing(agent)) return withinRoom(result, resultCharsFor(maxResultTokens), result.turnOnly !== undefined ? undefined : "");
      const spill = this.deps.spill;
      // Smaller by kind first, its whole text kept in this conversation's folder as a cleared one is.
      const scope = { agentId: agent.config.id, sessionId: req.sessionId, callId: call.id };
      const byKind = compactResult(result, tool, (content) => spill.keepCleared(scope, content));
      const spilled = await spill.keep({
        ...scope,
        toolName: call.name,
        content: byKind.content,
        maxTokens: maxResultTokens,
        ...(result.spooled ? { spooled: result.spooled } : {}),
      });
      if (spilled.path) {
        // `note`, not `tool_done`: this arrives *before* the call's result, and a `tool_done` here
        // was read as the result — see the `note` kind in `commons/activity.ts`.
        this.deps.onActivity?.(
          "note",
          `${call.name} output was ${Math.round((result.spooled?.chars ?? byKind.content.length) / 1024)}KB: kept an excerpt, wrote the rest to a file`,
        );
      }
      if (spilled.content === byKind.content) return byKind;
      // The path rides in metadata so a delegated turn can hand it back: the helper's excerpt dies
      // with the helper, and "the full log is on disk" is worth nothing to a lead who is not told where.
      return {
        ...byKind,
        content: spilled.content,
        ...(spilled.path ? { metadata: { ...byKind.metadata, spilledTo: spilled.path } } : {}),
      };
    } catch (err) {
      logToolThrow(log, call.name, err, { agent_id: agent.config.id, turn_id: req.turnId });
      // Sanitized: the model gets a usable summary, the log keeps the detail (§17.2 item 5).
      return { content: `Tool "${call.name}" failed: ${toUserMessage(err)}`, isError: true };
    } finally {
      output?.stop();
    }
  }

  /** What the call's gate needs found out first (`Tool.beforeGate`): one that fails is the call's refusal, its detail logged. */
  private async lookedUpFirst(req: CallRequest, call: ToolCall, ctx: ToolContext): Promise<boolean> {
    try {
      await req.toolset.beforeGate?.(call.name, call.arguments, ctx);
      return true;
    } catch (err) {
      logToolThrow(log, call.name, err, { agent_id: ctx.agentId, turn_id: req.turnId });
      return false;
    }
  }

  /** A running call's last line of output, for whoever watches the turn (`commons/output-line.ts`): none with no watcher. */
  private outputLineOf(call: ToolCall): PrintedLines | null {
    const onActivity = this.deps.onActivity;
    return onActivity ? new PrintedLines(new OutputLine((line) => void onActivity("output", line, { callId: call.id, name: call.name }))) : null;
  }


}

/**
 * What *always for this job* would allow (0.8.0): a question one of a job's guards put — a send to another chat, an action
 * the second look held — on a run of that job, about a call that says where it goes. A call that cannot say where is
 * asked every time: an allowance must name its destination, or it would allow everything.
 */
function jobGrantFor(req: CallRequest, decision: GateDecision, out: SendsOut | null): ApprovalAsk["jobGrant"] | undefined {
  const jobId = req.unattended?.jobId;
  if (!jobId || decision.action !== "ask" || decision.hardlineClass !== "unwatched" || !out?.to.length) return undefined;
  return { jobId, keys: [...out.to], label: out.what };
}

/**
 * What a call may leave as files of the conversation: where a streaming tool puts an output too big to hold, so the
 * spill can name it instead of writing it a second time (`ToolContext.spoolPath`), and the keeper of a picture it
 * opens (`ToolContext.keepPicture`).
 */
function keptFor(spill: NonNullable<ExecutorDeps["spill"]>, scope: { agentId: string; sessionId: string; callId: string }): Pick<ToolContext, "spoolPath" | "keepPicture"> {
  return { spoolPath: spill.pathFor(scope), keepPicture: (bytes, extension) => spill.keepPicture(scope, bytes, extension) };
}

/** What a tool is told of the approval level the turn runs at: how this agent installs a program, and whether a question of a class goes to a person. */
function byLevel(deps: ExecutorDeps, agentId: string, privateDir: string | undefined): Pick<ToolContext, "installSteps" | "asks"> {
  const level = () => deps.approvalLevel?.() ?? "careful";
  return { installSteps: installStepsFor(deps, agentId, privateDir), asks: (hardlineClass) => !skipsApproval(level(), hardlineClass) };
}

/** The outside content a call is handed (`ToolContext.untrustedRead`): absent while there is none. */
function untrustedFor(prompt: readonly string[] | undefined, tools: ReadonlySet<string> | undefined): { untrustedRead?: string[] } {
  const read = [...(prompt ?? []), ...(tools ?? [])];
  return read.length > 0 ? { untrustedRead: read } : {};
}

/** A gate's reason put into a sentence that ends itself: one of whole sentences brings a full stop of its own. */
const unstopped = (reason: string): string => reason.replace(/\.$/, "");

/** Where a result's full output was written, if it was spilled — for the step a handoff reports. */
export function spilledOf(result: ToolResult): { spilledTo?: string } {
  const path = result.metadata?.spilledTo;
  return typeof path === "string" ? { spilledTo: path } : {};
}

export function readToolControl(result: ToolResult): ToolControl | null {
  const control = result.metadata?.control;
  if (!control || typeof control !== "object") return null;
  const { finishTurn, note, reply } = control as Record<string, unknown>;
  if (finishTurn !== "wrap_up" && finishTurn !== "end") return null;
  return { finishTurn, ...(typeof note === "string" ? { note } : {}), ...(typeof reply === "string" ? { reply } : {}) };
}
