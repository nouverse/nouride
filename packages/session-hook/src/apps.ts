/**
 * The apps whose sessions can be saved automatically, and what is each one's own: where a profile of it is, which file
 * there holds its hooks, and what it calls them. The rest is one part for all of them (`program/`).
 *
 * Built only on what an app documents: these events, and the words each brings along. The file an app keeps a session in
 * is not read, though both name it to a hook: Codex says that it "isn't a stable interface for hooks and may change over
 * time" (https://learn.chatgpt.com/docs/hooks), and Claude Code that it is written later than its hooks run
 * (https://code.claude.com/docs/en/hooks).
 */

/** What is done for an app's event: a session begins, its person wrote, the app answered, the session is over. */
export type Moment = "start" | "prompt" | "reply" | "end";
export const MOMENTS: readonly Moment[] = ["start", "prompt", "reply", "end"];

/** One of an app's events, and how it is asked to call us: for how many seconds at most, and whether it waits for us. */
export interface AppEvent {
  name: string;
  seconds: number;
  inBackground?: true;
}

export interface HookApp {
  /** Its card on the Connected apps page, and what the address of its command names it by. */
  id: string;
  name: string;
  /** What it calls itself to a server it connects to: one that was connected as "another app" is known by it. */
  labels: readonly string[];
  /** The variable that names a profile's folder, and that folder without it, under the person's own. */
  variable: string;
  folder: string;
  /** The file in it that holds its hooks, by the event's name under `hooks`. */
  file: string;
  events: Readonly<Record<Moment, AppEvent>>;
  /** What its person still has to do there before it runs a hook, a sentence for each. */
  then: readonly string[];
}

export const HOOK_APPS: readonly HookApp[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    labels: ["claude_code"],
    variable: "CLAUDE_CONFIG_DIR",
    folder: ".claude",
    file: "settings.json",
    // A reply is waited for: an app that is run for one question ends with it, and what runs beside it then.
    events: { start: { name: "SessionStart", seconds: 10 }, prompt: { name: "UserPromptSubmit", seconds: 10, inBackground: true }, reply: { name: "Stop", seconds: 10 }, end: { name: "SessionEnd", seconds: 5 } },
    then: [],
  },
  {
    id: "codex",
    name: "Codex",
    labels: ["codex", "codex_mcp_client"],
    variable: "CODEX_HOME",
    folder: ".codex",
    file: "hooks.json",
    // Three seconds is the most it gives a session's end.
    events: { start: { name: "SessionStart", seconds: 10 }, prompt: { name: "UserPromptSubmit", seconds: 10 }, reply: { name: "Stop", seconds: 10 }, end: { name: "SessionEnd", seconds: 3 } },
    then: ["Codex runs a new hook only once you trust it. Open Codex and trust the four that Nouride added. If it does not ask, enter /hooks."],
  },
];

/** The most characters of one save. Nouride makes it shorter by itself where it holds less. */
export const LONGEST_SAVE = 12_000;

export interface SaidTurn {
  role: "user" | "assistant";
  text: string;
  /** When it was said, by the clock of the computer it was said on. */
  at: number;
}

const fieldsOf = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;

export function isSaid(value: unknown): value is SaidTurn {
  const { role, text, at } = fieldsOf(value);
  return (role === "user" || role === "assistant") && typeof text === "string" && Number.isFinite(at);
}

/** What is sent of a session: one stretch of it (`program/record.ts`), which takes the place of what was sent of that one before. */
export interface SessionSent {
  session: string;
  /** The minute it began: `202612302215`. */
  stretch: string;
  turns: SaidTurn[];
}

export function isSent(value: unknown): value is SessionSent {
  const { session, stretch, turns } = fieldsOf(value);
  return typeof session === "string" && /\w/.test(session) && typeof stretch === "string" && /^\d{12}$/.test(stretch) && Array.isArray(turns) && turns.every(isSaid);
}

/**
 * What the server answers a key that opens nothing any more, beside the status 410: with it the hook takes itself out.
 * Whatever else answers there, a proxy or a hotel's sign-in page, does not say it.
 */
export const OVER = "session-hook-over";
