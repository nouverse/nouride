import type { AgentSummary, FileSummary } from "@nouride/wire";

/**
 * The orchestrator first, the rest as the daemon listed them — on every page that lists agents, so
 * the one that answers when nobody is named is always where a person looks first.
 */
export function orchestratorFirst<T extends { id: string }>(agents: readonly T[], orchestrator: string | null | undefined): T[] {
  return [...agents].sort((a, b) => Number(b.id === orchestrator) - Number(a.id === orchestrator));
}

/**
 * A list's agent filter as a dropdown's options: every agent first, then each, the orchestrator said as one, and the
 * agent the address names where the list does not hold it, so the filter never shows a choice it does not have.
 */
export function agentOptions(agents: readonly string[], orchestrator: string | null, chosen?: string): { value: string; label: string }[] {
  return [
    { value: "", label: "Every agent" },
    ...agents.map((id) => ({ value: id, label: id === orchestrator ? `${id} (orchestrator)` : id })),
    ...(chosen && !agents.includes(chosen) ? [{ value: chosen, label: chosen }] : []),
  ];
}

/** What an agent is doing, in a few words, and the dot's colour for it: Home's chips and a chat's header say the same. */
export function doingNow(agent: AgentSummary): { words: string; tone: "success" | "accent" | "muted" } {
  if (!agent.enabled || agent.state !== "running") return { words: agent.enabled ? "Not running" : "Switched off", tone: "muted" };
  const activity = agent.activity;
  if (!activity) return { words: "Ready", tone: "success" };
  if (activity.unavailable) return { words: activity.unavailable, tone: "muted" };
  if (activity.activity === "waiting") return { words: "Waiting for you", tone: "accent" };
  const missions = activity.missions ?? 0;
  if (missions > 0) return { words: missions === 1 ? "1 mission running" : `${missions} missions running`, tone: "success" };
  if (activity.activity === "working") return { words: "Working", tone: "success" };
  if (activity.activity === "asleep") return { words: "Asleep", tone: "muted" };
  return { words: "Idle", tone: "muted" };
}

/** "Working", and how many helpers are at it in the background: a chat's row in the list and the bar over it say the same. */
export function workingWords(working: boolean, helpers: number): string | undefined {
  const help = helpers === 1 ? "1 helper" : `${helpers} helpers`;
  if (working) return helpers > 0 ? `Working · ${help}` : "Working";
  return helpers > 0 ? `${help} at work` : undefined;
}

/**
 * Why an agent's messages are refused on its model, in the page's words, or null where they are not: its instructions
 * and tools leave the model's reading no room for a conversation (`AgentSummary.windowFit`). The person who wrote to it
 * was told in the chat; its Model tab says it where the model is chosen.
 */
export function windowRefusal(fit: AgentSummary["windowFit"]): string | null {
  if (!fit?.refused) return null;
  const count = (amount: number): string => amount.toLocaleString("en-US");
  return `Too small for this agent: its instructions and tools take about ${count(fit.prompt + fit.tools)} of the ${count(fit.usable)} tokens it may use on ${fit.model}, before a reply. Its messages are refused until it has a model that reads more, or fewer tools.`; // plain-words-ok: tokens, the unit a model's reading is counted in
}

/**
 * What the Model tab says of an agent that works on short instructions because its model reads too little for the
 * whole of them, or null where it runs on the whole (`AgentSummary.windowFit.compact`). It answers; whoever chose
 * the model reads why it may do less at a step.
 */
export function windowCompact(fit: AgentSummary["windowFit"]): string | null {
  if (!fit?.compact || fit.refused) return null;
  return `On short instructions: ${fit.model} reads too little at a time for this agent's whole instructions and tools, so it gets the essential ones and opens the rest when it needs them. A model that reads more, or fewer tools, gives it the whole.`;
}

/**
 * An agent's own notes against their ceiling, as its Files tab says it: how full they are always, and past the length
 * the agent itself is warned from, what happens at the line. `chars` is the text being edited where it is open.
 */
export function memoryRoom(ceiling: NonNullable<FileSummary["ceiling"]>, chars: number = ceiling.chars): { share: string; text: string; tone: "plain" | "near" | "over" } {
  const count = (amount: number): string => amount.toLocaleString("en-US");
  const share = `${Math.floor((chars / ceiling.limit) * 100)}%`;
  const figure = `${count(chars)} of ${count(ceiling.limit)} characters`;
  if (chars > ceiling.limit) {
    return { share, tone: "over", text: `${figure}. Until these notes are under ${count(ceiling.limit)}, the agent can shorten them but not add to them.` };
  }
  if (chars > ceiling.nearAt) {
    return { share, tone: "near", text: `${figure}. Past ${count(ceiling.limit)} the agent cannot add to these notes until it tidies them.` };
  }
  return { share, tone: "plain", text: figure };
}

/**
 * The model an agent answers with, as lists show it. An external agent's is its CLI's — the pack's, or the CLI's own
 * default, named once a session has said it: "Claude Code · Opus 5.5 (default)". Its `model` is its `[llm]`, which
 * answers none of its turns, and the agent picker showed that as the agent's (0.8.1).
 */
export function agentModel(agent: Pick<AgentSummary, "model" | "external">): string {
  const external = agent.external;
  if (!external) return agent.model;
  const model = external.model || (external.cliDefault ? `${external.cliDefault} (default)` : "its default model");
  return `${external.name ?? external.cli} · ${model}`;
}
