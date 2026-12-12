/**
 * What the harness block and the list of built-in skills cost, held where they are.
 *
 * Both ride on every request of every agent, whatever the message is about. Measured on a live install, a first
 * message of 37 thousand tokens was about 11 thousand of harness and 3.6 thousand of skills listed, beside 12.8
 * thousand of tool schemas (`tool-schema-budget.test.ts` holds those). And a multi-step turn sends them again at every
 * step: one mockup was sixteen requests.
 *
 * This does not ask either to shrink. Nearly every line of the harness is there because of something that went wrong
 * live, and the lines that repeat a tool's own schema do so on purpose: `harness-tools.ts` has the measurements, a
 * median of 1.00 tool calls per round trip while the batch parameters were described in the schema alone, a helper
 * tool called zero times in 2,225 runs until a line was written for it. So a line taken out because "the schema says
 * it" is a change of behaviour, to be measured as one. What this asks is that growth be a decision: past a ceiling, it
 * fails here and has to be argued for, in the same change, with the reason in the commit.
 *
 * Measured, not estimated: characters of the text the model is sent, read from the request a provider received for one
 * direct message to an agent that holds every built-in tool. Not from a rendering with no turn behind it: that one
 * leaves out what only a turn knows (the model tiers a helper runs on, the dashboard's links, the tools the daemon
 * hands a turn itself) and read 2,107 characters under what a request carried. The test's own folders are written as
 * one letter and the three lines that differ by machine are left out (the install ladder, which names this platform's
 * package manager, the system, and the machine's size), so the number is the same on a laptop and on the runner.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrontmatter, resolveBuiltinSkillsDir } from "@nouride/persona";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createPersonaTool } from "@/modules/tools/builtins/persona.ts";
import { createScheduleTool } from "@/modules/tools/builtins/schedule.ts";
import { createWorkTool } from "@/modules/tools/builtins/work.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

/**
 * The harness of an agent with every built-in tool, one-to-one. 35,369 measured when this was written. 35,776 with
 * four things said under MEMORY (~390): what someone told it in private is theirs alone in a group, what one person
 * asks for each time is a fact of theirs and not a line of MEMORY.md, a file handed over goes to the knowledge base
 * and never a folder of its own, and a kept file comes back with `send_file`. Unsaid, an agent kept a person's photo
 * in its own folder and their standing request in the file every chat reads. 36,144 with one line under CHECK BEFORE
 * YOU ANSWER (~330) for an agent that can read the web: the manual's index on the site, and that it may be ahead of
 * this daemon. The daemon's help has the commands and not the guide around them, which was written from memory. 36,218
 * with a clause under MEMORY (~74): `memory_search` reaches today's talk in other chats, not filed yet, and an empty
 * query lists it. The prompt names the newest four of those conversations; on a box where eight to fifteen chats talk
 * each day nothing reached the rest, and memory was searched 46 times in 3,054 turns. 36,316 with a sentence in the
 * exec line at `balanced` where the agents share the daemon's user (~98): a recursive delete outside the workspace asks
 * there too (`shared-delete`), so the agent can say a person will be asked rather than appear to stall. 38,430 with nothing
 * added: the same text read from a request, 38,423, where the rendering with no turn read 36,316. The difference is
 * what a turn adds (the model tiers, the dashboard's links) and `ask_choice`, which this set did not hold. From here
 * the number goes down, a cut at a time: 37,930 with what still asks a person said once at `balanced` (38,110) and a
 * background job said in one line where there were three (37,926). 37,620 with the MEMORY section saying where a
 * piece of work stands in one place, and who keeps what once (37,614). 37,720, a hundred more, with four lines naming a
 * tool the way it is called behind `use_tool` (37,719): the schemas that entry stands for left 11,901 characters of
 * every request. 34,010 with the `nouride` tool's rules and the rules for editing config said with that tool's
 * answers, once a turn, where they were two sections on every request (34,000): the harness keeps what has to be
 * known before a command runs. 30,320 with TOOLS gone through line by line and the other sections' long lines after
 * it (30,317): the tools' names and the gated ones at a level where nothing pauses, what a tool's own schema or its
 * entry says, an example where one shows the shape, and the round-trip cap's dial, said at the cap. 30,300 with a
 * program that asks sent to `session` by its own name again, which is no longer behind `use_tool` (30,296). 29,630
 * without the lines that had an agent look for a project's `.agents/skills/` itself before working there (29,627):
 * a project's conventions are said with the result of the first step that works in it, and cost a request nothing.
 * 29,810 with where a page for the dashboard goes, the agent's own `artifacts/` (29,805): a relative path put it in the
 * shared folder, where it is no agent's page and its reply had no card. 29,915 with that line made any HTML for a
 * person to look at, written there from its first line with no question first (103 more): asked for a mockup, an agent
 * asked how to deliver it and wrote it elsewhere, and the page reached the dashboard only when the person asked.
 * 30,119 with that line made anything visual, a diagram and a chart too, and the pictures and the link that go with it
 * where no card is drawn, in a chat app (204 more). 30,109 with it said by its skill and with no card claimed in a chat
 * app (10 fewer): told "HTML with inline SVG", a model drew a diagram by hand, and said a card was under its answer.
 * 30,180 with what the answer about such a page says, what it shows and never how it was made or checked (30,174, 72
 * more): agents ended theirs with a report of their own checks, a diagram's after its skill had said not to. 30,190
 * with "that you checked it" said outright (30,186, 12 more): told only "never how you checked it", an agent on a
 * coding CLI still wrote that it had checked the page at both widths.
 */
