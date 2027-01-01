import { fileExists, join, loadTomlIfExists, readTextFileIfExists } from "@nouride/runtime";
import { holdLines, isOpenAgent, plural, type GlobalConfig } from "@nouride/shared";
import { defaultConfigPath, noteOf, type ConfigNote } from "@/modules/config/global/index.ts";
import { cliRows } from "@/modules/config/global/external-clis.ts";
import { holdsOpenMode, OPEN_MODE_NOTE } from "@/boot/open-mode.ts";
import { sharedLoginNote } from "@/boot/whatsapp-login.ts";
import { openAgentChecks, unusedWhileOpen, type OpenAgentFacts } from "./open-agents.ts";
import { profilesBehind } from "@/modules/config/known-endpoints.ts";
import { commandSecretLookup } from "@/boot/secret-store.ts";
import { assertUpgradeFloor, loadConfigPastTheFloor } from "@/boot/upgrade-floor.ts";
import { packsWithOldToolNames, withNewToolNames } from "@/boot/tool-renames.ts";
import { configJsonSchema, describeConfig, fieldsIn, findField, lintConfig } from "@/modules/config/schema.ts";
import { AgentRegistry, readMcpLibrary } from "@nouride/persona";
import { BOLD, DIM, GREEN, RED, RESET, YELLOW, emit, fail, say, usageError, helpFor, unknownAction } from "@nouride/cli-kit";
import { unreadableConfig } from "@/cli/load-config.ts";
import { atOnceBy, atOnceWords, backgroundInForce, machineAtBoot, machineWords, type AtOnce } from "@/commons/machine.ts";
import { inForceFor } from "@/modules/missions/slots.ts";

/**
 * `nouride config check [file]` — would this configuration start?
 *
 * The gap it closes is the one that cost a live outage. An agent wrote a config, restarted the daemon
 * to apply it, and the refusal arrived *after* the process was gone — taking with it the conversation
 * that could have fixed it. Nothing could be done in-process about that, because the check only ran at
 * boot and boot is where the damage happened.
 *
 * Running the same checks without starting anything moves the answer to before the restart, where
 * somebody can still act on it. Deliberately talks to no daemon: it has to work when none is running,
 * which is exactly the state a broken config leaves behind.
 */
export async function configCmd(args: string[]): Promise<void> {
  const action = args[0];
  if (action === "schema") return configSchemaCmd(args.slice(1));
  if (action === "explain") return configExplainCmd(args.slice(1));
  if (action !== "check") {
    if (action !== undefined) unknownAction("config", action);
    // Bare, what the group does — said as help, as `--help` is.
    return helpFor("config");
  }

  return await configCheck(args[1]);
}

/**
 * What the check loads, as the daemon would: the config, every pack, and the posture the two make together.
 *
 * The real loader, not a re-implementation: a check that validates differently from the thing it predicts is worse
 * than no check, because it is believed. `$NOURIDE_CONFIG` is the loader's own first candidate, so pointing it at a file
 * reuses the exact resolution the daemon does rather than adding a second way to find a config.
 */
async function loadForCheck(target: string | undefined) {
  if (target) process.env.NOURIDE_CONFIG = target;
  // The floor too, as the daemon checks it: on data no 0.8.0 has run on, a config that loads would still not start.
  const { config, source, notes } = await loadConfigPastTheFloor({ quiet: true });
  await assertUpgradeFloor(config.daemon.dataDir);
  const registry = await AgentRegistry.create({
    agentsDir: config.daemon.agentsDir,
    llmDefaults: config.llm.defaults,
    knownProviders: Object.keys(config.providers),
    knownGateways: config.gateways.map((g) => g.id),
    // The coding CLIs a pack may name, as the daemon holds a pack to them: the built-in rows and the install's own.
    // Left out, a pack naming a CLI that is not there passed this check and did not load at the start after it.
    knownClis: cliRows(config.externalClis).map((row) => row.id),
    // Each pack as the start leaves it: a list naming a tool by its old name is written with the new one before the
    // packs load (`boot/tool-renames.ts`). Read as it is, every such agent was a ✗ here and loaded at the start.
    packText: (source) => withNewToolNames(source).text,
  });
  // The MCP library, by the reader the packs load it with: a file that does not load leaves every agent without its
  // servers, said otherwise only in the log of the next reload.
  const mcpLibrary = (await readMcpLibrary(config.daemon.agentsDir)).error ?? null;
  return { config, source, notes, registry, mcpLibrary };
}

