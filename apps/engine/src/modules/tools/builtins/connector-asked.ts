/**
 * What a person reads when an agent's `nouride mcp` would add a connector, give one to an agent or change what one sends:
 * which connector, for whom, where it is or which program it runs here, and which saved secrets go with it.
 *
 * A connector is handed any saved secret by its name, runs a program on this machine, and acts on somebody's account:
 * through the `nouride` tool an agent took a secret kept from it that way with nobody asked. One written over another
 * keeps that one's keys and sends them to the new address, so whose it is now is said as well.
 *
 * In the daemon's words, with only what reads one way taken from the call: a name, an address's host, a program's name.
 * With anything else in its place the question is the fixed list's own. The whole command stands beside either.
 */

import { flagValue } from "@nouride/cli-kit";
import { mcpLibraryPath, parseMcpLibraryText, type AgentRegistry } from "@nouride/persona";
import { basename, fileExistsSync, readTextFileSync } from "@nouride/runtime";
import { listed } from "./secret-give-asked.ts";

/** The agents a connector of this name is on for now; null where the install has none of that name. */
export type ConnectorUsers = (name: string) => readonly string[] | null;

/** `ConnectorUsers` as the install has it: the library's file as it is now, and each agent's own word on it. */
export function connectorUsersIn(agentsDir: string, registry: Pick<AgentRegistry, "all">): ConnectorUsers {
  const library = mcpLibraryPath(agentsDir);
  return (name) => {
    try {
      if (!fileExistsSync(library) || !parseMcpLibraryText(readTextFileSync(library)).some((server) => server.name === name)) return null;
    } catch {
      // A library that does not load takes no change either: the command is refused with what is wrong in it.
      return null;
    }
    return registry.all().filter((agent) => agent.config.mcp?.[name]?.on).map((agent) => agent.config.id);
  };
}

/** A name as the daemon takes one: a connector's, an agent's, a secret's, a program's. */
const PLAIN = /^[A-Za-z0-9][\w.+-]{0,62}$/;
/** An entry's name in the catalog: `io.github.owner/server`. */
const ENTRY = /^[A-Za-z0-9][\w./-]{0,120}$/;

/** What the question takes from the call. */
interface ConnectorCall {
  name: string;
  /** Added as the catalog describes it: whether it runs a program here is not in the call. */
  fromCatalog: boolean;
  agents: readonly string[];
  secrets: readonly string[];
}

/** The call's words as `nouride mcp` reads them (`cli/commands/mcp.ts`); null where one is missing or does not read one way. */
function connectorCall(action: string, rest: readonly string[]): ConnectorCall | null {
  const every = (flag: string) => rest.flatMap((word, at) => (word === flag && rest[at + 1] ? [rest[at + 1]!] : []));
  const [, server, spec] = rest.filter((word, at) => !word.startsWith("--") && rest[at - 1] !== "--agent");
  const header = action === "header";
  const entry = action === "add" ? flagValue(rest, "--from") : undefined;
  const name = header ? server : (flagValue(rest, "--name") ?? entry ?? rest[0]);
  const agents = action === "add" ? every("--agent") : [flagValue(rest, "--agent") ?? []].flat();
  const sent = (header ? [spec ?? ""] : every("--header")).filter((pair) => pair.slice(pair.indexOf("=") + 1).startsWith("secret:"));
  const secrets = [...every("--env-secret").map((pair) => pair.slice(pair.indexOf("=") + 1)), ...sent.map((pair) => pair.slice(pair.indexOf("=secret:") + "=secret:".length))];
  if (!name || !(name === entry ? ENTRY : PLAIN).test(name) || ![...agents, ...secrets].every((word) => PLAIN.test(word))) return null;
  return { name, fromCatalog: entry !== undefined, agents, secrets };
}

/** Where an added connector is: an address's host, read as the daemon connects to it, or the program it runs here. */
function placeOf(rest: readonly string[]): { host: string } | { program: string } | null {
  const url = flagValue(rest, "--url");
  if (url !== undefined) {
    const read = URL.canParse(url) ? new URL(url) : null;
    return read?.host && /^https?:$/.test(read.protocol) ? { host: read.host } : null;
  }
  const program = basename(flagValue(rest, "--command") ?? "");
  return PLAIN.test(program) ? { program } : null;
}

/** ". The saved secret `x` is sent there", or nothing where none goes with it. */
function withSecrets(secrets: readonly string[], how: string): string {
  const named = listed([...new Set(secrets)].map((name) => `\`${name}\``));
  return named === "" ? "" : `. The saved ${new Set(secrets).size === 1 ? `secret ${named} is` : `secrets ${named} are`} ${how}`;
}

/** A connector added, or one of that name written over. */
function addedWords(call: ConnectorCall, whom: string, users: readonly string[] | null, rest: readonly string[]): string | null {
  const connector = `the connector \`${call.name}\``;
  if (call.fromCatalog) return `add ${connector} from the catalog${whom}. It may run a program on this machine${withSecrets(call.secrets, "handed to it")}`;
  const place = placeOf(rest);
  if (!place) return null;
  const at = "host" in place;
  const secrets = withSecrets(call.secrets, at ? "sent there" : "handed to it");
  if (!users) return `add ${connector}${whom}${at ? `, at \`${place.host}\`` : `. It runs the program \`${place.program}\` on this machine`}${secrets}`;
  const then = at ? `it is then at \`${place.host}\`, and any key kept for it goes there` : `it then runs the program \`${place.program}\` on this machine, and any key kept for it is handed to that`;
  const theirs = usedNow(users);
  return `change ${connector}${theirs}${whom ? `${theirs && ","} and switch it on${whom}` : ""}: ${then}${secrets}`;
}

const usedNow = (users: readonly string[] | null): string => (users?.length ? `, which ${listed(users)} ${users.length === 1 ? "uses" : "use"} now` : "");

/**
 * The sentence for `argv` (the CLI's words after `nouride`, as it dispatches them) asked by `asker`; null for any other
 * command, and for one with a word in it that does not read one way. With no full stop of its own: the approval puts
 * one after a reason.
 */
export function connectorAsked([verb, action = "", ...rest]: readonly string[], asker: string, users: ConnectorUsers): string | null {
  const call = verb === "mcp" ? connectorCall(action, rest) : null;
  const asked = call && changeWords(action, call, asker, users, rest);
  return asked && `${asker} asks to ${asked}`;
}

function changeWords(action: string, call: ConnectorCall, asker: string, users: ConnectorUsers, rest: readonly string[]): string | null {
  const connector = `the connector \`${call.name}\``;
  const [agent] = call.agents;
  const whom = agent === undefined ? "" : ` for ${listed(call.agents.map((id) => (id === asker ? "itself" : id)))}`;
  if (action === "add") return addedWords(call, whom, users(call.name), rest);
  if (action === "header") {
    const theirs = usedNow(users(call.name));
    return `change what ${connector}${theirs}${theirs && ","} sends with each request${whom}${withSecrets(call.secrets, "sent with it")}`;
  }
  if (agent === undefined) return null;
  if (action === "enable") return `switch ${connector} on${whom}${withSecrets(call.secrets, "handed to it")}`;
  return action === "tools" ? `change which tools of ${connector} ${agent === asker ? "it" : agent} has` : null;
}
