/**
 * One prompt to an agent's coding CLI in a session of its own, answered in words: a helper job of Nouride's, the
 * nightly memory pass, on an install with no model of its own to run it on (a person with a subscription and no API
 * key). The pass asked a provider that was not there, every conversation it tried to file failed, and nothing an agent
 * was told was remembered past the day.
 *
 * Not a turn: no tool of Nouride's is lent, as those answer inside one, and what the CLI asks leave for is refused. The
 * job reads what it is given and writes its answer; the CLI is set to its most asking mode, so a command it reaches for
 * is a question, and the question is a no. The session is let go when it has answered. It is paid from the plan the
 * agent's account is on, as the agent's own turns are: what the CLI says the prompt took is handed back with the
 * answer, null where it says nothing, for a job that counts what it spends.
 *
 * `model`: the model of the CLI it runs on, set on its own session: the tier its job names, else the one the agent
 * runs on. Without it the session stayed on the CLI's own default, whatever the agent's page had chosen, while the page
 * said its memory and its reviews used the model chosen there. One the CLI does not take leaves its own, and is logged.
 */

import { modesOf } from "@nouride/acp";
import { contained, createLogger } from "@nouride/shared";
import type { CliConnection } from "./connection.ts";
import { chosen } from "./permission.ts";

const log = createLogger("external-agents");

/** What a helper's prompt opens with: who is asking, and that the answer is the text asked for and nothing done. */
export const HELPER_OPENING =
  "[Nouride: a helper job of the daemon's, not a message from a person. Read what follows and answer with exactly the text it asks for, in the form it asks for. Use no tools, change nothing and ask nothing.]";

let asked = 0;

/** A helper prompt's answer, and the tokens its CLI reported for it: null where the CLI reports none. */
export interface HelperAnswer {
  text: string;
  tokens: number | null;
}

/** `signal`: its asker gave up (a time limit, a turn stopped): the CLI's prompt is cancelled, and the answer refused. */
export async function promptOnce(cli: CliConnection, text: string, model?: string, runs?: (key: string, at: number, ended: boolean) => void, signal?: AbortSignal): Promise<HelperAnswer> {
  signal?.throwIfAborted();
  // Held while its session opens too: a CLI with nothing at work in it is stopped where its agent moves to another account.
  const release = cli.hold();
  try {
    return await promptIn(cli, text, model, runs, signal);
  } finally {
    release();
  }
}

async function promptIn(cli: CliConnection, text: string, model: string | undefined, runs: ((key: string, at: number, ended: boolean) => void) | undefined, signal: AbortSignal | undefined): Promise<HelperAnswer> {
  const key = `helper|${(asked += 1)}`;
  const mode = modesOf(cli.row, cli.row.modes?.all ? "all" : "risky");
  const note = (line: string) => log.info("a helper prompt's session kept what its CLI had", { agent_id: cli.agentId, said: line });
  const sessionId = await cli.session(key, cli.launch.cwd, undefined, [], async (id) => cli.settle(id, { mode, ...(model ? { model } : {}), note }));
  const done = cli.use(sessionId);
  let said = "";
  const cancel = contained(log, "could not cancel a helper prompt its asker gave up on", () => cli.cancel(sessionId));
  signal?.addEventListener("abort", cancel, { once: true });
  // When it ran, as a chat's prompt is kept: a command begun meanwhile is no chat's to show (`left-running.ts`).
  runs?.(key, Date.now(), false);
  try {
    // Given up on while its session opened: the signal had fired before anything listened to it.
    signal?.throwIfAborted();
    const answered = await cli.prompt(
      sessionId,
      [{ type: "text", text: `${HELPER_OPENING}\n\n${text}` }],
      (update) => {
        if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") said += update.content.text;
      },
      async (request) => chosen({ status: "denied", by: "nouride" }, request.options),
    );
    signal?.throwIfAborted();
    return { text: said.trim(), tokens: answered.usage?.totalTokens ?? null };
  } finally {
    signal?.removeEventListener("abort", cancel);
    runs?.(key, Date.now(), true);
    done();
    cli.forget(key);
  }
}
