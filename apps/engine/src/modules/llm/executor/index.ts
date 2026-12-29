/**
 * The tool-call loop — §6.2 SPEC.
 *
 * One user message in, one final assistant text out, with however many tool round-trips the model
 * asks for in between. This is the part that cannot live in `@nouride/llm`: it needs the tool
 * registry, the approval gate and the agent's workspace, which only mean something inside the
 * daemon.
 *
 * What is beside it rather than in it:
 *
 *   types.ts           the request, the result, what the executor is wired to, the token shares
 *   prepare.ts         everything decided before the first call: window, prompt, budget, history
 *   room-in-turn.ts    the turn's oldest steps summed up, once its own work fills the window
 *   tool-caller.ts     one tool call: gate, sandbox, cap, and the two facts the loop reads after
 *   stopped-call.ts    a tool call that does not stop with its turn, left to finish without it
 *   provider-caller.ts one model call: streaming, the overflow retry, usage, and the tools-withheld wrap-up
 *   settle.ts          when a round may start, and what a turn owes before it is allowed to end
 *   workspace-view.ts  where a turn's files are — derived once, for the prompt and the sandbox
 *   context-window.ts  saying once that a model's window is a guess
 */

import { groupParallelCalls } from "./tool-batching.ts";
import { keptOf, resultMessage } from "./turn-only.ts";
import { withUniqueIds } from "./call-ids.ts";
import { estimateMessagesTokens } from "@nouride/llm";
import {
  clip,
  createLogger,
  messageText,
  oneLine,
  resolveTurnDurationMs,
  toolIterationsFor,
  type ChatMessage,
  type ContentPart,
  type AudioRefPart,
  type ImageRefPart,
  type StopReason,
  type TokenUsage,
  type ToolCall,
} from "@nouride/shared";
import { trimToolResults } from "@/modules/llm/context.ts";
import { OPENED_MARK } from "@/modules/llm/opened-pictures.ts";
import { measuredScale } from "@/modules/llm/context-scale.ts";
import { describeToolCall, describeToolResult, toolOutcome } from "@/commons/activity.ts";
import { redact } from "@nouride/secrets";
import { createTypingKeepalive } from "@nouride/gateways";
import {
  TYPING_REFRESH_MS,
  type ExecutorDeps,
  type ToolControl,
  type ToolStep,
  type TurnRequest,
  type TurnResult,
} from "./types.ts";
import { prepareTurn } from "./prepare.ts";
import { roomInTurn, type RoomInTurn } from "./room-in-turn.ts";
import { beforeRound, capDial, SAME_ANSWER, SETTLE_RULES, wrapUpPrompt } from "./settle.ts";
import { askedAgain, CUT_OFFS_IN_A_ROW, cutOffThinking } from "./cut-off.ts";
import { longTurnHelperNote, longWorkNotesNote, nudgeRead, repeatedEditNote, roundShape, SAME_ANSWER_END_AT, SameAnswers, sameAnswerNote, singleCallChainNote, type RoundShape } from "./nudges.ts";
import { ToolCaller, readToolControl, spilledOf } from "./tool-caller.ts";
import { COMMAND } from "../project-notes.ts";
import { ProviderCaller } from "./provider-caller.ts";
import { requestLines } from "./context-line.ts";

import { unfoldCall } from "@/modules/tools/fold.ts";
export type { ExecutorDeps, TurnRequest, TurnResult } from "./types.ts";

const log = createLogger("llm.executor");

/** Rounds a turn has after the one that parked a call for a person — then it ends (`TurnRequest.parkApprovalsMs`). */
const PARKED_ROUNDS = 3;

export class TurnExecutor {
  private readonly tools: ToolCaller;
  private readonly provider: ProviderCaller;

  constructor(private readonly deps: ExecutorDeps) {
    this.tools = new ToolCaller(deps);
    this.provider = new ProviderCaller(deps);
  }

