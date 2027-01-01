/**
 * Memory — the module's one surface (`docs/SPEC.md` §12).
 *
 * Everything outside `modules/memory` — the tools, the prompt, the hooks, the control API, the MCP
 * server, the CLI, the nightly clock — talks to the object `createMemory` returns, and to the few
 * names exported below for what runs without one: the CLI and the config check find a vault and check
 * its format, back it up and rename a gateway in it; the memory tools hold a write to English;
 * the MCP surface caps a saved conversation. Nothing outside this directory imports one of its files
 * by path — `lint:arch`'s rule `memory-past-its-barrel` refuses it, except boot and the daemon's
 * `index.ts`, which build the stores this module is given. So the access rule, the vault's layout and
 * the index are each decided once, here, and a change inside this directory that breaks a caller
 * shows at this file.
 *
 * Built once at boot from the live config object: `[memory]` and `[[people]]` are read on every call,
 * so a person named mid-conversation is known from the next turn.
 */

import type { TagTidyKept } from "@/commons/daemon-state.ts";
import { dirname, join } from "@nouride/runtime";
import { createLogger, type ChatType, type MemorySection, type MemorySemanticSection, type Person } from "@nouride/shared";
import { audienceOf, canSeeEpisode, memoryChatKey, scopeOf, type Audience } from "./access.ts";
import { analyze, soughtPeople, type AnalyzeRequest } from "./analyze.ts";
import { passBacklog, type PassBacklog } from "./backlog.ts";
import { localTime, startOfLocalDay } from "@/commons/clock.ts";
import type { Episode } from "./episode.ts";
import { readEpisode } from "./episodes.ts";
import { syncIndex, type SyncReport } from "./index-sync.ts";
import { createManagement } from "./manage.ts";
import type { MemoryAnalyticsPort } from "./memory-analytics.store.ts";
import type { IndexedEpisode, MemoryIndexPort } from "./memory-index.store.ts";
import type { MemoryStatePort } from "./memory-state.store.ts";
import type { MemoryVectorPort } from "./memory-vectors.store.ts";
import type { PassDeps } from "./pass.ts";
import { pruneTagStubs } from "./graph.ts";
import { graphShown, withCollections, type GraphAsked, type GraphFilter, type MemoryFacets, type MemoryGraph } from "./graph-view.ts";
import { createTagTools } from "./memory-tags.ts";
import { archiveSize } from "./maintain.ts";
import { identityOf, personOf } from "./people.ts";
import { noteOwnFact, type OwnFactChange, type OwnFactResult } from "./own-fact.ts";
export type { FactReach } from "./own-fact.ts";
import { nobody, PUBLIC_KEEPS_NOTHING, publicAudience, publicRecall } from "./public.ts";
import { recallFor, type Recall } from "./recall.ts";
import { cutActive, cutChat, runPass, type ActivitySource, type PassReport, type RunDeps } from "./run.ts";
import { asWaiting, LIVE_ID, LIVE_NAMED, liveConversation, liveEpisodes, liveListed } from "./live.ts";
import { searchArchive, withArchive } from "./archive-search.ts";
import { conversationMessages, pageOf, type Page } from "./reading.ts";
import { saveConversation, type SaveRequest } from "./saved.ts";
import { LIMIT_DEFAULT as SEARCH_LIMIT, LIMIT_MAX as SEARCH_MOST, searchMemory, type SearchHit } from "./search.ts";
import { catchUp, parseVectorKey, rankingModel, rankingVectors, vectorKey, type CatchUpReport, type Embedder, type Semantic } from "./semantic.ts";
import { vaultAt } from "./vault.ts";
import { createArchive } from "./archive.ts";
import { fillArchive, type FillReport, type KeptTalk } from "./fill.ts";
import type { MemoryMessagesPort } from "./memory-messages.store.ts";
import { idsOf } from "@/modules/people/match.ts";
import type { Collection } from "./knowledge/collections.ts";
import { createKnowledge, type KeepRequest, type KeepResult, type KnowledgeDeps, type NoteRequest, type NoteResult } from "./knowledge/surface.ts";

export type { Recall, RecalledFact } from "./recall.ts";
export { recallSaysAnything } from "./recall.ts";
export { factTold } from "./fact-marks.ts";

