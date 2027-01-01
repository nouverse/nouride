/**
 * Memory (`routes/memory.ts` and its siblings; what memory does: `docs/SPEC.md` §12): its settings, people, episodes,
 * the graph, the nightly pass and what it changed.
 */

/** What the nightly pass may do to a profile. */
export type FactsMode = "auto" | "ask" | "off";

export interface MemorySettings {
  pass: boolean;
  passAt: string;
  passPerNight: number;
  /** Tokens the pass may use in one night, every agent's together; 0 sets no limit of its own. */
  passMaxTokens: number;
  passProvider: string;
  passModel: string;
  maxAttempts: number;
  facts: FactsMode;
  /** Whether the nightly pass proposes shared knowledge. Each proposal still waits for a person. */
  proposeShared: boolean;
  /** Whether tags are tidied once a week by themselves. Absent from a daemon before it was a setting: nothing tidied them. */
  tidyTags?: boolean;
  /** What that tidy does with the groups the model proposes: folded at once, or kept to be seen first. */
  tidyTagsProposals?: "apply" | "review";
  promptRecent: number;
  /** Whether what is remembered goes into each prompt. A person's own `recall` wins. */
  recall: boolean;
  /** Whether a person's own facts are read in a group on the turns they are the one speaking. Absent from a daemon before this was a setting: on. */
  privateInGroups?: boolean;
  transcriptDays: number;
  archive: boolean;
  semantic: { enabled: boolean; provider: string; model: string; dimensions: number };
  /**
   * `[llm.context] summary_model`, read-only: a config value, never saved from here. Set, long conversations are
   * summarized with it rather than the pass's model; empty when unset. Absent from a daemon before 0.7.26.
   */
  summaryModel?: string;
}

/** Which helper's work had trouble: `compaction` and `memory pass` failed; `fallback` is a helper model an agent's own stood in for. */
export type HelperJob = "compaction" | "memory pass" | "fallback";

/**
 * A call Nouride makes around one agent's turns, where it could not be answered for a reason that will not pass by
 * itself (`modules/llm/side-trouble.ts` on the daemon): the quick reply to a message sent while it works, an image
 * read, a skill learned or reviewed, a side question, a conversation's name.
 */
export type SideJob = "steering reply" | "image" | "learning" | "side question" | "name";

/**
 * One kind of trouble with the helper model's work, from `/status` (`helpers`): the newest line of it, and how many in
 * the last 24 h. The same list `nouride doctor` reads (`modules/llm/helper-trouble.ts` on the daemon).
 */
export interface HelperTrouble {
  /**
   * `compaction` and `memory pass` failed; `fallback` is a helper model each agent's own model stood in for. A side
   * job is one agent's (`agentId`), and is said on that agent's page.
   */
  job: HelperJob | SideJob;
  /** The agent whose side job it is. Absent for the install's own three. */
  agentId?: string;
  /** Times in the last 24 h — for a fallback, hours: it is said once an hour. */
  count: number;
  /** The model the last one was asked of, `profile/model` where the line names the profile. */
  model: string;
  /** The last one's error, shortened: the provider's own words. */
  last: string;
  at: number;
}

export type SettingsPatch = Partial<Omit<MemorySettings, "semantic" | "summaryModel">> & { semantic?: Partial<MemorySettings["semantic"]> };

export interface PersonSummary {
  key: string;
  name: string;
  facts: number;
  /** Their own setting, when it overrides `facts` in the memory settings. */
  factsMode?: FactsMode;
  /** Their own setting, when it overrides `recall` in the memory settings. */
  recall?: boolean;
  updatedAt: number | null;
}

/** A profile, or `shared.md` when `subject` is `shared`. */
export interface MemoryDocument {
  subject: string;
  path: string;
  exists: boolean;
  content: string;
  /** Earlier versions, newest first. */
  versions: string[];
}

export type EpisodeStatus = "raw" | "summarized" | "compacted";

export interface EpisodeSummary {
  id: string;
  status: EpisodeStatus;
  kind: "dm" | "group" | "archive";
  chat: string;
  day: string;
  startedAt: number;
  endedAt: number;
  importance?: number;
  summary?: string;
  /** The first thing a person said, a line long; shown until there is a summary. */
  preview?: string;
  agents: string[];
  participants: string[];
  mentions: string[];
  tags: string[];
  related: string[];
}

export interface Episode {
  id: string;
  status: EpisodeStatus;
  kind: "dm" | "group" | "archive";
  chat: string;
  started: string;
  ended: string;
  day: string;
  agents: string[];
  people: string[];
  mentions: string[];
  group?: string;
  tags: string[];
  importance?: number;
  related: string[];
  summary?: string;
  transcript: string;
}

