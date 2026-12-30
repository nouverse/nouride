/**
 * What a new agent starts as, and an existing one's tools and default — `routes/agent-tools.ts`.
 */

import { control, post, request } from "./api.client";
import type { AgentDeleted, AgentDeletion, AgentPresets, AgentPublic } from "@nouride/wire";

export const agentToolsApi = {
  agentPresets: () => request<AgentPresets>(`${control}/setup/presets`),
  /** Operator: what this agent is called, in chats and here. Its id does not change. */
  setAgentName: (id: string, name: string) => post<{ ok: true; name: string }>(`${control}/agents/${id}/name`, { name }),
  /** Operator: what this agent is for, said to its peers — the `Headline:` line of its IDENTITY.md. */
  setAgentHeadline: (id: string, headline: string) => post<{ ok: true; headline: string }>(`${control}/agents/${id}/headline`, { headline }),
  /** The pinned agents, whole and in their order: a pin, an unpin and a drag each send the list as it stands after. */
  setAgentPins: (pins: readonly string[]) => post<{ ok: true; pins: string[] }>(`${control}/agents/pins`, { pins }),
  /** Admin only: a tool switched on is a capability granted. */
  setAgentTools: (id: string, tools: string[]) => post<{ ok: true }>(`${control}/agents/${id}/tools`, { tools }),
  /** Admin only: whether this agent's connections take new senders, or follow the daemon. */
  setAgentAccess: (id: string, access: "follow" | "pair" | "allowlist") => post<{ ok: true }>(`${control}/agents/${id}/access`, { access }),
  /** Admin only: open an agent to everyone, with the two limits on what strangers may cost it; `knowsItsNotes` where it has notes. */
  openAgent: (id: string, body: { maxDailyTokens: number; maxDailyMessagesPerPerson: number; closedReply?: string; knowsItsNotes?: boolean }) => post<{ ok: true }>(`${control}/agents/${id}/open`, body),
  /**
   * Admin only: an open agent's conversations with the public, newest first; `before` is the last page's cursor, and
   * `find` looks for a person by name, number or what they first asked.
   */
  agentPublic: (id: string, before?: number, find?: string) => {
    const query = new URLSearchParams({ ...(before ? { before: String(before) } : {}), ...(find ? { q: find } : {}) }).toString();
    return request<AgentPublic>(`${control}/agents/${id}/public${query ? `?${query}` : ""}`);
  },
  /** Operator and up: close an agent that is open to everyone. Its limits are kept for the next time. */
  closeAgent: (id: string) => post<{ ok: true }>(`${control}/agents/${id}/close`, {}),
  /** Admin: the agent that answers when nobody is named, and the front desk of rooms. */
  setOrchestrator: (id: string) => post<{ ok: true }>(`${control}/agents/${id}/orchestrator`, {}),
  /**
   * Admin: what deleting this agent would take, counted for the question that asks. Refused for the orchestrator. Each
   * of its folders is weighed for up to 20 seconds: given up on before, an agent with a large one could not be deleted.
   */
  agentDeletion: (id: string) => request<AgentDeletion>(`${control}/agents/${id}/delete`, { timeoutMs: 2 * 60_000 }),
  /** Admin: the agent deleted, all its folders and its account on the machine. `confirm` is its id, typed again by the person. */
  deleteAgent: (id: string, confirm: string) => post<AgentDeleted>(`${control}/agents/${id}/delete`, { confirm }, { timeoutMs: 10 * 60_000 }),
};
