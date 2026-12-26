/**
 * Which brain answers a turn (0.8.1): an external agent's coding CLI where its pack has `[external]`, the executor
 * otherwise. The one place the three kinds of turn — a chat's, an `ask_agent`, a scheduled job's — choose, by what the
 * agent declares and never by which agent it is.
 *
 * A CLI that cannot answer a turn — signed out, its account at a limit it refuses past, gone — does not leave the person
 * with nothing: the agent's own model answers that turn instead, and says so first (an agent never goes silent). Not
 * where the CLI had already said something, as the answer would be told twice, or had begun its work, as that would be
 * done twice; nor a turn a person stopped.
 */

import { createTypingKeepalive } from "@nouride/gateways";
import { NourideError, type LoadedAgent } from "@nouride/shared";
import { TurnExecutor } from "@/modules/llm/executor/index.ts";
import { TYPING_REFRESH_MS, type ExecutorDeps, type TurnBrain, type TurnRequest, type TurnResult } from "@/modules/llm/executor/types.ts";

/** A command an agent's coding CLI left running that still runs (`ExternalBrains.leftIn`, `leftNow`). */
export interface CliCommandLeft {
  agentId: string;
  /** The CLI by its name: "Claude Code". */
  cli: string;
  /** The process leading the command, which names its row. */
  group: number;
  /** Its line, masked and cut. */
  line: string;
  /** Milliseconds since the epoch; null where the system did not say. */
  startedAt: number | null;
  /**
   * Set where it is no command but a helper the CLI started itself, at work in its background: the CLI's id for it,
   * which names its row. Its `line` is what it was started for, and `group` says nothing.
   */
  helper?: string;
  /** The conversation it was left running in; absent where that cannot be told. */
  place?: { gatewayId: string; chatId: string };
}

/** The id of its row, wherever it is listed: no job's, since Nouride did not start it. */
export const cliLeftId = (left: CliCommandLeft): string => (left.helper === undefined ? `cli:${left.agentId}:${left.group}` : `cli:${left.agentId}:helper:${left.helper}`);

/** What answers an agent its coding CLI answers, as `/status` tells it (0.8.8). */
export interface CliAnswering {
  /** The CLI by its name: "Claude Code". */
  cli: string;
  /**
   * The CLI's own version, as the files installed say: Claude Code's, which is not its connector's in `running`.
   * Absent where it was not read.
   */
  version?: string;
  /** The account its CLI is on now, of the several it moves between at a limit (`rotation.ts`). Absent: it has the one. */
  account?: string;
  /** What answered its handshake, as it named itself — "@agentclientprotocol/claude-agent-acp 0.95.0" — while it runs; null when it is stopped. */
  running: string | null;
  /** The model: the pack's, else the CLI's own, as its last session opened on it; null where neither says, and the CLI chooses. */
  model: { name: string; by: "pack" | "cli" } | null;
  /** The conversation's context as the CLI last said: the tokens in it, of its window. Null before it said. */
  context: { used: number; size: number } | null;
}

/**
 * The code of a message that got no answer because its CLI ended while it worked on it, told from one the CLI refused: a
 * refusal is the same the next time, and a CLI that crashed is started again (`cut-short.ts`).
 */
export const CLI_ENDED = "external_agent_ended";