const HARNESS = 30_190;
/**
 * The compact harness, which an agent is given on a window the whole one leaves no room in (`prompt/
 * harness-compact.ts`): 6,7xx characters measured for the same agent, a little over a fifth of the whole. A line added
 * to it is paid by the agents with the least room, so it has a ceiling of its own. 6,890 with where a page for the
 * dashboard goes (6,888), which a small model with no skill loaded had put in the shared folder. 6,965 with that line
 * made any HTML for a person, from its first line, with no question first (6,961). 7,067 with anything visual, and
 * its pictures and link in a chat app (102 more). 7,069 with it said by its skill and with no card in a chat app (2 more).
 * 7,140 with what the answer about such a page says (7,137, 72 more). 7,150 with "that you checked it" (7,149).
 */
const HARNESS_COMPACT = 7_150;
/** The tool schemas that profile sends: the core tools whole and one entry for every other. 17,2xx measured. */
const SENT_COMPACT = 17_300;
/**
 * The nineteen built-in skills' descriptions together. Every agent's list carried them whole; it carries a skill's
 * own line of when to open it now, where it has one, and the description is read with the file (what the list carries
 * has its ceiling in `builtin-skills-shipped.test.ts`). 7,996 measured: 65 of them
 * are what `nouride` says of setting up semantic search, and 479 are `carousel`'s, which is what a carousel costs
 * every request of every agent. 8,066 with 70 more in `browser-automation`'s: read before an agent says a link
 * cannot be opened or needs a login, or answers about signing in. An agent sent such a link never opened the skill
 * and reported a fetch a site had refused as a login; another, asked to sign in, answered from its own head. 8,559
 * with `api-calls`, 493 of its own: what brings an agent to it before its first call to a service (one handed a
 * service's reference and key made the call without it, and kept nothing), before it says it cannot make a picture,
 * a video, a voice or music, or cannot reach a service that has an API, and lets one whose own tool does it pass by.
 * 9,04x with `voice-over`, 486 of its own: the kinds of ask it answers and the three ways it picks between.
 */
const SKILL_DESCRIPTIONS = 9_060;

/** Every optional dependency present, so every conditional tool is built. Their values are never called. */
const stub = new Proxy({}, { get: () => () => ({}) });

function everyTool() {
  const tools = createBuiltinTools({
    security: DEFAULT_CONFIG.security,
    startJob: (() => ({})) as never,
    memory: stub as never,
    sendFile: stub as never,
    askChoice: stub as never,
    attachmentRead: stub as never,
    nourideCli: { binary: "/bin/nouride", installDir: "/srv/nouride" } as never,
    update: stub as never,
    people: stub as never,
    sessionStatus: stub as never,
    runSubagent: stub as never,
    askAgent: stub as never,
    harness: stub as never,
    reflection: stub as never,
    mcpCatalog: { catalog: stub as never, linkFor: () => null },
    notes: stub as never,
  });
  return tools;
}

/** The four tools the daemon hands a turn itself (`resolveToolset`): no registry carries them into a request. */
function daemonHanded() {
  return {
    missionTools: { ...createMissionTools(stub as never), work: createWorkTool(stub as never) },
    scheduleTool: createScheduleTool({ chats: () => ({ chats: [], othersGateways: [] }), store: stub as never, timezone: () => "UTC", agentExists: () => true, post: async () => true }),
    personaTool: createPersonaTool({ files: stub as never }),
  };
}

/**
 * The agent the message is for, by its chat: two agents and no orchestrator answer nothing nobody was named for. Its
 * pack states its model's window, since that decides which harness it is given: the whole one where a conversation
 * fits after it, the compact one where it does not.
 */
const holdsEveryTool = (window: number) => `[llm]\nprovider = "test"\ncontext_window = ${window}\n\n[tools]\nenabled = ["*"]\n\n[channels]\n"telegram:nouva" = ["814"]\n`;

type Sent = { messages: { content: string }[]; tools: { function: { name: string; parameters: { properties: { tool?: { enum: string[] } } } } }[] };

