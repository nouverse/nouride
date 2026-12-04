/**
 * Where a coding CLI's version stands, in words: `nouride agents scan` and `nouride doctor` say the same.
 */

import { partsNamed } from "@nouride/acp";
import type { CliPart, ScannedCli } from "@nouride/wire";

/** Whether its version is one to look at: older than this Nouride supports. */
export const cliVersionWarns = (cli: ScannedCli): boolean => cli.standing?.standing === "older";

/** `nouride doctor`'s line for each installed CLI Nouride knows the versions of: a warning where its version is one to look at. */
export function cliVersionChecks(clis: readonly ScannedCli[]): { level: "ok" | "warn"; message: string }[] {
  return clis.flatMap((cli) => {
    const line = cli.installed ? cliVersionLine(cli) : null;
    return line ? [{ level: cliVersionWarns(cli) ? ("warn" as const) : ("ok" as const), message: `coding CLI ${cli.id}: ${line}` }] : [];
  });
}

/**
 * Where an installed CLI's version stands, in a line (0.8.24): against the oldest this Nouride supports, and what is
 * out where the registry was reached — `agents scan` and `doctor` say the same. The newest out is what an update
 * installs. Null for a CLI Nouride knows no versions of: a person's own, which names no package.
 */
export function cliVersionLine(cli: ScannedCli): string | null {
  const { standing, tested, version } = cli;
  if (!standing || !tested || !version) return null;
  const own = cli.parts?.find((part) => part.kind === "cli")?.name ?? cli.name;
  const brings = standing.brings ? `, with ${own} ${standing.brings}` : "";
  const ahead = standing.ahead ? `; ${own} ${standing.ahead} is out, and nothing that carries it yet` : "";
  switch (standing.standing) {
    case "older":
      return `${version} is older than this Nouride supports (${tested.lowest} and later): update it to ${standing.offer ?? tested.highest}${brings}`;
    case "update":
      return `${standing.offer} is out${brings}; this is ${version}`;
    case "current":
      // "The newest out" only where the registry said what is out.
      return `${version}${cli.newest ? ", the newest out" : "; what is out was not read"}${ahead}`;
  }
}

/** A package's name without its scope, as a person says it: "claude-agent-acp". */
const unscoped = (name: string): string => name.slice(name.lastIndexOf("/") + 1);

/** A part's name and version; where the files installed did not say its version, that is said instead of a guess. */
const partWords = (part: CliPart, name = part.name): string => `${name} ${part.version ?? "(version not read)"}`;

/** The CLI itself and what carries it, as one phrase (`partsNamed`); null where nothing of it was read: a person's own CLI. */
export function cliNamed(cli: Pick<ScannedCli, "parts">): string | null {
  return partsNamed(cli.parts);
}

/**
 * What else an installed CLI runs on, a line each, for `nouride agents scan` and `nouride doctor`: the runtime against
 * what the connector asks for, a warning where it is under it, and the connector's other dependencies as installed.
 */
export function cliPartsLines(cli: Pick<ScannedCli, "parts">): { level: "ok" | "warn"; message: string }[] {
  const parts = cli.parts ?? [];
  const connector = parts.find((part) => part.kind === "connector");
  const by = connector ? unscoped(connector.name) : "its connector";
  const lines: { level: "ok" | "warn"; message: string }[] = [];
  for (const part of parts.filter((entry) => entry.kind === "runtime")) {
    if (part.tooOld) lines.push({ level: "warn", message: `${partWords(part)} is older than ${by} asks for (${part.needs}): update ${part.name}` });
    else lines.push({ level: "ok", message: `${partWords(part)}${part.needs ? ` (${by} asks for ${part.needs})` : ""}` });
  }
  const rest = parts.filter((entry) => entry.kind === "dependency");
  if (rest.length > 0) lines.push({ level: "ok", message: `with ${rest.map((part) => partWords(part)).join(", ")}` });
  return lines;
}

/** `nouride doctor`'s lines for what each installed CLI runs on: the CLI in its connector, then `cliPartsLines`. */
export function cliPartsChecks(clis: readonly ScannedCli[]): { level: "ok" | "warn"; message: string }[] {
  return clis.flatMap((cli) => {
    const named = cli.installed ? cliNamed(cli) : null;
    if (!named) return [];
    return [{ level: "ok" as const, message: `coding CLI ${cli.id}: ${named}` }, ...cliPartsLines(cli).map((line) => ({ level: line.level, message: `coding CLI ${cli.id}: ${line.message}` }))];
  });
}

/** A preset as the agent's Brain tab names it. */
const PRESET_WORDS = { folder: "Free in its folder", risky: "Ask when risky", all: "Ask for everything" } as const;

/**
 * `nouride doctor`'s warning for a CLI whose own sandbox this host refuses (`ScannedCli.sandboxRefused`): an agent on it
 * set to one of those presets fails every command, and nothing else says why.
 */
export function cliSandboxChecks(clis: readonly ScannedCli[]): { level: "warn"; message: string; hint: string }[] {
  return clis.flatMap((cli) => {
    const refused = cli.installed ? cli.sandboxRefused : undefined;
    if (!refused) return [];
    const presets = refused.presets.map((preset) => `"${PRESET_WORDS[preset]}"`).join(" or ");
    // A sandbox one of its own modes runs (Antigravity's `auto`): Nouride sets those presets to another of its modes.
    if (refused.needs === "namespace") {
      return [
        {
          level: "warn" as const,
          message: `coding CLI ${cli.id}: ${refused.by === "service" ? "Nouride's service" : "this host"} refuses the user namespace ${cli.name}'s own sandbox needs (${refused.said}), so an agent on it set to ${presets} runs its commands in a mode of ${cli.name}'s without that sandbox`,
          hint:
            refused.by === "service"
              ? `The limit is Nouride's own service unit (RestrictNamespaces=true in nouride.service), not the host. Nothing needs changing: the agent's preset still decides each command.`
              : `Nothing needs changing: the agent's preset still decides each command. For ${cli.name}'s sandbox, let this host make user namespaces (a Proxmox or LXD container: turn nesting on).`,
        },
      ];
    }
    return [
      {
        level: "warn" as const,
        message: `coding CLI ${cli.id}: this host refuses the user namespace ${cli.name}'s own sandbox needs (${refused.said}), so an agent on it set to ${presets} cannot run a command`,
        hint: `Set those agents to "${PRESET_WORDS.folder}" on their Brain tab, or let unprivileged users make user namespaces (on Ubuntu 24.04: sysctl kernel.apparmor_restrict_unprivileged_userns=0).`,
      },
    ];
  });
}