  async run(req: TurnRequest): Promise<TurnResult> {
    const { agent } = req;
    const now = this.deps.now ?? (() => new Date());

    // Spans the WHOLE turn, not each provider call.
    //
    // The previous version armed the interval inside the provider call and cleared it on return, and
    // only when streaming was enabled. So the indicator died for the entire duration of every tool
    // — which is exactly the part that takes time. A 30-second `exec` looked like a hung chat, and
    // that is the one impression this daemon cannot afford to give.
    const typing = this.deps.onTyping
      ? createTypingKeepalive({
          intervalMs: this.deps.typingRefreshMs ?? TYPING_REFRESH_MS,
          onTick: () => this.deps.onTyping?.(),
        })
      : undefined;
    typing?.start();

    try {
      const plan = await prepareTurn(this.deps, req, now);
      const { prompt, window } = plan;
      const requested = plan.model;
      let history = plan.history;
      /**
       * What the provider counts per estimated token: the conversation's when the turn began, then whatever
       * each call that reports a count measures — and the ceilings with it, so the guard before a round, the
       * cap on its tool results and the overflow retry all spend against what was last measured.
       */
      let scale = plan.scale;
      let ceilings = plan.ceilingsAt(scale);

      // `working` is what we send; `transcript` is what we persist. They diverge because
      // dropped history must not come back on the next turn, but the turn we are running has
      // to be appended to what actually went to the model.
      const working: ChatMessage[] = [...window.messages];
      const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };

      let iterations = 0;
      let toolCallCount = 0;
      /** What ran and whether it worked, in order — see `TurnResult.toolSteps`. */
      const toolSteps: ToolStep[] = [];
      /** Tool calls this turn that the approval gate did not let through. */
      let notApproved = 0;
      /** Every call id this turn has used — see `call-ids.ts`. */
      const callIds = req.callIds ?? new Set<string>();
      /** What each round asked for, and which tools have been told about it — see `nudges.ts`. */
      const rounds: RoundShape[] = [];
      const chainTold = new Set<string>();
      /** When the turn began, and whether it was told a helper could have the rest — `longTurnHelperNote`. */
      const began = Date.now();
      let helperTold = false;
      const sameAnswers = new SameAnswers();
      /** The round a call was parked for a person in, if one was — `PARKED_ROUNDS`. */
      let parkedIn: number | null = req.parkedCalls ? 0 : null;
      /** How far this turn has been asked about its work notes: 0, asked (1), told outright (2) — `longWorkNotesNote`. */
      let notesTold = 0;
      let finalText = "";
      let stopReason: StopReason = "stop";
      /** Why the first wrap-up was asked for — `TurnResult.wrappedUp`. Set, the final text came from one, and is not in `working` yet. */
      let wrappedUp: string | undefined;
      /** The model had no words for its last wrap-up either — `TurnResult.wordless`. */
      let wordless = false;
      /** Replies in a row cut off while the model still thought, up to the last one, and the limit that cut it. */
      let cutOff = { times: 0, at: 0 };
      /** A tool ended the turn with its reply written (`endWith`). */
      let endedByTool = false;
      /** Stopped at a step boundary for a shutdown — see `TurnRequest.pause`. */
      let paused = false;
      /** How summing up this turn's own steps last went: one that failed is not asked for again this turn. */
      let stepsSummed: RoomInTurn = "none";

      /**
       * This agent's budget, or the daemon's when it names none.
       *
       * Read per turn rather than once at construction: an operator raising the cap from the
       * dashboard changes it live, and an executor that captured it at boot would keep the old
       * number until a restart nobody knew to do.
       */
      const keepCleared = this.deps.spill?.keeperFor({ agentId: agent.config.id, sessionId: req.sessionId });
      // An agent open to everyone is held to the daemon's own bound on one message, whatever its pack says.
      const maxIterations = toolIterationsFor(req.agent, this.deps.llm.limits.maxToolIterations);
      /** What each model request carried, said just before it is made (`context-line.ts`) — at the scale last measured. */
      const lineOf = requestLines();
      const sayRequest = (messages: ChatMessage[]): void => {
        if (this.deps.onRequest) this.deps.onRequest(lineOf(messages, (plan.overhead + estimateMessagesTokens(messages)) * scale, req.notes?.() !== undefined));
      };
      /** One closing call, its words the turn's last. */
      const wrapUp = async (instruction: string, reason: string, how: Parameters<ProviderCaller["wrapUp"]>[6]): Promise<void> => {
        sayRequest(working);
        const closing = await this.provider.wrapUp(req, prompt, working, usage, instruction, reason, how);
        finalText = closing.text;
        stopReason = closing.cut ? "max_tokens" : "stop";
        wordless = closing.wordless === true;
        wrappedUp ??= reason;
      };

      while (iterations < maxIterations) {
        /**
         * A boundary: nothing of this turn is in flight. Stopping here leaves no call without a result.
         *
         * Before the abort check: a shutdown pauses every turn and then aborts the ones that did not stop
         * in time, and a turn it aborted is still a turn stopped for the shutdown — closed with what it did
         * and what was cut off, not answered as one that ran out of time.
         */
        if (req.pause?.()) {
          paused = true;
          break;
        }
        const next = beforeRound({
          aborted: req.signal?.aborted === true,
          toolCallCount,
          ...(req.deadlineAt === undefined ? {} : { deadlineAt: req.deadlineAt }),
          // The agent's own, as `max_tool_iterations` is above: a minute kept out of an agent's one-minute turn left it one round.
          maxTurnDurationMs: resolveTurnDurationMs(agent.config.llm.maxTurnDurationMs, this.deps.llm.limits.maxTurnDurationMs),
          now: Date.now(),
        });
        if (next.kind !== "proceed") {
          if (next.kind === "wrap_up") await wrapUp(next.instruction, next.reason, { notApproved });
          else stopReason = "stop";
          break;
        }
        iterations += 1;

        // Before the request, not after it fails. Everything up to here — compaction, truncation — ran
        // once, before the loop; from the second iteration on, `working` is carrying this turn's own
        // tool output and nothing was measuring it. A turn that overflowed on its own results could not
        // be rescued by the reactive net in `ProviderCaller.call`, because that net preserves the running turn
        // and can only drop history.
        const room = trimToolResults(working, {
          maxTokens: ceilings.compactAt,
          targetTokens: ceilings.trimTo,
          keepRecent: this.deps.llm.context.preserveRecentToolResults,
          // Each one cleared is kept in a file first, and its marker says where — `ToolOutputSpill.keepCleared`.
          ...(keepCleared ? { keep: keepCleared } : {}),
          // And what old `write` and `edit` calls carried, which no result trimming reaches — `Tool.bulkArguments`.
          bulkArguments: (name) => req.toolset.get(name)?.bulkArguments,
        });
        const shortened = room.shortened ?? 0;
        if (room.trimmed + shortened > 0) {
          working.splice(0, working.length, ...room.messages);
          log.info("trimmed tool output to make room", {
            agent_id: agent.config.id, turn_id: req.turnId,
            chat_id: req.chatId,
            trimmed: room.trimmed,
            ...(shortened > 0 ? { shortened_calls: shortened } : {}),
            // Both in the estimator's tokens: times the scale, they are the provider's.
            budget: ceilings.compactAt,
            target: ceilings.trimTo,
            tokens: room.tokens,
            token_scale: scale,
            // Said out loud when it happens: the agent has lost output it was still working from, and
            // the cause is configuration, not this turn. `preserve_recent_tool_results` times the
            // per-result cap does not fit this model's budget — raise the window (or declare the real
            // one with `[llm] context_window`), or lower the preserved count.
            ...(room.reachedProtected ? { squeezed_recent: true } : {}),
          });
          if (room.reachedProtected) {
            log.warn("had to trim a tool result the agent was still using", {
              agent_id: agent.config.id, turn_id: req.turnId,
              model: requested,
              budget: ceilings.compactAt,
              token_scale: scale,
              preserve_recent: this.deps.llm.context.preserveRecentToolResults,
              per_result_cap: ceilings.toolResultCap,
            });
          }
          const cleared = [room.trimmed > 0 ? `cleared ${room.trimmed} earlier tool result(s)` : "", shortened > 0 ? `shortened the text of ${shortened} earlier write(s)` : ""].filter(Boolean).join(" and ");
          this.deps.onActivity?.("compact", `context full: ${cleared} to make room`, { phase: "pruned", pruned: room.trimmed });
        }
        // Still over with the old output out: the turn's own steps fill the window (`roomInTurn`).
        if (stepsSummed !== "failed") stepsSummed = await roomInTurn({ deps: this.deps, req, plan, working, turnStart: window.messages.length, ceilings, last: stepsSummed });

        this.deps.onActivity?.("thinking", iterations === 1 ? "thinking" : `thinking (step ${iterations})`);
        const sent = cutOff.times > 0 ? askedAgain(working, cutOff.at, req.toolset.definitions.length > 0) : working;
        sayRequest(sent);
        const response = await this.provider.call(req, prompt, sent, usage, ceilings.budget);
        response.toolCalls = withUniqueIds(response.toolCalls, callIds, iterations);
        stopReason = response.stopReason;

        // What this request really weighed, against what we estimated for it — learned here, before this
        // round's tool results are capped and the next round is measured.
        const measured = response.counted ? measuredScale(plan.overhead + response.counted.messages, response.counted.input) : undefined;
        if (measured !== undefined) {
          scale = measured;
          ceilings = plan.ceilingsAt(scale);
          this.deps.tokenScales?.set(req.sessionId, requested, scale);
          // The prompt and tools outweighing the history: what every conversation of this agent shares, so a new one
          // starts from it.
          if (response.counted && plan.overhead >= response.counted.messages) this.deps.tokenScales?.setForAgent(agent.config.id, requested, scale);
        }

        // Not an answer, and nothing to keep: it is asked again, tools and all, and the second in a row ends the turn (`settle.ts`).
        cutOff = cutOffThinking(response) ? { times: cutOff.times + 1, at: response.cutAt! } : { times: 0, at: 0 };
        if (cutOff.times > 0) {
          if (this.asksAgain(req, requested, cutOff, iterations < maxIterations)) continue;
          break;
        }

        working.push({
          role: "assistant",
          content: response.text,
          ...(response.toolCalls.length > 0 ? { toolCalls: response.toolCalls } : {}),
          timestamp: Date.now(),
        });
        // Committed before any of its calls run: after a crash the journal names the call that was running.
        req.journal?.record(working.at(-1)!);

        if (response.toolCalls.length === 0) {
          finalText = response.text;
          break;
        }

        /**
         * What the model said before its first tool call — "let me check the 52 documents" — said to the chat now, not
         * when the turn ends. Awaited, so it lands above the progress line the first `tool` step posts. Whether it goes
         * out at all is the caller's (`pipeline/preamble.ts`); its own failure never stops the turn.
         */
        if (response.text.trim() && this.deps.onPreamble) {
          try {
            await this.deps.onPreamble(response.text);
          } catch (err) {
            log.warn("could not say the step's opening line", { agent_id: agent.config.id, turn_id: req.turnId, error: String(err) });
          }
        }

        toolCallCount += response.toolCalls.length;
        const shape = roundShape(response.toolCalls);
        const chainNote = singleCallChainNote(rounds, shape, chainTold);
        rounds.push(shape);
        let finishTurn: ToolControl["note"] | null = null;
        /** A call asked for the turn to be over now, with this as its reply — `ToolControl.finishTurn` "end". */
        let endWith: { reply: string; note: string } | null = null;
        /** A result of this round carries the long-turn helper note — a budget nudge then waits a round. */
        let helperNoteNow = false;

        /**
         * Consecutive read-only calls run together; everything else still runs one at a time.
         *
         * The rule and both conditions are in `tool-batching.ts`. What is preserved here is the part
         * the old comment was right about: a write is never concurrent with anything, and the calls
         * are announced, recorded and appended in the order the model asked for them, whatever order
         * they finished in.
         */
        const canParallelise = (call: ToolCall) =>
          req.toolset.parallelSafe(call.name) && !req.toolset.requiresApproval(call.name);

        /**
         * Pictures the tools in this round opened, collected across every group.
         *
         * One message for the whole round, never one per group. A run of tool results has to stay
         * unbroken: Anthropic merges consecutive results into a single user turn, so a message
         * wedged between two groups splits that run and leaves two user turns back to back — a shape
         * the API rejects. Collecting and pushing once puts every result first and the pictures
         * after, which is the form that API documents.
         */
        const opened: (ImageRefPart | AudioRefPart)[] = [];

        // Each call under its own tool's name, where the model was sent several as one entry (`tools/fold.ts`): what
        // is announced, gated, run and written down is the tool, as it would be had the model named it.
        const calls = response.toolCalls.map((call) => unfoldCall(call, req.toolset.definitions, req.toolset.compact));

        for (const group of groupParallelCalls(calls, canParallelise)) {
          // Between groups is a step boundary too. The calls left never start, and the journal says so.
          if (req.pause?.()) {
            paused = true;
            break;
          }
          // Announced before any of them start, in call order, so the activity log still reads as the
          // model thought even when four requests are in flight.
          // A group is also said as a note, for the record and the live view; the note comes first so
          // the bubble's batch line, drawn in the same tick, is what it ends up showing.
          if (group.length > 1) {
            this.deps.onActivity?.("note", `${group.length} calls at once`);
            this.deps.onBatch?.(group.map((queued) => saidOf(queued)));
          }
          for (const queued of group) {
            this.deps.onActivity?.("tool", saidOf(queued), { callId: queued.id, name: queued.name });
          }

          /** Timed per call rather than per group, so a parallel batch still reports honest durations. */
          const runOne = async (call: ToolCall) => {
            const startedAt = Date.now();
            const result = await this.tools.run(req, call, ceilings.toolResultCap, response.cutAt);
            // Back because a shutdown cut it off — paused, then aborted. Its result is the kill, not the work,
            // so it is not kept: the call stays started without a result, which the closing reports as cut off
            // (`modules/turns/close.ts`). Read as each call returns, so one that finished first keeps its own.
            const cutOff = req.signal?.aborted === true && req.pause?.() === true;
            return { call, result, ms: Date.now() - startedAt, cutOff };
          };

          const outcomes =
            group.length === 1
              ? [await runOne(group[0]!)]
              : await Promise.all(group.map(runOne));

          // The human's time is reported as the human's time. Folding it into the tool's duration made a
          // four-millisecond write look like a thirteen-second one.
          //
          // Read only for a lone call: nothing in a group reaches *this* caller's approval path, so
          // these fields still hold their reset values — and reading an instance field after several
          // concurrent runs would otherwise report one call's answer for another's. A peer turn
          // started by `ask_agent` can still stop for a human; it does so through a `ToolCaller` of
          // its own, and the person it stops is looked after by `tools/approval-floor.ts`.
          const waited = group.length === 1 ? this.tools.lastApprovalWaitMs : 0;
          if (group.length === 1 && this.tools.lastToolNotApproved) notApproved += 1;
          /**
           * `(auto)` on the result rather than on a step of its own.
           *
           * Same lone-call rule as `waited`, and safe by the same construction: `canParallelise`
           * excludes anything *this* caller would gate, so a call the gate answered for is never in a
           * group. See `ToolCaller.lastAutoApproved` for what the step of its own cost.
           */
          const auto = group.length === 1 && this.tools.lastAutoApproved ? " (auto)" : "";

          for (const { call, result, ms, cutOff } of outcomes) {
          if (cutOff) {
            paused = true;
            continue;
          }
          /**
           * One path, for the tools that change a file.
           *
           * `toolSteps` deliberately carries no arguments — the note on `TurnResult.toolSteps` says
           * why, and it is right: keeping every path, URL and command line of every turn in memory to
           * answer a question about booleans is not a trade worth making.
           *
           * This is not that. It is one short string, only for the tools that write to disk, and
           * it exists because a *delegated* turn has to report what it touched to the agent that asked
           * — and asking the model to list its own files gets a list of the ones it remembers. See
           * `tools/handoff.ts`.
           */
          const path = typeof call.arguments.path === "string" ? call.arguments.path : undefined;
          const times = sameAnswers.count(call, result.content);
          if (times >= SAME_ANSWER_END_AT) finishTurn ??= SAME_ANSWER;
          const habit =
            sameAnswerNote(times) ??
            repeatedEditNote(toolSteps, { name: call.name, ok: !result.isError, ...(path ? { path } : {}), several: Array.isArray(call.arguments.edits) }) ??
            (result.isError ? null : chainNote);
          // Told once it was actually said; a failed call carries no note and leaves the tool untold.
          if (habit && habit === chainNote) chainTold.add(call.name);
          const helperNote = habit
            ? null
            : longTurnHelperNote({ calls: toolSteps.length + 1, elapsedMs: Date.now() - began, offered: req.toolset.backgroundHelpers ?? 0, told: helperTold, draft: req.toolset.get("mission") !== undefined && !req.unattended });
          if (helperNote) helperTold = helperNoteNow = true;
          const notesAsked =
            habit || helperNote
              ? null
              : longWorkNotesNote({
                  calls: toolSteps.length + 1,
                  // Its own notes to write: a helper and another agent's ask hold `notes` for a plan alone, and read none.
                  offered: req.notes !== undefined && req.toolset.get("notes") !== undefined,
                  wrote: [...toolSteps, { name: call.name, ok: !result.isError }].some((step) => step.ok && step.name === "notes"),
                  told: notesTold,
                  // Read only when it would decide the ask: the notes file, once a turn.
                  empty: () => req.notes?.() === undefined,
                });
          if (notesAsked) notesTold = notesAsked.told;
          const nudge = habit ?? helperNote ?? notesAsked?.note ?? null;
          toolSteps.push({ name: call.name, ok: !result.isError, ...(path ? { path } : {}), ...spilledOf(result), ...(result.untrusted ? { outside: true as const } : {}) });
          const ran = ms - waited;
          const audit = result.metadata?.audit;
          // The result's writes — the step with its audit row, the message, the journal — as one transaction.
          (this.deps.group ?? ((write: () => void) => write()))(() => {
            this.deps.onActivity?.(
              "tool_done",
              waited > 1000
                ? `${call.name} ${describeToolResult(result)} · ${ran}ms · ${Math.round(waited / 1000)}s waiting for you${auto}`
                : `${call.name} ${describeToolResult(result)} · ${ran}ms${auto}`,
              { callId: call.id, name: call.name, error: result.isError === true, outcome: toolOutcome(result), ...(result.page && (!result.isError || call.name === COMMAND) ? { page: result.page } : {}), ...(result.liveEdit && !result.isError ? { liveEdit: result.liveEdit } : {}), ...(audit && typeof audit === "object" ? { audit } : {}) },
            );
            working.push(resultMessage(result, call.id, nudge));
            // What the conversation will keep of it: a result that is this turn's alone is not journaled whole.
            req.journal?.record(keptOf(working.at(-1)!));
          });

          if (result.metadata?.parked !== undefined) parkedIn ??= iterations;
          const control = readToolControl(result);
          if (control?.finishTurn === "end") {
            endWith ??= { reply: control.reply ?? "", note: control.note ?? "tool_ended" };
          } else if (control?.finishTurn === "wrap_up") {
            /**
             * "Wrap up" ends the *turn*, not this batch of calls.
             *
             * It used to `break` here, which was wrong twice over. The calls after it never ran — so
             * a model that asked to clone three repositories in one batch got one job and no word
             * about the other two — and, worse, they never got a tool result either. Both providers
             * refuse that: Anthropic rejects a `tool_use` with no matching `tool_result`, OpenAI
             * rejects `tool_calls` not followed by a `tool` message per id. Not a recoverable tool
             * error — it fails the whole turn, and since `working` is what gets persisted, the
             * malformed pair poisons every later turn in the conversation as well.
             *
             * The model asked for these in one breath, so running them is what it intended. What
             * wrap-up is for is not asking for *another* round, and the check after this loop does
             * exactly that.
             */
            finishTurn = control.note ?? "tool_requested";
            }
          }

          opened.push(...outcomes.flatMap(({ result, cutOff }) => (cutOff ? [] : (result.media ?? []))));
          if (paused) break;
        }

        /**
         * A tool result is text on the wire, so a tool that opens an image cannot hand it back in its
         * own result — it names the file and this turns it into something the model can see.
         *
         * A `user` message because that is the only role either provider accepts an image on. Pushed
         * before the wrap-up check, so a turn that opens a file and ends in the same breath still has
         * the picture in front of it when it writes the answer.
         */
        if (opened.length > 0) {
          working.push({
            role: "user",
            content: [{ type: "text", text: OPENED_MARK }, ...opened],
            timestamp: Date.now(),
          });
          req.journal?.record(working.at(-1)!);
        }

        // Left mid-round: the rest of the round's calls never started. The caller closes the turn.
        if (paused) break;

        /**
         * A call parked for a person leaves the turn a few rounds for what does not depend on it, then ends it. Told not
         * to check on the approval, a mission on the live box read it every five seconds for minutes — answers that
         * differ by "asked 3m ago", so `SameAnswers` never matched.
         */
        if (parkedIn !== null && iterations - parkedIn >= PARKED_ROUNDS) endWith ??= { reply: finalText || "Waiting on what was parked for a person.", note: "parked" };

        // Over with its reply already written: no call after it, since nothing more is wanted from the model.
        if (endWith !== null) {
          finalText = endWith.reply;
          endedByTool = true;
          wrappedUp ??= endWith.note;
          stopReason = "stop";
          break;
        }

        if (finishTurn) {
          // `reason` named, not left at its default: the log called every one of these an "iteration
          // cap" — 18 in one hour on a live box — which is a different failure with a different fix,
          // and it cost real time while reading that journal.
          await wrapUp(wrapUpPrompt(finishTurn, { asked: req.asked === true }), finishTurn, { asked: true });
          break;
        }

        // What the person sent while this round ran, read before the next one — never mid-step. Only when
        // there is a next one: taken now and never answered, it would be lost inside this turn.
        const steer = iterations < maxIterations ? req.steer?.() : null;
        if (steer) {
          appendUserMessage(working, steer);
          req.journal?.record(working.at(-1)!);
          // Its words, so the dashboard's steps for this turn say what changed its course.
          const said = oneLine(messageText(steer.content).split("\n").slice(1).join(" "));
          this.deps.onActivity?.("note", `read a message sent while working: "${clip(said, 120)}"`);
        }

        /**
         * What the turn owes, re-stated at the tail of every round.
         *
         * `wrapUp` carries this too, and that covers the turn that ends by starting a background job.
         * It does not cover the other shape: a turn that reads three files and then simply answers
         * never reaches `wrapUp` at all, so the requirement would only ever have been in the opening
         * prompt — the position that has already lost twice.
         *
         * Appended to the last tool result rather than pushed as a message of its own, because two
         * consecutive user messages is not a shape both providers accept, and a `tool` message whose
         * content carries a bracketed note is. The effect is what matters: whatever the model reads
         * last before it writes, this is in it.
         */
        if (req.owedReport) {
          // Searched for rather than assumed to be the tail. It was the tail until a tool could hand
          // back a picture: that arrives as a `user` message pushed after the results, and reading
          // `working[length - 1]` then found it and silently appended nothing.
          const last = working.findLast((message) => message.role === "tool");
          const lastText = last ? messageText(last.content) : "";
          if (last && !lastText.includes(OWED_MARK)) {
            last.content = `${lastText}\n\n${OWED_MARK} ${req.owedReport}`;
          }
        }

        // A run gone long (`pipeline/budget-nudges.ts`): its note on the last result, like the owed report and after it.
        // Not in a round that already told the turn a helper could have the rest — one thing at a time; it waits a round.
        const budgetNote = iterations < maxIterations && !helperNoteNow ? req.harnessNote?.() : null;
        const lastResult = budgetNote ? working.findLast((message) => message.role === "tool") : undefined;
        if (budgetNote && lastResult) {
          lastResult.content = `${messageText(lastResult.content)}\n\n${budgetNote}`;
          // A step of the turn, so whether a nudge reached it is read, not inferred (2026-10-21): it went into a tool
          // result and was recorded nowhere. Kept out of the chat's progress line (`chat-progress.ts`).
          this.deps.onActivity?.("note", nudgeRead(budgetNote));
        }

        // Any text the model produced alongside its tool calls is worth keeping: if the
        // iteration cap is hit next, it is the only thing we have to show the user.
        if (response.text) finalText = response.text;
      }

      // What a turn does before it is allowed to be over — see `settle.ts` for each rule and why.
      for (const rule of SETTLE_RULES) {
        if (paused) break;
        const rescue = rule({ iterations, maxIterations, stopReason, finalText, toolCallCount, aborted: req.signal?.aborted === true, cutOff: cutOff.times > 0, endedByTool, answeredInRoom: req.answeredInRoom?.() === true, capDial: capDial(agent.config.id, req.toolset.definitions.map((definition) => definition.name)) });
        if (rescue) await wrapUp(rescue.instruction, rescue.reason, { notApproved });
      }

      /**
       * A wrap-up's answer, kept in the conversation like any other.
       *
       * The wrap-up call returns text without adding it to `working`, so a turn that ended through one —
       * the iteration cap, a tool asking to finish, an empty reply after tools — saved a conversation
       * that ended on a tool result, and the next turn had no record of what the agent had just said.
       * An empty assistant message already at the tail (the empty reply the rescue answered) takes the
       * text in place, so two assistant messages never sit side by side.
       */
      if (wrappedUp !== undefined && finalText.trim()) {
        const tail = working.at(-1);
        if (tail?.role === "assistant" && !tail.toolCalls?.length && !messageText(tail.content).trim()) tail.content = finalText;
        else working.push({ role: "assistant", content: finalText, timestamp: Date.now() });
        req.journal?.record(working.at(-1)!);
      }

      // The message as it was sent, notes and all: stored any other way, the next turn's request differs
      // from this one at that message and its prompt cache stops there (`reminders.ts`).
      // A result that was the turn's alone leaves its line: the conversation the next turn reads holds none of it.
      const turnMessages = [plan.userMessage, ...working.slice(window.messages.length).map(keptOf)];
      const messages = [...history, ...turnMessages];
      const contextTokens = estimateMessagesTokens(messages);
      // The chat's `/effort` level its model refused, said to the chat by the turn (0.8.17).
      const effortRefused = this.provider.effortRefused(req);

      return {
        text: finalText,
        messages,
        turnMessages,
        usage,
        toolCalls: toolCallCount,
        iterations,
        approvalsRefused: notApproved,
        toolSteps,
        stopReason,
        contextTokens,
        truncated: window.truncated,
        compaction: ceilings.compaction,
        tokenScale: scale,
        ...(paused ? { paused: true } : {}),
        ...(wrappedUp ? { wrappedUp } : {}),
        ...(wordless ? { wordless: true as const } : {}),
        ...(effortRefused ? { effortRefused } : {}),
      };
    } finally {
      // Stopped on every exit — a normal reply, a thrown provider error, an aborted turn, or the
      // preflight work before the first model call. A keepalive left running would keep showing
      // "typing" in a chat nobody is working on.
      typing?.stop();
    }
  }

  /** Whether a reply cut off while the model still thought gets another round: said in the turn's record and the log either way. */
  private asksAgain(req: TurnRequest, model: string, cutOff: { times: number; at: number }, roundLeft: boolean): boolean {
    const again = cutOff.times < CUT_OFFS_IN_A_ROW && roundLeft;
    log.warn("a reply was cut off at the output limit while the model was still thinking", { agent_id: req.agent.config.id, turn_id: req.turnId, model, limit: cutOff.at, asked_again: again });
    this.deps.onActivity?.("note", `cut off at the output limit of ${cutOff.at.toLocaleString("en-US")} tokens while still thinking${again ? ": asked again" : ""}`);
    return again;
  }
}

