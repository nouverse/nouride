/**
 * The turns at work, from outside them — the part of the pipeline `/stop` and `/status`, the control API, a mission
 * and the shutdown reach: stop a turn or what it left working in the background, put words in front of one, say what
 * an agent is doing, end a conversation.
 */

import type { MessageEnvelope } from "@nouride/shared";
import type { WaitingMessage } from "@nouride/wire";
import type { ModelOverrides } from "@/modules/hooks/registry.ts";
import type { StoppedInBackground } from "@/modules/hooks/types.ts";
import type { PipelineDeps } from "./deps.ts";
import type { TurnContext, ActiveTurn } from "./turn-context.ts";
import type { Voice } from "./voice.ts";
import { statusOf, type AgentStatus } from "./agent-status.ts";
import { ConversationFiles } from "./conversation-files.ts";
import { endConversation, type Ended, type EndingConversation, type EndMode } from "./conversation-end.ts";
import { quotedOf } from "./quoted.ts";
import { readsFrom, steerReach, wordsTo } from "./steering.ts";
import { runningIn, type RunningIn } from "./running-here.ts";
import type { WaitedWork } from "./waited.ts";

export class TurnControl {
  constructor(
    private readonly o: {
      deps: Pick<
        PipelineDeps,
        | "config" | "registry" | "providers" | "jobs" | "externalAgents" | "missionCommands" | "approvals" | "sessions" | "turns"
        | "chatEvents" | "spill" | "projects" | "notes" | "memory" | "gateways" | "workDone" | "inbox"
        | "rooms" | "attachments" | "attachmentIndex" | "uploads" | "namedFiles"
      >;
      turnContext: TurnContext;
      voice: Pick<Voice, "outbound">;
      modelOverrides: ModelOverrides;
    },
  ) {}

  /** The files sent in the chats, where this daemon keeps any. */
  private get files(): ConversationFiles | undefined {
    const { attachments, attachmentIndex, uploads, namedFiles, ...deps } = this.o.deps;
    if (!attachments || !attachmentIndex || !uploads || !namedFiles) return undefined;
    const isGroup = (gatewayId: string, chatId: string) => (this.o.turnContext.chatTypes.of(gatewayId, chatId) ?? "dm") !== "dm";
    return new ConversationFiles({ ...deps, attachments, attachmentIndex, uploads, namedFiles }, isGroup, this.platformOf);
  }

  /** The connection's own word for its platform; a gateway id is `<platform>:<name>` for one no longer connected. */
  private readonly platformOf = (gatewayId: string): string => this.o.deps.gateways.get(gatewayId)?.platform ?? gatewayId.split(":")[0] ?? gatewayId;

  /**
   * Cancel whatever this agent is doing in this chat.
   *
   * `/stop` calls it. Without this the command only refused *new* messages, so an agent stuck in a
   * tool loop could not be stopped at all short of restarting the daemon — the reply the operator
   * was waiting on stayed pending and the chat's queue stayed blocked behind it.
   */
  cancelTurnFor(agentId: string, chatId: string): boolean {
    return this.o.turnContext.cancelTurnsForAgent(agentId, chatId) > 0;
  }

  /** Words put in front of an agent's turn at work in a chat — a mission's `tell` (0.8.10, `ActiveTurns.steerInto`). */
  steerInto(agentId: string, chatId: string, gatewayId: string, envelope: MessageEnvelope): "taken" | "full" | "ending" | "none" {
    return this.o.turnContext.steerInto(agentId, chatId, gatewayId, envelope);
  }

  /**
   * How words taken into this agent's turn reach it: at its model's next step; into its coding CLI's running prompt; or,
   * where its CLI takes nothing mid-prompt, once that prompt ends.
   */
  steerReach(agentId: string): "next_step" | "into_cli" | "after_prompt" {
    return steerReach(this.o.deps, agentId);
  }

  /** Whether an agent at work in a room reads what this person sends it now: the turn is theirs (`readsFrom`). */
  takesWordsFrom(agentId: string, chatId: string, gatewayId: string, senderId: string): boolean {
    const turn = this.o.turnContext.turnIn(agentId, chatId, gatewayId);
    return turn !== undefined && readsFrom(turn, senderId, this.o.deps.config.queue.steer);
  }

  /** Where a mission's `tell` its turn was handed is marked read (`ActiveTurns.toldRead`). */
  onToldRead(read: (missionId: string, tellIds: string[], read: boolean) => void): void {
    this.o.turnContext.toldRead = read;
  }

  cancelTurn(turnKey: string): boolean {
    return this.o.turnContext.cancelTurn(turnKey);
  }

  cancelTurnsInChat(gatewayId: string, chatId: string): number {
    return this.o.turnContext.cancelTurnsInChat(gatewayId, chatId);
  }

