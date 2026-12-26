/**
 * The Turn budget card says what its number is for the agent it is on: the most one reply may take, or, for an agent on a
 * coding CLI, how long it may go without a step. It said the first of both, while the daemon counted the second.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, RESPONSES, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const POLICY = { turnSeconds: 3600, min: 30, max: 3600, queueSeconds: 3600, editable: true };

/** An agent's settings page, the agent on a coding CLI or not, with a budget of its own of 3,000 s: past half the queue's. */
async function card(external: boolean): Promise<string> {
  const status = RESPONSES["/status"] as { agents: { id: string }[] };
  const agents = status.agents.map((agent) => ({ ...agent, maxTurnSeconds: 3000, ...(external ? { external: { cli: "claude-code", profile: "main", name: "Claude Code" } } : { external: undefined }) }));
  answer({ "/status": { status: 200, body: { ...status, agents } }, "/policy/turn-seconds": { status: 200, body: POLICY } });
  let said = "";
  await renderPage(`/agents/${agents[0]!.id}/settings`, async (host) => {
    const own = () => [...host.querySelectorAll("section, .card")].find((one) => one.textContent?.startsWith("Turn budget"));
    await eventually(() => own()?.textContent?.includes("Allowed 30–3600 seconds") === true, 4_000, "the card, with the daemon's bounds");
    said = own()!.textContent!;
  });
  return said;
}

test("an agent on a coding CLI: how long it may go without a step, and no word of a queue that drops nothing behind it", async () => {
  const said = await card(true);
  expect(said).toContain("How long this agent may go without a step while it answers a message.");
  expect(said).not.toContain("before it is asked to wrap up");
  expect(said).not.toContain("The queue is per chat");
});

test("any other agent: the most one reply may take, and what that costs the next message", async () => {
  const said = await card(false);
  expect(said).toContain("before it is asked to wrap up");
  expect(said).not.toContain("without a step");
  expect(said).toContain("The queue is per chat, and drops anything waiting past 3600s.");
});

test("the install's own card says both, and names no default the daemon does not have", async () => {
  answer({ "/policy/turn-seconds": { status: 200, body: POLICY } });
  let said = "";
  await renderPage("/agents/settings", async (host) => {
    await eventually(() => host.textContent?.includes("Allowed 30–3600 seconds") === true, 4_000, "the card, with the daemon's bounds");
    said = host.textContent!;
  });
  expect(said).toContain("An agent on a coding CLI is stopped after this long without a step instead");
  expect(said).not.toContain("default of 300");
});
