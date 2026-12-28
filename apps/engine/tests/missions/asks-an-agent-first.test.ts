/**
 * A mission that is stuck asks an agent who may know before its person: a question to the person waits until they read it,
 * at night for hours. Its page says so exactly where its turn holds `ask_agent`, and nothing of agents where it does not:
 * an install with one agent, one whose agents do not address each other, an agent whose own list leaves the tool out.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { missionPage } from "@/modules/missions/page.ts";
import { holdsAskAgent } from "@/modules/tools/builtins/ask-agent.ts";
import { fakeAgent } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { missionsHarness } from "./harness.ts";
import { missionBench, type MissionBenchOptions } from "./turn-bench.ts";

const RULE =
  "- Stuck on something another agent may know? Ask that agent first, with `ask_agent`, and the person only when that does not settle it. " +
  "What is the person's to decide (a permission, cost, users' data, a release, any choice that is theirs) goes to them directly, and an agent's answer is never their yes.";

const benches: Awaited<ReturnType<typeof missionBench>>[] = [];
afterEach(async () => {
  for (const bench of benches.splice(0)) await bench.dispose();
});

/** A mission's first turn as its model gets it: whether it holds `ask_agent`, and what its page says of agents. */
async function firstTurn(options: MissionBenchOptions) {
  const d = await missionBench({ turns: [{ text: "Began." }], ...options });
  benches.push(d);
  d.start();
  await eventually(() => d.bench.requests.length > 0, 6_000, "the first request");
  const { tools, messages } = d.bench.requests[0] as { tools?: { function: { name: string } }[]; messages: { role: string; content: unknown }[] };
  const page = messages.map(({ content }) => (typeof content === "string" ? content : JSON.stringify(content))).find((content) => content.includes("HOW A MISSION WORKS"))!;
  return { holds: (tools ?? []).some((tool) => tool.function.name === "ask_agent"), said: page.includes(RULE), named: page.includes("ask_agent") };
}

describe("a mission that is stuck", () => {
  test("is told to ask another agent first where its turn holds the tool, and nothing of agents where it does not", async () => {
    const enabled = ["ask_agent"];
    expect(await firstTurn({ beside: ["nox"], enabled })).toEqual({ holds: true, said: true, named: true });
    const none = { holds: false, said: false, named: false };
    expect(await firstTurn({ enabled })).toEqual(none);
    expect(await firstTurn({ beside: ["nox"] })).toEqual(none);
    expect(await firstTurn({ beside: [{ id: "nox", configToml: "[agent]\nenabled = false\n" }], enabled })).toEqual(none);
    expect(await firstTurn({ beside: ["nox"], enabled, config: { agents: { mentions_enabled: false } } })).toEqual(none);
  });

  test("on a coding CLI too", async () => {
    for (const [beside, said] of [[["nox"], true], [[], false]] as const) {
      // It answers with the prompt it was given.
      const d = await missionBench({ beside: [...beside], enabled: ["ask_agent"], cli: { FAKE_MODE: "look" } });
      benches.push(d);
      const id = d.start();
      const given = () => d.bench.turns.forChat(MISSION_GATEWAY_ID, id)[0]?.reply ?? "";
      await eventually(() => given().includes("HOW A MISSION WORKS"), 6_000, "the page its CLI was given");
      expect(given().includes("Stuck on something another agent may know?")).toBe(said);
    }
  });

  test("an agent open to everyone holds none of it, whatever its own list names", () => {
    const own = fakeAgent().config;
    const agent = (access?: "open") => fakeAgent({ config: { ...own, ...(access ? { access } : {}), tools: { ...own.tools, enabled: ["ask_agent"] } } as never });
    expect([holdsAskAgent(agent(), ["nox"]), holdsAskAgent(agent("open"), ["nox"]), holdsAskAgent(undefined, ["nox"])]).toEqual([true, false, false]);
  });

  test("reads it right before how to ask the person", async () => {
    const h = await missionsHarness();
    const page = missionPage({ mission: await h.start(), why: "the mission starts.", plan: undefined, parked: [], now: h.now(), asksOthers: true });
    expect(page).toContain(`${RULE}\n- Need the person? \`mission\` action "ask", one question,`);
  });
});