/**
 * A tool call as the step log, the event stream and the chat's progress line say it — redacted, as its audit row is.
 *
 * `describeToolCall` keeps up to 120 characters of the command or arguments, and a token an agent wrote inline went
 * into the `tool` row as written: kept for `session_days`, served to every dashboard viewer, and from 0.8 to an
 * editor — while the same call's `audit` row, written through `redact`, said `[redacted:…]`.
 */
function saidOf(call: { name: string; arguments: Record<string, unknown> }): string {
  return redact(describeToolCall(call.name, call.arguments)).text;
}

/**
 * Marks the note appended to a tool result, and keeps it from being appended twice.
 *
 * Visible in the transcript on purpose. A line the harness wrote, sitting inside a tool result, is
 * exactly the kind of thing someone reading a stored conversation needs to be able to tell apart from
 * the tool's own output.
 */
const OWED_MARK = "[harness]";

/**
 * After the round, joining a user message it already ended on — some providers refuse two in a row. A picture in it stays
 * one: joined by its words alone, what a person sent while the agent worked was a line saying there had been a picture.
 */
function appendUserMessage(working: ChatMessage[], message: ChatMessage): void {
  const last = working.at(-1);
  if (last?.role !== "user") {
    working.push(message);
    return;
  }
  const parts = (content: ChatMessage["content"]): ContentPart[] => (typeof content === "string" ? [{ type: "text", text: content }] : content);
  last.content = typeof last.content === "string" && typeof message.content === "string" ? `${last.content}\n\n${message.content}` : [...parts(last.content), ...parts(message.content)];
}
