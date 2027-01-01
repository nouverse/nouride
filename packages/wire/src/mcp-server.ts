/**
 * Nouride as an MCP server (`routes/mcp-server.ts`): switched on and off, and its tokens.
 */

/**
 * What a token may do: ask agents, see missions and draft one, start one, see automations, answer approvals, read
 * memory, save conversations to it, have its app's sessions saved automatically (for a `McpSessionApp`), read personas;
 * run commands as its agents, change this install's settings, use saved secrets by name. Which of them are an admin's
 * app's alone, `McpServerView` says.
 */
export type McpScope = "agents" | "missions" | "missions:start" | "schedules" | "approvals" | "memory" | "memory:write" | "sessions" | "personas" | "exec" | "admin" | "secrets";

/**
 * What a connected app does for the person it acts for, by their account here: `acts` as far as it is allowed, `reads`
 * and no more, as that account may, or nothing: while the account is not let in (`out`), and once it is `gone`.
 */
export type McpStanding = "acts" | "reads" | "out" | "gone";

export interface McpTokenView {
  id: string;
  /** The `[[people]]` key it belongs to. */
  person: string;
  agents: string[];
  scopes: McpScope[];
  /** The client it was made for — `claude_code`, `zed`. */
  label: string;
  createdAt: number;
  lastUsedAt: number | null;
  /** When it stops working; null for one that never does. This and what follows are absent from an older daemon. */
  expiresAt?: number | null;
  /** How many days it was given; null for one that never ends. */
  lastsDays?: number | null;
  /** Which app's card it was connected from; null for one made on the command line. */
  app?: string | null;
  /** What it is listed as; null until the app's first call says what it is called. */
  name?: string | null;
  /** It is being set up again: given a new key that no call has carried yet, or not signed in to anew. What its app holds works until then. */
  renewing?: boolean;
  /** Its app signs in by itself, and an admin says yes to it in the browser: there is no key to put in it. */
  signsIn?: boolean;
  standing?: McpStanding;
  /** Its app's sessions can be saved automatically, whether or not they are (`scopes`): null or absent for any other app. */
  sessions?: McpSessions | null;
}

/** An app whose sessions can be saved automatically, by a hook that one command puts into a profile of it. */
export interface McpSessionApp {
  /** Its card. */
  id: string;
  name: string;
  /** Where a profile of it is, under its person's own folder, and the variable that names another one. */
  folder: string;
  variable: string;
  /** What its person still does there once the command has run, a sentence for each. */
  then: string[];
}

/** How the saving goes, by what was heard from the computers its command was run on: null where nothing was. */
export interface McpSessions {
  /** The `McpSessionApp` it is, by its id. */
  app: string;
  /** The last command made for it was not run yet. */
  waiting: boolean;
  usedAt: number | null;
  savedAt: number | null;
}

/** All that is connected, and what is said here of the people an app can act for: each of them by their key. */
export interface McpServerView {
  /** Whether any app is let in now. */
  enabled: boolean;
  tokens: McpTokenView[];
  /** This and what follows are absent from a daemon older than the page: it takes none of what that page sends to connect one. */
  admins?: string[];
  /** What an app may do only while it acts for one of `admins`. */
  adminScopes?: McpScope[];
  /** How an app connected for them now would stand, of those for whom it would do less than it is allowed. */
  stands?: Record<string, McpStanding>;
  /** This install's site for an app that comes in from the internet, where it has one. */
  outside?: string | null;
  sessionApps?: McpSessionApp[];
}

/** The key one more computer saves an app's sessions by: in this answer, and in none after it. */
export interface McpSessionKeyMade {
  value: string;
}

/** An app that signs in by itself, asking to be let in: nobody but itself says that this is its name. */
export interface McpSignInAsked {
  /** Empty where it gave none. */
  name: string;
  /** The site its answer goes to; null for a program on the reader's own computer. */
  host: string | null;
  /** The connections it was let in to before, by their ids, the newest first. */
  before: string[];
}

/** A connection with what its app is given: a key, whose `value` is in this answer and in none after it, or none (`signsIn`). */
export interface McpKeyMade {
  token: McpTokenView;
  value: string | null;
  /** Whether any app is let in now. */
  enabled: boolean;
}
