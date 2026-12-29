/**
 * First-run setup, driven from a browser.
 *
 * The target this exists for: `docker compose up`, open the dashboard, and end with an agent that
 * answers — without a terminal at any point. Everything here is something an operator would otherwise
 * have done by hand-editing `config.toml` and a persona pack, so the ordering follows what they cannot
 * skip: an account, then a provider (nothing works without one), then an agent.
 *
 * Applied live rather than by restarting. Writing the file and asking the operator to restart is the
 * honest fallback, and it is what the reference implementations do — but on a first run a restart is
 * indistinguishable from a crash, and it happens at the exact moment the operator has least evidence
 * the thing works at all.
 */

import { cleanHeadline, HEADLINE_MAX } from "./identity-headline.ts";
import { LOCAL_GATEWAY_ID, TERMINAL_SENDER } from "@/modules/gateways/local.ts";
import { join, listDir, parseToml, removePath, writeTextFileAtomic } from "@nouride/runtime";
import { editDaemonConfig } from "@/modules/config/config-file.ts";
import { keyBundledProfiles, NOUGATE_PROFILES, writeNougateProfiles } from "@/modules/config/nougate-profiles.ts";
import { saveProvider as saveProfile, testedEndpoint, type TestRefusal } from "@/modules/config/settings/providers.ts";
import { createLogger, type AgentAccess, type GlobalConfig } from "@nouride/shared";
import type { SecretStore } from "@nouride/secrets";
import { BUILTIN_TOOLS, leftoverPrivateFolder, underHeading, type AgentRegistry } from "@nouride/persona";
import { callHeaders, type ProviderRegistry } from "@/modules/llm/providers.ts";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { AutoApprovePort } from "@/modules/tools/auto-approve.store.ts";
import { upsertTomlTable } from "@/modules/config/edit.ts";
import { probeProvider, type ProbeResult, type ProviderKind } from "@/modules/setup/probe.ts";
import { STARTER_AGENTS, STARTER_MEMORY, STARTER_README } from "@/modules/setup/starter-pack.ts";
import { namingOrchestrator, setAgentAccess, setAgentTools, setOrchestrator } from "./agent-access.ts";
import { rememberShown } from "./tools-shown.ts";
import type { StateRows } from "@/commons/daemon-state.store.ts";
import { closeAgent, openAgent, type Opened } from "./open-agent.ts";
import { externalAgentLlm, setAnsweredBy, setExternal, type ExternalSettings } from "./external-agent.ts";
import { setEffort } from "./agent-effort.ts";
import { lookLines, setLook, type LookChange } from "./agent-look.ts";
import type { EmbeddedGateway } from "@/modules/gateways/nougate-inproc.ts";
import { presetOf, toolsFor, type PresetId } from "./presets.ts";

const log = createLogger("setup");

/** The profile the wizard writes when no name is given. The secret it names is the Models page's rule: `<name>_api_key`. */
export const SETUP_PROFILE = "default";

const VALID_AGENT_ID = /^[a-z][a-z0-9-]{1,31}$/;

/** Ids the router or the filesystem would fight over. */
// `skills` is the pool directory and `shared` may hold `.credentials`; `discoverAgents` skips both, so
// a pack created under either name would be written and then never load.
// `agents` and `creds`: the root helper's users `nr-agents` and `nr-creds` would be its groups' names.
const RESERVED_AGENT_IDS = new Set(["shared", "skills", "all", "none", "system", "nouride", "default", "agents", "creds"]);

/**
 * What "no terminal" has to mean, or it means nothing.
 *
 * `session` is `exec` for a program that asks something back — a pty where one can be had. Leaving
 * it behind while withholding `exec` would hand over the same capability through the door with the
 * longer doc comment.
 */
const SHELL_TOOLS = new Set(["exec", "session"]);

