/**
 * The files an agent does not write by hand, whatever its approval level: what decides what it and others may do, which
 * connectors they have, and its own persona. Its pack is a root so that it can keep `MEMORY.md`, and that made these
 * writable with no prompt at all: an agent rewrote its own `config.toml` to widen its folders. Each changes by a way of
 * its own, where a person is asked, and the refusal names that way.
 */

import { basename, dirname, join, realPath } from "@nouride/runtime";
import { MCP_FILE } from "@nouride/persona";
import type { ToolContext } from "@nouride/shared";
import { PERSONA_FILES } from "./persona-files.ts";

const CONFIG_REFUSAL =
  "That config decides what agents may do (tools, roots, approvals, credentials), and you do not write it by hand." +
  // The way that asks a person, named where an agent goes to the file first, or it takes a setting for one it may not ask for.
  " A setting is changed by its key: `nouride config set <key> <value> --agent <your id>` (without `--agent`, the install's), which asks a person. Without the `nouride` tool, say what should change and why. Do not change it another way." +
  // The way to a saved key, named where an agent looking for one is refused: it wrote the person a paragraph instead.
  " A saved credential your commands lack: `nouride secret give <name> --to <your id> [--only <program>]`, which an admin answers, or ask the person to give it to you on the Secrets page.";

const CONNECTORS_REFUSAL =
  "That file says which connectors an agent has and which saved secrets go with them, and you do not write it by hand." +
  " `nouride mcp enable <name> --agent <your id>`, `nouride mcp tools` and `nouride mcp header` change it, and an admin is asked." +
  " Without the `nouride` tool, say what should change and why. Do not change it another way.";

const PERSONA_REFUSAL =
  "That is your persona (who you are, your rules and your boundaries), and it changes only with an admin's yes. Propose the " +
  "change with the `persona` tool: the whole file, or one section, and why.";

/**
 * Whether `path` is one of `files` in the folder `dir`. By name whatever its case: on a case-insensitive disk the name in
 * lower case is the same file.
 */
function isFileOf(dir: string, path: string, files: readonly string[]): boolean {
  const name = basename(path).toLowerCase();
  // Compared resolved, because `path` is: a pack reached through a symlink is the same pack.
  if (dirname(path) === realPath(dir) && files.some((file) => file.toLowerCase() === name)) return true;
  // And where the file there is a link (a persona an operator keeps in a shared folder), the file it leads to: written
  // there, it was written to the pack.
  return files.some((file) => realPath(join(dir, file)) === path);
}

/** What `path` is, as the file tools resolve it, and what the agent is told in place of a write; null for any other file. */
export function notByHand({ agentDir }: Pick<ToolContext, "agentDir">, path: string): { what: "config" | "connector" | "persona"; refusal: string } | null {
  const daemon = process.env.NOURIDE_BIN ? dirname(process.env.NOURIDE_BIN) : null;
  if (isFileOf(agentDir, path, ["config.toml"]) || (daemon !== null && isFileOf(daemon, path, ["config.toml"]))) return { what: "config", refusal: CONFIG_REFUSAL };
  // The install's library, and the agent's own word on it. Each names the saved secrets a connector is handed: written
  // here and then reloaded, what an admin is asked for through the `nouride` tool was asked of nobody.
  if (isFileOf(agentDir, path, [MCP_FILE]) || isFileOf(dirname(agentDir), path, [MCP_FILE])) return { what: "connector", refusal: CONNECTORS_REFUSAL };
  return isFileOf(agentDir, path, PERSONA_FILES) ? { what: "persona", refusal: PERSONA_REFUSAL } : null;
}
