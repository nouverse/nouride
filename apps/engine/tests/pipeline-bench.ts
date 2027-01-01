/**
 * A `Pipeline` wired the way boot wires it — the one place a test builds one.
 *
 * Twenty test files built their own, each wiring config, registry, providers, sessions, turns, journal, inbox,
 * delivery, the transaction, approvals, tools and gateways by hand — so every change to the pipeline's dependencies
 * was twenty edits, and a harness that drifted from boot tested a path nobody runs (invariant 9). This builds one with
 * what boot gives every daemon — the real stores, one event stream that the turn store writes through and whose
 * transaction the durable stores share, the pause marks beside the database — and takes options for what a test is
 * about: the model's answers, the packs, the config as an operator writes it, the connections, any other dependency,
 * and the next process over the same install.
 *
 * It has the inbox boot has, so a message is answered only when it is fresh: one sent long ago is a backlog after
 * downtime and gets a notice instead. `envelope()`'s fixed timestamp is years old — a test that wants an answer sends
 * `timestamp: Date.now()`.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { AgentRegistry } from "@nouride/persona";
import { SecretStore } from "@nouride/secrets";
import { isOpenAgent, type Gateway, type GlobalConfig } from "@nouride/shared";
import { durableStores } from "@/boot/durable.ts";
import { pausedAgentsState } from "@/commons/daemon-state.ts";
import type { Machine } from "@/commons/machine.ts";
import { DaemonStateStore } from "@/commons/daemon-state.store.ts";
import { openAndMigrate } from "@/db/index.ts";
import { AccessStore } from "@/modules/access/access.store.ts";
import { OpenDoorStore } from "@/modules/access/open-door.store.ts";
import { parseConfig } from "@/modules/config/global/index.ts";
import { EventStore } from "@/modules/events/events.store.ts";
import { EventedTurnStore } from "@/modules/events/turn-events.store.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import type { InboxStore } from "@/modules/pipeline/inbox.store.ts";
import { Pipeline } from "@/modules/pipeline/index.ts";
import { RoomMentionStore } from "@/modules/pipeline/room-mention.store.ts";
import { RoomNameStore } from "@/modules/rooms/room-names.store.ts";
import type { TurnJournalStore } from "@/modules/turns/journal.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { AgentPinStore } from "@/modules/users/agent-pins.store.ts";
import { AutoApprovalGate, FakeGateway, isNaming, isolateInstallPaths, noSleep, scriptedOpenAI, tempDir, writeAgentPack, type AgentPackSpec } from "./helpers.ts";

/**
 * The machine every bench runs on unless a test names its own (`deps.machine`): four cores and 4 GiB, which gives two
 * helpers in the background and two missions where nothing is set. Never the machine the tests run on: its cores and
 * memory would decide the result.
 */
export const BENCH_MACHINE: Machine = { cores: 4, memoryBytes: 4 * 1024 ** 3 };

/** The bench's own provider, which every pack names unless told otherwise: answered by `scriptedOpenAI`. */
const BASE_CONFIG = {
  providers: { test: { kind: "openai", base_url: "https://fake.test/v1", api_key: "testkey" } },
  llm: { defaults: { provider: "test", model: "test-model" } },
};

export interface BenchOptions {
  /** What the model answers, request by request (`scriptedOpenAI`). */
  turns?: Parameters<typeof scriptedOpenAI>[0];
  /** Wraps the scripted provider — to fail from the n-th request, to hold one open — or stands in for it. */
  fetch?: (scripted: typeof fetch) => typeof fetch;
  /** What the model answers when the daemon asks it to name a conversation (`scriptedOpenAI`'s `names`). */
  names?: { text?: string; refuse?: number; cut?: true }[];
  /** What the provider's `/models` lists — none when unsaid. Answered before `fetch`, which sees only the turns' requests. */
  models?: Record<string, unknown>[];
  /** Provider attempts before a turn gives up; 1 when the provider fails on purpose. */
  maxAttempts?: number;
  /** The packs, by id or in full; `nouva` alone when unsaid. Each is brief, and on `agentToml` unless its spec says. */
  agents?: (string | AgentPackSpec)[];
  /** A pack's `config.toml`; by default the test provider and nothing else. */
  agentToml?: string;
  /**
   * `config.toml`'s sections, as an operator writes them: each one given replaces the bench's (a test provider and its
   * default model). Access is `open` unless `[security.access]` is among them — a test about the gate says so.
   */
  config?: Record<string, unknown>;
  /** Changes to the parsed config before anything reads it. */
  configure?: (config: GlobalConfig, db: SqliteDb) => void | Promise<void>;
  /** The fake platform; one is made when unsaid. Wired unless `gateways` says otherwise. */
  gateway?: FakeGateway;
  /** The connections the pipeline has, in place of `gateway` alone: the dashboard's, a bot per agent, or none. */
  gateways?: Gateway[];
  /** Wraps the database every store writes through — `countingDb`, to count commits. */
  db?: (opened: SqliteDb) => SqliteDb;
  /** Any dependency in place of the default — built over what the bench made, for one that needs the database. */
  deps?: Partial<PipelineDeps> | ((made: Made) => Partial<PipelineDeps> | Promise<Partial<PipelineDeps>>);
}

