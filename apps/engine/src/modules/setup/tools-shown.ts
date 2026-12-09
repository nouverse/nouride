/**
 * The tools each agent's list was last shown with, so that one a later release adds is marked new on its Tools tab.
 *
 * A list a person picked does not grow by itself: a tool that arrives with an update is off for that agent, and the
 * mark is how the person learns it is there. An agent on every tool (`"*"`) holds the new one and has nothing marked.
 * Kept by agent in the daemon's own state: written when the lists were brought forward (`boot/tools-by-name.ts`), when
 * an agent is made, and each time its tab saves. An agent with no entry has nothing marked.
 */

import type { StateRows } from "@/commons/daemon-state.store.ts";

function shown(state: Pick<StateRows, "get"> | undefined): Record<string, string[]> {
  try {
    return JSON.parse(state?.get("tools-shown") ?? "{}") as Record<string, string[]>;
  } catch {
    return {};
  }
}

/** These agents' lists were just shown, or written, with `names` to pick from. */
export function rememberShown(state: StateRows | undefined, agentIds: readonly string[], names: readonly string[]): void {
  if (!state || agentIds.length === 0) return;
  const kept = shown(state);
  for (const id of agentIds) kept[id] = [...names];
  state.set("tools-shown", JSON.stringify(kept));
}

/** The tools this daemon offers that the agent's list neither names nor was last shown with. */
export function newToolsFor(state: Pick<StateRows, "get"> | undefined, agent: { id: string; enabled: readonly string[]; everyTool: boolean }, offered: readonly string[]): string[] {
  const before = shown(state)[agent.id];
  if (!before || agent.everyTool) return [];
  return offered.filter((name) => !agent.enabled.includes(name) && !before.includes(name));
}
