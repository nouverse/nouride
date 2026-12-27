/**
 * `agents`: a connected app gives its person's agents work, and reads what comes of it (`conversations.ts`).
 *
 * The words here are read by the app's own model, which knows nothing of Nouride: what an agent is given is what it
 * knows, what needs a yes is asked of the person and not of the app, and an answer that takes longer than one call is
 * read with another.
 */

import type { AppConversations } from "./conversations.ts";
import { type AgentSource, can, type OfferedTool, refused, type ToolGroup } from "./tool-group.ts";

/** How long a message waits for its answer where the call does not say: within what any client gives one call. */
const ASK_WAIT_SECONDS = 30;
const LISTED = 20;

const conversation = { type: "string", description: "The conversation's id, as agent_ask or conversations_list gave it." };
const wait = (unless: number) => ({ type: "number", description: `Seconds to wait for the answer before returning what there is; the work goes on either way. Default ${unless}.` });

const TOOLS: OfferedTool[] = [
  {
    name: "agents_list",
    description: "The Nouride agents you may ask: what each is for, and what it is doing now.",
    parameters: { type: "object", properties: {} },
    readOnly: true,
  },
  {
    name: "agent_ask",
    description:
      "Ask one of Nouride's agents something, or give it work, in a new conversation. It has its own tools, files and memory, and has seen nothing of this chat: " +
      "put all it needs in `message`. Returns the conversation's id, its `state`, and the `reply` once there is one. Still `working`: conversation_read with `wait` follows it. " +
      "`waiting_for_approval`: Nouride has asked its owner, who answers there; you cannot, so tell them and read again later.",
    parameters: {
      type: "object",
      properties: {
        agent: { type: "string", description: "Which agent: its id from agents_list." },
        message: { type: "string", description: "What you want of it, whole." },
        wait: wait(ASK_WAIT_SECONDS),
      },
      required: ["agent", "message"],
    },
  },
  {
    name: "conversation_send",
    description: "Write again in a conversation you started: a follow-up once it has answered, or more to know while it works, which it reads at its next step.",
    parameters: { type: "object", properties: { conversation, message: { type: "string", description: "What to say." }, wait: wait(ASK_WAIT_SECONDS) }, required: ["conversation", "message"] },
  },
  {
    name: "conversation_read",
    description:
      "How a conversation stands: its `state`, the `reply`, what waits for the owner's approval, and the `steps` the agent took. " +
      "`background` counts work it left running, whose result comes as a later answer: read again with `since` and `wait` to get it.",
    parameters: {
      type: "object",
      properties: {
        conversation,
        since: { type: "number", description: "The `cursor` of what you read last: only the steps after it. Left out, the newest answer's." },
        wait: { type: "number", description: "Seconds to wait where the agent is still at work. Default 0." },
        until: { type: "string", enum: ["answer", "news"], description: "What ends the wait: `answer`, the agent is done or needs its owner (the default); `news`, any new step." },
        events: { type: "boolean", description: "For a program that draws the work: the steps as Nouride's event stream has them." },
      },
      required: ["conversation"],
    },
    readOnly: true,
  },
  {
    name: "conversation_stop",
    description: "Stop what the agent is doing in a conversation you started. What it did so far stays done.",
    parameters: { type: "object", properties: { conversation }, required: ["conversation"] },
  },
  {
    name: "conversations_list",
    description: "The conversations you started, the newest first, each with its state.",
    parameters: { type: "object", properties: { limit: { type: "number", description: `At most this many. Default ${LISTED}.` } } },
    readOnly: true,
  },
];
const NAMES = new Set(TOOLS.map((tool) => tool.name));

const count = (value: unknown, unless: number): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : unless);

export function agentTools(conversations: AppConversations, from: AgentSource): ToolGroup {
  return {
    reach: (token) => (can(token, "agents") ? ["giving those agents work and reading what they answer (`agent_ask`)"] : []),

    tools: (token, agents) => {
      if (!can(token, "agents")) return [];
      const named = agents.map((id) => `${id} (${from.get(id)?.config.displayName || id})`).join(", ");
      return TOOLS.map((tool) => (tool.name === "agent_ask" ? asking(tool, agents, named) : tool));
    },

    async call(token, name, args, { signal }) {
      if (!NAMES.has(name)) return null;
      if (!can(token, "agents")) return refused("This app may not ask agents.");
      const asked = { waitSeconds: count(args.wait, ASK_WAIT_SECONDS), signal };
      switch (name) {
        case "agents_list":
          return conversations.agents(token);
        case "agent_ask":
          return await conversations.ask(token, args.agent, args.message, asked);
        case "conversation_send":
          return await conversations.send(token, args.conversation, args.message, asked);
        case "conversation_read":
          return await conversations.read(token, args.conversation, {
            ...(typeof args.since === "number" && Number.isInteger(args.since) && args.since >= 0 ? { since: args.since } : {}),
            waitSeconds: count(args.wait, 0),
            until: args.until === "news" ? "news" : "answer",
            events: args.events === true,
            signal,
          });
        case "conversation_stop":
          return await conversations.stop(token, args.conversation, signal);
        default:
          return conversations.list(token, Math.min(Math.max(1, Math.floor(count(args.limit, LISTED))), 50));
      }
    },
  };
}

/** `agent_ask` with this connection's agents named in it, so a model that never lists them can still choose one. */
function asking(tool: OfferedTool, agents: string[], named: string): OfferedTool {
  const parameters = tool.parameters as { properties: Record<string, unknown> };
  return { ...tool, parameters: { ...parameters, properties: { ...parameters.properties, agent: { type: "string", enum: agents, description: `Which agent: ${named || "none"}.` } } } };
}
