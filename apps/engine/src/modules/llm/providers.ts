/**
 * Who is asking, on every request to a model's endpoint: this client's own name and version, where the HTTP library's
 * went before. A service that tells its clients apart asks for exactly that (OpenCode Go: "identify itself with its
 * own user agent, rather than a generic SDK or HTTP-library name"). A profile's own `headers` can say another.
 */
const CLIENT_HEADERS = { "user-agent": `nouride/${VERSION}` };

/**
 * A profile's headers as a call outside a client carries them (the model list, a form's test, a picture, a voice
 * note): each such call is one of its own, so a header that asks for the conversation's id gets an id of that call,
 * never the bare `{session}`.
 */
export function callHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  return { ...CLIENT_HEADERS, ...profileHeaders(headers) };
}

/**
 * Provider profiles → live clients.
 *
 * One client per profile, shared by every agent that names it. The credential is resolved
 * once here from the secret store, so it exists in exactly one place in memory and never
 * appears in an agent config, a log line, or the dashboard.
 */

import { createProvider, gathered, profileHeaders, type HttpDeps } from "@nouride/llm";
import { withEgressMask } from "@/commons/egress.ts";
import { VERSION } from "@/commons/version.ts";
import {
  ConfigError,
  createLogger,
  NourideError,
  type AgentLLMConfig,
  type GlobalConfig,
  type LLMDefaultsSection,
  type LLMProvider,
  type LoadedAgent,
  type ProviderProfile,
} from "@nouride/shared";
import type { SecretStore } from "@nouride/secrets";
import { ModelCatalog, type CatalogDeps } from "./catalog.ts";

const log = createLogger("llm.providers");

/** The code of a call asked of an agent that has no model of Nouride's: its coding CLI is all that answers it. */
export const NO_MODEL = "no_model";

/**
 * What stands where a provider would for an agent a coding CLI answers and that names no model of Nouride's, on an
 * install set up on a coding CLI alone. Nothing is asked of it while its CLI answers; whatever does ask it (a side
 * question, a helper handed work, the second look) is told so in a person's words, where a turn failed whole on
 * "provider profile is not defined" before its CLI was ever started.
 */
function noModel(agent: Pick<LoadedAgent, "config">): LLMProvider {
  const name = agent.config.displayName || agent.config.id;
  const refuse = (): never => {
    throw new NourideError(NO_MODEL, `${agent.config.id} has no model of Nouride's: its coding CLI answers it, and this install has no provider for it`, `${name} answers through its coding CLI and has no model of its own for this. Add a model provider on the Models page to give it one.`);
  };
  return {
    kind: "openai",
    baseUrl: "",
    chat: async () => refuse(),
    // eslint-disable-next-line require-yield
    stream: async function* () {
      refuse();
    },
  };
}

/** The profiles, as what looks one up on an agent's behalf needs them. */
export type AgentProfiles = Pick<ProviderRegistry, "get"> & Partial<Pick<ProviderRegistry, "throughCli">>;

/**
 * The profiles as one agent reads them: the registry's own, and, for an agent a coding CLI answers that names none
 * (an install on a subscription alone), the profile it does not have is its coding CLI, asked in words
 * (`ProviderRegistry.throughCli`): the person picked that CLI's model for everything the agent does. Where no CLI is
 * wired, a stand-in that says what is missing when asked (`noModel`). A profile that is named and not defined still
 * throws, as a pack's mistake does.
 *
 * For what looks a profile up by its name on an agent's behalf (`summarizerFor`) too: the summary's client was built
 * after every reply, whether or not there was anything to summarize, so each turn of such an agent answered and was
 * then logged as failed.
 */
export function providersOf(providers: AgentProfiles, agent: Pick<LoadedAgent, "config">): Pick<ProviderRegistry, "get"> {
  if (!agent.config.external || agent.config.llm.provider) return providers;
  return { get: (name) => (name ? providers.get(name) : (providers.throughCli?.(agent) ?? noModel(agent))) };
}