/** One message to that agent on a window of this size: the request a provider was sent, and its harness with this run's paths taken out. */
async function firstRequest(window: number): Promise<{ request: Sent; harness: string }> {
  const bot = new FakeGateway("telegram:nouva", "telegram");
  const bench = await pipelineBench({ turns: [{ text: "ok" }], gateway: bot, agents: [{ id: "nouva", configToml: holdsEveryTool(window) }, { id: "nix" }], deps: daemonHanded() as never });
  try {
    bench.pipeline.setTools(everyTool());
    bench.pipeline.attach();
    bot.receive(envelope({ gatewayId: bot.id, chatId: "814", senderId: "814", chatType: "dm", text: "hey", timestamp: Date.now() }));
    await bench.pipeline.idle();
    const request = bench.requests[0] as Sent | undefined;
    if (!request) throw new Error("the provider was sent nothing");
    const harness = request.messages[0]!.content.match(/<<<NOURIDE:HARNESS>>>\n([\s\S]*?)\n<<<NOURIDE:\/HARNESS>>>/)?.[1] ?? "";
    const same = harness
      .replaceAll(bench.dataDir, "/D")
      .replaceAll(bench.agentsDir, "/A")
      .replaceAll(tmpdir(), "/T")
      .split("\n")
      .filter((line) => !line.startsWith("- `Executable not found in $PATH`") && !line.startsWith("- **This machine** has") && !line.startsWith("- **This system** is"))
      .join("\n");
    return { request, harness: same };
  } finally {
    bench.dispose();
  }
}

describe("what rides on every request", () => {
  test("the harness of an agent with every built-in tool stays under its ceiling", async () => {
    const { request, harness } = await firstRequest(200_000);
    // It is the agent with every tool that was asked: the daemon's own four are in the request beside the registry's,
    // two of them by name and two behind `use_tool`, where the tools needed least are sent (`tools/fold.ts`).
    expect(request.tools.map((tool) => tool.function.name)).toEqual(expect.arrayContaining(["ask_choice", "mission", "use_tool", "work"]));
    expect(request.tools.find((tool) => tool.function.name === "use_tool")!.function.parameters.properties.tool!.enum).toEqual(expect.arrayContaining(["persona", "schedule"]));
    // It is the whole block that was measured: each of its sections is there.
    for (const section of ["CHECK BEFORE YOU ANSWER", "FILES", "TOOLS", "MEMORY", "YOUR CLI", "CONVERSATION"]) expect(harness).toContain(`\n${section}\n`);
    expect({ characters: harness.length, under: harness.length <= HARNESS }).toEqual({ characters: harness.length, under: true });
    // And a ceiling that has fallen far behind the text holds nothing: lower it in the change that shrinks the text.
    expect(harness.length).toBeGreaterThan(HARNESS - 1_500);
  });

  test("the compact harness and the tools sent with it, for the same agent on a window of 32k, stay under theirs", async () => {
    const { request, harness } = await firstRequest(32_000);
    // The same agent: every tool it holds is there, the ones it works with at each step whole and the rest named by one entry.
    const names = request.tools.map((tool) => tool.function.name);
    expect(names).toEqual(expect.arrayContaining(["read", "write", "edit", "multi_edit", "glob", "grep", "exec", "web_search", "web_fetch", "memory_search", "skill", "use_tool"]));
    expect(names).toHaveLength(12);
    expect(request.tools.find((tool) => tool.function.name === "use_tool")!.function.parameters.properties.tool!.enum).toEqual(expect.arrayContaining(["mission", "work", "ask_choice", "persona", "schedule", "delegate", "memory_write"]));
    for (const section of ["CHECK BEFORE YOU ANSWER", "FILES", "TOOLS", "MEMORY", "CONVERSATION"]) expect(harness).toContain(`\n${section}\n`);
    expect({ characters: harness.length, under: harness.length <= HARNESS_COMPACT }).toEqual({ characters: harness.length, under: true });
    expect(harness.length).toBeGreaterThan(HARNESS_COMPACT - 600);
    const sent = JSON.stringify(request.tools).length;
    expect({ characters: sent, under: sent <= SENT_COMPACT }).toEqual({ characters: sent, under: true });
    expect(sent).toBeGreaterThan(SENT_COMPACT - 1_000);
  });

  test("the built-in skills' descriptions together stay under theirs: each new skill adds its own to every agent's list", () => {
    const dir = resolveBuiltinSkillsDir()!;
    const descriptions = readdirSync(dir)
      .filter((name) => statSync(join(dir, name)).isDirectory())
      .map((name) => (parseFrontmatter(readFileSync(join(dir, name, "SKILL.md"), "utf8")).fields.description ?? "").length);
    const total = descriptions.reduce((sum, length) => sum + length, 0);
    expect({ skills: descriptions.length, characters: total, under: total <= SKILL_DESCRIPTIONS }).toEqual({ skills: descriptions.length, characters: total, under: true });
  });
});
