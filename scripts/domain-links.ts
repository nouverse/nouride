/**
 * The domain check's table (`check-domains.ts`): which engine domain imports which.
 *
 * `LINKS_AT_START` is every link there was when the rule began, read off the tree as found rather than argued one by
 * one: 134 links among 32 domains, 24 of them both ways. It may only shrink. A link added since goes in `LINKS_ADDED`
 * with the reason the one domain needs the other, as a size budget has its reason.
 */

/** Each domain's links to the others when the rule began, by the domain that imports. */
export const LINKS_AT_START: Readonly<Record<string, readonly string[]>> = {
  attachments: ["llm"],
  config: ["llm", "memory", "missions", "people", "tools"],
  cron: ["missions", "tools"],
  events: ["turns"],
  "external-agents": ["llm", "missions", "notes", "people", "pipeline", "router", "tools"],
  hooks: ["cron", "llm", "missions", "notes", "pipeline", "reflection", "sessions", "tools", "update"],
  jobs: ["missions", "tools"],
  llm: ["events", "hooks", "memory", "people", "router", "system-packages", "toolchain", "tools", "turns"],
  "mcp-oauth": ["web"],
  "mcp-registry": ["skills-hub"],
  "mcp-server": ["memory"],
  memory: ["llm", "missions", "people"],
  missions: ["cron", "external-agents", "memory", "notes", "pipeline", "tools", "turns"],
  people: ["config", "hooks"],
  pipeline: [
    "access", "attachments", "chat-events", "cron", "hooks", "jobs", "llm", "memory", "missions", "notes", "people",
    "reflection", "rooms", "router", "sessions", "toolchain", "tools", "turns", "update", "users", "web",
  ],
  reflection: ["llm"],
  setup: ["config", "gateways", "llm", "tools"],
  "skills-hub": ["reflection", "tools"],
  tools: [
    "attachments", "config", "cron", "gateways", "jobs", "llm", "memory", "missions", "notes", "people",
    "pipeline", "reflection", "router", "setup", "skills-hub", "toolchain", "web",
  ],
  turns: ["events", "llm", "pipeline", "tools"],
  update: ["cron", "jobs"],
  users: ["web"],
  web: [
    "access", "attachments", "chat-events", "config", "cron", "events", "external-agents", "gateways", "jobs", "llm",
    "mcp-oauth", "mcp-registry", "mcp-server", "memory", "missions", "notes", "people", "pipeline", "reflection", "rooms",
    "router", "sessions", "setup", "skills-hub", "tools", "turns", "update", "users",
  ],
};

/** Links added since the rule began, `"from → to"`, each with the reason `from` needs `to`. */
export const LINKS_ADDED: Readonly<Record<string, string>> = {
  "transfer → config": "an import writes the export's config with this machine's own places, through the config's own text edits",
  "transfer → memory": "an export holds the documents, and asks memory where they are kept",
  "transfer → missions": "an import pauses the missions that were at work, through the missions' own store",
  "transfer → people": "an export holds the people's files, and asks people where they are kept",
  "web → transfer": "the control routes of the Export and import page are the transfer service's",
  "pipeline → gateways": "a call a connected app makes by itself is asked from a place of its own, which wakes no agent and keeps none waiting",
  "pipeline → live-edit": "a turn is told what its message's page holds open to be changed, in the words of the tool that changes it",
  "web → live-edit": "a message's page says what it holds open, and the page fetches the change an agent wrote to it",
  "license → update": "a license taken on Community goes on to the Pro build it brings, which goes in as an update does",
  "web → license": "the control routes of the License page are the license service's",
  "mcp-server → cron": "a connected app sees its person's automations, each with when it runs and what it does in the words its card has",
  "mcp-server → events": "a connected app follows an agent's work, and waits for it, by the rows of the one event stream",
  "mcp-server → gateways": "a connected app writes on a connection of its own, which says whose a conversation there is",
  "mcp-server → missions": "a connected app sees its person's missions and drafts one, within what any draft may hold",
  "mcp-server → people": "a connected app asks for one person, who is whoever People says holds the accounts",
  "mcp-server → sessions": "a connected app reaches the conversations it began, which their rows say its person opened",
  "mcp-server → turns": "how a connected app's conversation stands is how its newest turn does",
};