// What runs without a `Memory` — the CLI, the config check, the tools, the MCP surface, the control routes.
export { SHARED, vaultAt } from "./vault.ts";
export { messageSource, sentSource, turnSource } from "./archive.ts";
export { checkVaultFormat, readVaultFormat, VaultFormatError } from "./format.ts";
export { backupKnowledge, backupVault, newestKnowledgeBackupAt, vaultBackupDir } from "./backup.ts";
export { isDocumentId, KnowledgeStore } from "./knowledge/knowledge.store.ts";

/** The knowledge base's folder: `.nouride/knowledge/`, beside the install's data. */
export function knowledgeDirOf(dataDir: string): string {
  return join(dirname(dataDir), "knowledge");
}
export { applyVaultRename, gatewayRenamed, planVaultRename, type ChatRename, type VaultRename } from "./rename.ts";
export { APPS_MISSION, SAVED_MAX_CHARS, type SavedTurn } from "./saved.ts";
export { writtenByApp } from "./access.ts";
export { memoryTextIsEnglish, workTextIsEnglish, writeWorkInEnglish, WRITE_IN_ENGLISH } from "./english.ts";
export type { AnalyzeField, AnalyzeRequest } from "./analyze.ts";
export type { Period } from "./memory-analytics.store.ts";
export type { EpisodeStatus } from "./episode.ts";
export type { TidyChange } from "./tidy.ts";
export { WEEKLY_ACTOR } from "./tidy-weekly.ts";
export type { PassBacklog } from "./backlog.ts";
export type { Collection, CollectionSettings, KnowledgeReaders } from "./knowledge/collections.ts";
export { NOTE_MAX, TITLE_MAX } from "./knowledge/collections.ts";
export type { IndexedSection, KnowledgeDocument } from "./knowledge/knowledge.store.ts";
export type { KnowledgeSyncReport } from "./knowledge/sync.ts";
export type { CollectionView, KeepRequest, KeepResult, KnowledgeDeps } from "./knowledge/surface.ts";
export type { KnowledgeRefusal, PendingDocument } from "./knowledge/files.ts";
export { collectionIdOf } from "./knowledge/files.ts";
export { docPyIn, officeKind, readOffice, type OfficeReader } from "./knowledge/office.ts";
export { TRAIL_MARK, type Section } from "./knowledge/sections.ts";

const log = createLogger("memory");
export type { SearchHit } from "./search.ts";
export type { Page } from "./reading.ts";

/** Who is speaking, in which chat, to which agent — what every question here starts from. */
export interface Speaker {
  agentId: string;
  gatewayId: string;
  senderId: string;
  chatId: string;
  chatType: ChatType;
  /**
   * What is answered goes to a session that keeps everything it is told: a coding CLI's own call. Nothing there can be
   * for one turn only, so what is one person's own is not brought into a group for it.
   */
  keeps?: true;
}

/** Days looked back when an analysis names no range: a month for a ranking, a quarter for a trend. */
const ANALYZE_WINDOW_DAYS: Record<AnalyzeRequest["intent"], number> = { top: 30, activity: 30, importance: 30, count: 90, dates: 3650 };

/**
 * How long the model before a change is left alone after it failed to embed a query: searches meanwhile rank by the
 * model in use. A quarter of an hour — a provider back up is used again soon, one gone costs a call that often.
 */
const RETRY_BEFORE_MS = 15 * 60_000;

export interface MemoryDeps {
  /** The live config: read on every call, never copied. */
  config: { memory: MemorySection; people: Person[]; daemon: { timezone: string } };
  index: MemoryIndexPort;
  /** The verbatim archive: every message of every chat, whole (`memory-messages.store.ts`). */
  messages: MemoryMessagesPort;
  analytics: MemoryAnalyticsPort;
  state: MemoryStatePort;
  /** The turn and room logs, as memory reads them (boot adapts the stores). */
  source: ActivitySource;
  /** Who has been speaking in a group lately, by sender id — whose profiles its prompt carries. */
  speakersIn?: (gatewayId: string, chatId: string) => string[];
  /** Whether an agent is open to everyone: its reads are then made as nobody, whoever is asking (`public.ts`). */
  publicAgent?: (agentId: string) => boolean;
  vectors?: MemoryVectorPort;
  embed?: (semantic: MemorySemanticSection, texts: string[]) => Promise<number[][] | null>;
  now?: () => number;
  /** The knowledge base (0.8.20): its folder, its index, and who the admins are, by person key. */
  knowledge?: KnowledgeDeps;
  /** What the weekly tidy of tags keeps between its runs (`tidy-weekly.ts`): a row of the daemon's state. */
  tagTidy?: { load(): TagTidyKept; save(kept: TagTidyKept): void };
}

