/**
 * Codex, through OpenAI's ACP connector, `codex-acp`, which carries Codex itself.
 */

import { QUOTA_EXCEEDED } from "../protocol.ts";
import type { CliRow, CliUse, UseWindow } from "./row.ts";
import { field, numberOf, percent, timeOf } from "./read.ts";

/**
 * OpenAI's answer for a ChatGPT plan's Codex use (`/backend-api/wham/usage`, what Codex's own status reads): the short
 * window and the weekly one, each's share used and its end, and whether credits beyond them are left.
 */
export function codexUse(answer: unknown): CliUse | null {
  const limit = field(answer, "rate_limit");
  const window = (value: unknown): UseWindow | null => {
    const used = numberOf(field(value, "used_percent"));
    if (used === null) return null;
    const seconds = numberOf(field(value, "limit_window_seconds"));
    return { usedPercent: percent(used), minutes: seconds === null ? null : Math.round(seconds / 60), resetsAt: timeOf(field(value, "reset_at")) };
  };
  const windows = [window(field(limit, "primary_window")), window(field(limit, "secondary_window"))].filter((one): one is UseWindow => one !== null);
  if (windows.length === 0) return null;
  const credits = field(answer, "credits", "has_credits");
  return { limits: [{ id: "codex", label: "Codex", windows }], ...(typeof credits === "boolean" ? { creditsLeft: credits } : {}) };
}

export const codex: CliRow = {
  id: "codex",
  name: "Codex",
  maker: "OpenAI",
  terms: "https://openai.com/policies/terms-of-use/",
  command: "codex-acp",
  args: [],
  install: "npm i -g @agentclientprotocol/codex-acp (it carries Codex itself)",
  package: "@agentclientprotocol/codex-acp",
  // 2.3.0 on the box, and 2.5.0 the e2e VM's Codex, each the version there on 2026-11-08.
  // 2.6.0 on the box since: its handshake check passed, and an agent on it answered a turn and one that ran a command.
  tested: { lowest: "2.3.0", highest: "2.6.0" },
  carries: { name: "Codex", package: "@openai/codex", field: "version" },
  versionArgs: ["--version"],
  // The folder must exist before it starts, or the handshake itself fails.
  profileEnv: "CODEX_HOME",
  profileFiles: { "config.toml": 'check_for_update_on_startup = false\ncli_auth_credentials_store = "file"\n' },
  // How long its command tool waits before it tells its model that a command still runs: past what a person is given to
  // answer. After its own thirty seconds a yes came too late for the model: the command ran, and half the time Codex
  // answered that it still waited for permission. Merged into each session's settings, known to every version since 2.3.0.
  env: { CODEX_CONFIG: JSON.stringify({ features: { code_mode: { default_exec_yield_time_ms: 330_000 } } }) },
  // On the two that ask, a mode in which Codex asks the person. Its `agent` mode ("Auto review") is not one: a model of
  // Codex's own answers there, and it let a delete outside the agent's folder run with nobody asked.
  modes: { folder: "agent-full-access", risky: "workspace-write", all: "read-only" },
  // `workspace-write` and `read-only` run each command in Codex's bubblewrap sandbox; `agent-full-access` runs it without one.
  ownSandbox: ["risky", "all"],
  // Codex's own `sandbox` command, through the connector's `cli`. One that does not take a command as it is fails the
  // try, and the kernel's answer stands.
  ownSandboxTry: ["cli", "sandbox", "true"],
  // In the words of its own command tool, which takes a request for escalated permissions with a line saying why.
  ownSandboxSays:
    "Your commands run in Codex's own sandbox on this level: it has no network, and a command writes at most in the folder you work in and in /tmp, " +
    "not in your other folders or the one every agent shares. " +
    "When a command needs the network or writes elsewhere, or failed for want of either, run it again asking for escalated permissions for that one command, with a line saying why: " +
    "the person is asked, and it runs on their yes. Do that before you say something could not be reached or done.",
  steering: true,
  // Its transport's own warnings, passed on as the agent's words above its answer, and as the chat's preview line.
  notice: /^\s*(?:Warning: )?(?:Falling back from WebSockets to HTTPS transport|stream disconnected before completion)[^\n]*(?:\n|$)/,
  instructionFile: "AGENTS.md",
  // A person's own override file beside it is read in its place, as Codex's documentation says.
  profileInstructionFile: "AGENTS.md",
  // CODEX_HOME/skills: its user skills (its own binary reads them there, 0.164); its `.system` folder is its own.
  skillsDir: "skills",
  // Its own web search, the one tool it reads the web with, comes as a call with no tool's name, of the protocol's kind
  // `search`, titled "Web search": the kind is then all the call is named by. It searches files with commands.
  fetches: ["search"],
  // A link and a one-time code; device-code sign-in has to be switched on in the ChatGPT account's security settings.
  login: ["cli", "login", "--device-auth"],
  loginNote: "Signs in with ChatGPT. Turn on device-code sign-in in your ChatGPT security settings first.",
  // The account's use at any time, asked of OpenAI with the profile's own sign-in and its account.
  // Its ChatGPT sign-in, `codex login` writes in CODEX_HOME.
  signInFiles: ["auth.json"],
  // codex-acp 2.17.0 refuses the prompt with the protocol's own code, and says when the limit ends where Codex told it
  // the plan is used up; else it says nothing, and the account's use, read below, does. Seen against a stand-in of
  // OpenAI's API, not on a spent account. Read in 2.6.0's own code: an internal error whose data carries Codex's
  // `usageLimitExceeded`. Its `rateLimitExceeded` is a moment's rate limit, not the plan's, and is left as any failure.
  limit: { code: QUOTA_EXCEEDED, key: "codexErrorInfo", value: "usageLimitExceeded", resets: "resetsAt" },
  readUse: {
    kind: "http",
    method: "GET",
    url: "https://chatgpt.com/backend-api/wham/usage",
    token: [{ file: "auth.json", path: ["tokens", "access_token"] }],
    fileHeaders: { "ChatGPT-Account-Id": { file: "auth.json", path: ["tokens", "account_id"] } },
    parse: (answer) => codexUse(answer),
  },
};
