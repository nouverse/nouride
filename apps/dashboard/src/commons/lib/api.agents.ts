/**
 * One agent's own files, MCP servers, skills, model and approvals level, and pausing it.
 *
 * Split out of `api.ts`, which had grown past the size cap with every endpoint group inline, and spread
 * into `api` like the others: `api.x()` reads the same at every call site. The payload types are `@nouride/wire`'s.
 */

import { control, post, request } from "./api.client";
import type { AgentFolders, AgentSkill, EffortLevels, FallbackPair, FileSummary, FolderBrowse, FolderChanged, McpServer, SkillRoot } from "@nouride/wire";

/** The levels an agent's effort can be set to (`LLM_EFFORTS` in the daemon, and typed as it), and "default" for the install's. */
export const EFFORT_LEVELS: EffortLevels = ["low", "medium", "high", "xhigh", "max"];

/** An agent let into a folder: all in it is walked, for up to 15 minutes. */
export const FOLDER_WALK_MS = 16 * 60_000;

export const agentsApi = {
  /** The library's servers with this agent's word on each, and any its pack still declares itself. */
  agentMcp: (agent: string) => request<{ servers: McpServer[]; error?: string }>(`${control}/agents/${agent}/mcp`),

  saveAgentModel: (agent: string, input: { provider: string; model: string }) =>
    post<{ ok: true }>(`${control}/agents/${agent}/model`, input),

  /** How long its model thinks: a level of `EFFORT_LEVELS`, or "default" for the install's (0.8.17). */
  saveAgentEffort: (agent: string, effort: string) => post<{ ok: true }>(`${control}/agents/${agent}/effort`, { effort }),

  /** Who answers when this agent's model cannot, in order; empty for none. */
  saveAgentFallbacks: (agent: string, fallbacks: FallbackPair[]) =>
    post<{ ok: true }>(`${control}/agents/${agent}/fallbacks`, { fallbacks }),

  agentSkills: (agent: string) =>
    request<{ skills: AgentSkill[]; editable: boolean }>(`${control}/agents/${agent}/skills`),

  // What changed, not the whole map: the daemon merges it into skills.toml as it is when the save lands, so a
  // switch flipped in another tab meanwhile stays. The whole map was a last write that undid the other tab's.
  saveAgentSkills: (agent: string, changes: Record<string, boolean>) =>
    post<{ ok: true }>(`${control}/agents/${agent}/skills`, { changes }),

  /** The folders this agent takes project skills from, each with what it brings, and whether this account may change them. */
  skillRoots: (agent: string) => request<{ roots: SkillRoot[]; editable: boolean }>(`${control}/agents/${agent}/skill-roots`),

  /** A folder added, checked and saved by the server, which answers with the skills it brings. An admin's. */
  addSkillRoot: (agent: string, path: string) => post<{ ok: true; path: string; skills: string[] }>(`${control}/agents/${agent}/skill-roots`, { path }),

  removeSkillRoot: (agent: string, path: string) =>
    request<{ ok: true; path: string }>(`${control}/agents/${agent}/skill-roots?path=${encodeURIComponent(path)}`, { method: "DELETE" }),

  /** The folders this agent works in beside its own, how each reaches, and whether this account may change them. */
  agentFolders: (agent: string) => request<AgentFolders>(`${control}/agents/${agent}/folders`),

  /** A folder added, or given again at the same access (the row's Fix). An admin's. */
  addAgentFolder: (agent: string, path: string, access: "write" | "read") => post<FolderChanged>(`${control}/agents/${agent}/folders`, { path, access }, { timeoutMs: FOLDER_WALK_MS }),

  /** `now`: where a folder moved and not found is now, or that it was deleted. */
  removeAgentFolder: (agent: string, path: string, now?: { at: string } | { gone: true } | { driveGone: true }) =>
    request<FolderChanged>(`${control}/agents/${agent}/folders?path=${encodeURIComponent(path)}${!now ? "" : "at" in now ? `&now-at=${encodeURIComponent(now.at)}` : "driveGone" in now ? "&drive-gone=1" : "&gone=1"}`, { method: "DELETE", timeoutMs: FOLDER_WALK_MS }),

  /** One folder of the host's and the folders in it, as Nouride's own user sees them; its files too, where asked. An admin's. */
  browseFolders: (path: string, files = false) => request<FolderBrowse>(`${control}/folders/browse?path=${encodeURIComponent(path)}${files ? "&files=1" : ""}`),

  agentFiles: (agent: string) => request<{ files: FileSummary[] }>(`${control}/agents/${agent}/files`),

  readFile: (agent: string, name: string) =>
    request<{ content: string }>(`${control}/agents/${agent}/files/${name}`),

  writeFile: (agent: string, name: string, content: string, expected?: string) =>
    post<{ ok: true }>(`${control}/agents/${agent}/files/${name}`, { content, expected }),

  agentAction: (id: string, action: "sleep" | "wake" | "reload") =>
    post<{ ok: boolean }>(`${control}/agents/${id}/${action}`),

  /**
   * How much this agent asks before running a gated tool.
   *
   * The dashboard is the **only** surface that can write this. A chat command cannot (a chat sender is
   * not authenticated) and no CLI verb does (the agent holds the `nouride` tool and could be talked
   * into loosening its own gate). Admin only, server-side.
   */
  setAgentApprovals: (id: string, approvals: "per-person" | "careful" | "balanced" | "trusted") =>
    post<{ ok: true; approvals: string }>(`${control}/agents/${id}/approvals`, { approvals }),
  /** Whether this agent's commands ask before using a credential sent in chat, after outside content. Admin only. */
  setAgentSharedTools: (id: string, on: boolean) => post<{ ok: true; on: boolean }>(`${control}/agents/${id}/shared_tools`, { on }),
  /** This agent's second look (0.8.0): `off`, a tier or a model id — or null to follow the daemon's. */
  setAgentModelGuard: (id: string, value: string | null) => post<{ ok: true; value: string | null }>(`${control}/agents/${id}/model_guard`, { value }),
};