export interface EpisodeFilter {
  q?: string;
  agent?: string;
  person?: string;
  tag?: string;
  since?: string;
  until?: string;
  status?: EpisodeStatus;
  limit?: number;
}

/** `collection` and `document` are the knowledge layer's (0.8.20), there when it was asked for. */
export type GraphNodeKind = "episode" | "person" | "tag" | "agent" | "collection" | "document";

/**
 * One node of the memory graph — ids are prefixed by kind: `e:`, `p:`, `t:`, `a:`, and the knowledge layer's `c:` and
 * `d:<collection>/<path>`, a collection's id holding no `/`.
 */
export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  degree: number;
  day?: string;
  importance?: number;
}

export interface GraphLink {
  source: string;
  target: string;
  /**
   * The knowledge layer's: a document in its `collection`, a `link` between two, one `about` a person, two `similar` in
   * meaning, a conversation that `opened` a document, and a document's `tag` (0.8.23).
   */
  kind: "agent" | "participant" | "mention" | "tag" | "related" | "collection" | "link" | "about" | "similar" | "opened";
}

export interface MemoryGraph {
  nodes: GraphNode[];
  links: GraphLink[];
  /** Conversations shown, and how many the filter matched. */
  episodes: number;
  total: number;
  /** With the knowledge layer: documents shown, how many could be, and whether lines by meaning could be drawn. */
  knowledge?: { documents: number; total: number; byMeaning: boolean };
}

/** What the graph is asked to show: the conversations, the knowledge base's documents alone, or both. */
export type GraphShow = "conversations" | "documents" | "both";

/** Several of one kind match any of them; different kinds must all match. */
export interface GraphFilter {
  agents?: string[];
  people?: string[];
  /** Conversations with any of these tags, and, where documents are shown, documents with any of them. */
  tags?: string[];
  since?: string;
  limit?: number;
  /** Conversations where it is left out. */
  show?: GraphShow;
  /** Where documents are shown: only those of these collections. */
  collections?: string[];
  /** "Only this" on a document, as `<collection>/<path>`: it, the documents a link joins it to, and the conversations that opened it. */
  document?: string;
}

export interface Facet {
  value: string;
  count: number;
}

/** What the graph can be filtered by, across the whole vault, with how many conversations have each. */
export interface MemoryFacets {
  agents: Facet[];
  people: (Facet & { label: string })[];
  tags: Facet[];
  /** The collections kept, each by its name, with how many documents it holds; absent without a knowledge base. */
  collections?: (Facet & { label: string })[];
}

export type FactOperation = { op: "add"; section: string; text: string } | { op: "update"; n: number; text: string } | { op: "remove"; n: number };

/** What waits for a person on the Proposals list, told apart by `why`. */
export type Proposal = ProposedChange | Disagreement | OldPlan;

/** A change the pass proposed: applied or not. */
export interface ProposedChange {
  id: string;
  createdAt: number;
  /** When a later conversation revised it; `episode` is then that conversation. */
  revisedAt?: number;
  episode: string;
  subject: string;
  operation: FactOperation;
  current?: string;
  /** `app`: a connected app wrote what it came from, so it waits even where facts are kept at once. */
  why: "shared" | "review" | "app";
}

/** A fact as the list shows it. `day`: when it was learned or last heard of; `waiting`: not kept yet, and why it waits. */
export interface AskedFact {
  text: string;
  section: string;
  day?: string;
  episode?: string;
  waiting?: ProposedChange["why"];
}

/** Two facts that cannot both be true, the one learned first before the other: which holds is a person's to say. */
export interface Disagreement {
  id: string;
  subject: string;
  why: "doubt";
  facts: [AskedFact, AskedFact];
}

/** A plan with no end that nobody has spoken of for long: still true, or removed. */
export interface OldPlan {
  id: string;
  subject: string;
  why: "plan";
  fact: AskedFact;
}

/** What an answer came to: `applied` where it changed what is kept. */
export interface ProposalDecision {
  id: string;
  status: "applied" | "denied";
  subject: string;
}

/** An answer taken back: what it changed is as it was, and its question waits again. */
export interface ProposalUndone {
  id: string;
  subject: string;
}