  /** What a chat's turns wait on now, the asks and helpers not yet in the background: the chat's strip (`waited.ts`). */
  waitedIn(gatewayId: string, chatId: string): WaitedWork[] {
    return this.o.turnContext.waited.in(gatewayId, chatId);
  }

  /** What was sent to a conversation with one agent and no turn has taken yet, as its page draws it (`RunningHere.waiting`). */
  messagesWaiting({ agentId, gatewayId, chatId }: { agentId: string; gatewayId: string; chatId: string }): WaitingMessage[] {
    const { inbox, registry } = this.o.deps;
    const sent = (inbox?.queuedIn(gatewayId, chatId) ?? []).filter((envelope) => envelope.chatType === "dm");
    return sent.map((envelope) => {
      const quoted = quotedOf(envelope);
      const files = envelope.attachments?.length ?? 0;
      return { id: envelope.id, text: wordsTo(envelope.text, agentId, registry.get(agentId)?.config.displayName ?? ""), ...(files > 0 ? { files } : {}), ...(quoted.length > 0 ? { quoted } : {}) };
    });
  }

  findWaited(id: string): WaitedWork | undefined {
    return this.o.turnContext.waited.find(id);
  }

  /** Stop one ask or helper a turn waits on, from the strip's Stop: the turn reads it stopped and goes on. */
  stopWaited(id: string): boolean {
    return this.o.turnContext.waited.stop(id);
  }

  /**
   * Stop what this agent has working in the background for this conversation — its helpers, and the agents it asked
   * whose answers had not come back (0.7.19) — `/stop`'s other half. Each still reports, as stopped.
   */
  stopBackgroundFor(agentId: string, chatId: string): StoppedInBackground {
    const jobs = this.o.deps.jobs;
    const stopped = (jobs?.backgroundTurns(agentId) ?? []).filter((job) => job.chatId === chatId && jobs!.kill(job.id, "/stop"));
    return { helpers: stopped.filter((job) => job.kind === "helper").length, asked: stopped.flatMap((job) => (job.ask ? [job.ask.agent] : [])) };
  }

  /**
   * End one conversation: `/new`, `/reset`, a rollover, or a delete from the dashboard. What each one clears is
   * `ENDS` in `conversation-end.ts`; this is only where its collaborators are — the stores, and this pipeline's own
   * authorship record, model overrides and running turns.
   */
  endConversation(conversation: EndingConversation, mode: EndMode): Promise<Ended> {
    const { deps } = this.o;
    return endConversation(
      {
        sessions: deps.sessions,
        ...(deps.turns ? { turns: deps.turns } : {}),
        ...(deps.chatEvents ? { chatEvents: deps.chatEvents } : {}),
        ...(deps.spill ? { spill: deps.spill } : {}),
        ...(deps.projects ? { projects: deps.projects } : {}),
        ...(deps.notes ? { notes: deps.notes } : {}),
        approvals: deps.approvals,
        ...(deps.memory ? { memory: deps.memory } : {}),
        authorship: this.o.voice.outbound,
        modelOverrides: this.o.modelOverrides,
        stopTurns: (agentId, chatId) => this.o.turnContext.cancelTurnsForAgent(agentId, chatId),
        rebase: (key, holds) => this.o.turnContext.rebase(key, holds),
        forgetCliSession: (agentId, gatewayId, chatId) => deps.externalAgents?.forgetSession?.(agentId, gatewayId, chatId),
        ...(deps.workDone ? { workDone: deps.workDone } : {}),
        platformOf: this.platformOf,
        takeFiles: (key, sessionId) => this.files?.ofConversation(key, sessionId) ?? (async () => {}),
      },
      conversation,
      mode,
    );
  }

  /** Every file sent in a room that was deleted, gone with it; how many its list had. */
  async deleteFilesOfRoom(gatewayId: string, chatId: string): Promise<number> {
    return (await this.files?.ofRoom(gatewayId, chatId)) ?? 0;
  }

  /** Every turn running right now, with its address. Read by the shutdown notice. */
  runningTurns(): ActiveTurn[] {
    return this.o.turnContext.running();
  }

  /** What this agent is doing now — `agent-status.ts`. */
  agentStatus(agentId: string): AgentStatus {
    return statusOf(this.o.deps, this.o.turnContext.running(), agentId, this.o.turnContext.lastWorked(agentId));
  }

  /** What one conversation has running or waiting, and what this agent runs from other chats, as `/status` lists it (`running-here.ts`). */
  runningHere(agentId: string, gatewayId: string, chatId: string): RunningIn {
    const { jobs, missionCommands: missions, approvals, externalAgents } = this.o.deps;
    const cliLeft = externalAgents?.leftIn ? (gateway: string, chat: string) => externalAgents.leftIn!(gateway, chat) : undefined;
    return runningIn({ waitedIn: (gateway, chat) => this.waitedIn(gateway, chat), jobs, missions, approvals, cliLeft }, { gatewayId, chatId, agents: [agentId] });
  }
}