/** A process after the first, over the same install: its config, packs and database are the install's. */
export type RebootOptions = Omit<BenchOptions, "agents" | "agentToml" | "config" | "configure" | "db">;

/** What the bench made before the pipeline, which a dependency given to it may be built over. */
export interface Made {
  /** The database every store writes through — wrapped, when `db` asked for it. */
  db: SqliteDb;
  config: GlobalConfig;
  dataDir: string;
  agentsDir: string;
  gateways: Map<string, Gateway>;
  registry: AgentRegistry;
  providers: ProviderRegistry;
  sessions: SessionStore;
  turns: EventedTurnStore;
  events: EventStore;
  journal: TurnJournalStore;
  inbox: InboxStore;
  /** The journal, inbox, delivery and settle as `boot/durable.ts` makes them — what a restart's own steps are given. */
  durable: ReturnType<typeof durableStores>;
  access: AccessStore;
}

export interface Bench extends Made {
  pipeline: Pipeline;
  /** The fake platform — wired, unless `gateways` named the connections. */
  gateway: FakeGateway;
  /** Every request the scripted provider was sent, in order. */
  requests: ReturnType<typeof scriptedOpenAI>["requests"];
  /** Every request to name a conversation, kept apart from `requests`. */
  namings: ReturnType<typeof scriptedOpenAI>["namings"];
  /** Removes what it made; call it from `afterEach`. A rebooted bench's removes nothing — the first one owns the install. */
  dispose: () => void;
  /** The next process over this install, as a restart brings it up: the same database, data and packs, the rest made again. */
  reboot: (options?: RebootOptions) => Promise<Bench>;
}

interface Install {
  config: GlobalConfig;
  db: SqliteDb;
  dataDir: string;
  agentsDir: string;
  /** Whether the bench's door stands open: no `[security.access]` was given. */
  everyoneIn: boolean;
}

/**
 * A wait for a message's other copies that suits a test (`PipelineDeps.copiesWaitMs`). A test hands every bot its copy
 * in one go, so they are routed within a few milliseconds of each other: this is room for that in a loaded run, and a
 * fifteenth of what a person's daemon waits for a slow connection's copy.
 */
export const COPIES_WAIT_IN_A_TEST_MS = 100;

export async function pipelineBench(options: BenchOptions = {}): Promise<Bench> {
  const agentsDir = tempDir("agents");
  // The data folder inside a folder of the bench's own, as an install's is inside `.nouride`: the knowledge base is
  // kept beside the data (`knowledgeDirOf`), and with the data folder straight in the system's temp directory every
  // bench that booted memory shared one `knowledge` folder there, where one test's kept documents piled up run after
  // run and were found by another's search.
  const installDir = tempDir("install");
  const dataDir = join(installDir, "data");
  mkdirSync(dataDir, { recursive: true });
  for (const agent of options.agents ?? ["nouva"]) {
    const spec = typeof agent === "string" ? { id: agent } : agent;
    await writeAgentPack(agentsDir, { soul: "Be brief.", configToml: options.agentToml ?? '[llm]\nprovider = "test"\n', ...spec });
  }
  const config = parseConfig({ ...BASE_CONFIG, ...options.config });
  config.daemon.agentsDir = agentsDir;
  isolateInstallPaths(config, dataDir);
  const opened = await openAndMigrate(join(dataDir, "test.db"));
  const db = options.db ? options.db(opened) : opened;
  await options.configure?.(config, db);

  const gated = (options.config?.security as { access?: unknown } | undefined)?.access !== undefined;
  const bench = await boot({ config, db, dataDir, agentsDir, everyoneIn: !gated }, options);
  bench.dispose = () => {
    opened.close();
    removePath(agentsDir);
    removePath(installDir);
  };
  return bench;
}

