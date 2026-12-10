/**
 * `nouride artifact link|check <path>` — an agent's artifact, a static HTML page in its own folder, as the person opens
 * it: its page on the dashboard, and the engine's check of it.
 *
 * Run by an agent through its `nouride` tool, the agent is the one the tool names (`NOURIDE_AGENT_ID`), and the path is
 * in its own folder: there is no flag for another agent, and the daemon refuses a path outside it. From a terminal, the
 * path is a whole one in an agent's folder. `link` also gives the page's text elements their ids, so its first open
 * writes nothing, and says what the check found; never write a dashboard address yourself, send the one it prints.
 */

import type { ArtifactChecked, ArtifactLink } from "@nouride/wire";
import type { Client } from "@nouride/cli-kit";
import { BOLD, DIM, GREEN, RESET, YELLOW, say, usageError } from "@nouride/cli-kit";

const USAGE = "Usage: nouride artifact link <path> | nouride artifact check <path>";

function findings(list: readonly string[]): void {
  if (list.length === 0) return say(`${GREEN}✓${RESET} one file, its words its own: nothing for the check to say`);
  for (const one of list) say(`${YELLOW}•${RESET} ${one}`);
}

export async function artifact(client: Client, args: string[]): Promise<void> {
  const [action, path, ...rest] = args;
  if (action !== "link" && action !== "check") usageError(action ? `"${action}" is not something artifact does.` : "Link or check?", USAGE);
  if (!path || rest.length > 0) usageError("Which page? One path, in the agent's folder.", USAGE);
  const agent = process.env.NOURIDE_AGENT_ID ?? "";
  if (action === "check") {
    const query = new URLSearchParams({ path, ...(agent ? { agent } : {}) });
    const done = await client.get<ArtifactChecked>(`/artifacts/check?${query}`);
    say(`${BOLD}${path}${RESET} ${DIM}${done.textElements} text elements${RESET}`);
    return findings(done.findings);
  }
  // The conversation it runs in, as the `nouride` tool sets it from the turn: the page becomes that conversation's active artifact.
  const [gateway, chat] = [process.env.NOURIDE_GATEWAY_ID, process.env.NOURIDE_CHAT_ID];
  const done = await client.post<ArtifactLink>("/artifacts/link", { path, ...(agent ? { agent } : {}), ...(agent && gateway && chat ? { gateway, chat } : {}) });
  if (done.link) say(`${GREEN}✓${RESET} ${done.link}`);
  else say(`${YELLOW}!${RESET} no link: the dashboard has no public address (${BOLD}[dashboard] public_url${RESET}). Its page is ${BOLD}${done.page}${RESET} on the dashboard.`);
  say(`${DIM}${done.agent} · ${done.path} · ${done.textElements} text elements${done.given ? `, ${done.given} given an id` : ""}${RESET}`);
  findings(done.findings);
}