/**
 * The first agent gets everything this daemon actually built.
 *
 * It used to be a hand-written list, and a hand-written list of tools goes stale the same way the
 * hand-written list of CLI commands did: `skill_write` with `why` shipped, `[skills.learning] mode` defaults to proposing,
 * and the first agent on every fresh install was the one agent that could not raise a skill draft —
 * while `skill_write`, which writes a skill straight into the pool, was granted. The safer of the
 * two was the one withheld, and nothing said so.
 *
 * So the daemon path asks the live registry instead: a tool registered next month is offered to the
 * next agent created, with no list to remember. `FALLBACK_TOOLS` covers `nouride setup`, which runs
 * before any registry exists — and a test asserts it still covers everything the registry can
 * produce, so a new tool cannot slip past both paths in silence.
 *
 * The tools a turn is given by the daemon's own parts are names here too (`TURN_GIVEN_TOOLS`): every tool an agent can
 * hold is one a list can name and the Tools tab can switch.
 *
 * `FALLBACK_TOOLS` is every built-in, for the path that has no registry to ask: what `["*"]` means too
 * (`BUILTIN_TOOLS`). Kept honest by `setup-tools.test.ts`.
 */
export const FALLBACK_TOOLS = BUILTIN_TOOLS;

export interface SetupState {
  hasUser: boolean;
  hasProvider: boolean;
  hasAgent: boolean;
  /** True once all three are done — what the dashboard routes on. */
  complete: boolean;
  /** Every agent there is answers through a coding CLI and names no model: the memory pass is asked of the CLI. */
  nightlyOnCli?: true;
}

export interface SetupDeps {
  config: GlobalConfig;
  /**
   * The file to write settings into.
   *
   * Passed in rather than derived from `dataDir`. It used to be `<dataDir>/config.toml`, which was
   * true only while the data directory was also the install root — once `data/`, `agents/` and
   * `workspace/` became three independently configurable paths under `.nouride/`, deriving the config
   * location from one of them meant the wizard could write a file the loader never reads. The daemon
   * already knows this path: it is where the config was loaded from.
   */
  configPath: string;
  dataDir: string;
  agentsDir: string;
  secrets: SecretStore;
  providers: ProviderRegistry;
  registry: AgentRegistry;
  audit?: AuditPort;
  autoApprove?: AutoApprovePort;
  userCount: () => number;
  /**
   * Every tool name this daemon built, for the first agent's `[tools] enabled`.
   *
   * The live map, so a tool added later needs no list updated anywhere. Absent on the `nouride setup`
   * path, which runs before a registry exists — see `FALLBACK_TOOLS`.
   */
  builtinToolNames?: () => string[];
  /** The daemon's own state rows: which tools each agent's list was last shown with (`tools-shown.ts`). */
  state?: StateRows;
  /**
   * The gateway this process hosts, when the build carries it and it is switched on — what lets setup connect to it
   * without anybody typing a key (`useBundledGateway`). Asked at each use: the wizard turns it on after boot.
   */
  bundledGateway?: () => Pick<EmbeddedGateway, "url" | "ensureHostKey" | "connectedModels"> | null;
  fetchImpl?: typeof fetch;
}

export class SetupService {
  constructor(private readonly deps: SetupDeps) {}

  private configPath(): string {
    return this.deps.configPath;
  }

  /**
   * Every tool an agent's `[tools] enabled` can name on this daemon — what a preset picks from and
   * what the dashboard's tool switches list.
   */
  availableTools(): string[] {
    return [...(this.deps.builtinToolNames?.() ?? FALLBACK_TOOLS)];
  }

