/**
 * The model a conversation's CLI session is set to, and what is kept of one that could not be set.
 *
 * A turn may name a model that is not the agent's own: its chat's `/model`, or the stronger model a mission works on.
 * The session is the conversation's alone, so setting it reaches no other. Where the CLI offers no model to switch to,
 * or refuses the name, the session works on the agent's own instead, as a turn that names none does, and the
 * conversation is marked as having kept it: what says which model a conversation is on then names what it ran on, not
 * what it was asked on. A turn's record named the model asked for whether or not the CLI took it.
 */

import type { CliModel } from "@/commons/daemon-state.ts";
import type { CliConnection } from "./connection.ts";

/** What a session is set to for a turn. */
export interface SessionWants {
  /** The modes of the agent's preset, in the row's order (`CliConnection.settle`). */
  mode: string | readonly string[] | undefined;
  /** The model the turn names; none for a turn on the agent's own. */
  named: string | undefined;
  /** The agent's own model of its CLI, where its pack names one; else the CLI's default is its own. */
  own: string | undefined;
  /** What the CLI's sessions offer, as the last that opened said: a model is set only where it offers any. */
  offered: readonly CliModel[];
  effort: string | undefined;
  note: (line: string) => void;
}

/**
 * The session set to its mode, model and effort, each turn and not only a session's first: a preset or model changed
 * on the Brain tab reaches a chat already going. Answers the model the turn named that the session could not be set
 * to, or null: where it took it, or the turn named none.
 */
export async function settleSession(cli: Pick<CliConnection, "settle" | "modelSet" | "row">, sessionId: string, want: SessionWants): Promise<string | null> {
  const { named, offered, effort, note } = want;
  // Only where the CLI offers models; its own default back where nothing names one any more.
  const modelFor = (asked: string | undefined) => (offered.length > 0 ? { model: asked ?? want.own ?? offered.find((model) => model.current)?.value, own: asked === undefined && want.own === undefined } : {});
  await cli.settle(sessionId, { mode: want.mode, ...modelFor(named), effort, note });
  if (named === undefined || cli.modelSet(sessionId) === named) return null;
  // Refused, which `settle` said; or nothing offered, which is said here. Then the agent's own, where one can be set.
  if (offered.length === 0) note(`${cli.row.name} kept its own model: it offers none to switch to`);
  else await cli.settle(sessionId, { ...modelFor(undefined), effort, note });
  return named;
}

/** The model each conversation's turn named that its session could not be set to, by agent and conversation. In memory: its next turn settles the session again, and says again. */
export class KeptOwnModels {
  private readonly kept = new Map<string, string>();

  /** `model`: the one it could not be set to; null once it is on the model its turn names, or its turn names none. */
  set(agentId: string, key: string, model: string | null): void {
    if (model === null) this.kept.delete(`${agentId}|${key}`);
    else this.kept.set(`${agentId}|${key}`, model);
  }

  of(agentId: string, key: string): string | null {
    return this.kept.get(`${agentId}|${key}`) ?? null;
  }
}