/**
 * The access store with its door standing open: every sender is let in at arrival, with no code. Asked whether a
 * sender is let in by name (`allowlist`, which `Admission.admitsByName` asks as), it answers as the store does, so who
 * may use an admin's command is still the list's to say. What the install's own `open` was, before `open` became one
 * agent's.
 */
function everyoneIn(store: AccessStore): AccessStore {
  const check: AccessStore["check"] = (params) => (params.mode === "allowlist" ? store.check(params) : { action: "allow" });
  return Object.assign(Object.create(store) as AccessStore, { check });
}

/** One process over `install`: everything boot makes per process, made now. */
async function boot(install: Install, options: RebootOptions): Promise<Bench> {
  const { config, db, dataDir, agentsDir } = install;
  const secrets = await SecretStore.open(dataDir, { TESTKEY: "sk-test" });
  const { fetchImpl, requests, namings } = scriptedOpenAI(options.turns ?? [], { ...(options.models ? { models: options.models } : {}), ...(options.names ? { names: options.names } : {}) });
  const providers = new ProviderRegistry(config.providers, secrets, {
    fetchImpl: listing(options.fetch ? options.fetch(fetchImpl) : fetchImpl, options.models ?? [], fetchImpl),
    sleep: noSleep,
    ...(options.maxAttempts ? { maxAttempts: options.maxAttempts } : {}),
  });
  const gateway = options.gateway ?? new FakeGateway();
  const gateways = new Map((options.gateways ?? [gateway]).map((connection): [string, Gateway] => [connection.id, connection]));
  const registry = await AgentRegistry.create({
    agentsDir,
    llmDefaults: config.llm.defaults,
    knownProviders: () => providers.names(),
    // The configured connections, as boot has them, and any the test wired without configuring.
    knownGateways: [...new Set([...config.gateways.map((g) => g.id), ...gateways.keys()])],
    skillsOffGlobally: () => config.skills.off,
    pauses: pausedAgentsState(new DaemonStateStore(db)),
    // As boot has it: what each account pinned, and the orchestrator first in every list, whatever is pinned.
    pins: new AgentPinStore(db),
    orchestrator: () => config.daemon.orchestrator,
  });
  // As boot has it: one event stream, which the turn store writes through and whose transaction the durable stores share.
  const events = new EventStore(db, Date.now, { strict: true });
  const turns = new EventedTurnStore(db, events);
  // As boot has it (`boot/stores.ts`): a turn of an agent open to everyone is marked as one, for good.
  turns.publicWhen((agentId) => isOpenAgent(registry.get(agentId)));
  const durable = durableStores(db, events);
  const sessions = new SessionStore(db);
  // Everyone is let in unless the test gives `[security.access]`: a test that is not about the door runs behind one
  // that stands open, and a test about it says who is let in.
  const store = new AccessStore({ db, ...config.security.access });
  const access = install.everyoneIn ? everyoneIn(store) : store;
  const made: Made = { db, config, dataDir, agentsDir, gateways, registry, providers, sessions, turns, events, journal: durable.journal, inbox: durable.inbox, durable, access };
  const given = typeof options.deps === "function" ? await options.deps(made) : options.deps;
  const pipeline = new Pipeline({
    config,
    machine: BENCH_MACHINE,
    access,
    openDoor: new OpenDoorStore(db),
    registry,
    providers,
    sessions,
    turns,
    ...durable,
    approvals: new AutoApprovalGate(),
    roomMention: new RoomMentionStore(db),
    roomNames: new RoomNameStore(db),
    tools: new Map(),
    gateways,
    startedAt: Date.now(),
    version: "test",
    ...given,
  });
  return { ...made, pipeline, gateway, requests, namings, dispose: () => {}, reboot: (next = {}) => boot(install, next) };
}

/**
 * The endpoint's listing, answered before a test's own `fetch` sees anything: the daemon asks for it by itself
 * (`llm/catalog.ts`), and a test counting the provider's requests counts the turns' requests.
 */
function listing(fetchImpl: typeof fetch, models: Record<string, unknown>[], scripted: typeof fetch): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const asked = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if ((init?.method ?? "GET") === "GET" && /\/models$/.test(asked)) return Response.json({ data: models });
    // The call that names a conversation or a job is the daemon's own, as the listing is: a test's `fetch` sees the turns'.
    if (isNaming(String(init?.body ?? ""))) return await scripted(url, init);
    return await fetchImpl(url, init);
  }) as typeof fetch;
}
