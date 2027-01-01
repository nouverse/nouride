/**
 * What waits for a person about what is remembered (`modules/memory/questions.ts`): the list, its answers, and the way
 * back from one. An operator's, reading it included: what waits is a fact about a person nobody has said yes to.
 */

import type { Context } from "hono";
import type { Proposal, ProposalDecision, ProposalUndone } from "@nouride/wire";
import type { Memory } from "@/modules/memory/index.ts";
import { atLeast, type Principal } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps, ControlEnv } from "../types.ts";
import { jsonBody } from "../payloads.ts";

type ControlContext = Context<{ Variables: { principal: Principal }; Bindings: ControlEnv }>;

/** What may be kept of two facts that disagree: the one learned first, the other, or both. */
const KEPT = ["first", "second", "both"] as const;

export function registerMemoryProposalRoutes(control: ControlApp, deps: ControlDeps): void {
  /** The refusal for somebody who may not decide, or where memory is not wired; null to go on. */
  function refusal(principal: Principal): [string, 403 | 501] | null {
    if (!atLeast(principal, "operator")) return ["operator only", 403];
    if (!deps.memory) return ["memory is not wired in this process", 501];
    return null;
  }

  control.get("/memory/proposals", async (c) => {
    const no = refusal(c.get("principal"));
    if (no) return c.json({ error: no[0] }, no[1]);
    return c.json({ proposals: await deps.memory!.proposals() } satisfies { proposals: Proposal[] });
  });

  /** One proposal settled, and what came of it said and recorded. */
  const decided = async (c: ControlContext, answer: string, settle: (id: string) => ReturnType<Memory["approve"]>) => {
    const principal = c.get("principal");
    const id = c.req.param("id") ?? "";
    let decision;
    try {
      decision = await settle(id);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err), plain: "That is not a proposal Nouride knows. Reload the list." }, 400);
    }
    if (decision.status === "refused") return c.json({ error: decision.reason, plain: "Nothing changed: it was settled already, or its fact changed since. Reload the list." }, 409);
    deps.audit?.record({ action: `memory_proposal_${decision.status}`, actor: principal.actor, details: { id, subject: decision.subject, answer } });
    return c.json({ id, status: decision.status, subject: decision.subject } satisfies ProposalDecision);
  };

  for (const verb of ["approve", "deny"] as const) {
    control.post(`/memory/proposals/:id/${verb}`, async (c) => {
      const no = refusal(c.get("principal"));
      if (no) return c.json({ error: no[0] }, no[1]);
      return await decided(c, verb, (id) => deps.memory![verb](id));
    });
  }

  /** Of two facts that disagree, the one that holds. */
  control.post("/memory/proposals/:id/keep", async (c) => {
    const no = refusal(c.get("principal"));
    if (no) return c.json({ error: no[0] }, no[1]);
    const asked = (await jsonBody(c))?.which;
    const which = KEPT.find((one) => one === asked);
    if (!which) return c.json({ error: `which is one of ${KEPT.join(", ")}`, plain: "Choose which of the two is true, or both." }, 400);
    return await decided(c, which, (id) => deps.memory!.keep(id, which));
  });

  /** Take back the answer just given: what it changed as it was, and the question waiting again. */
  control.post("/memory/proposals/:id/undo", async (c) => {
    const principal = c.get("principal");
    const no = refusal(principal);
    if (no) return c.json({ error: no[0] }, no[1]);
    const id = c.req.param("id");
    const undone = await deps.memory!.undecide(id);
    if ("refused" in undone) return c.json({ error: undone.refused, plain: "Nothing was undone: it changed again since, or that was too long ago. Earlier versions of what is kept are under Edit, on People and Shared." }, 409);
    deps.audit?.record({ action: "memory_undone", actor: principal.actor, details: { id, subject: undone.subject } });
    return c.json({ id, subject: undone.subject } satisfies ProposalUndone);
  });
}
