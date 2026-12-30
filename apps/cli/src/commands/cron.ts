import { plural } from "@nouride/shared";
import type { CronDetailResponse, CronJobRow, CronListResponse, CronRunOutcome, Client } from "@nouride/cli-kit";
import { BOLD, DIM, GREEN, RED, RESET, say, usageError, usageLines, flagValue, hasFlag, sessionMode, knownAction } from "@nouride/cli-kit";
import { answerStep, runMark, sayRunSteps, scriptFromFile, stepsFromFile } from "./cron-steps.ts";

/**
 * `nouride cron` — the operator's side of the scheduler.
 *
 * Two things here that an agent cannot reach without a human seeing the prompt, both for the same reason:
 * reaching this command means holding the control token or an operator account.
 *
 * - `--command` and `--script` create a job that runs a program on the host with no model and no approval gate.
 * - `--gateway`/`--chat` point a job at any conversation, including one the creator is not in.
 *
 * And one thing that matters more than either: `nouride cron run <id>` fires a job immediately.
 * Waiting until 09:00 to discover a daily report is broken is not a development loop.
 */
export async function cron(client: Client, args: string[]): Promise<void> {
  const [action, id] = args;
  knownAction("cron", action, ["add", "update", "rm", "remove", "enable", "disable", "run", "runs", "continue", "stop", "list"]);
  const flag = (name: string): string | undefined => flagValue(args, `--${name}`);
  const has = (name: string): boolean => hasFlag(args, `--${name}`);

  if (action === "add") return await addJob(client, args);

  /**
   * `update` — the last verb the deleted `cron_manage` had that this did not.
   *
   * Over `POST /cron/:id`, which already existed for the dashboard. Only the fields named are sent, so
   * changing a schedule does not silently reset a name and changing a name does not reset a schedule —
   * the tool behaved the same way, and a partial update that quietly blanks the rest is the kind of
   * thing nobody notices until a job fires at the wrong hour.
   */
  if (action === "update") {
    const at = flag("at");
    const every = flag("every");
    const cronExpr = flag("cron");
    const name = flag("name");
    const text = flag("text");
    const message = flag("message");
    const agent = flag("agent");
    const steps = flag("steps");

    if (!id || (!at && !every && !cronExpr && !flag("tz") && !name && !text && !message && !agent && !steps)) {
      usageLines(
        `${DIM}nouride cron update <id> [--name <name>] [--at <2h|timestamp> | --every <15m> | --cron "0 9 * * *"]\n` +
          `  [--tz <zone>] [--text <message> | --message <prompt> | --steps <file.json>] [--agent <id>]${RESET}`,
      );
    }

    const { job } = await client.post<{ job: CronJobRow }>(`/cron/${encodeURIComponent(id)}`, {
      ...(name ? { name } : {}),
      ...(agent ? { agentId: agent } : {}),
      ...(at ? { at } : {}),
      ...(every ? { every } : {}),
      ...(cronExpr ? { cron: cronExpr } : {}),
      ...(flag("tz") ? { tz: flag("tz") } : {}),
      ...(steps ? { payload: { kind: "steps", steps: await stepsFromFile(steps) } } : {}),
      ...(message && !steps ? { payload: { kind: "agentTurn", message } } : {}),
      ...(text && !message && !steps ? { payload: { kind: "systemEvent", text } } : {}),
    });

    say(`${GREEN}✓${RESET} updated ${BOLD}${job.name}${RESET} ${DIM}${job.id}${RESET}`);
    return say(`${DIM}  next ${job.nextRunAt ? new Date(job.nextRunAt).toISOString() : "never"}${RESET}`);
  }

  if (action === "rm" || action === "remove") {
    if (!id) usageError(`usage: nouride cron rm <id>`);
    await client.del(`/cron/${encodeURIComponent(id)}`);
    return say(`${GREEN}✓${RESET} removed ${id}`);
  }

  if (action === "enable" || action === "disable") {
    if (!id) usageError(`usage: nouride cron ${action} <id>`);
    await client.post(`/cron/${encodeURIComponent(id)}/${action}`);
    return say(`${GREEN}✓${RESET} ${action}d ${id}`);
  }

  if (action === "run") {
    if (!id) usageError(`usage: nouride cron run <id>`);
    say(`${DIM}running…${RESET}`);
    const { outcome } = await client.post<{ outcome: CronRunOutcome }>(
      `/cron/${encodeURIComponent(id)}/run`,
      undefined,
      { wait: true },
    );
    say(`${runMark(outcome.status as Parameters<typeof runMark>[0])} ${outcome.status}`);
    return outcome.result ? say(`${DIM}${outcome.result}${RESET}`) : undefined;
  }

  if (action === "continue" || action === "stop") return await answerStep(client, action, id);

  if (action === "runs") {
    if (!id) usageError(`usage: nouride cron runs <id>`);
    const { job, runs } = await client.get<CronDetailResponse>(`/cron/${encodeURIComponent(id)}`);
    say(`${BOLD}${job.name}${RESET} ${DIM}${job.id} · ${job.describes}${RESET}`);
    if (!runs || runs.length === 0) return say(`${DIM}no runs yet${RESET}`);
    for (const run of runs) {
      const took = run.finishedAt ? `${Math.round((run.finishedAt - run.startedAt) / 1000)}s` : run.status === "waiting" ? `waiting · ${run.id}` : "unfinished";
      say(`${runMark(run.status)} ${new Date(run.startedAt).toISOString()} ${DIM}${took}${RESET}`);
      if (run.result) say(`${DIM}    ${String(run.result).split("\n")[0]?.slice(0, 160) ?? ""}${RESET}`);
      sayRunSteps(run);
    }
    return;
  }

  const { jobs, timezone } = await client.get<CronListResponse>(
    `/cron${has("all") ? "?all=1" : ""}`,
  );
  if (!jobs || jobs.length === 0) {
    return say(`${DIM}nothing scheduled: nouride cron add --name … --every 1h --gateway … --chat …${RESET}`);
  }

  say(`${DIM}times in ${timezone}${RESET}`);
  say();
  for (const job of jobs) {
    const mark = job.enabled ? `${GREEN}●${RESET}` : `${DIM}○${RESET}`;
    const next = job.nextRunAt
      ? new Date(job.nextRunAt).toLocaleString("sv-SE", { timeZone: timezone })
      : job.trigger.kind === "manual" && job.enabled
        ? "when started"
        : job.disabledReason
        ? // Red for what went wrong. Nothing did where it did what it was set to: a one-shot kept by `--keep` after it
          // ran, one told to tell once that told, one given a length of time that lasted it.
          `${DONE_AS_SET.includes(job.disabledReason) ? DIM : RED}${job.disabledReason}${RESET}`
        : "paused";
    say(`${mark} ${BOLD}${job.name}${RESET} ${DIM}${job.id}${RESET}`);
    say(`    ${job.describes} ${DIM}·${RESET} next ${next}`);
    say(
      `    ${DIM}${job.agentId} → ${job.target.gatewayId} ${job.target.chatId}` +
        ` · ${job.session}` +
        `${job.payload.kind === "steps" ? ` · ${job.payload.steps.length} ${plural(job.payload.steps.length, "step")}` : ""}` +
        ` · ${job.runCount} ${plural(job.runCount, "run")}` +
        `${job.failCount > 0 ? `, ${job.failCount} failed` : ""}${RESET}`,
    );
  }
  say();
  say(`${DIM}nouride cron run <id>  ·  runs <id>  ·  update <id>  ·  disable <id>  ·  rm <id>  ·  --all${RESET}`);
  say(`${DIM}a run that waits for a person: nouride cron continue <run id>  ·  stop <run id>${RESET}`);
}