/** What the pipeline needs of the external agents (`modules/external-agents`). */
export interface ExternalBrains {
  runnerFor(agent: LoadedAgent, deps: ExecutorDeps): TurnBrain | null;
  /** Stop every CLI, once the turns are drained at a shutdown. */
  stopAll?(): Promise<void>;
  /** Why an agent's CLI cannot answer, or null — its status's `unavailable`. */
  unavailable?(agentId: string): string | null;
  /** The name of the CLI that answers the agent, as people read it; null for one its own model answers. */
  cliName?(agent: LoadedAgent): string | null;
  /** A conversation ended: its CLI session goes with it, and the next message opens a new one. */
  forgetSession?(agentId: string, gatewayId: string, chatId: string): void;
  /** The commands the CLIs left running in the background, as a restart waits for them (0.8.6). */
  working?(): { id: string; command: string; startedAt: number }[];
  /** What a chat's CLI sessions left running that still runs, a row each for the chat (`left-running.ts`). */
  leftIn?(gatewayId: string, chatId: string): readonly CliCommandLeft[];
  /** The same whichever conversation it was left in, one agent's: what its status counts and Helpers lists. */
  leftNow?(agentId?: string): readonly CliCommandLeft[];
  /**
   * What the agent's CLI takes in a prompt besides text — pictures, sound — as it said itself; null for an agent its
   * own model answers. What a message's attachments are told decides by it (0.8.7).
   */
  takes?(agent: LoadedAgent): Promise<{ image: boolean; audio: boolean } | null>;
  /** The efforts the agent's CLI offered for the model its last session opened on, for `/effort`; empty before one. */
  offeredEfforts?(agentId: string): string[];
  /** The models each agent's CLI offered when its last session opened, for `/model`; none before one. */
  models?: { of(agentId: string): readonly { value: string; name?: string }[] };
  /** What answers the agent in a conversation, for `/status`; null for an agent its own model answers. */
  answering?(agent: LoadedAgent, gatewayId: string, chatId: string): CliAnswering | null;
  /**
   * Whether the agent's CLI takes a message into a prompt still running (`_session/steering`, 0.8.10) — false while none
   * is connected, or where it did not say so. Where not, a steer is its next prompt, once the running one ends.
   */
  steersMidPrompt?(agentId: string): boolean;
}

export function brainFor(external: ExternalBrains | undefined, agent: LoadedAgent, deps: ExecutorDeps): TurnBrain {
  let said = false;
  let began = false;
  const watched: ExecutorDeps = {
    ...deps,
    onText: (delta) => ((said = said || delta.length > 0), deps.onText?.(delta)),
    onActivity: (kind, ...step) => ((began = began || kind === "tool"), deps.onActivity?.(kind, ...step)),
  };
  const cli = external?.runnerFor(agent, watched);
  if (!cli) return new TurnExecutor(deps);
  return {
    run: async (req: TurnRequest): Promise<TurnResult> => {
      // The executor keeps the chat's typing indicator up for its own turns; a CLI's turn never did, and the indicator
      // went out five seconds into every one of them (0.8.5). Stopped before the fallback, which keeps its own.
      const typing = deps.onTyping
        ? createTypingKeepalive({ intervalMs: deps.typingRefreshMs ?? TYPING_REFRESH_MS, onTick: () => deps.onTyping?.() })
        : undefined;
      typing?.start();
      try {
        return await cli.run(req);
      } catch (err) {
        typing?.stop();
        // It had taken a step: our model is given the message as if nothing had been done, and did all of it over.
        if (said || began || req.signal?.aborted) throw err;
        // A limit that said when it ends is held until then, as the person is told (`provider-resume.ts`): the model
        // answers only where nothing says when the CLI can again.
        if (err instanceof NourideError && err.retryAt !== undefined) throw err;
        // An agent with no model of Nouride's, on an install set up on a coding CLI alone: nothing else answers, and
        // what its CLI said (signed out, at its limit, not installed) is what the person is told. Asked of a model that
        // is not there, the turn failed on "provider profile is not defined" and the CLI's own reason was lost.
        if (!agent.config.llm.provider || !agent.config.llm.model) throw err;
        const why = err instanceof NourideError ? err.userMessage : err instanceof Error ? err.message : String(err);
        // By its name, and once: the reason opens with it already ("Grok Build refused the message: …").
        const name = external?.cliName?.(agent) ?? agent.config.external?.cli ?? "Its CLI";
        const reason = why.replace(/\.$/, "");
        const note = `_${reason.startsWith(name) ? reason : `${name} could not answer: ${reason}`}. ${agent.config.displayName}'s own model answered this time._\n\n`;
        deps.onActivity?.("note", `the CLI could not answer; the agent's model answers this turn: ${why}`);
        deps.onText?.(note);
        const answered = await new TurnExecutor(deps).run(req);
        return { ...answered, text: `${note}${answered.text}` };
      } finally {
        typing?.stop();
      }
    },
  };
}
