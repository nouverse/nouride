/**
 * A message written with a mission's page open on the dashboard, as its turn is told of that mission
 * (`pipeline/open-mission.ts`): how it stands with each message, and the rest of it once in a conversation until it
 * changes. What is said is the missions' own (`missions/open-note.test.ts`); here it is where, when and how often.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatMessage, LoadedAgent, OpenInPane } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import type { ExecutorDeps, TurnBrain, TurnRequest } from "@/modules/llm/executor/types.ts";
import type { MissionOpen } from "@/modules/missions/open-note.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { openMission } from "@/modules/pipeline/open-mission.ts";
import { conversationOf, envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const SHOP: OpenInPane = { kind: "mission", id: "msn_aaaa1111bbbb" };
const OPEN: MissionOpen = { now: "[The shop is at work now.]", once: ["[What the shop is.]", "[What may be done about the shop.]"], agentId: "nouva" };
const HOLDS = [{ name: "mission" }];
const user = (content: ChatMessage["content"]): ChatMessage => ({ role: "user", content, timestamp: 1 }) as ChatMessage;

describe("what a turn is told", () => {
  const at = (over: Partial<Parameters<typeof openMission>[1]> = {}) => ({ agentId: "nouva", tools: HOLDS, history: [], ...over });
  const deps = (open: MissionOpen | null = OPEN) => ({ missionOpened: () => open });

  test("with a mission open: how it stands, then the rest; with anything else open, or no such mission, nothing", () => {
    expect(openMission(deps(), at(), SHOP)).toEqual({ said: [OPEN.now, ...OPEN.once], outside: [] });
    for (const open of [undefined, { kind: "artifact", id: "nouva/artifacts/menu/index.html" }, { kind: "file", id: "turn_1/0" }] as const) expect(openMission(deps(), at(), open)).toBeNull();
    expect(openMission(deps(null), at(), SHOP)).toBeNull();
    // A daemon with no missions, as a test bench is.
    expect(openMission({}, at(), SHOP)).toBeNull();
  });

  test("it is asked for as the agent whose turn it is, and whether that turn holds `mission`", () => {
    const asked: unknown[] = [];
    const missionOpened = (id: string, to: { agentId: string; tool: boolean }) => (asked.push([id, to]), OPEN);
    openMission({ missionOpened }, at({ agentId: "rex" }), SHOP);
    openMission({ missionOpened }, at({ tools: [{ name: "work" }] }), SHOP);
    expect(asked).toEqual([[SHOP.id, { agentId: "rex", tool: true }], [SHOP.id, { agentId: "nouva", tool: false }]]);
  });

  test("what the conversation holds is left out, each part by itself, until it changes; how it stands is said every time", () => {
    const held = [user(`how far is it?\n\n${OPEN.now}\n${OPEN.once[0]}`)];
    expect(openMission(deps(), at({ history: held }), SHOP)!.said).toEqual([OPEN.now, OPEN.once[1]!]);
    // In a message with a picture its words are a part of it.
    expect(openMission(deps(), at({ history: [user([{ type: "text", text: OPEN.once.join("\n") }])] }), SHOP)!.said).toEqual([OPEN.now]);
    const moved = { ...OPEN, once: ["[What the shop is, its goal changed.]", OPEN.once[1]!] };
    expect(openMission(deps(moved), at({ history: held }), SHOP)!.said).toEqual([OPEN.now, ...moved.once]);
    // Said by the agent itself, it is not what the turn was told.
    expect(openMission(deps(), at({ history: [{ role: "assistant", content: OPEN.once.join("\n"), timestamp: 1 } as ChatMessage] }), SHOP)!.said).toEqual([OPEN.now, ...OPEN.once]);
  });

  test("no credential of the agent that reads it, of the one that works it, or of the daemon is in it, and what is held is known by its masked words", () => {
    const env: Record<string, Record<string, string>> = { nouva: { HOST_KEY: "hostkey-of-nouva-1" }, nox: { SHOP_KEY: "shopkey-of-nox-22" } };
    const leaks: MissionOpen = { now: "[It used hostkey-of-nouva-1.]", once: ["[Its report: shopkey-of-nox-22 works.]", "[It read tokenof-the-daemon-3.]"], agentId: "nox" };
    const withKeys = { ...deps(leaks), childEnv: (id: string) => env[id] ?? {}, ownSecrets: () => ({ TELEGRAM_TOKEN: "tokenof-the-daemon-3" }) } as unknown as Parameters<typeof openMission>[0];
    const first = openMission(withKeys, at(), SHOP)!.said;
    expect(first).toHaveLength(3);
    for (const value of ["hostkey-of-nouva-1", "shopkey-of-nox-22", "tokenof-the-daemon-3"]) expect(first.join("\n")).not.toContain(value);
    expect(openMission(withKeys, at({ history: [user(first.join("\n"))] }), SHOP)!.said).toEqual([first[0]!]);
  });

  test("a mission that read outside content is handed on as that", () => {
    expect(openMission(deps({ ...OPEN, outside: "what a mission of yours read" }), at(), SHOP)!.outside).toEqual(["what a mission of yours read"]);
  });
});

describe("through a whole turn", () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    for (const undo of cleanup.splice(0).reverse()) undo();
  });

  type Body = { messages: { role: string; content: unknown }[] };
  const textOf = (content: unknown): string => (typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "");
  const lastUser = (body: Body) => textOf(conversationOf(body.messages).filter((one) => one.role === "user").at(-1)?.content);

  test("asked from the mission's page, the message carries it whole; the next one only how it stands by then; the page closed, the conversation's artifact again", async () => {
    let stands = "[The shop is at work now.]";
    const made = await pipelineBench({ turns: [{ text: "Setengah jalan." }, { text: "Sudah selesai." }, { text: "Halaman menu." }], gateway: new FakeGateway("web:dashboard"), deps: { missionOpened: () => ({ ...OPEN, now: stands }) } });
    cleanup.push(made.dispose);
    const own = privateWorkspace(made.config.daemon.workspaceDir, "nouva");
    mkdirSync(join(own, "artifacts/menu"), { recursive: true });
    writeFileSync(join(own, "artifacts/menu/index.html"), "<h1>Menu</h1>");
    made.pipeline.attach();
    const say = async (id: string, text: string, open?: OpenInPane) => {
      made.gateway.receive(envelope({ id, gateway: "web", gatewayId: "web:dashboard", chatId: "web-1", senderId: "usr_gading", text, timestamp: Date.now(), ...(open ? { open } : {}) }));
      await made.pipeline.idle();
    };
    await say("m1", "udah sampai mana?", SHOP);
    made.sessions.setArtifact(made.sessions.load({ agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" }).id, "artifacts/menu/index.html");
    stands = "[The shop is done.]";
    await say("m2", "terus sekarang?", SHOP);
    await say("m3", "kalau yang ini?");
    const asked = (made.requests as unknown as Body[]).map(lastUser);
    for (const text of [OPEN.now, ...OPEN.once]) expect(asked[0]).toContain(text);
    expect(asked[1]).toContain("[The shop is done.]");
    for (const text of [OPEN.now, ...OPEN.once]) expect(asked[1]).not.toContain(text);
    // The mission is what "this" is then: the artifact the conversation points at is not named beside it.
    expect(asked[1]).not.toContain("artifacts/menu");
    expect(asked[2]).toContain("The active artifact of this conversation is `artifacts/menu/index.html`");
    expect(asked[2]).not.toContain("The shop is done");
  });

  /** The turns an agent took, as they were given to what runs it. */
  async function asked(agentToml: string, deps: Record<string, unknown>): Promise<{ bench: Bench; turn: (open: OpenInPane | undefined) => Promise<TurnRequest> }> {
    const seen: TurnRequest[] = [];
    const externalAgents = {
      runnerFor: (_agent: LoadedAgent, d: ExecutorDeps): TurnBrain => ({
        run: async (req) => {
          seen.push(req);
          d.onText?.("ok");
          const turn = [req.userMessage, { role: "assistant" as const, content: "ok", timestamp: Date.now() }];
          const compaction = { threshold: 1e9, limit: 1e9, totalLimit: 1e9, source: "test", summaryModel: "", summarizerWindow: 0 };
          return { text: "ok", messages: [...req.history, ...turn], turnMessages: turn, usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, iterations: 0, approvalsRefused: 0, toolSteps: [], stopReason: "stop", contextTokens: 0, truncated: false, compaction, tokenScale: 1 };
        },
      }),
    };
    const bench = await pipelineBench({ agentToml, gateway: new FakeGateway("web:dashboard"), deps: { externalAgents, missionOpened: () => ({ ...OPEN, outside: "what a mission of yours read" }), ...deps } as never });
    cleanup.push(bench.dispose);
    bench.pipeline.attach();
    let sent = 0;
    const turn = async (open: OpenInPane | undefined) => {
      bench.gateway.receive(envelope({ id: `m${++sent}`, gateway: "web", gatewayId: "web:dashboard", chatId: "web-1", senderId: "usr_gading", text: "gimana?", timestamp: Date.now(), ...(open ? { open } : {}) }));
      await bench.pipeline.idle();
      return seen.at(-1)!;
    };
    return { bench, turn };
  }
  const CLI = '[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\n';

  test("a question the open mission asks is said once, with how it stands; another mission's question of the same chat is said as before", async () => {
    const waiting = (id: string, question: string): Mission => ({ id, agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1", status: "waiting", waitKind: "input", answers: [{ question, at: 1 }] }) as unknown as Mission;
    const both = [waiting(SHOP.id, "Which picture first?"), waiting("msn_cccc2222dddd", "Which day?")];
    const { turn } = await asked(CLI, { missionCommands: { load: () => ({ running: 0, atOnce: 2 }), running: () => [], forChat: () => both } });
    const told = (await turn(SHOP)).reminders!.join("\n");
    expect(told).toContain(OPEN.now);
    expect(told).not.toContain("Which picture first?");
    expect(told).toContain('Your mission msn_cccc2222dddd is waiting for this person\'s answer to its question: "Which day?"');
    // With its page closed, its question is said as any other.
    expect((await turn(undefined)).reminders!.join("\n")).toContain("Which picture first?");
  });

  test("a turn told of a mission that read outside content is one that has read it, from its first step", async () => {
    const { turn } = await asked(CLI, {});
    expect((await turn(SHOP)).outsideContent).toEqual(["what a mission of yours read"]);
    expect((await turn(undefined)).outsideContent).toBeUndefined();
  });

  test("an agent open to everyone is told nothing of a mission, whatever a client says is open", async () => {
    let lookedUp = 0;
    const missionOpened = () => (lookedUp++, OPEN);
    const made = await pipelineBench({ turns: [{ text: "We open at nine." }], agentToml: '[agent]\naccess = "open"\n\n[open]\nmax_daily_tokens = 1000000\nmax_daily_messages_per_person = 100\n\n[llm]\nprovider = "test"\n', gateway: new FakeGateway("web:dashboard"), deps: { missionOpened } });
    cleanup.push(made.dispose);
    made.pipeline.attach();
    made.gateway.receive(envelope({ id: "m1", gateway: "web", gatewayId: "web:dashboard", chatId: "web-1", senderId: "usr_gading", text: "when do you open?", timestamp: Date.now(), open: SHOP }));
    await made.pipeline.idle();
    const [request] = made.requests as unknown as Body[];
    expect(lastUser(request!)).toContain("when do you open?");
    expect(JSON.stringify(request)).not.toContain("The shop");
    expect(lookedUp).toBe(0);
  });
});
