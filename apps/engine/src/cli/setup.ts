/**
 * `nouride setup` — turn an empty directory into a working install.
 *
 * The dashboard wizard has done this since Phase 3, and it is the right flow for someone who has a
 * browser. On a server reached over SSH it is not: the dashboard needs the daemon running, the daemon
 * needs a port forwarded, and the whole point of the native shape is that it can be driven from a
 * terminal. So this drives the *same* `SetupService` — the profile write, the live provider probe, the
 * pack scaffold — rather than reimplementing any of it. A second implementation of "create an agent"
 * would drift from the first, and the two would disagree about what a valid install looks like.
 *
 * It runs **before** the daemon, not against it. `nouride setup && nouride start` is the sequence, so
 * the pieces it needs — the secret store, the provider registry, the agent registry — are built here
 * exactly as `index.ts` builds them at boot. In Docker the daemon is up first and setup runs beside it
 * (`docker compose exec`): the store is safe for two writers (`SecretStore`), and the next step it
 * prints is the daemon's restart, since what setup writes is read when the daemon starts.
 *
 * ## With no API key
 *
 * `--cli <id>`, or `cli` answered where the provider is asked, makes the first agent on a coding CLI instead: a person
 * with a subscription and no API key had no answer to give the first question. Installing that CLI and signing it in
 * are the running daemon's to do, so setup makes the agent and says the two commands that are left.
 *
 * ## Credentials never arrive as arguments
 *
 * There is no `--api-key`. A key on a command line is in the shell history, in `ps` output for as long
 * as the process runs, and in any CI log that echoes its commands. `--api-key-from-env` names a
 * variable instead, and the interactive path reads the value without echoing it. What lands in
 * `config.toml` either way is the secret's *name* (invariant 3).
 */

import {
  ensureDir,
  join,
  openLinePrompt,
  type LinePrompt,
} from "@nouride/runtime";
import { openCommandSecretStore } from "@/boot/secret-store.ts";
import { AgentRegistry } from "@nouride/persona";
import type { CliRow } from "@nouride/acp";
import { cliRows } from "@/modules/config/global/external-clis.ts";
import { defaultConfigPath } from "@/modules/config/global/index.ts";
import { defaultEndpoint } from "@/modules/config/known-endpoints.ts";
import { loadConfig } from "@/cli/load-config.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { FIRST_AGENT } from "@/modules/setup/presets.ts";
import { SetupService } from "@/modules/setup/service.ts";
import type { ProviderKind } from "@/modules/setup/probe.ts";
import { drawn, flagValue, hasFlag } from "@nouride/cli-kit";
import { restartHint, startCommand, type SupervisorPaths } from "@/service/hints.ts";
import { runningDaemon } from "@/cli/daemon-lock.ts";
import { setupFolder } from "@/cli/setup-folder.ts";
import type { GlobalConfig } from "@nouride/shared";

const RESET = "\x1b[0m";
const DIM = "\x1b[90m";
const BOLD = "\x1b[1m";
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";

function say(line = ""): void {
  process.stdout.write(`${drawn(line)}\n`);
}

function flag(args: string[], name: string): string | undefined {
  return flagValue(args, `--${name}`);
}

function has(args: string[], name: string): boolean {
  return hasFlag(args, `--${name}`);
}