/**
 * Each profile, and for one on the OpenAI wire whose output limit goes in another field than `max_tokens`, that field:
 * a profile on OpenAI's own API that sends `max_tokens` fails every reply on its newer models, so it is said where it
 * differs. And how long its endpoint keeps a cached prompt, where the profile or its endpoint says: it decides when
 * old tool output is cleared from an idle conversation, so the figure in force is shown, not looked up.
 */
function providersLine(providers: GlobalConfig["providers"]): string {
  const named = Object.entries(providers).map(([name, profile]) => {
    const says = [
      ...(profile.maxTokensField ? [`output limit as ${profile.maxTokensField}`] : []),
      ...(profile.cacheMinutes !== undefined ? [`prompt cache kept ${profile.cacheMinutes} min`] : []),
    ];
    return says.length ? `${name} (${says.join(", ")})` : name;
  });
  return named.join(", ") || "none";
}

/** What the next start writes into a profile on a known endpoint (`boot/endpoint-keys.ts`), said before it does. */
async function broughtForward(source: string, config: GlobalConfig): Promise<ConfigNote[]> {
  const text = (await readTextFileIfExists(source)) ?? "";
  const renamed = await packsWithOldToolNames(config.daemon.agentsDir);
  const login = sharedLoginNote(config, text);
  return [
    // An install's one WhatsApp login, from before each connection kept its own folder (`boot/whatsapp-login.ts`).
    ...(login ? [login] : []),
    ...profilesBehind(text).map((behind) => ({
      message: `[providers.${behind.profile}] will be given ${Object.entries(behind.set).map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join(", ")} at the next start`,
      ...(behind.why ? { hint: behind.why } : {}),
    })),
    // An install open to everyone, from before one agent could be: what the next start does with it (`boot/open-mode.ts`).
    ...(holdsOpenMode(text) ? [OPEN_MODE_NOTE] : []),
    ...(renamed.length > 0 ? [{ message: `the tool lists of ${renamed.join(", ")} name tools by their old names: the next start writes the new ones` }] : []),
  ];
}

/** Whether a pack that did not load is one the daemon would run: `[agent] enabled` unless it says `false` — or does not parse. */
async function packEnabled(dir: string): Promise<boolean> {
  try {
    const raw = await loadTomlIfExists<{ agent?: { enabled?: unknown } }>(join(dir, "config.toml"));
    return raw?.agent?.enabled !== false;
  } catch {
    return true;
  }
}

/**
 * Would it start — and would every agent with it.
 *
 * What the loading logs is held for the length of it (`holdLines`) and said here, as lines of the verdict: "agent pack
 * failed to load", written as JSON above "✓ this configuration would start", was the only place a pack that would not
 * load was said — and the release notes send people here before an upgrade. Each
 * enabled pack that will not load is a `✗` with why, and the check fails: the daemon would start, and that agent would
 * not. A disabled one is said, and fails nothing — nothing would run it.
 */
