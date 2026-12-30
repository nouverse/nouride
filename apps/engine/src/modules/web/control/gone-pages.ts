/**
 * The pages of a transcript that are not there any more.
 *
 * A finished step carries the dashboard page of what its call wrote (`tool_done.page`), and a chat draws the card of
 * that artifact under the reply. The card asked the daemon about its page (`GET /artifacts/about`) to learn its title
 * and whether it was still there, so every opening of a chat that holds the card of an artifact deleted since was a
 * request answered 404. The transcript says it instead, as it is read: a step whose page is gone carries `pageGone`,
 * and the card of an artifact with no page left asks nothing.
 *
 * A page is gone when its file is not in its agent's folder, or the agent is. One that is there and may not be opened
 * by this reader is not gone: the card asks, and is told so.
 */

import { privateWorkspace } from "@nouride/persona";
import { join, realPathStrict } from "@nouride/runtime";
import type { ChatTurn } from "@nouride/wire";
import { artifactOfPage } from "../links.ts";
import type { ControlDeps } from "./types.ts";

/** Whether an artifact's page (a step's `page`) is gone, each page looked at once: a transcript names one many times. */
function pagesGone(deps: Pick<ControlDeps, "ctx" | "registry">): (page: string) => boolean {
  const seen = new Map<string, boolean>();
  return (page) => {
    const known = seen.get(page);
    if (known !== undefined) return known;
    const at = artifactOfPage(page);
    const gone = at !== null && (!deps.registry.get(at.agentId) || realPathStrict(join(privateWorkspace(deps.ctx.config.daemon.workspaceDir, at.agentId), at.path)) === null);
    seen.set(page, gone);
    return gone;
  };
}

/** A transcript's turns with each finished step whose page is gone marked so. */
export function withGonePages<T extends Pick<ChatTurn, "steps">>(deps: Pick<ControlDeps, "ctx" | "registry">, turns: T[]): T[] {
  const gone = pagesGone(deps);
  return turns.map((turn) =>
    turn.steps.some((step) => step.page !== undefined && gone(step.page)) ? { ...turn, steps: turn.steps.map((step) => (step.page !== undefined && gone(step.page) ? { ...step, pageGone: true as const } : step)) } : turn,
  );
}
