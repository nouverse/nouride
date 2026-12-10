/**
 * The function-length check's table (`check-functions.ts`): the named functions over its cap when the rule began, by
 * file and name, each at its length in lines of code and with the one reason it stays whole, as a size budget is.
 *
 * A record may go down and may not go up without its reason rewritten; one that leaves the cap leaves the list. Most of
 * these are one of three shapes: a route table registered in one function, a factory returning one closure per
 * operation, and a dashboard component holding its page's state. Each names its seam, for the change that next grows it.
 */

import type { Budget } from "./size-budgets.ts";

/** A route registrar's reason: the same for each, as their shape is. */
const ROUTES = (what: string): string =>
  `the ${what} routes, registered together in the order Hono matches them; a resource's routes in a register function of their own is the seam`;

/** A dashboard component's reason, for the ones that are a page's or a form's state and markup together. */
const COMPONENT = (what: string): string => `${what}: its state, its handlers and its markup in one component; a part with state of its own, as a component beside it, is the seam`;

export const LONG_FUNCTIONS: Record<string, Record<string, Budget>> = {
  "apps/dashboard/src/commons/components/chat/Composer.tsx": { Composer: { lines: 174, why: COMPONENT("everything below the transcript: the box, two menus, files, send") } },
  "apps/dashboard/src/commons/components/chat/Conversation.tsx": { Conversation: { lines: 264, why: COMPONENT("one conversation, wherever drawn: data, menus, scroll, send, choices") } },
  "apps/dashboard/src/commons/components/mcp/McpServerForm.tsx": { McpServerForm: { lines: 267, why: COMPONENT("the form that adds or edits one MCP server, by hand or from the catalog") } },
  "apps/dashboard/src/commons/components/ui/Combobox.tsx": { Combobox: { lines: 221, why: "a text field that suggests: the typed text, the filtered list, the whole list on a press, the keys and a row picked, over one open state; its list closes when its field scrolls out of sight (0.8.45)" } },
  "apps/dashboard/src/commons/components/ui/NotesModal.tsx": { NotesModal: { lines: 156, why: COMPONENT("the one dialog for notes, to read and to edit") } },
  "apps/dashboard/src/commons/hooks/use-conversation.ts": { useConversation: { lines: 320, why: "one conversation as the daemon sees it: the live feed's loops, its turns, its sends (their page, a first pick, what was sent so its turn is known, a refusal), an ended turn held, stops, shared refs" } },
  "apps/dashboard/src/modules/access/pending.tab.tsx": { PendingTab: { lines: 158, why: COMPONENT("who is waiting to be let in, and the answers to one") } },
  "apps/dashboard/src/modules/agents/components/NewAgentForm.tsx": { NewAgentForm: { lines: 199, why: COMPONENT("the form that creates an agent") } },
  "apps/dashboard/src/modules/integrations/index.page.tsx": { Tokens: { lines: 186, why: COMPONENT("the tokens other tools reach Nouride's MCP server with") } },
  "apps/dashboard/src/modules/login/index.page.tsx": { LoginPage: { lines: 154, why: COMPONENT("the sign-in page, with the way out to Nouride Home in its card") } },
  "apps/dashboard/src/modules/memories/document-editor.tsx": { DocumentEditor: { lines: 185, why: COMPONENT("one knowledge document, read and edited") } },
  "apps/dashboard/src/modules/memories/graph/graph.page.tsx": { MemoryGraphPage: { lines: 168, why: COMPONENT("the memory graph page") } },
  "apps/dashboard/src/modules/memories/knowledge/collection-form.tsx": { CollectionForm: { lines: 162, why: COMPONENT("the form for a knowledge collection") } },
  "apps/dashboard/src/modules/memories/timeline.tab.tsx": { TimelineTab: { lines: 188, why: COMPONENT("memory's timeline, its list while it loads") } },
  "apps/dashboard/src/modules/people/index.page.tsx": { PersonForm: { lines: 178, why: COMPONENT("the form for one person") } },
  "apps/dashboard/src/modules/secrets/index.page.tsx": { SecretsPage: { lines: 173, why: COMPONENT("the secrets page, its search that stays, its list loading, empty, filled") } },
  "apps/dashboard/src/modules/setup/index.page.tsx": { KeyForm: { lines: 164, why: COMPONENT("setup's form for a provider's key, with where a key comes from") } },
  "apps/dashboard/src/modules/users/index.page.tsx": { UsersPage: { lines: 213, why: COMPONENT("the dashboard's users, and the devices that stay signed in") } },
  "apps/dashboard/src/modules/web-search/index.page.tsx": { WebSearchPage: { lines: 172, why: COMPONENT("the web search settings: five services, and the key name each one keeps") } },
  "apps/engine/src/boot/control-plane.ts": { startControlPlane: { lines: 274, why: "boot's wiring of the control API and the dashboard: every port their routes take (the two catalogs, the agents' users, an open agent's count among them), in the order they need each other" } },
  "apps/engine/src/boot/memory-pass.ts": { startMemoryPass: { lines: 157, why: "the nightly memory pass wired at boot: its clock, its model and its budget, and the run its timer starts; a line: the weekly tidy of tags goes before the embedding that follows a run" } },
  "apps/engine/src/boot/missions.ts": { buildMissions: { lines: 280, why: "boot's wiring of the missions: the service and every port it takes (its slots' machine, another agent's row, a draft's notice, what commands and CLI left, learning, a file, its model, a pick of it)" } },
  "apps/cli/src/run.ts": { runCli: { lines: 159, why: "the dispatch from a command's name to its module, one case each in `nouride help`'s order (the help check reads them); the commands of one kind in a function of their own is the seam" } },
  "apps/cli/src/commands/chat.ts": { chat: { lines: 151, why: "the interactive chat: a line read, sent through the local gateway and its turn followed to the reply, in one loop over the terminal" } },
  "apps/engine/src/cli/commands/doctor.ts": { doctor: { lines: 252, why: "`nouride doctor`: every check that stops a fresh install from working, the config read against its secrets too, who answers anyone, the SQLite file, in the order its report reads them" } },
  "apps/engine/src/cli/commands/service.ts": { service: { lines: 152, why: "`nouride service`: status, diff, install and uninstall, branches of one dispatch over the supervisor and unit it finds first" } },
  "packages/cli-kit/src/usage.ts": { usageText: { lines: 302, why: "the whole of `nouride help`, one template a person reads top to bottom: its lines are the help, not logic; grown by each command or flag it gains, the last `artifact`" } },
  "apps/engine/src/index.ts": { runDaemon: { lines: 186, why: "the boot order, one step after another; the stores, timers, turn machine, the machine's reading and each config brought forward are in `boot/`; one line each: Nougate's profiles, a CLI as provider" } },
  "apps/engine/src/modules/config/global/validate.ts": { validate: { lines: 194, why: "every refusal of the daemon's config that its schema cannot make, each naming its field, in one pass at load; a check longer than a line is a function beside it" } },
  "apps/engine/src/modules/config/toml-lines.ts": { readToml: { lines: 207, why: "a TOML file read as its lines in one pass: strings, arrays and inline tables tracked across lines, so editors get spans" } },
  "apps/engine/src/modules/external-agents/runner.ts": { "ExternalTurnRunner.attempt": { lines: 223, why: "one turn prompted to a coding CLI and read back as the executor's result: a lookout for a turn held for helpers, what a new session is told, asks by preset, a refusal cleared, what it said masked" } },
  "apps/engine/src/modules/llm/executor/index.ts": { "TurnExecutor.run": { lines: 315, why: "the tool loop: room made down to its target, a model call, its tool calls, the next call, until the reply, over loop state every round reads; lines for steps summed, a folded call, a tool's quiet end" } },
  "apps/engine/src/modules/llm/executor/prepare.ts": { prepareTurn: { lines: 166, why: "everything a turn's first model call needs, in its order: its skills, the system prompt, then the history compacted and cut to the window; a line for who sums up the turn's own steps" } },
  "apps/engine/src/modules/llm/executor/tool-caller.ts": { "ToolCaller.attempt": { lines: 211, why: "one tool call from its checks and gate to its result: approval, the run raced against a stop, the mask and the record, in a call's order; a line each: the sender's other ids, the call as it ran (two)" } },
  "apps/engine/src/modules/mcp-server/surface.ts": { createSurface: { lines: 175, why: "what Nouride's MCP server offers one token: each tool over the daemon's ports, held to the token's person, agents and scopes" } },
  "apps/engine/src/modules/memory/index.ts": { createMemory: { lines: 267, why: "memory's surface: one closure per operation over the stores it is built with; the logic is in the files beside it; lines for an open agent, the archive, its read and fill, a day's cut" } },
  "apps/engine/src/modules/memory/knowledge/surface.ts": { createKnowledge: { lines: 188, why: "the knowledge base's surface: one closure per operation over its folder and its index; the graph's layer, with what narrows it and its one kept answer, is the next to leave" } },
  "apps/engine/src/modules/pipeline/job-turns.ts": { "JobTurns.run": { lines: 191, why: "one background job's turn, from its start to its report, over the job's row and the clock it runs under; a line each: the picture fit and the held fallbacks every executor is built with" } },
  "apps/engine/src/modules/pipeline/peer-turn.ts": { startPeerTurn: { lines: 228, why: "one peer turn as the peer, from its start to the answer handed back and the row kept of it, its move to the background, its clock, its steps; a line each: the sender, the fallbacks, an answer kept" } },
  "apps/engine/src/modules/tools/builtins/attachment.ts": { createAttachmentReadTool: { lines: 175, why: "the `attachment_read` tool: its schema and its run over each kind of file it reads, one closure over its deps" } },
  "apps/engine/tests/missions/harness.ts": { missionsHarness: { lines: 173, why: "the missions' whole service on stand-ins, one for each port, so a test reads what each was asked: skill learning, each brief sent or held, a workbench's age, files given and delivered" } },
  "apps/engine/src/modules/tools/builtins/exec.ts": { createExecTool: { lines: 256, why: "the exec tool's gate and run: each check made in its order, rechecked in `execute` in that order; four lines for what a coding CLI's call has left to wait, or that it is a job and why" } },
  "apps/engine/src/modules/tools/builtins/harness.ts": { createAgentCreateTool: { lines: 169, why: "`agent_create`: its schema, the checks that refuse an existing or a broken pack, one line for an agent on a coding CLI with no model, and the new pack written whole" } },
  "apps/engine/src/modules/tools/builtins/sessions.ts": { createSessionTool: { lines: 192, why: "the `session` tool: its schema and each action's run over the sessions it holds and what their output may show; one line caps the wait of a coding CLI's call" } },
  "apps/engine/src/modules/web/control/routes/agents.ts": { registerAgentRoutes: { lines: 284, why: ROUTES("agents'") } },
  "apps/engine/src/modules/web/control/routes/auth.ts": { registerAuthRoutes: { lines: 169, why: ROUTES("sign-in") } },
  "apps/engine/src/modules/web/control/routes/chat.ts": { registerChatRoutes: { lines: 266, why: ROUTES("dashboard chat's") } },
  "apps/engine/src/modules/web/control/routes/cron.ts": { registerCronRoutes: { lines: 172, why: ROUTES("schedule's") } },
  "apps/engine/src/modules/web/control/routes/diagnostics.ts": { registerDiagnosticRoutes: { lines: 158, why: ROUTES("diagnostic") } },
  "apps/engine/src/modules/web/control/routes/external-agents.ts": { registerExternalAgentRoutes: { lines: 175, why: ROUTES("coding CLIs'") } },
  "apps/engine/src/modules/web/control/routes/knowledge.ts": { registerKnowledgeRoutes: { lines: 225, why: ROUTES("knowledge base's") } },
  "apps/engine/src/modules/web/control/routes/mcp.ts": { registerMcpRoutes: { lines: 154, why: ROUTES("MCP library's") } },
  "apps/engine/src/modules/web/control/routes/memory.ts": { registerMemoryRoutes: { lines: 176, why: ROUTES("memory") } },
  "apps/engine/src/modules/web/control/routes/rooms.ts": { registerRoomRoutes: { lines: 224, why: ROUTES("rooms'") } },
  "apps/engine/src/modules/web/control/routes/skills.ts": { registerSkillRoutes: { lines: 265, why: ROUTES("skills'") } },
  "internals/pro/packages/appliance/src/core/index.ts": { createAppliance: { lines: 285, why: "the box's appliance surface (sync, claim link, setup, automatic updates): one closure per operation over its identity and licence" } },
  "internals/pro/packages/appliance/src/ui/features/wifi/WifiTab.tsx": { WifiTab: { lines: 243, why: COMPONENT("the Wi-Fi setup: a network, its password, the poll and why it failed") } },
  "packages/mcp/src/http.ts": { streamableHttpTransport: { lines: 156, why: "MCP's streamable HTTP transport: one endpoint, a JSON or event-stream answer per POST, and the session they share, in one closure" } },
  "packages/mcp/tests/fixtures/oauth-servers.ts": { oauthServers: { lines: 210, why: "a test fixture: an MCP server and the OAuth server in front of it, started together for the tests that sign in" } },
  "packages/persona/src/config.ts": { parseAgentConfig: { lines: 157, why: "a pack's `config.toml` mapped field by field, so each refusal names its file and field; its readers are helpers beside it already; a line: a CLI's pack needs no provider" } },
  "scripts/check-arch.ts": { main: { lines: 180, why: "the import rules over every file in one loop that reads each file once; a rule as a function of its own is the seam" } },
};
