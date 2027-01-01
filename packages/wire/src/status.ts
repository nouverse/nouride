/**
 * What the daemon says about itself (`/health`, `/status`, `routes/setup.ts`, `routes/auth.ts`): its health, the setup
 * state, the signed-in account, and every agent.
 */

import type { AgentExternal } from "./external-agents.ts";
import type { ProOff } from "./license.ts";
import type { AgentLook } from "./look.ts";
import type { HelperTrouble } from "./memory.ts";

export interface HealthPayload {
  /** `starting` from the moment the daemon binds its port until its boot is done. */
  status: "starting" | "ok" | "degraded" | "shutting_down";
  /** While starting: what boot is doing — "connecting MCP servers". */
  phase?: string;
  uptime: number;
  version: string;
  /** The event stream's contract version, from 0.7.8 — absent on an older daemon. */
  eventProtocol?: string;
  /**
   * Which build this is — `basic`, `router`, `pro`, or `unknown` for one built from source.
   *
   * Optional because a dashboard can be newer than the daemon it is talking to: an operator
   * who updated the browser tab but not the binary would otherwise see `undefined` rendered.
   */
  edition?: string;
  /** A paired Nouride Box. Absent from a daemon older than the Pro editions, which no Box runs. */
  appliance?: boolean;
  agents: number;
  /** Which install this daemon is, as a hash: what a browser keeps of the chats is one install's alone. */
  install?: string;
  gateways: Record<string, string>;
  issues?: string[];
  /** The packs that did not load, by id — absent when none failed, and from a daemon older than 0.7.11. */
  failedAgents?: string[];
  /**
   * The image name to move to, where this daemon runs in a container under a name that stops getting updates: what
   * the image sets in `NOURIDE_IMAGE_MOVED_TO`. Absent otherwise, and from a daemon older than the rename.
   */
  imageMovedTo?: string;
}

export interface SetupState {
  hasUser: boolean;
  hasProvider: boolean;
  hasAgent: boolean;
  complete: boolean;
  /**
   * The nightly look at the day's chats is asked of a coding app: every agent there is answers through one and names no
   * model of Nouride's. Absent where a model answers it, and from a daemon older than the field.
   */
  nightlyOnCli?: true;
  /**
   * Whether this install has an external identity provider, and what to call it on the button.
   *
   * Optional because a daemon older than the field answers without it, and the login page has to
   * treat that as "no button" rather than as a crash.
   */
  oauth?: { available: boolean; label: string };
  /**
   * The LLM gateway this build carries. `available`: it runs, and `baseUrl` is where (loopback — see
   * `bundled-gateway.ts`). `sharedCredential`: how it came to hold this daemon's admin credential, if it did.
   * `mount`: where its dashboard and API are served through this one; `dashboard`: whether the page can show it.
   *
   * `carried`: the build carries it, on or off — absent from a daemon older than the switch, which offered the gateway
   * only while it ran; then `available` is all there is to go on, and there is no switch to turn. `decidedBy`: the
   * server's environment holds the switch, and the dashboard shows it without being able to move it. `stopping`: it
   * runs, and stops at the next start, the setting being off.
   */
  bundledGateway?: {
    available: boolean;
    baseUrl?: string;
    sharedCredential?: "environment" | "generated";
    mount?: string;
    dashboard?: boolean;
    carried?: boolean;
    decidedBy?: "environment";
    stopping?: boolean;
  };
  /**
   * Whether to draw the password form.
   *
   * Optional, and **absent must read as true**: a daemon older than the setting
   * says nothing, and a login page with neither a form nor a button is
   * unanswerable.
   */
  passwordLogin?: boolean;
}

/**
 * What each role may do.
 *
 * `viewer` is read-only: it can watch, and that is all. `operator` runs the daemon — chat, approvals,
 * agents, files — but cannot create accounts or hand out roles, because the ability to mint an admin is
 * the ability to become one. `admin` is both.
 */
export type UserRole = "admin" | "operator" | "viewer";