export async function setup(args: string[], supervisor: SupervisorPaths = {}): Promise<void> {
  const cwd = process.cwd();
  const configPath = flag(args, "config") ?? defaultConfigPath(cwd);
  const unattended = has(args, "yes");
  // A TTY is what makes a question answerable. Checked rather than assumed: a setup step in a
  // provisioning script has no terminal, and prompting there hangs until the job times out.
  const interactive = Boolean(process.stdin.isTTY) && !unattended;

  const { config } = await loadConfig();
  const { dataDir, agentsDir, workspaceDir } = config.daemon;

  // Created before anything is written into them, and before the first question, so an operator who
  // abandons the prompt still has a directory tree that `nouride start` accepts.
  for (const dir of [
    dataDir,
    agentsDir,
    join(workspaceDir, "shared"),
    join(workspaceDir, "private"),
  ]) {
    ensureDir(dir);
  }

  say(`${BOLD}nouride setup${RESET}`);
  say(`${DIM}  root      ${configPath.replace(/\/config\.toml$/, "")}${RESET}`);
  say(`${DIM}  data      ${dataDir}${RESET}`);
  say(`${DIM}  agents    ${agentsDir}${RESET}`);
  say(`${DIM}  workspace ${workspaceDir}  (shared/ + private/<agent>/)${RESET}`);
  say();

  const prompt: LinePrompt | null = interactive ? openLinePrompt() : null;

  const ask = async (question: string, fallback: string): Promise<string> => {
    if (!prompt) return fallback;
    const suffix = fallback ? ` ${DIM}[${fallback}]${RESET}` : "";
    return (await prompt.ask(`${question}${suffix}: `)).trim() || fallback;
  };

  try {
    // Encrypted from its first value (0.8.19), with the key's places as the daemon will find them.
    const secrets = await openCommandSecretStore({ dataDir, configPath });
    const providers = new ProviderRegistry(config.providers, secrets);
    const registry = await AgentRegistry.create({
      agentsDir,
      llmDefaults: config.llm.defaults,
      // A function, not a snapshot: the profile is written a few lines below, and the agent created
      // after it names that profile. A list taken now would not contain it yet.
      knownProviders: () => providers.names(),
      knownClis: () => cliRows(config.externalClis).map((row) => row.id),
    });

    const service = new SetupService({
      config,
      configPath,
      dataDir,
      agentsDir,
      secrets,
      providers,
      registry,
      userCount: () => 1,
    });

    // Where setup is, read from what is set up, as the dashboard's wizard reads it, and not from whether config.toml
    // exists: a run that wrote the provider and was then refused its agent could not be run again to finish.
    const state = service.state();
    if (state.hasProvider && state.hasAgent) {
      // Refused, not merged: run against a set-up install it would look like a no-op that quietly changed the orchestrator.
      say(`${RED}✗${RESET} this install is already set up: it has a provider and an agent.`);
      say(`${DIM}  edit ${configPath} directly, or use the dashboard to add a provider or an agent.${RESET}`);
      process.exitCode = 1;
      return;
    }
    // An agent id given as a flag is checked before anything is written: nobody is there to be asked for another.
    const namedId = flag(args, "agent");
    const namedProblem = namedId !== undefined && !state.hasAgent ? service.agentIdProblem(namedId) : null;
    if (namedProblem) {
      say(`${RED}✗${RESET} ${namedProblem}`);
      process.exitCode = 1;
      return;
    }
    // What answers the first agent: a provider's model, or a coding CLI on a subscription. Asked once, before either.
    const offered = firstAgentClis(cliRows(config.externalClis));
    const way = state.hasProvider ? "provider" : (flag(args, "provider") ?? (flag(args, "cli") !== undefined ? "cli" : await ask(`provider  anthropic | openai${offered.length > 0 ? " | cli (a coding CLI on your own subscription, no API key)" : ""}`, "anthropic")));
    const cli = way === "cli" && !state.hasAgent ? await codingCli(args, ask, offered) : undefined;
    if (cli === null) return;
    const models = cli ? [] : state.hasProvider ? await alreadySetUp(service) : await provider(service, args, ask, prompt, dataDir, way);
    if (models === null) return;
    let made: string | null = null;
    if (!state.hasAgent && (made = await firstAgent(service, args, ask, prompt, models, namedId, cli, config)) === null) return;
    say();
    say(`${DIM}next:${RESET}`);
    if (runningDaemon(dataDir) !== null) {
      // A daemon already up — Docker's docs start it first and run setup beside it — reads config.toml and the pack
      // only when it starts, and `nouride start` there is a second daemon its lock refuses (0.8.15).
      say(`  ${restartHint()}   ${DIM}# the running daemon reads what setup wrote when it starts again${RESET}`);
    } else {
      // The supervisor's own start where there is one: `nouride start` in a container starts nothing that stays.
      const start = startCommand(supervisor);
      say(`  ${start.command}   ${DIM}# ${start.note}${RESET}`);
      if (start.command === "nouride start" && !cli) say(`  nouride chat         ${DIM}# from this directory${RESET}`);
    }
    // Both are the running daemon's to do: it installs the CLI where every agent's user finds it, and keeps the sign-in.
    if (cli && made) {
      say(`  nouride agents install ${cli.id}   ${DIM}# once Nouride runs, where ${cli.name} is not on this machine yet${RESET}`);
      say(`  nouride agents login ${made}   ${DIM}# sign in with your own subscription: it prints a link to open${RESET}`);
    }
  } finally {
    prompt?.close();
  }
}

type Ask = (question: string, fallback: string) => Promise<string>;

