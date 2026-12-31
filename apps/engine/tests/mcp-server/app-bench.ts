/**
 * A connected app's side of a daemon: `/mcp` over real HTTP, on a pipeline wired as boot wires it (`pipelineBench`), with
 * the real approval gate, whose questions go to the person's own chat as `boot/turn-machine.ts` sends them there.
 *
 * Mira holds an operator's account on the dashboard and a Telegram chat; Rio, a Telegram chat alone.
 */

import { join } from "node:path";
import { Hono } from "hono";
import { type HttpServer, runAgentCommandsThrough, serveHttp, type SqliteDb } from "@nouride/runtime";
import { APP_GATEWAY_ID, createLogger, type Tool } from "@nouride/shared";
import { TransientSecrets } from "@nouride/secrets";
import type { UserRole } from "@nouride/wire";
import { mcpSurface, type McpSurfaceDeps } from "@/boot/mcp-surface.ts";
import { type AppPersonSources, askedForApps, placeFor } from "@/boot/person-chat.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { Heard } from "@/commons/heard.ts";
import { Notifier } from "@/commons/notify.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import type { SecretEntry } from "@/modules/config/settings/secrets.ts";
import { AppGateway, askedForApp } from "@/modules/gateways/app.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import { accountOf } from "@/modules/mcp-server/app-person.ts";
import { SessionKeyStore } from "@/modules/mcp-server/session-keys.store.ts";
import { AppSignInStore } from "@/modules/mcp-server/sign-in.store.ts";
import { AppSignIn } from "@/modules/mcp-server/sign-in.ts";
import { McpTokenStore, type NewToken } from "@/modules/mcp-server/tokens.store.ts";
import type { Memory } from "@/modules/memory/index.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { ownChatOf } from "@/modules/pipeline/known-rooms.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { ApprovalPrompts } from "@/modules/tools/approval-prompts.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { GrantStore } from "@/modules/tools/grants.store.ts";
import { ApprovalReach } from "@/modules/tools/reachability.ts";
import type { UserRecord, UsersPort } from "@/modules/users/users.store.ts";
import { OpenStreams } from "@/modules/web/control/streams.ts";
import { UploadStore } from "@/modules/web/control/uploads.ts";
import { type McpDeps, mountMcp } from "@/modules/web/mcp/index.ts";
import { mountSignIn } from "@/modules/web/mcp/sign-in.ts";
import { FakeGateway } from "../helpers.ts";
import { type Bench, type BenchOptions, pipelineBench } from "../pipeline-bench.ts";

export const MIRA = "web:usr_mira";
/** Mira's chat with the household's bot, where what is asked of her goes. */
export const MIRA_CHAT = "814";

/** A call that needs a person's yes, every time; it answers what it was given. */
const probe: Tool = {
  requiresApproval: true,
  definition: { name: "probe", description: "Touches the box.", parameters: { type: "object", properties: { target: { type: "string" } } } },
  gate: () => ({ action: "ask", grantable: false, reason: "it touches the box" }),
  execute: async (args) => ({ content: `probed ${String(args.target)}`, isError: false }),
};
/** One that needs none. */
const look: Tool = {
  requiresApproval: false,
  definition: { name: "look", description: "Looks.", parameters: { type: "object", properties: { at: { type: "string" } } } },
  execute: async (args) => ({ content: `saw ${String(args.at)}`, isError: args.at === "nothing" }),
};

/** A tool's data as a client reads it: each tool sends its own part of this. */
export interface Sent {
  conversation: string;
  agent: string;
  state: string;
  reply?: string;
  partial?: string;
  error?: string;
  background?: number;
  stopped?: boolean;
  cursor: number;
  more?: true;
  question?: { text: string; choices: string[] };
  approvals: { id: string; agent: string; tool: string; what?: string; why?: string }[];
  /** Lines, or with `events` the stream's rows. */
  steps: { kind: string; text: string; failed?: true; seq: number; data: Record<string, unknown> }[];
  conversations: { conversation: string; agent: string; state: string; about?: string }[];
  agents: { agent: string; about: string; state: string; unavailable?: string }[];
  missions: Record<string, unknown>[];
  schedules: Record<string, unknown>[];
  /** A call of the app's own. */
  exit_code?: number;
  output: string;
  approval: { id: string; agent: string; tool: string; what?: string; why?: string };
  secrets: Record<string, unknown>[];
  /** What the agent sent; and one of them, asked for by its id. */
  files?: { file: string; name: string; type: string; said?: string; bytes?: number; link?: string; page?: string; gone?: true }[];
  file: string;
  name: string;
  type: string;
  bytes: number;
  link: string;
  note?: string;
}

