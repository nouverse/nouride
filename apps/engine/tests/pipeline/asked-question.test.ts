/**
 * A question an agent asks in work another agent handed it says who handed it over (`ApprovalAsk.askedBy`): its chat is
 * that agent's, so it is put on the connection the person has open (`boot/heard-on.ts`). And one with choices to pick from
 * is not its to put: it goes back in its answer. Through the real pipeline.
 */

import { afterEach, expect, test } from "bun:test";
import type { ApprovalAsk, ApprovalGate, ApprovalOutcome } from "@/modules/tools/approval.ts";
import { eventually } from "../wait.ts";
import { askNox, cleanUp, daemon, lastUser, nouvas, replies, say, toolResults, type Said, type Who } from "./ask-bench.ts";

afterEach(cleanUp);

const ASKS = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["delegate", "ask_agent", "probe"]\napproval_required = ["probe"]\n\n[agent]\napprovals = "careful"\n';
const checks = (what: string): Said => ({ toolCalls: [{ id: `p-${what.replace(/\W/g, "")}`, name: "probe", args: { what } }] });

/** Every question asked, answered yes at once: whose, what it was to check, and which agent handed that work over. */
async function questions(answer: (who: Who, results: string[], asked: string) => Said) {
  const asks: ApprovalAsk[] = [];
  const approvals: ApprovalGate = {
    available: true,
    canAsk: () => true,
    pending: () => [],
    expireAll: () => 0,
    request: async (ask): Promise<ApprovalOutcome> => (asks.push(ask), { status: "approved", by: "user-1", decision: "allow-once" }),
  };
  const d = await daemon({ approvals, packs: { nouva: ASKS, nox: ASKS }, answer: (who, body) => answer(who, toolResults(body), lastUser(body)) });
  say(d.gateway, "cek staging", "m1");
  await eventually(() => replies(d.gateway).includes("Beres."), 4_000, "the asking agent's answer");
  return asks.map((ask) => [ask.agentId, ask.params.what, ask.askedBy ?? null, ask.gatewayId, ask.chatId]);
}

test("the asked agent's, waited on: the agent that asked it; the asking agent's own names nobody", async () => {
  const asked = await questions((who, results) => {
    if (who.kind === "agent" && who.id === "nox") return results.length === 0 ? checks("the staging database") : { text: "It is up." };
    return results.length === 0 ? checks("the plan") : results.length === 1 ? askNox() : { text: "Beres." };
  });
  expect(asked).toEqual([
    ["nouva", "the plan", null, "telegram:main", "chat-1"],
    ["nox", "the staging database", "nouva", "telegram:main", "chat-1"],
  ]);
});

test("a helper's of the asked agent, which works as that agent: the same", async () => {
  const asked = await questions((who, results) => {
    if (who.kind === "helper") return results.length === 0 ? checks("the logs") : { text: "Clean." };
    if (who.id === "nox") return results.length === 0 ? { toolCalls: [{ id: "h1", name: "delegate", args: { tasks: [{ goal: "Read the logs", context: "The logs are in /var/log/app.", deliverable: "What you found." }] } }] } : { text: "The logs are clean." };
    return results.length === 0 ? askNox() : { text: "Beres." };
  });
  expect(asked).toEqual([["nox", "the logs", "nouva", "telegram:main", "chat-1"]]);
});

test("one with choices to pick from: the asked agent and its helper cannot put it, so it comes back in words to the agent that can", async () => {
  const pick = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["delegate", "ask_agent", "ask_choice"]\napproval_required = []\n';
  const puts = (question: string): Said => ({ toolCalls: [{ id: `q-${question.length}`, name: "ask_choice", args: { question, choices: ["v1", "v2"] } }] });
  const d = await daemon({
    packs: { nouva: pick, nox: pick },
    answer: (who, body) => {
      const step = toolResults(body).length;
      if (who.kind === "helper") return step === 0 ? puts("Which log?") : { text: "Two logs: v1 or v2?" };
      if (who.id === "nouva") return step === 0 ? askNox() : puts("Which version?");
      if (step === 0) return { toolCalls: [{ id: "h1", name: "delegate", args: { tasks: [{ goal: "Read the logs", context: "The logs are in /var/log/app.", deliverable: "What you found." }] } }] };
      return step === 1 ? puts("Which version of the two?") : { text: "Ask them which version: v1 or v2." };
    },
  });
  say(d.gateway, "deploy ke staging", "m1");
  await eventually(() => d.put.length > 0, 4_000, "the question put");
  expect(d.put).toEqual(["nouva: Which version?"]);
  expect(toolResults(nouvas(d).at(-1)!.body).at(-1)).toContain("Ask them which version: v1 or v2.");
});
