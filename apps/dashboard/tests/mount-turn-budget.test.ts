/**
 * The Turn budget cards say what their number is, whichever agent it is for: how long a reply may go without a step. They
 * said the most one reply may take for an agent of Nouride's own and the time without a step for one on a coding CLI.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, RESPONSES, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const POLICY = { turnSeconds: 3600, min: 30, max: 3600, editable: true };

/** An agent's settings page, the agent on a coding CLI or not, with a budget of its own of 3,000 s. */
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

/** What no card says any more: a longest time in all, or a queue that drops what waits behind a long reply. */
const GONE = ["asked to wrap up", "The queue is per chat", "on a coding CLI"];

test("an agent's card says one thing, on a coding CLI or not: how long it may go without a step, and that work is not cut for being long", async () => {
  const [onCli, own] = [await card(true), await card(false)];
  expect(own).toBe(onCli);
  expect(own).toContain("How long this agent may go without a step while it answers a message. Work that is still taking steps is not cut, however long it takes.");
  expect(own).toContain("a build or a long test, is better as a background job");
  for (const gone of GONE) expect(own).not.toContain(gone);
});

test("the install's own card says the same for every agent, and names no default the daemon does not have", async () => {
  answer({ "/policy/turn-seconds": { status: 200, body: POLICY } });
  let said = "";
  await renderPage("/agents/settings", async (host) => {
    await eventually(() => host.textContent?.includes("Allowed 30–3600 seconds") === true, 4_000, "the card, with the daemon's bounds");
    said = host.textContent!;
  });
  expect(said).toContain("How long an agent may go without a step while it answers a message. Work that is still taking steps is not cut, however long it takes.");
  for (const gone of [...GONE, "default of 300"]) expect(said).not.toContain(gone);
});