/** What a tool's answer holds beside its words. */
export type Part = { type: string; text?: string; data?: string; mimeType?: string; resource?: { uri: string; mimeType: string; blob: string } };

export interface Answer {
  text: string;
  isError: boolean;
  data: Sent;
  /** What came after the words. */
  parts: Part[];
}

/** An account of the dashboard: `out` is one it does not let in any more. */
export interface Account {
  role: UserRole;
  out?: true;
}

export interface AppBench {
  bench: Bench;
  url: string;
  /** What answers there, for a request handed to it without a network. */
  door: Hono;
  tokens: McpTokenStore;
  /** The keys the sessions of those apps are saved by. */
  sessionKeys: SessionKeyStore;
  /** The apps that sign in by themselves, and an admin's answer to each. */
  signIn: AppSignIn;
  /** The daemon's clock. */
  now: () => number;
  gate: SqliteApprovalGate;
  /** The commands an agent was allowed for good. */
  grants: GrantStore;
  audit: AuditLog;
  chatEvents: ChatEventStore;
  /** The household's bot: what an app's agent asks goes out here, to its person. */
  chat: FakeGateway;
  apps: AppGateway;
  /** What is held of the values people and apps sent. */
  held: TransientSecrets;
  /** How long each question's call was to wait for its answer. */
  waits: (number | undefined)[];
  /** Whether somebody reads what is asked here (`ApprovalReach`). */
  reach: ApprovalReach;
  /** The dashboard's accounts by id, Mira's among them: what their person may do there. */
  accounts: Map<string, Account>;
  /** The same accounts, as the daemon reads them. */
  users: Pick<UsersPort, "byId" | "comesIn">;
  /** The streams open on the daemon, as its stop ends them. */
  streams: OpenStreams;
  /** Said as the missions say it: one of them changed. */
  missionChanged: (mission: Mission) => void;
  /** A connection of Mira's to nova, that may ask agents, unless said otherwise. */
  connect: (given?: Partial<NewToken>) => { id: string; value: string };
  rpc: (value: string, method: string, params?: unknown, init?: RequestInit) => Promise<{ status: number; result?: Record<string, unknown>; error?: { message: string } }>;
  call: (value: string, tool: string, args?: Record<string, unknown>, init?: RequestInit) => Promise<Answer>;
  close: () => Promise<void>;
}

/** What a bench is made of beside the pipeline's own: the missions, the automations and the notes a test brings. */
type AppBenchOptions = BenchOptions &
  Pick<McpSurfaceDeps, "missions" | "cron" | "notes" | "fetching"> & {
    knownSecrets?: Record<string, string>;
    settings?: { enabled: boolean; maxWaitSeconds: number };
    /** What is saved, as the Secrets page lists it. */
    saved?: SecretEntry[];
    /** How long a call waits for its yes, where a test is not to wait as long as a person is given. */
    yesWithinMs?: number;
    /** How often a call that waits and an idle stream say something, where a test is not to wait as long as a client does. */
    everyMs?: McpDeps["everyMs"];
    now?: () => number;
    /** The dashboard accounts as the daemon keeps them, in place of `accounts`. */
    users?: (db: SqliteDb) => AppBench["users"];
    /** The tools the agents' packs may name beside `probe` and `look`. */
    tools?: (made: { bench: Bench; held: TransientSecrets; audit: AuditLog; gate: SqliteApprovalGate; grants: GrantStore }) => Iterable<readonly [string, Tool]>;
  };