/** Why a job is off where nothing went wrong: it did what it was set to do, and turned itself off. */
const DONE_AS_SET = ["fired", "told", "ended"];

/** `nouride cron add`: one thing, or with `--steps` a list of them, on a schedule or started by hand. */
async function addJob(client: Client, args: string[]): Promise<void> {
  const flag = (name: string): string | undefined => flagValue(args, `--${name}`);
  const has = (name: string): boolean => hasFlag(args, `--${name}`);
  const name = flag("name");
  if (!name) {
    usageLines(
      `${DIM}nouride cron add --name <name> (--at <2h|timestamp> | --every <15m> | --cron "0 9 * * *" | --manual)\n` +
        `  --gateway <id> --chat <id>          where it goes (from an agent: this conversation)\n` +
        `  --agent <id>                        which agent runs it (from an agent: that agent)\n` +
        `  --text <message>                    a plain reminder, no model call\n` +
        `  --message <prompt>                  wake the agent with this instead\n` +
        `  --command <shell>                   run a command, no model call; a run that prints nothing sends nothing\n` +
        `  --script <file> --about <words>     run a script the job keeps: its text, and a line of what it does\n` +
        `  --run <program>                     …what runs it: sh (the default), python3, bun\n` +
        `  --secrets <name,name>               …the agent's secrets it is handed, by name\n` +
        `  --then agent                        …and wake the agent with what it printed, when it printed something\n` +
        `  --mission <goal>                    long work: each run a mission, ended at the reviewer\n` +
        `  --check <command>                   …a command whose exit says a run is done\n` +
        `  --no-review                         …and no reviewer: the check is the whole answer\n` +
        `  --draft                             …and each run drafts it for a person to start, and starts nothing\n` +
        `  --steps <file.json>                 several of these in a fixed order: the list, as JSON\n` +
        `  --manual                            no time: it runs when somebody starts it\n` +
        `  --session <fresh|isolated|chat>     history: none (default), private, or the chat's\n` +
        `  --once                              tell once, then turn itself off\n` +
        `  --for <6h>                          stop by itself after that long, and say so where it reports\n` +
        `  --tz <zone> --quiet --keep${RESET}`,
    );
  }

  const command = flag("command");
  const script = flag("script");
  const message = flag("message");
  const text = flag("text");
  const goal = flag("mission");
  const steps = flag("steps");
  const payload = steps
    ? { kind: "steps", steps: await stepsFromFile(steps) }
    : goal
    ? { kind: "mission", goal, ...(flag("check") ? { checks: [flag("check")] } : {}), ...(has("no-review") ? { review: false } : {}), ...(has("draft") ? { draft: true } : {}) }
    : script
    ? {
        kind: "command",
        // The program alone: the daemon writes the text to a file of the run and hands that file to it.
        argv: [flag("run") ?? "sh"],
        script: {
          text: await scriptFromFile(script),
          about: flag("about") ?? "",
          ...(flag("secrets") ? { secrets: flag("secrets")!.split(",").map((secret) => secret.trim()).filter(Boolean) } : {}),
        },
        then: flag("then") === "agent" ? "agentTurn" : "deliver",
        ...(flag("cwd") ? { cwd: flag("cwd") } : {}),
      }
    : command
    ? {
        kind: "command",
        // `sh -lc` because an operator typing `--command` means a shell line, not an argv. The
        // agent reaching this argv meets a hardline gate — see `schedulesAShellCommand` in @nouride/policy.
        argv: ["sh", "-lc", command],
        then: flag("then") === "agent" ? "agentTurn" : "deliver",
        ...(flag("cwd") ? { cwd: flag("cwd") } : {}),
      }
    : message
      ? { kind: "agentTurn", message }
      : { kind: "systemEvent", text: text ?? name };

  const { job } = await client.post<{ job: CronJobRow }>("/cron", {
    // From an agent's own turn the daemon sets these, the way `wake-up` and `update` already read
    // them: an agent scheduling something for itself should not have to name itself to be heard.
    agentId: flag("agent") ?? process.env.NOURIDE_AGENT_ID ?? "",
    name,
    ...(flag("at") ? { at: flag("at") } : {}),
    ...(flag("every") ? { every: flag("every") } : {}),
    ...(flag("cron") ? { cron: flag("cron") } : {}),
    ...(flag("tz") ? { tz: flag("tz") } : {}),
    ...(has("manual") ? { manual: true } : {}),
    payload,
    target: {
      gatewayId: flag("gateway") ?? process.env.NOURIDE_GATEWAY_ID ?? "",
      chatId: flag("chat") ?? process.env.NOURIDE_CHAT_ID ?? "",
    },
    session: sessionMode(flag("session")),
    // `--for` as it was typed: the daemon reads a length of time, and says what one is where this is none.
    delivery: { mode: has("quiet") ? "none" : "announce", ...(has("once") ? { once: true } : {}), ...(flag("for") ? { lasts: flag("for") } : {}) },
    keepAfterRun: has("keep"),
  });

  say(`${GREEN}✓${RESET} scheduled ${BOLD}${job.name}${RESET} ${DIM}${job.id}${RESET}`);
  return say(`${DIM}  next ${job.nextRunAt ? new Date(job.nextRunAt).toISOString() : "never"}${RESET}`);
}