async function configCheck(target: string | undefined): Promise<void> {
  // The loader skips a candidate that is not there and takes the next, so a mistyped path passed on some other config.
  if (target && !(await fileExists(target))) fail(`there is no config file at ${target}, so nothing was checked`);
  const release = holdLines();
  let loaded: Awaited<ReturnType<typeof loadForCheck>>;
  try {
    loaded = await loadForCheck(target);
  } catch (err) {
    release();
    // A file this user may not read is no verdict on it — the daemon's user may — so it is said as every command says it.
    // Non-zero, so a script — or an agent — can branch on it rather than parsing this text.
    fail(unreadableConfig(err) ?? `this configuration would NOT start:\n${err instanceof Error ? err.message : String(err)}`);
  }
  const { config, source, notes, registry, mcpLibrary } = loaded;
  // How many helpers and missions would run at once, and whether the file or the machine decides it. Read by this
  // command, with no daemon to ask: where the daemon's unit gives the agents' commands a cgroup of their own, `doctor`
  // says the daemon's figure.
  const machine = machineAtBoot();
  const helpers = backgroundInForce(config.delegate, machine, undefined);
  const room = atOnceBy(machine);
  const missions = inForceFor(config.missions, room, registry);
  const atOnce: AtOnce = {
    machine: machineWords(machine),
    helpers: { limit: helpers.limit, auto: helpers.from === "machine" },
    missions: { limit: missions.maxRunning, auto: missions.auto === true, room },
  };
  // The registry's own line for each pack that did not load is said below, with its pack; what else was logged is a note.
  const held = release().filter((line) => line.message !== "agent pack failed to load" && !line.message.startsWith("agents/mcp.toml does not load"));

  const failures: { id: string; error: string; enabled: boolean }[] = [];
  for (const failure of registry.loadFailures()) failures.push({ ...failure, enabled: await packEnabled(join(config.daemon.agentsDir, failure.id)) });
  const failed = failures.filter((failure) => failure.enabled);
  const parked = failures.filter((failure) => !failure.enabled);
  const verdict = failed.length > 0
    ? `this configuration would start, but ${failed.length} ${plural(failed.length, "agent")} will not load${mcpLibrary ? ", and agents/mcp.toml does not load" : ""}`
    : mcpLibrary ? "this configuration would start, but agents/mcp.toml does not load: no agent would have its MCP servers" : null;

  if (verdict) {
    say(`${RED}✗${RESET} ${verdict}`);
    // Set here, beside the line that says it: the lines below are what failed, and why.
    process.exitCode = 1;
  } else {
    say(`${GREEN}✓${RESET} this configuration would start`);
  }
  say(`${DIM}  source    ${source ?? "built-in defaults"}${RESET}`);
  say(`${DIM}  agents    ${registry.enabled().length} enabled${failed.length > 0 ? `, ${failed.length} will not load` : ""}${RESET}`);
  say(`${DIM}  gateways  ${config.gateways.filter((g) => g.enabled).map((g) => g.id).join(", ") || "none"}${RESET}`);
  say(`${DIM}  providers ${providersLine(config.providers)}${RESET}`);
  say(`${DIM}  at once   ${atOnceWords(atOnce)}${RESET}`);

  // Booting and working are different questions. Everything above answers the first; these are the
  // combinations that start fine and then fail at the first call — an endpoint the SSRF guard
  // refuses, a queue timeout below the turn deadline. Reported, never fatal: this command's verdict
  // is about whether the daemon comes up.
  const secretSet = await commandSecretLookup({ dataDir: config.daemon.dataDir, configPath: source ?? defaultConfigPath() });
  const lints = lintConfig(config, secretSet ? { secretSet } : {});
  const said = [...notes, ...(source ? await broughtForward(source, config) : []), ...held.map((line) => ({ ...noteOf(line), agent: line.agent_id }))];
  // The agents open to everyone, as the packs have them: who a stranger reaches, and within which numbers.
  const open = registry.enabled().filter((agent) => isOpenAgent(agent)).map((agent): OpenAgentFacts => ({
    id: agent.config.id,
    connections: config.gateways.filter((gateway) => gateway.enabled && gateway.agent === agent.config.id).map((gateway) => gateway.id),
    limits: agent.config.open ?? null,
    packTools: agent.config.tools.enabled,
  }));
  const opened = openAgentChecks(open);
  if (failures.length > 0 || lints.length > 0 || said.length > 0 || opened.length > 0 || mcpLibrary) say("");
  if (mcpLibrary) {
    say(`${RED}✗${RESET} agents/mcp.toml does not load: ${mcpLibrary}`);
    process.exitCode = 1;
  }
  for (const check of opened) {
    say(`${check.level === "ok" ? `${DIM}·${RESET}` : `${YELLOW}!${RESET}`} ${check.message}`);
    if (check.hint) say(`${DIM}  ${check.hint}${RESET}`);
  }
  for (const failure of failed) say(`${RED}✗${RESET} agent ${failure.id} will not load: ${failure.error}`);
  for (const failure of parked) say(`${YELLOW}!${RESET} agent ${failure.id} is disabled, and would not load: ${failure.error}`);
  for (const note of said) {
    const who = "agent" in note && note.agent ? `agent ${note.agent}: ` : "";
    say(`${YELLOW}!${RESET} ${who}${note.message}${note.detail ? ` ${DIM}(${note.detail})${RESET}` : ""}`);
    if (note.hint) say(`${DIM}  ${note.hint}${RESET}`);
  }
  for (const lint of lints) {
    const mark = lint.level === "bad" ? `${RED}✗${RESET}` : `${YELLOW}!${RESET}`;
    say(`${mark} ${lint.message}`);
    say(`${DIM}  ${lint.hint}${RESET}`);
  }
  emit({
    starts: true,
    source: source ?? null,
    agents: registry.active().map((agent) => agent.config.id),
    gateways: config.gateways.filter((g) => g.enabled).map((g) => g.id),
    atOnce,
    providers: Object.entries(config.providers).map(([name, profile]) => ({
      name,
      kind: profile.kind,
      ...(profile.kind === "openai" ? { maxTokensField: profile.maxTokensField ?? "max_tokens" } : {}),
      ...(profile.cacheMinutes !== undefined ? { cacheMinutes: profile.cacheMinutes } : {}),
    })),
    failed: failed.map(({ id, error }) => ({ id, error })),
    mcpLibrary: mcpLibrary ? { error: mcpLibrary } : null,
    disabledFailed: parked.map(({ id, error }) => ({ id, error })),
    lints,
    notes: said,
    open: open.map((agent) => ({ id: agent.id, connections: agent.connections, limits: agent.limits, unusedTools: unusedWhileOpen(agent.packTools) })),
    ...(verdict ? { error: verdict } : {}),
  });
}

