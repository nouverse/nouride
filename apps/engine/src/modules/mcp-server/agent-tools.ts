/**
 * `agents`: a connected app gives its person's agents work, and reads what comes of it (`conversations.ts`).
 *
 * The words here are read by the app's own model, which knows nothing of Nouride: what an agent is given is what it
 * knows, what needs a yes is asked of the person and not of the app, and an answer that takes longer than one call is
 * read with another.
 */

import { STEPS_HEARD } from "@nouride/shared";
import type { AppConversations } from "./conversations.ts";
import { FILES_GIVEN } from "./given-files.ts";
import { type AgentSource, can, namingAgents, type OfferedTool, refused, type ToolGroup } from "./tool-group.ts";

/** How long a message waits for its answer where the call does not say: within what any client gives one call. */
const ASK_WAIT_SECONDS = 30;
const LISTED = 20;

/** What a question in its way means for the app: its owner answers it, and an app that may answer for them does as they say. */
const ASKED = "`waiting_for_approval`: Nouride has asked its owner, who answers there";
const NOT_ITS_OWN = `${ASKED}; you cannot, so tell them and read again later.`;
const AS_THEY_SAY = `${ASKED}, or tells you to: approval_answer.`;

const conversation = { type: "string", description: "The conversation's id, as agent_ask or conversations_list gave it, or the one you began it under." };
/** A program that keeps conversations of its own finds one again by the id it knows it by, whatever became of the program. */
const ITS_OWN = { type: "string", description: "For a program: an id of its own to begin the conversation under, 8 to 64 letters, digits, `-` or `_`. Given again, the conversation goes on." };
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
      "put all it needs in `message` and `files`. Returns the conversation's id, its `state`, and once there is one the `reply`, with the `files` it sent. Still `working`: conversation_read with `wait` follows it. " +
      NOT_ITS_OWN,
    parameters: {
      type: "object",
      properties: {
        agent: { type: "string", description: "Which agent." },
        message: { type: "string", description: "What you want of it, whole." },
        files: FILES_GIVEN,
        wait: wait(ASK_WAIT_SECONDS),
        conversation: ITS_OWN,
      },
      required: ["agent", "message"],
    },
  },
  {
    name: "conversation_send",
    description: "Write again in a conversation you started: a follow-up once it has answered, or more to know while it works, which it reads at its next step, or with `files` once it is done.",
    parameters: { type: "object", properties: { conversation, message: { type: "string", description: "What to say." }, files: FILES_GIVEN, wait: wait(ASK_WAIT_SECONDS) }, required: ["conversation", "message"] },
  },
  {
    name: "conversation_read",
    description:
      "How a conversation stands: its `state`, the `reply`, the `files` the agent sent, what waits for the owner's approval, and the `steps` it took. " +
      "A file's `link` opens it for an hour, with no key: for your owner, or to fetch it. `file` shows it to you. " +
      "`background` counts work it left running, whose result comes as a later answer: read again with `since` and `wait` to get it.",
    parameters: {
      type: "object",
      properties: {
        conversation,
        since: { type: "number", description: "The `cursor` of what you read last: only the steps after it. Left out, the newest answer's." },
        wait: { type: "number", description: "Seconds to wait where the agent is still at work. Default 0." },
        until: { type: "string", enum: ["answer", "news"], description: "What ends the wait: `answer`, the agent is done or needs its owner (the default); `news`, any new step." },
        file: { type: "string", description: "One of its `files`, by its id: what is in it, instead of how the conversation stands." },
        events: { type: "boolean", description: `For a program that draws the work: the steps as Nouride's event stream has them. Under a \`progressToken\` they also come as they happen, in \`_meta["${STEPS_HEARD}"]\`.` },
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
      const ask = (tool: OfferedTool) => namingAgents(can(token, "approvals") ? { ...tool, description: tool.description.replace(NOT_ITS_OWN, AS_THEY_SAY) } : tool, agents, from);
      return TOOLS.map((tool) => (tool.name === "agent_ask" ? ask(tool) : tool));
    },

    // A question of its own conversations is told with the rest of them where it may answer (`approval-tools.ts`).
    news: (token, happened) => (can(token, "agents") && !(happened.kind === "question" && can(token, "approvals")) ? conversations.news(token, happened) : null),

    async call(token, name, args, how) {
      if (!NAMES.has(name)) return null;
      if (!can(token, "agents")) return refused("This app may not ask agents.");
      const asked = { ...how, waitSeconds: count(args.wait, ASK_WAIT_SECONDS), files: args.files };
      switch (name) {
        case "agents_list":
          return conversations.agents(token);
        case "agent_ask":
          return await conversations.ask(token, args.agent, args.message, { ...asked, conversation: args.conversation });
        case "conversation_send":
          return await conversations.send(token, args.conversation, args.message, asked);
        case "conversation_read":
          if (typeof args.file === "string" && args.file) return await conversations.open(token, args.conversation, args.file, how.address);
          return await conversations.read(token, args.conversation, {
            ...how,
            ...(typeof args.since === "number" && Number.isInteger(args.since) && args.since >= 0 ? { since: args.since } : {}),
            waitSeconds: count(args.wait, 0),
            until: args.until === "news" ? "news" : "answer",
            events: args.events === true,
          });
        case "conversation_stop":
          return await conversations.stop(token, args.conversation, how.signal);
        default:
          return conversations.list(token, Math.min(Math.max(1, Math.floor(count(args.limit, LISTED) || LISTED)), 50));
      }
    },
  };
}
