/**
 * The list of models Nouverse keeps, asked for when a model's own endpoint does not say how much it holds.
 *
 * A table in the code knows the models that were out when it was written, and a new one ran on a guess until the next
 * release. The list is brought up to date every few hours, and has what a route gives a model where that is known: a
 * subscription serves one with less room than its maker's API does. It is fetched at most once a day, and only where
 * an endpoint left a model's window or its longest reply unsaid. The request is a plain GET of the whole list, and says
 * nothing of the install or of the model.
 *
 * A turn never waits for it: it is answered from what was last read, however long ago, kept across a restart, and a
 * stale or missing list is fetched in the background for the next turn.
 */

import { createLogger, wholeJson } from "@nouride/shared";

const log = createLogger("llm.public-models");

/** Nouverse's list. `NOURIDE_MODEL_CATALOG_URL` names another, or, set empty, none. */
const LIST_URL = "https://service.nouverse.tech/model-catalog";
const LIST_TTL_MS = 24 * 60 * 60 * 1000;
/** A machine with no way out asks this often, not once a turn. */
const FAILURE_TTL_MS = 60 * 60 * 1000;
const LIST_TIMEOUT_MS = 20_000;

/** By a model's plain name (`plainName`): its window, and the most one reply may be, 0 where nobody states it. */
type Figures = Record<string, readonly [window: number, output: number]>;

interface PublicModelList {
  models: Figures;
  /** The same for a model as one route serves it, by the route: `codex` of `codex:gpt-6-astra`. */
  routes: Record<string, Figures>;
}

export interface KeptPublicModels {
  /** Where it was read: another address's list is not this one's. */
  address: string;
  /** When it was read. */
  at: number;
  /** The list, read again as strictly as an answer is (`readList`). */
  list: unknown;
}

export interface PublicModelsDeps {
  address: string;
  kept: { load(): KeptPublicModels | null; save(kept: KeptPublicModels): void };
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/** The list this install asks, from the environment: Nouverse's, another an operator named, or none (set empty). */
export function publicModelsFromEnvironment(env: Record<string, string | undefined>, deps: Omit<PublicModelsDeps, "address">): PublicModels | undefined {
  const address = (env.NOURIDE_MODEL_CATALOG_URL ?? LIST_URL).trim();
  return address ? new PublicModels({ ...deps, address }) : undefined;
}

export class PublicModels {
  private last: { at: number; list: PublicModelList } | null;
  private failedAt = Number.NEGATIVE_INFINITY;
  private asking = false;

  constructor(private readonly deps: PublicModelsDeps) {
    const kept = deps.kept.load();
    const list = kept?.address === deps.address ? readList(kept.list) : null;
    this.last = kept && list ? { at: kept.at, list } : null;
  }

  /** What the list last said of `model`; null when it has no such model, or nothing was read yet. */
  limitsOf(model: string): { window: number; output: number | null } | null {
    const now = this.now();
    if (!this.asking && now - (this.last?.at ?? Number.NEGATIVE_INFINITY) >= LIST_TTL_MS && now - this.failedAt >= FAILURE_TTL_MS) void this.ask();
    const figure = this.last ? figureOf(this.last.list, model) : undefined;
    return figure ? { window: figure[0], output: figure[1] || null } : null;
  }

  /** Never throws: a list that cannot be read leaves the last one standing. */
  private async ask(): Promise<void> {
    const { address, kept, fetchImpl = fetch } = this.deps;
    this.asking = true;
    try {
      const res = await fetchImpl(address, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = readList(((await wholeJson(res)) as { payload?: unknown } | null)?.payload);
      if (!list) throw new Error("the answer holds no list of models");
      this.last = { at: this.now(), list };
      kept.save({ address, ...this.last });
    } catch (err) {
      this.failedAt = this.now();
      log.warn("the public model list could not be read", {
        host: URL.canParse(address) ? new URL(address).host : "not an address",
        error: String(err),
        hint: "NOURIDE_MODEL_CATALOG_URL names another list, or, set empty, none",
      });
    } finally {
      this.asking = false;
    }
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

/** The figures that read as a model's two numbers. What the service adds after them one day is not this reader's. */
function figuresIn(value: unknown): Figures {
  const read = Object.entries(isRecord(value) ? value : {}).flatMap(([name, figure]) => {
    const [window, output] = Array.isArray(figure) ? (figure as unknown[]) : [];
    return isCount(window) && window > 0 && isCount(output) ? [[name, [window, output]] as const] : [];
  });
  return Object.fromEntries(read);
}

/** A list, as it was answered or kept. An empty one is none: it is what the service has before it first read its sources. */
function readList(value: unknown): PublicModelList | null {
  if (!isRecord(value) || !isRecord(value.routes)) return null;
  const models = figuresIn(value.models);
  const routes = Object.fromEntries(Object.entries(value.routes).map(([route, figures]) => [route, figuresIn(figures)]));
  return Object.keys(models).length > 0 ? { models, routes } : null;
}

/** A gateway's id for a model: the route it is served by, and its name there. A `/` before the colon is a vendor's. */
const BY_ROUTE = /^([^:/]+):(.+)$/;

/** What the list has for a model, by its id as an agent names it: what its route gives it, else what it has anywhere. */
function figureOf({ models, routes }: PublicModelList, id: string): Figures[string] | undefined {
  const [, route = "", name = id] = BY_ROUTE.exec(id) ?? [];
  const onRoute = Object.hasOwn(routes, route) ? named(routes[route]!, name) : undefined;
  // The last is for a size after the colon, `gpt-oss:120b`, where another id has the model.
  return onRoute ?? named(models, name) ?? named(models, id);
}

/** What an id ends with that is not the model's name: an effort, a gateway's word for one, a snapshot's date. */
const SUFFIX = /-(?:none|minimal|low|medium|high|xhigh|max|thinking|fast|latest|preview|free|\d{8}|\d{4}-\d{2}-\d{2})$/;

/**
 * The name a model is listed under, the service's own rule: what follows a vendor's `/`, without a variant (`:free`),
 * in lower case, `.`, `_` and `-` one separator. Copilot writes `claude-opus-4.6` for Anthropic's `claude-opus-4-6`.
 */
const plainName = (id: string): string => id.slice(id.lastIndexOf("/") + 1).replace(/[:@].*$/, "").toLowerCase().replace(/[._]/g, "-");

/** A model among `figures`, by its whole name before one with a suffix off: a `-fast` can be listed with less room. */
function named(figures: Figures, id: string): Figures[string] | undefined {
  for (let name = plainName(id); name; name = SUFFIX.test(name) ? name.replace(SUFFIX, "") : "") {
    if (Object.hasOwn(figures, name)) return figures[name];
  }
  return undefined;
}