/** What `[llm.defaults]` says that a side call reads. A test's config may say the provider alone. */
export type InstallModels = Pick<LLMDefaultsSection, "provider"> & Partial<LLMDefaultsSection>;

/**
 * An agent as the side calls Nouride makes around it read it: a steering reply, an image read, a skill learned, the
 * memory pass, a side question, a conversation's name. One a model answers is itself. One a coding CLI answers is
 * read with the install's models (`[llm.defaults]`), as a pack that names no `[llm]` loads: its pack's own `[llm]`
 * is the model that answered it before its CLI did, which no page shows where these calls are set, and one a gateway
 * had stopped serving failed every one of them with nothing said. On an install that names no provider the calls go
 * through its CLI, as they do for an agent that never had a model (`providersOf`). The pack's `[llm]` still answers
 * a turn its CLI cannot, and runs the work it hands to a helper.
 */
export function forSideCalls<A extends Pick<LoadedAgent, "config">>(agent: A, install: InstallModels | undefined): A {
  if (!agent.config.external) return agent;
  const own = agent.config.llm;
  const llm: AgentLLMConfig = {
    provider: install?.provider ?? "",
    model: install?.provider ? (install.model ?? "") : "",
    maxTokens: install?.maxTokens ?? 0,
    temperature: install?.temperature ?? own.temperature,
    ...(install?.effort ? { effort: install.effort } : {}),
    ...(install?.provider && install.fallbacks?.length ? { fallbacks: install.fallbacks } : {}),
  };
  return { ...agent, config: { ...agent.config, llm } };
}

/** An agent's own provider, as a turn of its is given it (`providersOf`). */
export function providerOf(providers: AgentProfiles, agent: Pick<LoadedAgent, "config">): LLMProvider {
  return providersOf(providers, agent).get(agent.config.llm.provider);
}

export class ProviderRegistry {
  /** Each profile's client, and the key it was built with. */
  private clients = new Map<string, { client: LLMProvider; key: string }>();
  /**
   * An agent's coding CLI as a provider that answers in words, for one that names no model of Nouride's
   * (`external-agents/helper-provider.ts`). Set at boot, once the CLIs are there; absent in a process with none.
   */
  throughCli?: (agent: Pick<LoadedAgent, "config">) => LLMProvider | undefined;
  /** What each profile's endpoint says about its models — one listing per profile, for hearing and for windows. */
  readonly catalog: ModelCatalog;

  constructor(
    private readonly profiles: GlobalConfig["providers"],
    private readonly secrets: SecretStore,
    /** Retry and fetch behaviour, injectable so tests never touch the network. */
    private readonly http?: HttpDeps,
    /** Every credential the daemon knows, which every request is masked of before it leaves (`commons/egress.ts`). */
    private readonly known?: () => Record<string, string>,
    /** Where the windows the endpoints stated are kept across a restart (`catalog.ts`). */
    remembered?: CatalogDeps["remembered"],
    /** The public list of models, for one whose endpoint states nothing of it (`public-models.ts`). */
    publicModels?: CatalogDeps["publicModels"],
    /** Whether models are asked for streams now (`[llm.streaming] enabled`): then a whole answer is read from one too (`gathered`). */
    private readonly streams?: () => boolean,
  ) {
    this.catalog = new ModelCatalog({
      endpointFor: (name) => this.endpointFor(name),
      ...(http?.fetchImpl ? { fetchImpl: http.fetchImpl } : {}),
      ...(remembered ? { remembered } : {}),
      ...(publicModels ? { publicModels } : {}),
    });
  }

