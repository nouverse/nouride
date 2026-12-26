/**
 * The daemon an ask's tests run on, as boot wires it, with a model that answers each request by who is asking:
 * shared by the single ask's tests (`background-asks.test.ts`) and several asked in one call (`several-asks.test.ts`).
 */

import { join } from "node:path";
import type { GlobalConfig, Tool } from "@nouride/shared";
import { AuditLog } from "@/commons/audit.store.ts";
import { JobStore } from "@/modules/jobs/jobs.store.ts";
import { JobWakeStore } from "@/modules/jobs/wakes.store.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { createAskChoiceTool } from "@/modules/tools/builtins/ask-choice.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import type { ApprovalGate } from "@/modules/tools/approval.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import { conversationOf, envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

// ── a model that answers by who is asking ─────────────────────────────────────────────────────────────────────────

export interface Said {
  text?: string;
  toolCalls?: { id: string; name: string; args: unknown }[];
}

/** A helper — by its goal — or an agent, by the id its prompt names. */
export type Who = { kind: "helper"; goal: string } | { kind: "agent"; id: string };

export interface Body {
  messages: { role: string; content: unknown }[];
  tools?: { function: { name: string; parameters: unknown } }[];
  stream?: boolean;
}

export interface Asked {
  who: Who;
  body: Body;
}

export const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "";

export function whoAsks(body: Body): Who {
  const system = textOf(body.messages[0]?.content);
  if (system.includes("You are a helper doing one piece of work")) {
    const brief = textOf(body.messages.find((message) => message.role === "user")?.content);
    return { kind: "helper", goal: /GOAL\n([^\n]+)/.exec(brief)?.[1] ?? "" };
  }
  return { kind: "agent", id: /\(agent id: ([^)]+)\)/.exec(system)?.[1] ?? "?" };
}

export const lastUser = (body: Body): string => textOf(conversationOf(body.messages).filter((message) => message.role === "user").at(-1)?.content);
export const toolResults = (body: Body): string[] => body.messages.filter((message) => message.role === "tool").map((message) => textOf(message.content));
export const offered = (body: Body, tool: string) =>
  Object.keys((body.tools?.find((entry) => entry.function.name === tool)?.function.parameters as { properties?: object } | undefined)?.properties ?? {});

