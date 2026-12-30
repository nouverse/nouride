import { readStdin } from "@nouride/runtime";
import { BOLD, DIM, GREEN, RED, RESET, YELLOW, fail, say, usageError, usageLines, flagValue, hasFlag } from "@nouride/cli-kit";
import { parseWakeUp, scheduleWakeUp, wakeUpUsage } from "../wake-up.ts";
import type { Client, StatusResponse, AckResponse } from "@nouride/cli-kit";
import { saidSaved } from "../saved.ts";

export async function gateway(client: Client, args: string[]): Promise<void> {
  const [action, id] = args;
  const status = await client.get<StatusResponse>("/status");

  if (!action || action === "list" || action === "status") {
    if (status.gateways.length === 0) return say(`${DIM}no gateways configured${RESET}`);
    for (const g of status.gateways) {
      const colour = g.status === "connected" ? GREEN : g.status === "dead" ? RED : YELLOW;
      say(`${colour}●${RESET} ${BOLD}${g.id}${RESET} ${DIM}${g.platform} · ${g.status}${RESET}`);
      // Why it is not up yet, where it said: "connecting" alone reads as hung.
      if (g.waiting) say(`  ${DIM}${g.waiting}${RESET}`);
    }
    return;
  }

  if (action === "restart") {
    const ids = status.gateways.map((g) => g.id).join(", ");
    if (!id) usageError("Which gateway?", `Try one of: ${ids}`);
    // Before the follow-up: a mistyped id left one behind that woke the agent about a restart that never was.
    if (!status.gateways.some((g) => g.id === id)) fail(`no gateway "${id}"`, `Try one of: ${ids}`);
    /**
     * Same rule as `nouride restart`, for the same reason.
     *
     * Restarting the gateway this conversation arrived on ends the conversation — the socket the
     * reply would have gone out on is the one being torn down. So the follow-up turn is created
     * first, and it is created for *every* gateway rather than only the current one: an agent
     * restarting somebody else's Discord connection still needs to say whether it came back.
     */
    const wake = parseWakeUp(args, `restarting ${id}`);
    if (!wake && !hasFlag(args, "--no-then")) {
      usageLines(
        wakeUpUsage(
          `nouride gateway restart ${id}`,
          `nouride gateway restart ${id} --then "confirm ${id} reconnected"`,
        ),
      );
    }
    const job = wake ? await scheduleWakeUp(client, { ...wake, since: `A restart of the connection ${id} was asked for` }) : undefined;
    const result = await client.softPost<AckResponse>(`/gateways/${id}/restart`).catch(async (err: Error & { hint?: string; status?: number }) => {
      // Refused, so nothing restarted. A request that got no answer may have, and keeps its follow-up.
      if (job && err.status !== undefined && err.status < 500) await client.del(`/cron/${job}`);
      return fail(err.message, err.hint);
    });
    return say(`${GREEN}✓${RESET} restarted ${id}, now ${result.status}`);
  }

  if (action === "add" || action === "set") {
    const flag = (key: string): string | undefined => flagValue(args, `--${key}`);
    const has = (key: string): boolean => hasFlag(args, `--${key}`);

    const platform = flag("platform");
    const instance = flag("name") ?? id;
    if (!platform || !instance) {
      usageLines(
        `${DIM}nouride gateway add --platform <discord|telegram|whatsapp> --name <instance>\n` +
          `  --agent <id>              which agent answers on it\n` +
          `  --stdin                   read the bot token from stdin (preferred)\n` +
          `  --token <value>           inline, kept forever in the grant and the audit log\n` +
          `  --token-secret <name>     use a secret already in the store\n` +
          `  --session-dir <path>      WhatsApp only: where the pairing lives\n` +
          `  --disabled                write it but do not connect yet\n\n` +
          `The id becomes <platform>:<name>. That is what sessions, people ids and the access\n` +
          `allowlist are keyed by, so pick it deliberately. \`nouride gateway rename\` exists but\n` +
          `it is a database migration, not a label change.\n\n` +
          `WhatsApp pairs by QR after it starts: \`nouride gateway\` shows the state. Each number is a\n` +
          `connection of its own, with its own name, its own agent and its own code to scan: add a\n` +
          `second one the same way, for another agent. An agent has one connection on each chat app.${RESET}`,
      );
    }

    // Read before the request, so a missing token is not a half-created connection.
    let token = flag("token");
    if (hasFlag(args, "--stdin")) {
      token = (await readStdin()).trim();
      if (!token) return fail("--stdin was given but nothing arrived on stdin");
    }
    const tokenSecret = flag("token-secret");
    if (tokenSecret && !token) {
      /**
       * A stored secret is referenced by writing the config without a token.
       *
       * `saveGateway` derives the secret name from the instance, so the honest way to reuse an
       * existing one is to store it under that name first. Said rather than silently ignored.
       */
      say(`${DIM}  using the stored secret: make sure it is named for this instance${RESET}`);
    }

    if (has("enabled") && has("disabled")) usageError("Give --enabled or --disabled, not both.");
    // `set` says nothing about it unless asked, or a change of agent switches a bot that was turned off back on.
    const enabled = has("disabled") ? false : has("enabled") || action === "add" ? true : undefined;

    const result = await client.post<AckResponse>("/gateways", {
      platform,
      name: instance,
      ...(enabled === undefined ? {} : { enabled }),
      ...(token ? { token } : {}),
      ...(flag("agent") ? { agent: flag("agent") } : {}),
      ...(flag("session-dir") ? { sessionDir: flag("session-dir") } : {}),
    });
    // A gateway is a socket opened at boot: the config is written, and nothing listens on it until the restart.
    saidSaved(`${BOLD}${platform}:${instance}${RESET}`, result, `nouride restart --then "confirm ${platform}:${instance} connected"`);
    // As the connection now is: `set` may have left one that was off, off.
    const off = action === "set" ? (await client.get<{ gateways: { id: string; enabled: boolean }[] }>("/gateways")).gateways.some((g) => g.id === `${platform}:${instance.toLowerCase()}` && !g.enabled) : has("disabled");
    if (action === "set" && off) say(`${DIM}  it is off: --enabled switches it on${RESET}`);
    // A number is linked by a scan, not by this command: where its code is, said once, since nothing else on a terminal does.
    if (platform === "whatsapp" && !off) {
      say(`${DIM}  This number's code to scan is on ${flag("agent") ? `${flag("agent")}'s` : "its agent's"} Connections page in the dashboard once it has started. Scan it from the phone that holds the number.${RESET}`);
    }
    return;
  }

  if (action === "rm" || action === "delete") {
    if (!id) usageError("Which gateway?", "nouride gateway rm <platform:instance>");
    // Applied when the daemon could take the connection down itself; a restart otherwise (`removeGateway`).
    const removed = await client.del<AckResponse>(`/gateways/${encodeURIComponent(id)}`);
    saidSaved(`removed ${BOLD}${id}${RESET} ${DIM}(its sessions and history stay)${RESET}`, removed);
    if (removed.stillNamed) say(`${YELLOW}Take ${id} out of [channels] in the config.toml of ${removed.stillNamed.join(", ")}: it could not be changed, and an agent that names it does not load.${RESET}`);
    return;
  }

  usageError(
    `Unknown gateway action "${action}".`,
    "Use: list, add, set, rm <id>, restart <id>, rename <old> <new>",
  );
}