/**
 * An agent id that can be used: `first` where nothing is wrong with it, else each problem said and another asked for,
 * until one can. Null where nobody is there to ask (`again`): an unattended run stops, with nothing of the agent written.
 */
export async function agentIdAsked(problemOf: (id: string) => string | null, first: string, again: (() => Promise<string>) | null): Promise<string | null> {
  let id = first;
  for (let problem = problemOf(id); problem; problem = problemOf(id)) {
    say(`${RED}✗${RESET} ${problem}`);
    if (!again) return null;
    id = await again();
  }
  return id;
}

/** A provider already set up by a run that stopped after it: said, and its models listed for the agent's question. */
async function alreadySetUp(service: SetupService): Promise<string[]> {
  say(`${GREEN}✓${RESET} a provider is set up already ${DIM}(going on at the agent)${RESET}`);
  const listed = await service.listModels();
  return listed.ok ? listed.models : [];
}

/** The coding CLIs a first agent can answer through: the tried ones. The dashboard's setup offers the same (`CliWay.tsx`). */
export function firstAgentClis(rows: readonly CliRow[]): CliRow[] {
  return rows.filter((row) => !row.experimental);
}

/** Which coding CLI answers the first agent: named by `--cli`, else asked. Null where it is not one of those offered. */
async function codingCli(args: string[], ask: Ask, offered: readonly CliRow[]): Promise<CliRow | null> {
  const ids = offered.map((row) => row.id);
  const named = flag(args, "cli") || (await ask(`coding cli  ${ids.join(" | ")}`, ids[0] ?? ""));
  const row = offered.find((one) => one.id === named);
  if (row) return row;
  say(`${RED}✗${RESET} coding cli must be one of ${ids.join(", ") || "(none on this install)"}, got "${named}"`);
  process.exitCode = 1;
  return null;
}

/** The provider's step: asked, probed, saved. The models its endpoint listed, or null where it stopped. */
async function provider(service: SetupService, args: string[], ask: Ask, prompt: LinePrompt | null, dataDir: string, kindInput: string): Promise<string[] | null> {
  // ── provider ────────────────────────────────────────────────────────────
  if (kindInput !== "anthropic" && kindInput !== "openai") {
    say(`${RED}✗${RESET} provider must be "anthropic" or "openai", got "${kindInput}"`);
    process.exitCode = 1;
    return null;
  }
  const kind: ProviderKind = kindInput;
  // The wire format's own vendor, so nobody has to look it up: from the table that says what a profile there needs.
  const baseUrl = flag(args, "base-url") ?? (await ask("base_url ", defaultEndpoint(kind)));

  const envVar = flag(args, "api-key-from-env");
  const apiKey = envVar ? process.env[envVar] : await askSecret(prompt, "api key ");
  if (!apiKey) {
    say(
      envVar
        ? `${RED}✗${RESET} $${envVar} is empty or unset`
        : `${RED}✗${RESET} an api key is required: pass --api-key-from-env VAR when unattended`,
    );
    process.exitCode = 1;
    return null;
  }

  // The endpoint is called before anything is written. A key that does not work is the single most
  // common way a fresh install fails, and it surfaces on the agent's first message — long after
  // setup said it had succeeded.
  say(`${DIM}  probing ${baseUrl} …${RESET}`);
  const saved = await service.saveProvider({ kind, baseUrl, apiKey, actor: "cli" });
  if (!saved.ok) {
    say(`${RED}✗${RESET} ${saved.error}`);
    process.exitCode = 1;
    return null;
  }
  say(`${GREEN}✓${RESET} provider reachable ${DIM}(${saved.models.length} models)${RESET}`);
  say(`${DIM}  key stored as secret "${saved.secret}" in ${join(dataDir, "secrets.enc")}, encrypted${RESET}`);
  say(`${DIM}  config.toml holds the NAME, never the value${RESET}`);

  return saved.models;
}

/**
 * The first agent's step: its id asked again while it is refused, where there is someone to ask. The id it was made
 * under, or null where it stopped. `cli`: a coding CLI answers it, on a subscription; it has no model to ask for.
 */