/** A provider answering each request through `answer`, as the OpenAI wire does: streamed, or whole for a wrap-up. */
export function provider(answer: (who: Who, body: Body) => Said | Promise<Said>) {
  const asked: Asked[] = [];
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Body;
    const who = whoAsks(body);
    asked.push({ who, body });
    const said = await Promise.race([
      Promise.resolve(answer(who, body)),
      new Promise<never>((_, reject) => {
        const fail = () => reject(new DOMException("The operation was aborted.", "AbortError"));
        if (init?.signal?.aborted) fail();
        init?.signal?.addEventListener("abort", fail, { once: true });
      }),
    ]);
    const usage = { prompt_tokens: 10, completion_tokens: 5 };
    if (!body.stream) return Response.json({ model: "test-model", choices: [{ message: { content: said.text ?? "" }, finish_reason: "stop" }], usage });
    const events: string[] = [];
    if (said.text) events.push(`data: ${JSON.stringify({ choices: [{ delta: { content: said.text } }] })}\n\n`);
    for (const [index, call] of (said.toolCalls ?? []).entries()) {
      events.push(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index, id: call.id, function: { name: call.name, arguments: JSON.stringify(call.args) } }] } }] })}\n\n`);
    }
    events.push(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: said.toolCalls?.length ? "tool_calls" : "stop" }], usage })}\n\n`, "data: [DONE]\n\n");
    return new Response(new ReadableStream({ start: (controller) => { for (const event of events) controller.enqueue(new TextEncoder().encode(event)); controller.close(); } }), { headers: { "content-type": "text/event-stream" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, asked };
}

/** A gate a test opens: a model call waits on it, so the test decides when that call answers. */
export function gate() {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

export const never = () => new Promise<Said>(() => {});

// ── the daemon, as boot wires it ──────────────────────────────────────────────────────────────────────────────────

const benches: Bench[] = [];
const stores: JobStore[] = [];
/** What each test file runs after each test: the stores stopped, the turns left waiting stopped, the benches removed. */
export async function cleanUp(): Promise<void> {
  for (const jobs of stores.splice(0)) await jobs.killAll();
  // A test that failed can leave a turn waiting on a model that never answers: stopped, so the next test starts clean.
  for (const bench of benches) for (const turn of bench.pipeline.runningTurns()) turn.controller.abort();
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
}

/** A tool that notes what it was asked to check — any agent's — and who had asked the agent calling it, if one had. */
export function probe(ran: string[], askers: (string | undefined)[] = []): Tool {
  return {
    requiresApproval: false,
    definition: { name: "probe", description: "checks one thing", parameters: { type: "object", properties: { what: { type: "string" } } } },
    async execute(args, ctx) {
      ran.push(String(args.what ?? ""));
      askers.push(ctx.askedBy);
      // "bg": answers as `exec` does a job it started in the background — the turn wraps up (`exec-started.ts`).
      if (args.what === "bg") return { content: "Started in the background as job_bg.", isError: false, metadata: { control: { finishTurn: "wrap_up", note: "background_started" } } };
      return { content: `checked ${String(args.what ?? "")}`, isError: false };
    },
  };
}

export const PACK = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["delegate", "ask_agent", "probe"]\napproval_required = []\n';

/** How long an ask waits here before it moves: long enough for a step or two, short enough for a test. */
export const WAIT_MS = 300;

export async function daemon(options: {
  answer: (who: Who, body: Body) => Said | Promise<Said>;
  approvals?: ApprovalGate;
  /** Each agent's `config.toml`, where it is not `PACK`. */
  packs?: Record<string, string>;
  /** The agents on the daemon, where they are not nouva, nox and nera. */
  agents?: string[];
  waitMs?: number;
  /** How long the background answers of one call wait for the rest (`answers-together.ts`), where not five minutes. */
  answersWaitMs?: number;
  configure?: (config: GlobalConfig) => void;
  /** Turn clocks wound by hand (`hand-clock.ts`), and what answers an agent on a coding CLI (`stand-in-cli.ts`). */
  beside?: Pick<Partial<PipelineDeps>, "turnTimers" | "externalAgents">;
  /** A process over the same install, after a restart. */
  after?: Bench;
}) {
  const { fetchImpl, asked } = provider(options.answer);
  const gateway = new FakeGateway();
  let jobs!: JobStore;
  // What the daemon says in its own voice — the line it posts before a wake-up's turn — recorded rather than sent.
  const notices: string[] = [];
  const notifier = { toChat: async (_target: unknown, text: string) => (notices.push(text), true), alert: async () => true };
  const deps = ({ db, dataDir, config }: { db: Bench["db"]; dataDir: string; config: GlobalConfig }) => {
    jobs = new JobStore({ db, logDir: join(dataDir, "jobs"), maxConcurrentPerAgent: 4, maxMs: () => config.security.jobMaxMs });
    // As boot keeps it: which jobs' ends a turn has taken (`jobs.woke_at`).
    return { jobs, jobWakes: new JobWakeStore(db), notifier: notifier as never, ...(options.approvals ? { approvals: options.approvals } : {}), ...(options.answersWaitMs ? { answersWaitMs: options.answersWaitMs } : {}), ...options.beside };
  };
  const bench = options.after
    ? await options.after.reboot({ fetch: () => fetchImpl, gateway, deps })
    : await pipelineBench({
        fetch: () => fetchImpl,
        gateway,
        agents: (options.agents ?? ["nouva", "nox", "nera"]).map((id) => ({ id, configToml: options.packs?.[id] ?? PACK })),
        config: { daemon: { orchestrator: "nouva" }, agents: { mentions_enabled: true } },
        configure: (config) => {
          // A steering reply is its own model call, and the script here answers by who asks, not by turn.
          config.queue.steerReply = false;
          options.configure?.(config);
        },
        deps,
      });
  benches.push(bench);
  stores.push(jobs);
  const ran: string[] = [];
  const askers: (string | undefined)[] = [];
  const tools = createBuiltinTools({
    security: bench.config.security,
    runSubagent: bench.pipeline.subagentRunner(),
    startHelper: bench.pipeline.backgroundHelpers(),
    // As `boot/tools.ts` wires it, with a wait a test can sit through.
    askAgent: { run: bench.pipeline.peerTurnRunner(), start: bench.pipeline.askRunner(), together: bench.pipeline.asksTogether(), waitMs: options.waitMs ?? WAIT_MS, ...peersFrom(bench.registry, () => true) },
    // Audited, as boot does: the wrapper once cost a helper's turn the `ask_agent` that waits (`wrapBoth`).
    audit: new AuditLog(bench.db),
  });
  tools.set("probe", probe(ran, askers));
  // Each question with choices put to the person, by the agent that put it, for a pack that holds the tool.
  const put: string[] = [];
  tools.set("ask_choice", createAskChoiceTool({ ask: async (ctx, question) => (put.push(`${ctx.agentId}: ${question}`), { buttons: true }) }));
  bench.pipeline.setTools(tools);
  bench.pipeline.attach();
  // As boot joins them (`boot/jobs.ts`): a job's end wakes the pipeline.
  // The jobs whose end the pipeline has been handed, in order: what a test waits on before saying nothing woke yet.
  const ended: string[] = [];
  jobs.setOnComplete((completion) => {
    bench.pipeline.wakeForJob(completion);
    ended.push(completion.job.id);
  });
  return { bench, gateway, asked, jobs, ran, askers, notices, ended, put };
}

export type Daemon = Awaited<ReturnType<typeof daemon>>;

export const say = (gateway: FakeGateway, text: string, id: string, over: Partial<ReturnType<typeof envelope>> = {}) =>
  gateway.receive(envelope({ id, text, timestamp: Date.now(), ...over }));
/** What the agents said in the chat — not the asked agent's progress bubble, which is labelled `[nox]`. */
export const replies = (gateway: FakeGateway) => gateway.sent.map((message) => message.text).filter((text) => !text.startsWith("["));
export const bubbles = (gateway: FakeGateway) => gateway.sent.map((message) => message.text).filter((text) => text.startsWith("[nox]"));

export const DEPLOY = "Deploy v2 to staging, then check it answers on /health. The person wants it out before the demo.";
export const askNox = (args: Record<string, unknown> = {}): Said => ({ toolCalls: [{ id: "a1", name: "ask_agent", args: { agent: "nox", task: DEPLOY, ...args } }] });

/** The asking agent's requests: its own turns, the wake-ups and wrap-ups among them. */
export const nouvas = (d: Daemon) => d.asked.filter((request) => request.who.kind === "agent" && request.who.id === "nouva");
export const wakeOf = (d: Daemon) => nouvas(d).find((request) => lastUser(request.body).includes("[System event"));