/** A device token as the dashboard lists it (`/auth/devices`): never its value, which is shown once by the CLI. */
export interface DeviceTokenView {
  id: string;
  /** What `nouride auth device --name` called it: the app and the machine. */
  label: string;
  /** The account a trade signs in as: the first admin when it was made. */
  userId: string;
  username: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface User {
  id: string;
  username: string;
  /** What to call them. Empty means nobody has said — the agent then uses no name at all. */
  displayName: string;
  role: UserRole;
  createdAt: number;
  updatedAt: number;
  mustChangePassword: boolean;
  lastLoginAt: number | null;
  /** False for an account added by email alone: it signs in through the provider only. */
  hasPassword?: boolean;
}

export interface Principal {
  kind: "token" | "user";
  role: User["role"];
  actor: string;
  user: User | null;
  /**
   * True when the session was traded from a device's token: Nouride Home on the machine Nouride runs on, which signs
   * itself in. The dashboard offers no Sign out there. Absent for a password's session and the control token, and from
   * an older daemon.
   */
  device?: boolean;
  /** Pro is off on this machine, and why: every page says so, to the one admin who still comes in. Absent while it is on. */
  proOff?: ProOff;
}

/** A provider profile and a model on it: one of an agent's fallbacks. */
export interface FallbackPair {
  provider: string;
  model: string;
}

/** An agent and being open to everyone: whether it may be, on what terms, and today's use while it is. */
export interface AgentOpen {
  /** Why it can never be opened, or null when it can: it is the orchestrator, or a coding CLI answers it. */
  never: "orchestrator" | "cli" | null;
  /** Whether its notes hold anything: opening it then takes a second yes, since it may say what they hold. */
  notes: boolean;
  /** The connections it owns, which is where strangers would reach it. */
  connections: string[];
  /**
   * The knowledge collections it would answer strangers from, by name: those for everyone that name it or no agent.
   * Absent from a daemon before 0.8.48.
   */
  collections?: string[];
  /** Its two limits and its own closing sentence, as its pack holds them; null while it has none. */
  limits: { maxDailyTokens: number; maxDailyMessagesPerPerson: number; closedReply: string | null } | null;
  /**
   * While it is open, today in the operator's own day: the tokens it used, with `estimated` true where part of that is
   * the daemon's own count for a provider that reported none; the people who wrote to it; and their answered messages.
   */
  today?: { tokens: number; estimated: boolean; people: number; messages: number };
}

/** One conversation an agent open to everyone had on a connection of its own: a row of its page. */
export interface PublicConversation {
  sessionId: string;
  gatewayId: string;
  chatId: string;
  kind: "private" | "group";
  /** Who began it: their id on the chat app, what it called them where that was kept, and whether they are blocked. */
  sender: { id: string; name: string | null; blocked: boolean } | null;
  /** The first thing asked in it. */
  title: string;
  updatedAt: number;
}

/** What `GET /agents/:id/public` answers: its conversations with the public, newest first, a page at a time. */
export interface AgentPublic {
  conversations: PublicConversation[];
  total: number;
  /** The cursor for the next page, or absent on the last. */
  nextBefore?: number;
}

export interface AgentSummary {
  id: string;
  displayName: string;
  /** What it is for, as its peers read it — the `Headline:` line of its IDENTITY.md. Absent from a daemon before 0.7.18. */
  headline?: string | null;
  enabled: boolean;
  state: string;
  /** What it is doing now, and why it could not work if asked. Absent from a daemon before 0.7.18. */
  activity?: {
    activity: "waiting" | "working" | "asleep" | "idle";
    working: { gatewayId: string; chatId: string }[];
    jobs: number;
    /** Missions at work, and missions waiting for a person (0.8.15); absent from an older daemon. */
    missions?: number;
    missionsWaiting?: number;
    /** Missions somebody paused, which wait on nobody; absent from an older daemon. */
    missionsPaused?: number;
    waiting: number;
    unavailable: string | null;
    /** When the oldest of its running turns began and when its last turn ended, in milliseconds; absent from an older daemon. */
    workingSince?: number | null;
    lastWorkedAt?: number | null;
  };
  provider: string;
  model: string;
  /** Who answers when the model cannot, in order; empty for none. Absent from a daemon before 0.8.0. */
  fallbacks?: FallbackPair[];
  /**
   * How long its model thinks: `[llm] effort`, else `[llm.defaults] effort`, null for neither; and the install's
   * `[llm.defaults] effort`, which "default" follows. Absent from a daemon before 0.8.17.
   */
  effort?: string | null;
  effortDefault?: string | null;
  /**
   * Its small and high tiers: the pack's own (`own`, null when it inherits) and what it inherits — the install's on
   * the install's provider, else its own model. Absent from a daemon before 0.8.0.
   */
  tiers?: Record<"small" | "high", { own: string | null; inherits: string; /** Its effort: the pack's own (null inherits), what it inherits (the install's for the tier, else its own `effort`), and the install's for the tier alone (`install`, null where none is set). Absent from an older daemon. */ effort?: { own: string | null; inherits: string | null; install?: string | null } }>;
  /** What its turns are budgeted at, and where that number comes from. Absent from a daemon before 0.7.13. */
  contextWindow?: { tokens: number; source: "pack" | "gateway" | "catalog" | "table" | "default" };
  /**
   * Its prompt and tools against its model's window, in tokens, as its last turn measured them: what a request may use
   * (`usable`), the prompt, the tool schemas, the room kept for a reply, and what is left for the conversation.
   * `refused`: the window is known and leaves too little, so its turns are refused. `compact`: the numbers are the
   * compact profile's, which its turns run on because the whole prompt left this window no room (absent from a daemon
   * that has none). Absent before its first turn since the daemon started, and from an older daemon.
   */
  windowFit?: { model: string; usable: number; prompt: number; tools: number; reply: number; room: number; refused: boolean; compact?: boolean };
  tools: string[];
  /** The pack says every tool (`*`): `tools` spells this release's out, and a later one's come on too. Absent before. */
  everyTool?: boolean;
  /** Tools this daemon offers that the agent's picked list was never shown with: marked new on its Tools tab until it saves. */
  newTools?: string[];
  /** What the pack says. `per-person` means each person's own setting decides. */
  approvals: "per-person" | "careful" | "balanced" | "trusted";
  /** Whether its connections take new senders; `follow` defers to the daemon. Absent from an older daemon. */
  access?: "follow" | "pair" | "allowlist" | "open";
  /** What its page needs to open it to everyone, and what strangers used of it today. Absent from an older daemon. */
  open?: AgentOpen;
  /** Whether, as the orchestrator, it installs the programs every agent runs (0.8.0). Absent before. */
  sharedTools?: boolean;
  /** Its second look (0.8.0): the pack's own `model_guard` or null, and the daemon's. Absent before. */
  secondLook?: { own: string | null; install: string };
  /** This agent's own tool budget, or null when it follows the daemon's. */
  maxToolIterations?: number | null;
  /** Seconds this pack pins, or null when it follows the daemon's clock. */
  maxTurnSeconds?: number | null;
  jobQuietAfterMinutes?: number | null;
  /** Helpers it may have working in the background at once, or null when it follows the daemon's. Absent before 0.7.15. */
  maxBackgroundHelpers?: number | null;
  /** Missions it may have working at once, or null when it follows the daemon's. Absent before 0.8.11. */
  missionsPerAgent?: number | null;
  /** An external agent's coding CLI and the profile it is signed in on (0.8.1). Absent for any other agent. */
  external?: AgentExternal;
  /** The parts of its cat in the Office its pack picks (0.8.1); the rest come from its id. */
  look?: AgentLook;
}

export interface StatusPayload {
  status: string;
  uptime: number;
  configSource: string | null;
  dataDir: string;
  /** The address its people open it at, with no slash at its end; null where none is set. Absent from an older daemon. */
  publicUrl?: string | null;
  /** Who answers a message that names no agent, and is the front desk of rooms (`[daemon] orchestrator`). */
  orchestrator: string | null;
  /**
   * The agents the account that asked pinned, in its order, and how many it may: with the orchestrator, the office's
   * seats. None for the control token, which is no account's.
   */
  pins: { ids: string[]; limit: number };
  /** As that account's lists have them: the orchestrator, those it pinned in their order, then the rest A to Z by name. */
  agents: AgentSummary[];
  /** `waiting`: why one that is not connected yet waits, as a sentence, where it said. */
  gateways: { id: string; platform: string; status: string; waiting?: string }[];
  /** What the helper model's work ran into in the last 24 h — none is none. Absent from a daemon before 0.7.25. */
  helpers?: HelperTrouble[];
  /**
   * How much work runs at once: the machine in words, and the helpers each agent may have in the background
   * and the missions on the box, each with whether nobody set it (`auto`), so the machine decided, and how many
   * missions the machine has room for. Absent before.
   */
  atOnce?: { machine: string; helpers: { limit: number; auto: boolean }; missions: { limit: number; auto: boolean; room: number } };
}

export interface FileSummary {
  name: string;
  label: string;
  description: string;
  exists: boolean;
  bytes: number;
  modifiedAt: number | null;
  /**
   * For the agent's own notes (`MEMORY.md`), in characters: how long they are, the ceiling the agent's own writes are
   * held to, and the length past which each of its writes says how close the file is. Absent on every other file, and
   * from a daemon that does not hold the file to one.
   */
  ceiling?: { chars: number; limit: number; nearAt: number };
}