export interface PassReport {
  cut: number;
  filed: number;
  failed: { episode: string; reason: string }[];
  /** What the run passed over and went on without: a file it could not read, a chat or a day hub it could not write. Absent in runs from before 0.7.9. */
  problems?: { what: string; problem: string }[];
  applied: number;
  proposed: number;
  dropped: number;
  /** Profiles tidied because they outgrew what is shown of them. */
  tidied: number;
  compacted: number;
  /** Transcripts given back from the archive while they are kept forever. Absent in runs from before. */
  restored?: number;
  waiting: number;
  stopped?: string;
  /** What the pass's own calls used, in tokens; `estimated` when a provider reported none. Absent before 0.7.12. */
  spent?: { tokens: number; estimated: boolean };
  /** What the tag gate did that night. Absent in runs from before 0.7. */
  tags?: { reused: number; folded: number; created: number; dropped: number; stubsRemoved: number };
  /** Each tag the night coined, with the known tag the model judged nearest — the morning review. */
  newTags?: { tag: string; episode: string; closest?: string }[];
}

/** One change a tag tidy can make — `modules/memory/tidy.ts` on the daemon. */
export interface TagTidyChange {
  id: string;
  kind: "merge" | "trim" | "cap";
  from: string[];
  into?: string;
  episodes: number;
  why: string;
  reason?: string;
}

export interface TagTidyPlan {
  changes: TagTidyChange[];
  tags: number;
  once: number;
  /** `byItself`: the weekly tidy ran it, not a person. */
  last: { at: string; changes: number; episodes: number; byItself?: true } | null;
  /** Groups the weekly tidy's model proposed and did not apply: they wait here to be seen. Absent when none waits. */
  waiting?: { at: number; changes: TagTidyChange[] };
}

/**
 * Whether the nightly pass keeps up — `modules/memory/backlog.ts` on the daemon. `perDay` is each agent's conversations a
 * day, averaged over `days`; `enough` the conversations per night that would file what waits within a week, or null when
 * the count set already does.
 */
export interface PassBacklog {
  waiting: number;
  oldest: string | null;
  perNight: number;
  days: number;
  agents: { agent: string; waiting: number; perDay: number }[];
  behind: string[];
  enough: number | null;
}

export interface MemoryStatus {
  pass: {
    enabled: boolean;
    at: string;
    timeZone: string;
    running: boolean;
    /** When the run going on now started. Absent from daemons before 0.7.27. */
    runningSince?: number;
    lastDay: string | null;
    /** `startedAt` and `scheduled` (the night's, not one run by hand) are absent from daemons before 0.7.27. */
    lastRun: (Omit<PassReport, "failed"> & { failed: number; finishedAt: number; startedAt?: number; scheduled?: boolean }) | null;
    /** The next scheduled run; `due` once its time has passed and it waits for running turns. Absent before 0.7.27. */
    next?: { at: number; due: boolean } | null;
  } | null;
  waiting: number;
  /** Absent from daemons before 0.7.12. */
  backlog?: PassBacklog;
  failed: number;
  /**
   * `ranking`, while another model's vectors rank searches: the model before a change, until the one in use has as
   * many. Absent from daemons before 0.7.12.
   */
  semantic: { enabled: boolean; model: string | null; items: number; running: boolean; reachable: boolean | null; ranking?: { model: string; items: number } };
  /** Transcripts kept compressed under `archive/`. */
  archive: { files: number; bytes: number };
  /** FTS5's own check of the keyword index. Absent from daemons before 0.7. */
  index?: { ok: boolean; detail: string };
}

export type ChangeKind = "added" | "updated" | "removed" | "merged";

export type ChangeCause = "pass" | "consolidation" | "agent" | "approval" | "tidy";

/** One thing memory changed, and why. */
export interface MemoryChange {
  at: number;
  /** A person key, or `shared`. */
  subject: string;
  change: ChangeKind;
  text: string;
  /** An update's old text; a merge's facts, one per line. */
  previous?: string;
  source?: string;
  cause: ChangeCause;
  /** Kept from a conversation its subject was not in: what someone else said about them. */
  secondhand?: true;
}

export interface FailedEpisode {
  episodeId: string;
  attempts: number;
  lastError: string | null;
}

export interface ForgetReport {
  /** Who was forgotten, by key, and how: rewritten out of what mentions them, or only their name hidden. */
  person: string;
  mode: "forget" | "anonymize";
  episodesDeleted: number;
  factsRemoved: number;
  /** Other people's facts that named them and now do not; and those left, which hold the name in small letters alone, as a word is written. */
  factsChanged: number;
  factsLeft: number;
  /** Other people's conversations left with the name in small letters, where it is an ordinary word as well. */
  episodesLeft: number;
  summariesRewritten: number;
  summariesAnonymized: number;
  flagged: string[];
  /** Conversations whose archived transcript could not be read, and so still names them. Absent before 0.7.9. */
  unreadable?: string[];
  proposals: number;
}

export interface AgentNotes {
  id: string;
  name: string;
  bytes: number;
  updatedAt: number | null;
}
