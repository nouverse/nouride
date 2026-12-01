/**
 * `nouride agents install <cli>`: a coding CLI installed for every agent, by the daemon, as the card's Install button
 * has it installed (`external-agents/cli-jobs.ts`): a built-in one by its package, or by its maker's own script
 * (Antigravity, Grok Build), whose installers leave the CLI in the installing user's HOME and which the
 * orchestrator could not install with a package manager. This command starts it and prints how it goes.
 */

import { GREEN, RESET, emit, fail, say, usageError } from "@nouride/cli-kit";
import type { Client, ExternalClisResponse } from "@nouride/cli-kit";
import { followJob, realPause, type Pause } from "./agents-job.ts";

const USAGE = "Usage: nouride agents install <cli> (`nouride agents scan` lists them)";

export async function installCli(client: Client, args: readonly string[], pause: Pause = realPause): Promise<void> {
  const [id] = args;
  if (!id) usageError("Which coding CLI?", USAGE);
  const cli = (await client.get<ExternalClisResponse>("/external-clis?fresh=1")).clis.find((entry) => entry.id === id);
  if (!cli) usageError(`No coding CLI "${id}" here.`, USAGE);
  const job = await followJob(client, `/external-clis/${id}/install`, cli.name, pause);
  emit({ cli: id, installed: job.phase === "done", changed: job.changed, version: job.version ?? null, ...(job.problem ? { problem: job.problem } : {}) });
  if (job.phase === "failed") fail(job.problem ?? `${cli.name} was not installed`, "Nothing was set up for the agents.");
  if (!job.changed) return say(`${GREEN}✓${RESET} ${cli.name} is installed already${job.version ? `, at ${job.version}` : ""}`);
  say(`${GREEN}✓${RESET} ${cli.name}${job.version ? ` ${job.version}` : ""} is installed for every agent. Sign in to it on the Models page.`);
}