  /** Switch an existing agent's tools (`agent-access.ts`). Saved, every tool on the tab has been seen: none is new. */
  async setAgentTools(input: { agentId: string; tools: readonly string[]; actor: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    const available = this.availableTools();
    const saved = await setAgentTools(this.deps, { ...input, available });
    if (saved.ok) rememberShown(this.deps.state, [input.agentId], available);
    return saved;
  }

  /** Whether an agent's connections take new senders (`agent-access.ts`). */
  async setAgentAccess(input: { agentId: string; access: Exclude<AgentAccess, "open">; actor: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    return await setAgentAccess(this.deps, input);
  }

  /** Open an agent to everyone, with its two limits; and close it again (`open-agent.ts`). */
  async openAgent(input: Parameters<typeof openAgent>[1]): Promise<Opened> {
    return await openAgent(this.deps, input);
  }

  async closeAgent(input: { agentId: string; actor: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    return await closeAgent(this.deps, input);
  }

  /** An external agent's CLI settings (`external-agent.ts`). */
  async setExternal(input: { agentId: string; settings: ExternalSettings; actor: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    return await setExternal(this.deps, input);
  }

  /** An agent's `[llm] effort`, or back to the install's (`agent-effort.ts`). */
  async setEffort(input: { agentId: string; effort: string; actor: string }): Promise<{ ok: true } | { ok: false; error: string }> {
    return await setEffort(this.deps, input);
  }

  /** Whether a coding CLI answers an agent that exists, or none (`external-agent.ts`). */
  async setAnsweredBy(input: { agentId: string; cli: string | null; profile?: string; actor: string }): ReturnType<typeof setAnsweredBy> {
    return await setAnsweredBy(this.deps, input);
  }

  /** An agent's cat in Nouride Office (`agent-look.ts`). */
  async setLook(input: { agentId: string; look: LookChange; actor: string }): ReturnType<typeof setLook> {
    return await setLook(this.deps, input);
  }

  /** Make one agent the default (`agent-access.ts`). */
  async setOrchestrator(input: { agentId: string; actor: string }): Promise<{ ok: true } | { ok: false; error: string; field?: "cli" }> {
    return await setOrchestrator(this.deps, input);
  }

  /**
   * Why a new agent cannot be called `id`, or null where it can: its shape, a name Nouride keeps, one taken, a folder
   * already there. Asked before anything is written by whoever asks for the id: `nouride setup` wrote the provider,
   * was then refused the id by `createAgent`, and could not be run again to give another.
   */
  agentIdProblem(raw: string): string | null {
    return this.idRefusal(raw)?.error ?? null;
  }

  /** Why an id cannot be a new agent's, with which of the form's mistakes it is (`why`), where it is one. */
  private idRefusal(raw: string): { error: string; why: "id" | "reserved" | "taken" | "leftover" } | null {
    const id = raw.trim().toLowerCase();
    if (!VALID_AGENT_ID.test(id)) return { error: "An agent id is 2–32 characters: lowercase letters, digits and hyphens, starting with a letter.", why: "id" };
    if (RESERVED_AGENT_IDS.has(id)) return { error: `"${id}" is reserved.`, why: "reserved" };
    // `nr-gone-<number>` is a removed agent's account the root helper keeps, its number with it.
    if (/^gone-\d+$/.test(id)) return { error: `"${id}" is reserved: "gone-" and a number names a removed agent's kept account.`, why: "reserved" };
    if (this.deps.registry.get(id)) return { error: `An agent called "${id}" already exists.`, why: "taken" };
    // On disk but not in the registry: a pack that failed to load, or somebody's files. Overwriting would destroy
    // whatever is there — including a MEMORY.md that exists nowhere else — while looking like a fresh create.
    if (listDir(join(this.deps.agentsDir, id)).length > 0) return { error: `agents/${id}/ already exists on disk but did not load. Fix or remove it first.`, why: "leftover" };
    const leftover = leftoverPrivateFolder(this.deps.config.daemon.workspaceDir, id);
    return leftover ? { error: leftover, why: "leftover" } : null;
  }

  state(): SetupState {
    const hasUser = this.deps.userCount() > 0;
    // "Configured" means a profile whose credential actually resolves. A profile with a missing key is
    // the state a half-finished setup leaves behind, and treating it as done sends the operator to a
    // chat window that fails on the first message.
    // Any agent there is, asleep or switched off: the wizard is for an install with none. Counted as only those taking
    // work, an install whose agents were all put to sleep for the night sent every page of the dashboard to setup.
    const hasAgent = this.deps.registry.all().length > 0;
    // The gateway this daemon hosts, running with no account signed in, is not a provider yet: a new install is given
    // its profiles at its first start and their key resolves the moment it runs, so the wizard, told a provider was
    // there, went on to the agent with no sign-in and no model to offer, and did again at each reload. Only while
    // there is no agent: an install that has one is set up, whatever its gateway's accounts are doing today.
    const gateway = hasAgent ? null : (this.deps.bundledGateway?.() ?? null);
    const emptyGateway = gateway !== null && gateway.connectedModels().length === 0 ? gateway.url : null;
    const hasProvider = this.deps.providers.available().some((p) => p.hasCredential && !(emptyGateway !== null && p.baseUrl.startsWith(emptyGateway)));
    // An agent a coding CLI answers needs no provider: an install with one and no key is set up, where it was sent
    // back to the first step for good.
    const onCli = this.deps.registry.all().some((agent) => agent.config.external !== undefined);

    // What the nightly pass is asked of, said by the agents themselves and not by `hasProvider`: with the hosted
    // gateway on and no account in it, a provider's key resolves, and the setup's last step said "Uses your model" to
    // a person whose one agent was on a coding app.
    const all = this.deps.registry.all();
    const nightlyOnCli = all.length > 0 && all.every((agent) => agent.config.external !== undefined && !agent.config.llm?.model);
    return { hasUser, hasProvider, hasAgent, complete: hasUser && hasAgent && (hasProvider || onCli), ...(nightlyOnCli ? { nightlyOnCli: true as const } : {}) };
  }

  /**
   * Check an endpoint without saving anything. The wizard calls this to fill its model picker; a saved profile's
   * listing passes the profile's own `headers`, which its every request carries.
   */
  probe(input: { kind: ProviderKind; baseUrl: string; apiKey: string; headers?: Record<string, string> }): Promise<ProbeResult> {
    return probeProvider({
      ...input,
      ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}),
    });
  }

  /**
   * A provider form's Test Connection: the form's address, key and extra headers, asked as a request through the
   * profile is (`testedEndpoint`, `callHeaders`). `name` is the saved profile the form edits, for an admin's form
   * alone; without it nothing saved is read. `refused`: what the form holds could not be asked with, and nothing was.
   */
  async test(input: Parameters<typeof testedEndpoint>[1]): Promise<ProbeResult & { refused?: TestRefusal }> {
    const tested = testedEndpoint(this.deps, input);
    if (!tested.ok) return { ok: false, models: [], error: tested.error, refused: tested.refused };
    return this.probe({ ...tested.endpoint, headers: callHeaders(tested.endpoint.headers) });
  }

  /** What the settings writers need, from this service's own deps. */
  private settingsDeps() {
    const { config, configPath, secrets, providers, audit } = this.deps;
    return { config, configPath, secrets, providers, ...(audit ? { audit } : {}) };
  }

  /**
   * Save the one provider profile this daemon is set up with.
   *
   * The key goes to the secret store and its **name** goes into `config.toml`. That indirection is the
   * rule the whole credential design rests on, and this is the single most likely place to break it —
   * a wizard that writes what the user typed straight into the config file commits a live key to
   * whatever they back that directory up to.
   */
  async saveProvider(input: {
    kind: ProviderKind;
    /** Custom profile name. Falls back to SETUP_PROFILE ("default") when omitted. */
    name?: string;
    baseUrl: string;
    apiKey: string;
    /** Extra headers the service asks for, as the form holds them (`settings/providers.ts`). */
    headers?: Record<string, string | null>;
    actor: string;
    /** Skip the live check. For a provider that has no model listing, not for convenience. */
    skipProbe?: boolean;
  }): Promise<{ ok: true; models: string[]; secret: string } | { ok: false; error: string }> {
    const baseUrl = input.baseUrl.trim().replace(/(?<!\/)\/+$/, "");
    if (!baseUrl) return { ok: false, error: "A base URL is required." };
    if (!input.apiKey.trim()) return { ok: false, error: "An API key is required." };

    let models: string[] = [];
    if (!input.skipProbe) {
      // With the headers it is saved with: a gateway that wants one beside the key refused the check of a profile that works.
      const probe = await this.test({ kind: input.kind, baseUrl, apiKey: input.apiKey, ...(input.name?.trim() ? { name: input.name } : {}), ...(input.headers ? { headers: input.headers } : {}) });
      if (!probe.ok) return { ok: false, error: probe.error ?? "The endpoint did not answer." };
      models = probe.models;
    }

    /**
     * Written by the Models page's own writer, not a second one of this wizard's: the two disagreed on the secret's
     * name (`<name>_provider` here, `<name>_api_key` there) and on what a name may be, so a profile one made the other
     * could not edit, and the key it replaced was left in the store with nothing naming it. One writer, one rule —
     * and an existing profile keeps the secret it already names.
     */
    const name = (input.name?.trim() || SETUP_PROFILE).toLowerCase();
    const saved = await saveProfile(this.settingsDeps(), { name, kind: input.kind, baseUrl, apiKey: input.apiKey, ...(input.headers ? { headers: input.headers } : {}), actor: input.actor });
    if (!saved.ok) return saved;
    // The secret the profile names — its own, when it had one — for whoever says where the key went.
    return { ok: true, models, secret: this.deps.config.providers[name]?.apiKeySecret ?? `${name}_api_key` };
  }

  /**
   * Point the daemon at the gateway it hosts, with a key it mints itself — the wizard's "Through Nougate".
   *
   * The person signs in to an account (Claude, ChatGPT, Copilot…) through the gateway's own dashboard
   * API first; that is what makes a model answer, and it is theirs to do. Everything after it is
   * plumbing they should never see: a gateway key, the secret it is stored under, the provider
   * profiles. So none of it is asked for. The profiles are the two every new install has
   * (`config/nougate-profiles.ts`), written here where they are not yet: no third one of the wizard's own.
   *
   * Refused before any account is signed in. The profiles would offer the agent step models no account
   * can serve — the first message would fail with an error about a provider the person never chose.
   *
   * Pressing it twice reuses the key (`ensureHostKey` hands back one that still verifies), so the
   * gateway's API Keys page does not fill up with copies.
   */
  async useBundledGateway(input: { actor: string }): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> {
    const gateway = this.deps.bundledGateway?.() ?? null;
    if (!gateway) return { ok: false, error: "This build has no LLM gateway running." };

    const models = gateway.connectedModels();
    if (models.length === 0) return { ok: false, error: "Sign in to at least one account first." };

    const written = await writeNougateProfiles({ configPath: this.deps.configPath, config: this.deps.config });
    if (!written.ok) return written;
    const keyed = await keyBundledProfiles({ config: this.deps.config, gateway, secrets: this.deps.secrets });
    // A client built before its key was set is let go: the next call through each profile takes the one stored now.
    for (const profile of NOUGATE_PROFILES) this.deps.providers.forget(profile.name);
    for (const name of written.written) this.deps.audit?.record({ action: "provider_configured", actor: input.actor, details: { profile: name, base_url: this.deps.config.providers[name]?.baseUrl ?? "" } });

    log.info("connected to the bundled gateway", { profiles: written.written, keys_set: keyed.length, models: models.length, actor: input.actor });
    return { ok: true, models };
  }

  /**
   * List models from the first usable provider profile.
   *
   * Called when the agent step loads without cached models — e.g. after a page refresh on step 2,
   * or when the provider was configured via CLI before the dashboard was opened.
   */
  async listModels(): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> {
    const profile = this.usableProfile();
    if (!profile) return { ok: false, error: "No provider configured yet." };

    const entry = this.deps.providers.available().find((p) => p.name === profile);
    if (!entry) return { ok: false, error: "Provider profile not found." };

    // The hosted gateway's `/models` lists every model of every provider, signed in or not, and the
    // picker's first entry would then be one no account serves. The gateway knows which it can.
    const gateway = this.deps.bundledGateway?.() ?? null;
    if (gateway && entry.baseUrl.startsWith(gateway.url)) {
      const connected = gateway.connectedModels();
      if (connected.length > 0) return { ok: true, models: connected };
    }

    const saved = this.deps.config.providers[profile]!;
    const apiKey = this.deps.secrets.resolve(saved.apiKeySecret);
    if (!apiKey) return { ok: false, error: "Provider credential not found." };

    const probe = await this.probe({
      kind: entry.kind as ProviderKind,
      baseUrl: entry.baseUrl,
      apiKey,
      headers: callHeaders(saved.headers),
    });
    return probe.ok
      ? { ok: true, models: probe.models }
      : { ok: false, error: probe.error ?? "Could not list models." };
  }

  /**
   * The provider profile a new agent should name.
   *
   * **Not** always the one this wizard writes. The provider step is skipped when the instance already
   * has a usable profile — which is the normal case for anyone who set the daemon up by hand and then
   * opened the dashboard — and in that case `default` was never created. Writing it anyway produced a
   * pack that would not load, and an error blaming the operator's configuration for the name this code
   * chose. Found by the operator on his own install, on the first agent he created.
   *
   * Only profiles whose credential resolves are considered: naming one without a key writes a pack that
   * loads and then fails on its first message, which is the harder failure to trace of the two.
   */
  private usableProfile(): string | null {
    const credentialed = this.deps.providers.available().filter((p) => p.hasCredential);
    if (credentialed.some((p) => p.name === SETUP_PROFILE)) return SETUP_PROFILE;
    return credentialed[0]?.name ?? null;
  }

  /**
   * Whether a new agent's pack leaves `[llm]` out and follows the install's `[llm.defaults]`, with the defaults
   * written first where the agent's choice is what they are missing. A pack that says nothing moves with the install
   * when its provider changes; one that names a profile stops loading the day that profile goes.
   *
   * It follows only where the defaults then say exactly its provider and its model. Each key is asked on its own: a
   * key the defaults leave empty is filled with the agent's, and one they already say must be the agent's. Asked of
   * the provider alone, an install whose defaults named a model and no provider had the provider written and the pack
   * left empty, and the agent ran on the install's model in place of the one it was made with.
   *
   * `undo` takes back what was written, for a pack that then does not load: the very text where nobody else changed
   * the file since, the keys alone where somebody did.
   */
  private async followInstall(profile: string, model: string): Promise<{ follows: boolean; undo: () => Promise<void> }> {
    const defaults = this.deps.config.llm.defaults;
    const none = async () => {};
    const missing = { ...(defaults.provider === "" ? { provider: profile } : {}), ...(defaults.model === "" ? { model } : {}) };
    const agrees = (defaults.provider === "" || defaults.provider === profile) && (defaults.model === "" || defaults.model === model);
    if (!agrees) return { follows: false, undo: none };
    if (Object.keys(missing).length === 0) return { follows: true, undo: none };

    let before = "";
    let after = "";
    const written = await editDaemonConfig(this.configPath(), this.deps.config, (existing) => {
      before = existing;
      after = upsertTomlTable(existing, "llm.defaults", missing);
      return after;
    }).catch(() => null);
    // By the running defaults alone, as the pack's load will read them: a write that failed, or one that did not reach
    // them, leaves them short of the agent's choice, and a pack with nothing to follow would not load.
    const now = this.deps.config.llm.defaults;
    if (now.provider !== profile || now.model !== model) return { follows: false, undo: none };
    if (!(written?.ok === true && written.changed)) return { follows: true, undo: none };
    const emptied = Object.fromEntries(Object.keys(missing).map((key) => [key, ""]));
    return {
      follows: true,
      undo: async () => {
        const undone = await editDaemonConfig(this.configPath(), this.deps.config, (existing) => (existing === after ? before : upsertTomlTable(existing, "llm.defaults", emptied))).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
        if (!undone.ok) log.warn("the install's defaults, written for an agent that did not load, could not be taken back", { error: undone.error });
      },
    };
  }

  /**
   * Create the first agent from the wizard.
   *
   * Writes the same four files a hand-made pack has, then loads it — so what the wizard produces is an
   * ordinary persona pack the operator can edit in the file editor afterwards, not a special case with
   * its state somewhere else.
   */
  async createAgent(input: {
    id: string;
    displayName: string;
    systemPrompt: string;
    model: string;
    actor: string;
    /** Overrides the resolved profile. For an instance with more than one usable provider. */
    provider?: string;
    /**
     * Whether this agent gets a shell.
     *
     * The comment above `autoOn` used to read "Let the agent run shell commands. Off unless the
     * operator asked for it." — orphaned, with no field under it, which is what a removed parameter
     * leaves behind. Both dashboards had been sending `allow_exec` the whole time: the first-run
     * wizard with a toggle defaulting to on, the new-agent form with one defaulting to off. Neither
     * reached here. The route dropped it, this signature had no name for it, and every agent ever
     * created got `exec` — including the ones created by somebody who had deliberately left the
     * switch alone, reading "For security, chat gateways require a sender allowlist when enabled."
     *
     * Absent means yes, so the CLI wizard and anything else that does not pass it behave exactly as
     * before. Only an explicit `false` withholds, and it withholds `session` with it: that is the
     * same capability with a prompt attached, and a toggle that leaves it behind is decoration.
     *
     * `nouride` stays either way. Withholding a shell is not withholding the daemon's own control
     * surface — see the note on `createNourideCliTool`, which exists precisely for that agent.
     */
    allowExec?: boolean;
    /** Automatically enable standing auto-approval for command/tool execution. */
    autoOn?: boolean;
    /** What it starts as (`presets.ts`). Absent is `nourider`: every tool, which is what the wizard makes. */
    preset?: PresetId;
    /** For `custom`: the tools picked. */
    tools?: readonly string[];
    /** What it is for, said to its peers — `identity-headline.ts`. Absent or blank is the preset's. */
    headline?: string;
    /**
     * An external agent (0.8.1): its turns answered by this coding CLI, on this profile. Its `[llm]` stays — the model
     * of the work Nouride does for it, a mission's review — and is the install's default model where none is given.
     */
    external?: { cli: string; profile?: string };
  }): Promise<{ ok: true; id: string; provider: string } | { ok: false; error: string; why?: "id" | "reserved" | "taken" | "leftover" | "model" | "headline" }> {
    const id = input.id.trim().toLowerCase();
    // `why`: a refusal a person corrects on the form, which the page then says in its own words.
    const refused = this.idRefusal(id);
    if (refused) return { ok: false, ...refused };
    const dir = join(this.deps.agentsDir, id);

    const displayName = input.displayName.trim() || id;
    const orchestrator = this.deps.config.daemon.orchestrator ? this.deps.registry.get(this.deps.config.daemon.orchestrator) : undefined;
    const fallback = input.external && !input.model.trim() ? externalAgentLlm(this.deps.config.llm.defaults, orchestrator?.config.llm) : null;
    const model = input.model.trim() || (fallback?.model ?? "");
    // An agent a coding CLI answers is made with no model of Nouride's where none was given and the install has none to
    // give it: its pack then names none, and what would need one says so where it is asked. Whatever providers the
    // install has, and whatever its gateway is doing: it was held to name a model wherever a provider's key resolved,
    // and on a new install the hosted gateway's does from its first start, with no account in it. The setup then
    // answered that the agent was not made, to a person who had picked a coding app and signed it in.
    const cliAlone = input.external !== undefined && !model;
    if (!model && !cliAlone) return { ok: false, error: "A model is required.", why: "model" };

    const withoutShell = input.allowExec === false ? SHELL_TOOLS : new Set<string>();
    // Checked before anything is written: a headline too long is a form to correct, not a pack half made.
    const headline = input.headline?.trim() ? cleanHeadline(input.headline) : null;
    if (input.headline?.trim() && !headline) return { ok: false, error: `A headline is one short line, ${HEADLINE_MAX} characters at most.`, why: "headline" };
    const preset = presetOf(input.preset ?? "nourider");
    const tools = toolsFor(preset.id, this.availableTools(), input.tools).filter((name) => !withoutShell.has(name));
    /**
     * Every tool, written as `"*"`: this one and every one a later release adds. A list spelled out here
     * froze the agent at the release it was set up on — a box made before `skill_search` existed never
     * had it, and nothing said so. Only when nothing was held back: no terminal is a real list.
     */
    const written = preset.tools === "all" && withoutShell.size === 0 ? ["*"] : tools;

    const profile = cliAlone ? "" : (input.provider?.trim() || fallback?.provider || this.usableProfile() || "");
    if (!profile && !cliAlone) {
      return {
        ok: false,
        error: "No provider profile has a usable credential yet. Configure one first.",
      };
    }
    if (profile && !this.deps.providers.names().includes(profile)) {
      return {
        ok: false,
        error: `Provider profile "${profile}" is not configured. Available: ${this.deps.providers
          .names()
          .join(", ")}.`,
      };
    }

    await writeTextFileAtomic(
      join(dir, "IDENTITY.md"),
      ["# IDENTITY", "", `- **Name:** ${displayName}`, `- **Headline:** ${headline ?? preset.headline}`, ""].join("\n"),
    );

    await writeTextFileAtomic(
      join(dir, "SOUL.md"),
      `${underHeading("SOUL", input.systemPrompt.trim() || preset.soul)}\n`,
    );

    /**
     * The two persona slots that were never scaffolded.
     *
     * A pack that ships with only `IDENTITY.md` and `SOUL.md` looks like a runtime that supports only
     * those two — the loader reads five, but a slot with no file is indistinguishable from a slot that
     * does not exist. The operator who noticed had been running an agent for weeks without knowing
     * `AGENTS.md` was read at all.
     *
     * So both are written with real starting content rather than left empty. `AGENTS.md` in particular
     * earns it: the prompt marks it essential and never trims it, so an empty one costs nothing and a
     * filled one is the difference between an agent that asks before it acts and one that does not.
     */
    await writeTextFileAtomic(join(dir, "AGENTS.md"), preset.guidance ? `${STARTER_AGENTS.trimEnd()}\n\n## How you work\n\n${preset.guidance}\n` : STARTER_AGENTS);
    await writeTextFileAtomic(join(dir, "MEMORY.md"), STARTER_MEMORY);
    // Not loaded by anything: orientation for whoever edits this pack, at no cost in the prompt.
    await writeTextFileAtomic(join(dir, "README.md"), STARTER_README);

    // With no model of Nouride's, the pack names none and there is no default to write for it to follow.
    const installs = profile ? await this.followInstall(profile, model) : { follows: true, undo: async () => {} };
    const followsInstall = installs.follows;

    // Not through `editPackFile`: a new pack, written whole — and removed whole when it does not load.
    await writeTextFileAtomic(
      join(dir, "config.toml"),
      [
        "# Created by the setup wizard. Hand-edit freely: this is config-as-code.",
        "",
        "[agent]",
        `display_name = ${JSON.stringify(displayName)}`,
        "enabled = true",
        "# Runs on its own and asks only before a config.toml changes, someone is given access, Nouride stops,",
        "# a stored secret is replaced, a credential leaves this machine or its packages change, and, where the",
        "# agents share this machine's user, before a recursive delete outside the workspace. For everyone who",
        "# talks to it, rather than following each person's own setting.",
        'approvals = "balanced"',
        "",
        ...(followsInstall ? [] : ["[llm]", `provider = ${JSON.stringify(profile)}`, `model = ${JSON.stringify(model)}`]),
        "",
        "[tools]",
        ...(written[0] === "*"
          ? ["# Every tool, including ones a later release adds. List names instead to hold some back."]
          : ["# Written out in full rather than left to the default, so what this agent may do is visible", "# here rather than in the loader. Removing a name takes the capability away."]),
        `enabled = ${JSON.stringify(written)}`,
        "",
        ...lookLines(preset.look),
        ...(input.external
          ? [
              "# Its turns are answered by this coding CLI, run as this agent, signed in on this profile (the Brain tab).",
              "[external]",
              `cli = ${JSON.stringify(input.external.cli)}`,
              ...(input.external.profile?.trim() ? [`profile = ${JSON.stringify(input.external.profile.trim())}`] : []),
              "",
            ]
          : []),
      ].join("\n"),
    );

    try {
      await this.deps.registry.reload(id);
      if (input.autoOn || input.autoOn === undefined) {
        this.deps.autoApprove?.enable(LOCAL_GATEWAY_ID, TERMINAL_SENDER, input.actor);
        this.deps.autoApprove?.enable("web", TERMINAL_SENDER, input.actor);
      }
    } catch (err) {
      // Remove what this call just wrote. The guard above protects a pack with history in it; a pack
      // created three lines ago has none, and leaving it behind makes the *next* attempt fail with
      // "already exists on disk" — so one bug in here would lock the operator out of the id they
      // wanted, on a screen with no other way forward.
      removePath(dir);
      // And what it wrote for the install: defaults recorded for an agent that was not made are nobody's choice.
      await installs.undo();
      return {
        ok: false,
        error: `agents/${id}/ did not load, so nothing was kept: ${String(
          err instanceof Error ? err.message : err,
        )}`,
      };
    }

    // The first agent becomes the orchestrator, so a message with no mention reaches somebody — and, this being a new
    // install, groups ask for a mention: written out, so the file says what the daemon does (0.7.18). An install that
    // never set it keeps reading it as off. Written to the config file, and live with it, or a restart would forget it.
    // One on a coding CLI too.
    if (!this.deps.config.daemon.orchestrator) {
      const saved = await editDaemonConfig(this.configPath(), this.deps.config, (existing) => {
        const named = namingOrchestrator(existing, id);
        const agents = (parseToml(named) as Record<string, unknown>).agents;
        const unset = !(typeof agents === "object" && agents !== null && "groups_require_mention" in agents);
        return unset ? upsertTomlTable(named, "agents", { groups_require_mention: true }) : named;
      });
      // The agent is made and loads; only its being the orchestrator did not stick, which a message with no mention shows.
      if (!saved.ok) log.warn("the first agent could not be made the orchestrator", { agent_id: id, error: saved.error });
    }

    log.info("agent created", { agent_id: id, provider: profile, model, actor: input.actor });
    this.deps.audit?.record({
      action: "agent_created",
      agentId: id,
      actor: input.actor,
      details: { display_name: displayName, model, provider: profile, tools },
    });

    rememberShown(this.deps.state, [id], this.availableTools());
    return { ok: true, id, provider: profile };
  }
}