  /**
   * Client for a profile name, created on first use.
   *
   * Lazily, not at boot: a profile nobody references should not require its credential to
   * be present. Otherwise the two default profiles would make every deployment declare both
   * an Anthropic and an OpenAI key to start.
   *
   * Built again once the profile's key in the store is another: replaced on the Secrets page, by `nouride secret set`
   * or by an agent's `secret_save`, the client went on with the old one until a restart, and every turn was refused
   * with a key its provider had revoked. A key that is gone leaves the client as it is (`deleteSecret`).
   */
  get(name: string): LLMProvider {
    const profile = this.profiles[name];
    const built = this.clients.get(name);
    if (built) {
      const now = profile && this.secrets.resolve(profile.apiKeySecret);
      if (now === undefined || now === built.key) return built.client;
      this.forget(name);
    }

    if (!profile) {
      throw new ConfigError(
        `provider profile "${name}" is not defined (known: ${Object.keys(this.profiles).join(", ")})`,
      );
    }

    const apiKey = this.secrets.require(profile.apiKeySecret, `[providers.${name}]`);
    const client = createProvider({
      kind: profile.kind,
      baseUrl: profile.baseUrl,
      apiKey,
      headers: { ...CLIENT_HEADERS, ...profile.headers },
      ...(profile.identify ? { identify: true } : {}),
      ...(profile.maxTokensField ? { maxTokensField: profile.maxTokensField } : {}),
      ...(profile.cacheMinutes !== undefined ? { cacheMinutes: profile.cacheMinutes } : {}),
      ...(this.http ? { http: this.http } : {}),
    });

    const masked = this.known ? withEgressMask(client, this.known) : client;
    const served = this.streams ? gathered(masked, this.streams) : masked;
    this.clients.set(name, { client: served, key: apiKey });
    log.info("provider ready", { profile: name, kind: profile.kind, base_url: profile.baseUrl });
    return served;
  }

  /**
   * The raw endpoint facts for a profile, credential included.
   *
   * Needed by the vision path, which builds a multimodal request by hand rather than through
   * `LLMProvider` — `ChatMessage.content` is a string, and widening it to content blocks would
   * ripple through truncation, token estimation and session persistence to serve one capability.
   *
   * Kept beside `get` so both resolve the credential the same way, and named `endpointFor` rather
   * than something like `credentials` so a future reader sees it is about reaching an endpoint, not
   * about handing secrets around.
   */
  endpointFor(name: string): {
    kind: ProviderProfile["kind"];
    baseUrl: string;
    apiKey: string;
    headers?: Record<string, string>;
  } {
    const profile = this.profiles[name];
    if (!profile) {
      throw new ConfigError(
        `provider profile "${name}" is not defined (known: ${Object.keys(this.profiles).join(", ")})`,
      );
    }
    return {
      kind: profile.kind,
      baseUrl: profile.baseUrl,
      apiKey: this.secrets.require(profile.apiKeySecret, `[providers.${name}]`),
      headers: callHeaders(profile.headers),
    };
  }

  /** Profiles whose credential is present — what the dashboard shows as usable. */
  available(): { name: string; kind: string; baseUrl: string; hasCredential: boolean }[] {
    return Object.entries(this.profiles).map(([name, profile]) => ({
      name,
      kind: profile.kind,
      baseUrl: profile.baseUrl,
      hasCredential: this.secrets.has(profile.apiKeySecret),
    }));
  }

  names(): string[] {
    return Object.keys(this.profiles);
  }

  /**
   * Drop the client built for a profile, so the next call builds one from the profile and key as they are now.
   *
   * The profiles are the running config's own, which a save changes in place (`config/follow.ts`): the setup wizard
   * writes a provider into `config.toml` and the operator expects to send a message immediately afterwards, and a
   * restart to apply it turns "finish setup" into "finish setup and wait for the container to come back".
   *
   * But a client holds its base URL and credential from construction, so a changed profile with a live client would
   * keep talking to the old endpoint — the kind of bug that only shows up when someone corrects a typo and nothing
   * changes. Evicted, not updated; and a removed profile's client goes too, or its name would still answer.
   */
  forget(name: string): void {
    if (this.clients.delete(name)) log.info("provider client dropped, so the next call builds it again", { profile: name });
    // And what its endpoint said: a corrected base URL is a different gateway, with its own models.
    this.catalog.forget(name);
  }
}