export async function appBench(options: AppBenchOptions = {}): Promise<AppBench> {
  const apps = new AppGateway();
  const chat = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
  const held = new TransientSecrets();
  const waits: AppBench["waits"] = [];
  let gate!: SqliteApprovalGate;
  let grants!: GrantStore;
  let audit!: AuditLog;
  let chatEvents!: ChatEventStore;
  let tokens!: McpTokenStore;
  let appPeople!: AppPersonSources;
  const log = createLogger("app-bench");
  const questions = new Heard<{ id: string; gatewayId: string; chatId: string }>(log, "not heard");
  const missionChanges = new Heard<Mission>(log, "not heard");
  const streams = new OpenStreams();
  const accounts = new Map<string, Account>([[MIRA.slice("web:".length), { role: "operator" }]]);
  let users: AppBench["users"] = {
    byId: (id) => (accounts.has(id) ? ({ id, username: id.replace("usr_", ""), role: accounts.get(id)!.role } as UserRecord) : null),
    comesIn: ({ id }) => accounts.get(id)?.out !== true,
  };
  const bench = await pipelineBench({
    agents: ["nova", "kelana"],
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["probe", "look"]\n',
    maxAttempts: 1,
    gateways: [chat, apps],
    ...options,
    configure: async (config, db) => {
      config.people = [
        { key: "mira", name: "Mira", ids: [MIRA, `telegram:${MIRA_CHAT}`] },
        { key: "rio", name: "Rio", ids: ["telegram:555"] },
      ];
      config.mcpServer = options.settings ?? { enabled: true, maxWaitSeconds: 90 };
      config.security.approvals = "careful";
      // One scripted answer a request: the quick word a steered message is answered with would take the turn's.
      config.queue.steerReply = false;
      await options.configure?.(config, db);
    },
    deps: async (made) => {
      const { db, gateways, turns, sessions, config } = made;
      audit = new AuditLog(db);
      chatEvents = new ChatEventStore(db);
      if (options.users) users = options.users(db);
      tokens = new McpTokenStore(db, (person) => accountOf(config.people, person, (id) => users.byId(id) !== null));
      appPeople = { gateways, turns, people: () => config.people, openerOfChat: (gatewayId, chatId) => sessions.openerOfChat(gatewayId, chatId), ownChat: (gatewayId, account) => ownChatOf({ sessions }, gatewayId, account) };
      const askedIn = askedForApps(appPeople);
      const prompts = new ApprovalPrompts({
        gateways,
        notifier: new Notifier({ gateways }),
        approvals: () => gate,
        voice: (_agentId, gatewayId) => gatewayId,
        isAdmin: () => false,
        askedIn,
        appOf: (request) => askedForApp(request, (connection) => tokens.nameOf(connection)),
      });
      grants = new GrantStore(db);
      gate = new SqliteApprovalGate({ db, audit, grants, timeoutMs: 60_000, askedIn, onRequest: (notice) => (void prompts.post(notice), questions.tell({ id: notice.request.id, gatewayId: notice.gatewayId, chatId: notice.request.chatId })), onSettled: (request, settlement) => prompts.settled(request, settlement) });
      routePresses(gateways.values(), [prompts]);
      const given = typeof options.deps === "function" ? await options.deps(made) : options.deps;
      const request = (ask: ApprovalAsk) => (waits.push(ask.waitMs), gate.request(options.yesWithinMs === undefined ? ask : { ...ask, waitMs: options.yesWithinMs }));
      return { approvals: Object.assign(Object.create(gate) as SqliteApprovalGate, { request }), grants, audit, chatEvents, heldSecrets: held, ...given };
    },
  });
  bench.pipeline.setTools(new Map([["probe", probe], ["look", look], ...(options.tools?.({ bench, held, audit, gate, grants }) ?? [])]));
  bench.pipeline.attach();

  const clock = options.now ? { now: options.now } : {};
  const reach = new ApprovalReach();
  const surface = mcpSurface({
    config: bench.config,
    uploads: new UploadStore(join(bench.dataDir, "uploads"), { onlyCopies: () => new Set() }),
    ...(options.fetching ? { fetching: options.fetching } : {}),
    registry: bench.registry,
    memory: {} as Memory,
    builtinTools: new Map(),
    apps: { gateway: apps, inbox: bench.inbox, knownSecrets: () => ({ ...options.knownSecrets, ...held.values() }), held, placeFor: (...of) => placeFor(appPeople, ...of), onQuestion: (hear) => questions.on(hear), onMission: (hear) => missionChanges.on(hear) },
    settings: { secretInventory: () => options.saved ?? [], hasSecret: (name) => (options.saved ?? []).some((one) => one.name === name && one.origin !== "missing") },
    audit,
    missions: options.missions,
    cron: options.cron,
    notes: options.notes,
    pipeline: bench.pipeline,
    sessions: bench.sessions,
    turns: bench.turns,
    events: bench.events,
    chatEvents,
    approvals: gate,
    reach,
    users,
    ...clock,
  });
  const signIn = new AppSignIn({ store: new AppSignInStore(bench.db), tokens, audit, ...clock });
  const sessionKeys = new SessionKeyStore(bench.db);
  const app = new Hono();
  mountMcp(app, { config: bench.config, tokens, sessionKeys, surface, audit, version: "test", streams, ...(options.everyMs ? { everyMs: options.everyMs } : {}), ...clock });
  mountSignIn(app, { config: bench.config, signIn, ...clock });
  // Who asks is this computer, unless a test says it is somebody else.
  const server: HttpServer = serveHttp({ port: 0, hostname: "127.0.0.1", fetch: (request) => app.fetch(request, { clientAddress: request.headers.get("x-test-from") ?? "127.0.0.1" }) });
  const url = `http://127.0.0.1:${server.port}/mcp`;

  const rpc: AppBench["rpc"] = async (value, method, params = {}, init = {}) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${value}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      ...init,
    });
    return { status: response.status, ...((await response.json()) as object) };
  };
  return {
    bench,
    url,
    door: app,
    tokens,
    sessionKeys,
    signIn,
    now: options.now ?? Date.now,
    gate,
    grants,
    audit,
    chatEvents,
    chat,
    apps,
    held,
    waits,
    reach,
    accounts,
    users,
    streams,
    missionChanged: (mission) => missionChanges.tell(mission),
    connect: (given = {}) => {
      const { token, value } = tokens.create({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "zed", name: "Zed", now: Date.now(), lastsDays: null, ...given });
      return { id: token.id, value };
    },
    rpc,
    call: async (value, tool, args = {}, init) => {
      const { result, error } = await rpc(value, "tools/call", { name: tool, arguments: args }, init);
      if (!result) throw new Error(`${tool}: ${error?.message ?? "no result"}`);
      const [said, ...parts] = result.content as Part[];
      return { text: said!.text!, isError: result.isError === true, data: result.structuredContent as Sent, parts };
    },
    close: async () => {
      gate.shutDown();
      await server.stop(true);
      // A turn whose model never answers is let go of too.
      for (const { agentId, chatId } of bench.sessions.list({ gateway: APP_GATEWAY_ID, limit: 50 })) bench.pipeline.cancelTurnFor(agentId, chatId);
      await bench.pipeline.idle();
      bench.dispose();
      runAgentCommandsThrough(null);
    },
  };
}

/** From here to the bench's end, an install where each agent's commands run as a user of its own. */
export const eachItsOwnUser = (): void => runAgentCommandsThrough({ prefix: () => [], put: () => [], putUnder: () => [], getUnder: () => [] });

/** A model that answers `free` requests and keeps the next one waiting until `letGo`, or until its turn is stopped. */
export function heldModel(free = 0): { fetch: NonNullable<BenchOptions["fetch"]>; letGo: () => void } {
  const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
  let asked = 0;
  return {
    letGo,
    fetch: (scripted) =>
      (async (...request: Parameters<typeof globalThis.fetch>) => {
        const { signal } = request[1] ?? {};
        const stopped = new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve()));
        if (asked++ >= free) await Promise.race([held, stopped]);
        signal?.throwIfAborted();
        return await scripted(...request);
      }) as typeof globalThis.fetch,
  };
}

/** The turns an app's conversation had, oldest first. */
export const turnsOf = (b: AppBench, conversation: string) => b.bench.turns.forChat(APP_GATEWAY_ID, conversation);