/**
 * `nouride config schema [section]` — every valid key, for something with no source to read.
 *
 * JSON rather than prose because the first reader is an agent, and JSON Schema because that is the
 * one shape a model does not have to be taught. Nested to match the TOML: the mistake this answers is
 * `[web]` versus `[security.web]`, and a flat list of dotted paths would answer the easy half.
 *
 * Talks to no daemon on purpose. It has to work on a box where the config is broken enough that
 * nothing is running, which is exactly when someone needs it.
 */
function configSchemaCmd(args: string[]): void {
  const section = args[0];
  if (section && fieldsIn(section).length === 0) {
    fail(`no such section: ${section}`, `try one of: ${sections().join(", ")}`);
  }
  const schema = configJsonSchema(section);
  emit(schema);
  say(JSON.stringify(schema, null, 2));
}

/** The config's top-level sections, for a name that is not one of them. */
function sections(): string[] {
  return [...new Set(describeConfig().map((f) => f.path.split(".")[0]!))].sort();
}

/**
 * When a change to a key takes effect (`ConfigField.live`). The hand edit is said for both, because that is the
 * surprise: a key the dashboard applies at once still waits for a restart when `config.toml` is edited by hand.
 */
function appliesLine(live: boolean): string {
  return live
    ? "at once when saved from the dashboard or a nouride command, but a hand edit to config.toml waits for a restart"
    : "after a restart: the daemon reads it at boot, so a saved change waits for `nouride restart`";
}

/**
 * `nouride config explain <path>` — one key, and the thing about it that is not guessable.
 *
 * The caveat is the point. A type and a default can be inferred from a working example; "this does
 * nothing until you also set that" cannot, and it is where the trial-and-error goes.
 */
function configExplainCmd(args: string[]): void {
  const path = args[0];
  if (!path) usageError("usage: nouride config explain <path>", "e.g. security.web.search_endpoint");

  const field = findField(path);
  if (!field) {
    // Near misses rather than the whole list, and the *section's* keys rather than a substring match:
    // the common failure is a typo in the last segment, which matches nothing by substring — so
    // "search_endpont" would have printed no suggestions at all, which is the moment they are wanted.
    const section = path.split(".").slice(0, -1).join(".");
    const near = section ? fieldsIn(section) : describeConfig();
    fail(
      `no such key: ${path}`,
      near.length > 0 && near.length <= 20
        ? `keys in ${section || "the config"}:\n${near.map((candidate) => `    ${candidate.path}`).join("\n")}`
        : `sections: ${sections().join(", ")}`,
    );
  }

  const section = field.path.split(".").slice(0, -1).join(".");
  const key = field.path.split(".").pop()!;
  emit(field);

  say(`${BOLD}${field.path}${RESET}`);
  say(`${DIM}type    ${RESET}${field.type}${field.enum ? `, one of ${field.enum.map((v) => `"${v}"`).join(", ")}` : ""}`);
  say(
    `${DIM}default ${RESET}${
      field.default === undefined ? "(unset)" : JSON.stringify(field.default)
    }`,
  );
  if (field.secretRef) {
    say(`${DIM}holds   ${RESET}the ${BOLD}name${RESET} of a credential, resolved at call time, never the value itself`);
  }
  say(`${DIM}applies ${RESET}${appliesLine(field.live)}`);
  // Rarely needed, so the example file leaves it out — said here, where somebody who needs it is already looking.
  if (field.advanced) say(`${DIM}advanced${RESET} rarely changed: left out of config.example.toml; the docs' Advanced settings list it`);
  if (field.description) {
    say("");
    say(field.description);
  }
  if (field.caveat) {
    say("");
    say(`${YELLOW}watch out${RESET}  ${field.caveat}`);
  }
  say("");
  say(`${DIM}in TOML${RESET}`);
  if (field.example) {
    for (const line of field.example.split("\n")) say(`  ${line}`);
  } else if (section) {
    say(`  [${section}]`);
    say(`  ${key} = ${field.default === undefined ? "…" : JSON.stringify(field.default)}`);
  } else {
    say(`  ${key} = ${field.default === undefined ? "…" : JSON.stringify(field.default)}`);
  }
}