export function createMemory(deps: MemoryDeps) {
  const { config, index, analytics, state } = deps;
  const vault = vaultAt(config.memory.dir);
  const now = deps.now ?? Date.now;
  const timeZone = () => config.daemon.timezone;
  // What is cut into episodes and filed: the archive, which keeps nothing of an open agent's (`archive.ts`).
  const runDeps = (): RunDeps => ({ vault, index, messages: deps.messages, analytics, state, source: deps.source, config, timeZone: timeZone(), now });

  /** The catch-up in flight, if one is: the pass and a person pressing Embed now both start one. */
  let catchingUp: Promise<CatchUpReport | null> | null = null;
  let lastEmbed: { ok: boolean; at: number } | null = null;
  /** Keys whose model last failed to embed a query, and when: not asked again until `RETRY_BEFORE_MS` has passed. */
  const failedBefore = new Map<string, number>();

  function embedder(): Embedder | null {
    const semantic = config.memory.semantic;
    if (!semantic.enabled || !deps.embed || !deps.vectors) return null;
    const embed = deps.embed;
    return {
      model: vectorKey(semantic),
      embed: async (texts) => {
        const vectors = await embed(semantic, texts);
        lastEmbed = { ok: vectors !== null, at: now() };
        return vectors;
      },
    };
  }

  /**
   * The model another vector key names, asked through the provider the key names — what ranks a search while a change of
   * model is caught up. Null for a key that names no size, and for a while after it failed: a provider removed or
   * unreachable would otherwise cost every search a failed call before the model in use answered it.
   */
  function embedderFor(key: string): Embedder | null {
    const named = parseVectorKey(key);
    const embed = deps.embed;
    if (!named || !embed) return null;
    const failed = failedBefore.get(key);
    if (failed !== undefined && now() - failed < RETRY_BEFORE_MS) return null;
    return {
      model: key,
      embed: async (texts) => {
        const vectors = await embed({ ...config.memory.semantic, ...named }, texts);
        if (vectors) failedBefore.delete(key);
        else failedBefore.set(key, now());
        return vectors;
      },
    };
  }

  /** Search by meaning as it stands: the model in use, its vectors, and the model before it while that one still ranks. */
  function semanticNow(): Semantic | null {
    const current = embedder();
    return current && deps.vectors ? { vectors: deps.vectors, embedder: current, embedderFor } : null;
  }

  const isPublic = (speaker: Pick<Speaker, "agentId">) => deps.publicAgent?.(speaker.agentId) === true;
  const liveDeps = () => ({ messages: deps.messages, index, people: config.people, timeZone: timeZone() });
  /** Other chats' talk since their last cut that this speaker may see (`live.ts`): none for an agent open to everyone. */
  const live = (speaker: Speaker): Episode[] => {
    if (isPublic(speaker)) return [];
    try {
      return liveEpisodes(liveDeps(), situate(speaker).audience, now(), memoryChatKey(speaker.gatewayId, speaker.chatId));
    } catch (err) {
      // A turn answers with what memory holds: what other chats said is a part of recall, never the whole of it.
      log.warn("other chats' talk could not be read", { error: String(err) });
      return [];
    }
  };

  /** Who is asking, and what the chat they ask from may see. */
  function situate(speaker: Speaker): { identity: string; person: { key: string; name: string } | null; audience: Audience } {
    if (isPublic(speaker)) return { identity: nobody(speaker.agentId), person: null, audience: publicAudience(speaker.agentId) };
    const sender = { gatewayId: speaker.gatewayId, senderId: speaker.senderId };
    const identity = identityOf(config.people, sender);
    const entry = personOf(config.people, sender);
    const present = speaker.chatType === "dm" ? [] : (deps.speakersIn?.(speaker.gatewayId, speaker.chatId) ?? []).map((senderId) => identityOf(config.people, { gatewayId: speaker.gatewayId, senderId }));
    const audience = audienceOf({ chat: memoryChatKey(speaker.gatewayId, speaker.chatId), chatType: speaker.chatType, person: identity, ...(entry ? { accounts: idsOf(entry) } : {}), present });
    return {
      identity,
      person: entry?.key ? { key: entry.key, name: entry.name } : null,
      // Whose turn it is, from the sender id the platform gave: what a person brings into a group goes by it.
      audience: audience.kind === "group" && !speaker.keeps ? { ...audience, speaker: identity } : audience,
    };
  }

  const archive = createArchive({ store: deps.messages, timeZone, ...(deps.publicAgent ? { publicAgent: deps.publicAgent } : {}) });
  const management = createManagement({ vault, index, messages: deps.messages, analytics, state, ...(deps.vectors ? { vectors: deps.vectors } : {}), config, now, cutAll: () => cutActive(runDeps(), now()) });

  /**
   * One maintenance job at a time — the pass, a reindex, a forget, a tag tidy: each rewrites
   * files the others read. A job waits for the one before it; a tidy, asked for by a person, is refused
   * instead. The smaller writes that run beside a job — deleting a conversation, deciding a proposal, a
   * conversation saved over MCP — are kept from it by the locks of the files they share (`write.ts`,
   * `episodes.ts`, `proposals.ts`), not by waiting for a pass that may take minutes.
   */
  let job: { what: string; done: Promise<unknown> } | null = null;
  /** The day `cutDays` last cut up to the start of: one cut a day. */
  let dayCut: string | null = null;
  async function exclusive<T>(what: string, work: () => Promise<T>): Promise<T> {
    while (job) await job.done.catch(() => undefined);
    const done = work();
    job = { what, done };
    try {
      return await done;
    } finally {
      if (job?.done === done) job = null;
    }
  }
  const tags = createTagTools({ vault, index, analytics, now, busy: () => job?.what ?? null, exclusive, ...(deps.tagTidy ? { kept: deps.tagTidy } : {}), record: (changes) => state.recordChanges(changes) });

  /** `room`, awaited before each batch — `catchUp`. A catch-up already running is joined as it is. */
  async function embedCatchUp(room?: () => Promise<unknown>): Promise<CatchUpReport | null> {
    const semantic = embedder();
    const vectors = deps.vectors;
    if (!semantic || !vectors) return null;
    const knowledge = deps.knowledge;
    catchingUp ??= (async () => {
      try {
        return await catchUp({ index, vectors, embedder: semantic, now, ...(room ? { room } : {}), ...(knowledge ? { sections: () => knowledge.store.embeddable() } : {}) });
      } catch (err) {
        // Said here, once, for every caller: two of them start it in the background and cannot wait to hear. A
        // provider that fails is not this — the embedder says so and the catch-up reports `failed` — but a
        // database or an index that throws was nowhere in the log.
        log.warn("memory embedding catch-up failed", { error: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        catchingUp = null;
      }
    })();
    return await catchingUp;
  }
  /** People's names for their keys, as a collection's `about` lists them: what the model reads is who, not a key. */
  const namesOf = (keys: readonly string[]) => keys.map((key) => config.people.find((person) => person.key === key)?.name ?? key);
  /** Who is asking, as the knowledge base reads it: the agent, and what the chat may see. */
  const who = (speaker: Speaker) => ({ agentId: speaker.agentId, audience: situate(speaker).audience, brings: config.memory.privateInGroups });
  const knowledge = createKnowledge({ ...(deps.knowledge ? { knowledge: deps.knowledge } : {}), now, semantic: semanticNow, embeds: () => embedder() !== null, embedCatchUp });


  return {
    // ─── in a chat ───

    /** What is said, kept as it is said — `archive.ts`. */
    archive,

    recall(speaker: Speaker): Recall {
      // What every chat is given whoever asks (the shared knowledge) is a household's too: an open agent gets the names
      // of the collections it may search, and nothing else.
      if (isPublic(speaker)) return publicRecall(knowledge.usable(who(speaker)).map((collection) => ({ name: collection.settings.name, description: collection.settings.description })));
      const semantic = semanticNow();
      // What other chats it may see said since they were last cut (`live.ts`), under recall's own switches.
      const elsewhere = () => live(speaker).slice(0, LIVE_NAMED).map((episode) => asWaiting(episode, speaker.agentId, timeZone()));
      const recall = recallFor({ index, people: config.people, audience: situate(speaker).audience, agentId: speaker.agentId, recent: config.memory.promptRecent, recall: config.memory.recall, privateInGroups: config.memory.privateInGroups, timeZone: timeZone(), now: now(), elsewhere, ...(semantic ? { vectors: rankingVectors(semantic) } : {}) });
      // The collections it may search here, by name: never their documents. Those that went with the one speaking are
      // said with what else is theirs, apart from what the group's prompt caches.
      const named = (collection: Collection) => ({ name: collection.settings.name, description: collection.settings.description, ...(collection.settings.about.length ? { about: namesOf(collection.settings.about) } : {}) });
      const theirs = knowledge.brought(who(speaker)).map(named);
      const person = situate(speaker).person;
      const own = recall.own ?? (theirs.length && person ? { name: person.name, facts: [] } : undefined);
      return { ...recall, knowledge: knowledge.usable(who(speaker)).map(named), ...(own ? { own: { ...own, ...(theirs.length ? { collections: theirs } : {}) } } : {}) };
    },

    async search(speaker: Speaker, query: { query: string; since?: string; until?: string; people?: string[]; agents?: readonly string[]; limit?: number; kind?: "knowledge" }): Promise<SearchHit[]> {
      const semantic = semanticNow();
      const { kind, ...asked } = { ...query, ...(query.people ? { people: soughtPeople(query.people, isPublic(speaker) ? [] : config.people) } : {}) };
      const scoped = (collection: Collection) => ({ id: collection.id, name: collection.settings.name, about: collection.settings.about });
      const scopes = [...knowledge.usable(who(speaker)).map(scoped), ...knowledge.brought(who(speaker)).map((collection) => ({ ...scoped(collection), own: true as const }))];
      const hits = await searchMemory(
        { index, people: config.people, now, timeZone: timeZone(), ...(semantic ? { semantic } : {}), ...(deps.knowledge ? { knowledge: deps.knowledge.store } : {}) },
        { audience: situate(speaker).audience, ...asked, knowledge: scopes, brings: config.memory.privateInGroups },
      );
      // An open agent's search is of the collections alone, whatever else the index would have matched.
      if (kind === "knowledge" || isPublic(speaker)) return hits.filter((hit) => hit.kind === "section");
      // Asked with no words it is a list, and a list is not cut at ten: every one, up to the most a search gives. Ahead of
      // the index's: what other chats said since their last cut, which the index does not hold yet.
      if (!asked.query.trim()) return [...liveListed(live(speaker), asked, timeZone()), ...hits].slice(0, Math.min(SEARCH_MOST, Math.max(1, Math.floor(asked.limit ?? SEARCH_MOST))));
      // Every word said, in the archive, with the lines it is in (`archive-search.ts`).
      const archived = searchArchive({ ...liveDeps(), now: now() }, { audience: situate(speaker).audience, live: live(speaker), ...asked });
      return withArchive(hits, archived, asked.limit ?? SEARCH_LIMIT);
    },

    /** A knowledge section, or (`#all`) its whole document, if this agent may search its collection here. */
    readKnowledge: (speaker: Speaker, item: string) => {
      const read = knowledge.read(who(speaker), item);
      return "refused" in read ? read : { ...read, about: namesOf(read.about) };
    },

    analyze(speaker: Speaker, request: AnalyzeRequest, range: { since?: string; until?: string; agents?: readonly string[] } = {}): string {
      const since = range.since ?? localTime(now() - ANALYZE_WINDOW_DAYS[request.intent] * 86_400_000, timeZone()).day;
      const filter = {
        scope: scopeOf(situate(speaker).audience),
        since,
        ...(range.until ? { until: range.until } : {}),
        ...(range.agents?.length ? { agents: range.agents } : {}),
      };
      // An open agent looks up nobody's name: an answer that told a known name from an unknown one would list the household.
      return analyze(analytics, filter, request, range.until ? `from ${since} to ${range.until}` : `since ${since}`, { aliases: index.aliases(), people: isPublic(speaker) ? [] : config.people });
    },

    /**
     * One conversation, if this chat may see it, and a page of what was said in it (`reading.ts`): the archive's words,
     * whole. A `live-` id the cut has filed since opens the episode it was filed into.
     */
    async read(speaker: Speaker, id: string, page = 1): Promise<{ episode: Episode; page: Page } | { refused: string }> {
      const live = id.startsWith(LIVE_ID) ? liveConversation(liveDeps(), id) : null;
      const episodeId = live && "filed" in live ? live.filed : id;
      const episode = live && "episode" in live ? live.episode : await readEpisode(vault, episodeId);
      if (!episode || !canSeeEpisode(episode, situate(speaker).audience)) return { refused: `no conversation "${id}" that this chat may see` };
      const rows = live && "rows" in live ? live.rows : deps.messages.ofEpisode(episode.id);
      const read = pageOf(conversationMessages(rows, episode.transcript, config.people, timeZone()), page);
      return read ? { episode, page: read } : { refused: `"${id}" has no page ${page}: page 1 is its first` };
    },

    /**
     * The conversations next to one — one hop over the edges the index already holds: those it links
     * as `related`, then those sharing its people and tags, closest first. Each through the same rule as
     * any episode, so a neighbour this chat may not see is not there. No model call and no vectors, so
     * it works the same on a fresh install (after Basic Memory's `build_context`).
     *
     * `agents` bounds it as it bounds a search: an MCP token names the agents it may read, and a neighbour
     * none of them had is not one of its conversations, whoever took part.
     */
    nearby(speaker: Speaker, episode: Episode, within: { agents?: readonly string[] } = {}, limit = 5): IndexedEpisode[] {
      const scope = scopeOf(situate(speaker).audience);
      const byShared = index.neighbours({ id: episode.id, people: episode.people, tags: episode.tags, since: 0 }, limit * 2).map((hit) => hit.id);
      const order = [...new Set([...episode.related, ...byShared])].filter((id) => id !== episode.id);
      if (order.length === 0) return [];
      const filter = { scope, ids: order, ...(within.agents?.length ? { agents: within.agents } : {}) };
      const visible = new Map(index.episodes(filter, order.length).map((found) => [found.id, found]));
      return order.flatMap((id) => visible.get(id) ?? []).slice(0, limit);
    },

    /** Keep, correct or drop something about the speaker, now — `person` with a `fact` (`own-fact.ts`). */
    async noteAboutSpeaker(speaker: Speaker, change: OwnFactChange): Promise<OwnFactResult> {
      if (isPublic(speaker)) return { refused: PUBLIC_KEEPS_NOTHING };
      return await noteOwnFact({ vault, index, state, now }, { ...situate(speaker), brings: config.memory.privateInGroups }, change);
    },

    /** A conversation a person deleted: its talk in no episode leaves the archive (`conversation-end.ts`). How many messages. */
    forgetTalk(gatewayId: string, chatId: string): number {
      return deps.messages.deleteOutsideEpisodes(memoryChatKey(gatewayId, chatId));
    },

    /** Cut this chat into episodes now — `/new` and `/reset`. */
    async cut(gatewayId: string, chatId: string): Promise<number> {
      return (await cutChat(runDeps(), { gatewayId, chatId }, now())).length;
    },

    // ─── other tools, over MCP ───

    /**
     * The speaker a person is when they reach memory from outside a chat. Built from one of their own
     * `[[people]]` ids, so they are recognised exactly as when they message an agent, and the audience
     * is their DM: what they took part in, nothing more. Null for a key nobody has.
     */
    speakerFor(personKey: string, agentId: string, label: string): Speaker | null {
      const entry = config.people.find((candidate) => candidate.key === personKey);
      if (!entry) return null;
      for (const id of idsOf(entry)) {
        const parts = id.split(":");
        if (parts.length < 2 || parts.some((part) => !part)) continue;
        const [gatewayId, senderId] = parts.length === 2 ? [`${parts[0]}:mcp`, parts[1]!] : [`${parts[0]}:${parts[1]}`, parts.slice(2).join(":")];
        return { agentId, gatewayId, senderId, chatId: `mcp:${label}`, chatType: "dm" };
      }
      return null;
    },

    /** A conversation another tool saves, condensed, as a raw episode filed tonight — `saved.ts`. */
    async saveConversation(request: SaveRequest): Promise<{ saved: string[]; replaced: number } | { refused: string }> {
      return await saveConversation({ vault, index, messages: deps.messages, state, ...(deps.vectors ? { vectors: deps.vectors } : {}), people: config.people, timeZone: timeZone(), now, replaced: management.forgetAnswers }, request);
    },

    // ─── the nightly pass ───

    /** Whether the pass runs at all: `[memory] pass`, which the setup wizard asks about. */
    passing(): boolean {
      return config.memory.pass;
    },

    /** `stop` and `room` are read before each conversation — `runPass`. */
    async pass(ask: PassDeps["ask"], stop?: () => string | null, room?: () => Promise<unknown>): Promise<PassReport> {
      const semantic = semanticNow();
      return await exclusive("the nightly pass", () => runPass({ ...runDeps(), ...(semantic ? { semantic } : {}) }, { ask, ...(stop ? { stop } : {}), ...(room ? { room } : {}) }));
    },

    /** Tags: the list, the tidy and its undo — `memory-tags.ts`. */
    tags,

    /** The pass's own record, kept across restarts — see `memory_pass_runs` in `069_baseline.sql`. */
    passRuns: {
      started: (run: { startedAt: number; day: string; scheduled: boolean }) => state.passStarted(run),
      finished: (id: string, report: unknown) => state.passFinished(id, now(), report),
      lastScheduledDay: () => state.lastScheduledDay(),
      hasScheduledRun: () => state.hasScheduledRun(),
      skipped: (run: { at: number; day: string }) => state.passSkipped(run),
      lastFinished: () => state.lastFinishedRun(),
    },

    /** What waits for the pass, and whether it keeps up with what each agent's conversations bring — `backlog.ts`. */
    backlog(): PassBacklog {
      return passBacklog({ index, state, config, analytics }, now());
    },

    /** Cut every active chat without filing: the pass's first step, taken alone — what a test drives before it files. */
    async cutAll(): Promise<number> {
      return (await cutActive(runDeps(), now())).episodes.length;
    },

    /**
     * The local day's end, as a cut: every chat's talk of the days before today becomes its episodes, with no model,
     * whether or not the nightly pass runs. Once a day, at the first look after midnight, and at the first after a start.
     * How many episodes it made.
     */
    async cutDays(): Promise<number> {
      const today = localTime(now(), timeZone()).day;
      if (dayCut === today) return 0;
      dayCut = today;
      return (await cutActive(runDeps(), startOfLocalDay(now(), timeZone()) - 1)).episodes.length;
    },

    /** The archive filled from what the logs and the vault kept, at the first start that has one — `fill.ts`. */
    fillArchive: (kept: KeptTalk): Promise<FillReport> => fillArchive({ archive, messages: deps.messages, index, vault, people: config.people, timeZone: timeZone() }, kept),

    async sync(): Promise<SyncReport> {
      return await syncIndex(vault, index);
    },

    // ─── the knowledge base (0.8.20) ───

    knowledge: {
      ...knowledge.surface,
      usable: (speaker: Speaker): Collection[] => knowledge.usable(who(speaker)),
      /**
       * What an agent would answer strangers from were it open to everyone, by name: read as its turns then read
       * (`publicAudience`), whether or not it is open now. The Open form lists them: a collection already for everyone,
       * with no agents named, became the public's the moment the first agent was opened, and nothing said so.
       */
      openTo: (agentId: string): string[] => knowledge.usable({ agentId, audience: publicAudience(agentId) }).map((collection) => collection.settings.name),
      /** A kept document's own file, for `send` to send where it is asked from: only what this chat may read. */
      fileOf: (speaker: Speaker, item: string) => knowledge.fileOf(who(speaker), item),
      /** A document kept from this chat (`memory_write` about knowledge): saved, or waiting for an admin's yes. */
      keep: (speaker: Speaker, request: Omit<KeepRequest, "from" | "day"> & { name?: string; where: string }): Promise<KeepResult> => {
        if (isPublic(speaker)) return Promise.resolve({ refused: PUBLIC_KEEPS_NOTHING });
        // Who, as People knows them: in a one-to-one chat a platform's display name is not given to a turn (it is not
        // verified), and the admin asked to approve read "Someone".
        const { name, where, ...rest } = request;
        const chat = { agentId: speaker.agentId, gatewayId: speaker.gatewayId, chatId: speaker.chatId, chatType: speaker.chatType };
        return knowledge.keep(who(speaker), { ...rest, chat, day: localTime(now(), timeZone()).day, from: `${situate(speaker).person?.name ?? name ?? "Someone"}, ${where}` });
      },
      /** What a file already kept is, written from this chat (`memory_write` about knowledge, with `document`): saved, or waiting as a kept document does. */
      note: (speaker: Speaker, request: Omit<NoteRequest, "from" | "chat"> & { name?: string; where: string }): Promise<NoteResult> => {
        if (isPublic(speaker)) return Promise.resolve({ refused: PUBLIC_KEEPS_NOTHING });
        const { name, where, ...rest } = request;
        const chat = { agentId: speaker.agentId, gatewayId: speaker.gatewayId, chatId: speaker.chatId, chatType: speaker.chatType };
        return knowledge.note(who(speaker), { ...rest, chat, from: `${situate(speaker).person?.name ?? name ?? "Someone"}, ${where}` });
      },
    },

    /** Stubs of tags no two episodes share, removed where nobody wrote in them. How many went. */
    async pruneStubs(): Promise<number> {
      return await pruneTagStubs(vault, analytics.tagCounts().counts);
    },

    // ─── search by meaning ───

    /** `room`, awaited before each batch — `catchUp`. A catch-up already running is joined as it is. */
    embedCatchUp,

    /**
     * Where search by meaning stands. `ranking` is there while another model's vectors rank searches — the model before
     * a change, until the one in use has as many — and names it and how many it has.
     */
    semanticStatus(): { enabled: boolean; model: string | null; items: number; running: boolean; reachable: boolean | null; ranking?: { model: string; items: number } } {
      const semantic = embedder();
      if (!semantic || !deps.vectors) return { enabled: false, model: null, items: 0, running: false, reachable: null };
      const ranking = rankingModel(deps.vectors, semantic.model);
      const before = ranking !== semantic.model && embedderFor(ranking) ? { ranking: { model: ranking, items: deps.vectors.count(ranking) } } : {};
      return { enabled: true, model: semantic.model, items: deps.vectors.count(semantic.model), running: catchingUp !== null, reachable: lastEmbed?.ok ?? null, ...before };
    },

    /** Let go of the vectors no search has read for a while — `memory-vectors.store.ts`; the pass's minute look asks. */
    releaseVectors(): void {
      deps.vectors?.release();
    },

    /** What the transcript archive holds — the dashboard shows it beside the archive switch. */
    archiveSize(): { files: number; bytes: number } {
      return archiveSize(vault);
    },

    /** FTS5's check of the keyword index — `nouride doctor` reports it; `reindex` rebuilds a damaged one. */
    indexCheck(): { ok: boolean; detail: string } {
      return deps.index.checkText();
    },

    // ─── the operator ───

    ...management,
    /** The dashboard's graph as it is asked for (`graphShown`): the conversations, the documents alone, or both. */
    graph: (filter: GraphFilter, limit: number, asked: GraphAsked = {}): MemoryGraph =>
      graphShown({ conversations: management.graph, layer: (only) => knowledge.surface.layer(limit, config.people, only), opening: (document) => deps.index.episodesOpening(document), opened: (ids) => deps.index.documentsOpened(ids) }, filter, limit, asked),
    /** What the graph can be filtered by: the conversations' agents, people and tags, and the collections kept. */
    graphFacets: (): MemoryFacets => withCollections(management.graphFacets(), deps.knowledge ? knowledge.surface.collections() : null),
    // The word index is cleared whole and rebuilt from the vault; the documents are not in it, so their words go back after.
    reindex: () =>
      exclusive("a reindex", async () => {
        const report = await management.reindex();
        deps.knowledge?.store.rewriteWords();
        return report;
      }),
    forget: (...args: Parameters<typeof management.forget>) => exclusive("forgetting someone", () => management.forget(...args)),
  };
}

export type Memory = ReturnType<typeof createMemory>;