async function firstAgent(service: SetupService, args: string[], ask: Ask, prompt: LinePrompt | null, listed: readonly string[], namedId: string | undefined, cli: CliRow | undefined, config: GlobalConfig): Promise<string | null> {
  const saved = { models: listed };
  // ── first agent ─────────────────────────────────────────────────────────
  // A Nourider named Nourider unless told otherwise, as the dashboard's wizard makes it.
  const agentId = await agentIdAsked((id) => service.agentIdProblem(id), namedId ?? (await ask("agent id ", FIRST_AGENT.id)), prompt ? () => ask("agent id ", FIRST_AGENT.id) : null);
  if (agentId === null) {
    process.exitCode = 1;
    return null;
  }
  const displayName = flag(args, "name") ?? (agentId === FIRST_AGENT.id ? FIRST_AGENT.name : agentId);

  // Asked, not assumed. The default is the first model the endpoint listed, which is meaningful for
  // a vendor API and arbitrary for a proxy — a real run against Nougate listed **414**, and taking
  // `[0]` silently picked one of them. The dashboard shows this list; so does this.
  let model = flag(args, "model") ?? "";
  if (!model && !cli) {
    const suggested = saved.models[0] ?? "";
    if (prompt && saved.models.length > 1) {
      const preview = saved.models.slice(0, 5).join(", ");
      const more = saved.models.length > 5 ? `, … ${saved.models.length - 5} more` : "";
      say(`${DIM}  models: ${preview}${more}${RESET}`);
    }
    model = await ask("model ", suggested);
  }
  if (!model && !cli) {
    say(`${YELLOW}!${RESET} no model could be determined: pass --model`);
    process.exitCode = 1;
    return null;
  }
  if (saved.models.length > 0 && !saved.models.includes(model)) {
    // A warning, not a refusal: proxies routinely serve models their listing omits, and refusing
    // here would block the deployment this daemon was written for.
    say(`${YELLOW}!${RESET} "${model}" is not in the endpoint's listing, continuing anyway`);
  }

  // Every field the dashboard wizard collects, so the two paths produce the same pack rather than
  // merely calling the same code. They already shared `SetupService`; what differed was what got
  // *asked*, and a CLI install that silently skipped the persona produced an agent with a generic
  // SOUL.md — the same service, a different agent. (Who the operator is is not asked: People holds that.)
  // Empty is the Nourider's own SOUL.md, the one the wizard fills in.
  const systemPrompt = flag(args, "prompt") ?? (await ask("persona  one line (enter for the Nourider's)", ""));

  // What its peers read to decide whom to ask — one short line, not the persona. Empty is the preset's.
  const headline = flag(args, "headline") ?? (await ask("headline  one short line, what to bring it (enter for the default)", ""));

  const created = await service.createAgent({
    id: agentId,
    displayName,
    systemPrompt,
    model,
    actor: "cli",
    ...(headline ? { headline } : {}),
    ...(cli ? { external: { cli: cli.id } } : {}),
    // Off unless asked. `exec` is the one capability whose blast radius is the host rather than a
    // file, and a setup default is the wrong place to hand it out.
  });
  if (!created.ok) {
    say(`${RED}✗${RESET} ${created.error}`);
    process.exitCode = 1;
    return null;
  }

  say(`${GREEN}✓${RESET} agent ${BOLD}${created.id}${RESET} ${DIM}(${cli ? `answered by ${cli.name}, on your own subscription` : `${model} via ${created.provider}`})${RESET}`);
  // A project folder for it, as the dashboard's New Agent asks: let in where each agent is its own user, said either way.
  const folder = flag(args, "folder") ?? (await ask("A project folder for it? (optional)", ""));
  if (folder) {
    const given = await setupFolder(config, created.id, displayName, folder);
    say(`${given.written ? `${GREEN}✓` : `${RED}✗`}${RESET} ${given.said}`);
  }
  return created.id;
}

/**
 * Read a secret without echoing it.
 *
 * ## Why this is not raw mode
 *
 * The first version put stdin into raw mode and read it with `for await (const chunk of stdin)`. That
 * is a **second consumer** on a stream `readline` already owns, and on the first real run — against an
 * operator's actual provider key — it failed in three ways at once:
 *
 *   1. The key was echoed in full. Raw mode changes nothing while readline is still driving the
 *      terminal, and readline echoed the line as it was typed.
 *   2. `break` out of the async iterator *destroyed* stdin, surfacing as a bare
 *      `AbortError: The operation was aborted` from `createAsyncIterator`.
 *   3. Every later question hung forever, waiting on a stream that no longer existed.
 *
 * So there is exactly one consumer now. Echo is suppressed by muting the output readline writes to,
 * which is the only surface those characters ever reach.
 */
async function askSecret(prompt: LinePrompt | null, label: string): Promise<string | undefined> {
  if (!prompt) return undefined;
  return (await prompt.askHidden(`${label}${DIM}(hidden)${RESET}: `)).trim() || undefined;
}
