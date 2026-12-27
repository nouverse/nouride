/**
 * `personas`: who each agent is. `persona_read`, prompts (`persona/<agent>`) and resources (`persona://<agent>/<file>`):
 * every file, the agent's own `MEMORY.md` included. It is in the prompt of every chat the agent has, so a token is
 * shown nothing its person could not already ask the agent for.
 */

import type { LoadedAgent } from "@nouride/shared";
import { agentAsked, agentsOf, can, readsOnly, refused, withAgent, type AgentSource, type ToolGroup } from "./tool-group.ts";
import type { McpToken } from "./tokens.store.ts";

const FILES = { identity: "IDENTITY.md", soul: "SOUL.md", agents: "AGENTS.md", memory: "MEMORY.md" } as const;
type PersonaFile = keyof typeof FILES;
const files = Object.keys(FILES) as PersonaFile[];

const textOf = (agent: LoadedAgent, file: PersonaFile): string => agent.persona[file] ?? "";

/** The personas as MCP has them beside its tools: prompts a person picks, and files a client reads by address. */
export interface PersonaPages {
  prompts(token: McpToken): { name: string; description: string }[];
  resources(token: McpToken): { uri: string; name: string; mimeType: string }[];
  prompt(token: McpToken, name: string): string | null;
  resource(token: McpToken, uri: string): string | null;
}

export function personaTools(from: AgentSource): ToolGroup & PersonaPages {
  const shown = (token: McpToken) => (can(token, "personas") ? agentsOf(token, from) : []);
  return {
    reach: (token) => (can(token, "personas") ? ["who each agent is"] : []),

    tools: (token, agents) =>
      can(token, "personas")
        ? [
            withAgent(
              {
                name: "persona_read",
                description: `Read one of an agent's persona files: ${files.slice(0, -1).join(", ")} or ${files.at(-1)}.`,
                parameters: { type: "object", properties: { file: { type: "string", enum: files } }, required: ["file"] },
                readOnly: true,
              },
              agents,
            ),
          ]
        : [],

    async call(token, name, args) {
      if (name !== "persona_read") return null;
      const agent = agentAsked(token, args, from);
      if (!agent) return readsOnly(token, from);
      if (!can(token, "personas")) return refused("This token may not read personas.");
      const text = typeof args.file === "string" && Object.hasOwn(FILES, args.file) ? textOf(agent, args.file as PersonaFile) : null;
      return text === null ? refused(`file is one of ${files.join(", ")}.`) : { text, isError: false };
    },

    prompts: (token) => shown(token).map((id) => ({ name: `persona/${id}`, description: `Who ${id} is: its identity and soul, and what it knows about you.` })),
    resources: (token) => shown(token).flatMap((id) => files.map((file) => ({ uri: `persona://${id}/${FILES[file]}`, name: `${id} · ${FILES[file]}`, mimeType: "text/markdown" }))),

    prompt(token, name) {
      const id = /^persona\/(.+)$/.exec(name)?.[1];
      const agent = id && shown(token).includes(id) ? from.get(id) : undefined;
      if (!agent) return null;
      return (["identity", "soul"] as const)
        .map((file) => textOf(agent, file))
        .filter((text) => text.trim())
        .join("\n\n");
    },

    resource(token, uri) {
      const match = /^persona:\/\/([^/]+)\/([A-Z]+\.md)$/.exec(uri);
      const agent = match && shown(token).includes(match[1]!) ? from.get(match[1]!) : undefined;
      const file = files.find((key) => FILES[key] === match?.[2]);
      return agent && file ? textOf(agent, file) : null;
    },
  };
}
