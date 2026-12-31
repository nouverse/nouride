import type { AckResponse, SenderRow, Client } from "@nouride/cli-kit";
import type { SenderAnswered } from "@nouride/wire";
import { BOLD, DIM, GREEN, RED, RESET, say, usageError, usageLines, YELLOW, flagValue, hasFlag, knownAction } from "@nouride/cli-kit";
import { saidSaved } from "../saved.ts";
import { seen } from "../seen.ts";
import { allowFrom } from "./access-list.ts";

/**
 * `nouride access` — who may talk to the agents.
 *
 * The list shows the platform *and* the reported name, because approving a pairing code is a decision
 * about a person and the code alone says nothing about who sent it.
 */
export async function access(client: Client, args: string[]): Promise<void> {
  const [action, target] = args;
  knownAction("access", action, ["approve", "mode", "allow", ...Object.keys(ANSWERED), "pending", "approved", "denied", "blocked", "list"]);

  if (action === "approve") {
    if (!target) usageError(`usage: nouride access approve <code> [--me | --as <person key> | --new "<name>"]`);
    // Who they are, so an agent knows them by name everywhere — yourself, somebody known, or new.
    const as = hasFlag(args, "--me") ? "me" : flagValue(args, "--as") ? `person:${flagValue(args, "--as")}` : flagValue(args, "--new") ? "new" : "";
    const query = new URLSearchParams({ code: target, ...(as ? { as } : {}), ...(as === "new" ? { name: flagValue(args, "--new")! } : {}) });
    const result = seen(await client.post<AckResponse & { person?: { name: string } | null; warning?: string }>(`/access/approve?${query}`));
    const sender = result.sender;
    say(
      `${GREEN}✓${RESET} approved ${BOLD}${sender?.senderName ?? sender?.senderId}${RESET} ` +
        `${DIM}on ${sender?.gatewayId}${RESET}` +
        (result.person ? `, linked to ${BOLD}${result.person.name}${RESET}` : ""),
    );
    if (result.warning) say(`${YELLOW}!${RESET} ${result.warning}`);
    return;
  }

  /**
   * `nouride access mode [allowlist|pair]` — the same switch the dashboard has.
   *
   * With no argument it says what is in force rather than changing anything: the destructive reading
   * of a bare `nouride access mode` would be "set it to nothing", and there is no such mode.
   */
  if (action === "mode") {
    if (!target) {
      const { mode } = await client.get<{ mode: string }>("/access");
      say(`${BOLD}${mode}${RESET} ${DIM}· nouride access mode <allowlist|pair>${RESET}`);
      return;
    }
    const result = await client.post<AckResponse>("/access/mode", { mode: target });
    return saidSaved(`access mode is now ${BOLD}${result.mode}${RESET}`, result);
  }

  /**
   * `nouride access allow <gateway:sender> [--name "<name>"]` — let somebody in before they have asked.
   * The pairing-era answer to an id written in config.toml: it lands under Approved, where Revoke and
   * Block reach it.
   */
  if (action === "allow") {
    // A whole list of them, from a file (`access-list.ts`).
    const from = flagValue(args, "--from");
    if (from !== undefined || hasFlag(args, "--from")) return allowFrom(client, { from, gateway: flagValue(args, "--gateway"), dryRun: hasFlag(args, "--dry-run") });
    if (!target || !target.includes(":")) {
      usageLines(`nouride access allow <gateway:sender> [--name "<name>"]\ne.g. whatsapp:main:+6281234567890, telegram:nouva:123456789 or telegram:nouva:@sam_lee`);
    }
    const at = partsAt(target);
    const name = flagValue(args, "--name");
    const query = new URLSearchParams({ gateway: target.slice(0, at), sender: target.slice(at + 1), ...(name ? { name } : {}) });
    const { who, sender } = seen(await client.post<SenderAnswered>(`/access/allow?${query}`));
    const called = sender?.senderName ? (who.endsWith(")") ? `${sender.senderName}, ${who}` : `${sender.senderName} (${who})`) : who;
    say(`${GREEN}✓${RESET} allowed ${BOLD}${called}${RESET} on ${sender?.gatewayId}`);
    // What their messages are matched by, where that is not what was just said: a number is WhatsApp's address of it.
    const by = sender && !who.includes(sender.senderId) ? `Their messages are matched by ${sender.senderId}. ` : "";
    return say(`${DIM}  ${by}Approved without a code; revoke or block them like anybody else.${RESET}`);
  }

  const done = action ? ANSWERED[action] : undefined;
  if (done) {
    // `gateway:sender` as one argument: that pair is the identity, and splitting it across two
    // positional arguments invites getting them the wrong way round.
    if (!target || !target.includes(":")) {
      usageError(`usage: nouride access ${action} <gateway:sender>`, "e.g. telegram:nouva:123456789");
    }
    const at = partsAt(target);
    const query = `gateway=${encodeURIComponent(target.slice(0, at))}&sender=${encodeURIComponent(target.slice(at + 1))}`;
    const { who } = seen(await client.post<SenderAnswered>(`/access/${action}?${query}`));
    return say(`${GREEN}✓${RESET} ${done} ${BOLD}${who}${RESET} on ${target.slice(0, at)}`);
  }

  const status = action && ["pending", "approved", "denied", "blocked"].includes(action) ? action : "";
  const find = flagValue(args, "--find");
  const query = new URLSearchParams({ ...(status ? { status } : {}), ...(find ? { q: find } : {}) }).toString();
  const { senders, approvedTotal } = seen(await client.get<{ senders: SenderRow[]; approvedTotal?: number }>(`/access${query ? `?${query}` : ""}`));
  if (!senders || senders.length === 0) return say(`${DIM}${find ? `nobody approved matches "${find}"` : "nobody has asked, and nobody is paired"}${RESET}`);

  for (const sender of senders) {
    const mark = MARK[sender.status];
    // The username or number they were let in or kept out by, beside the account that turned out to be theirs.
    const known = sender.knownAs ? `, known as ${sender.knownAs}` : "";
    const who = sender.senderName ? `${sender.senderName} ${DIM}(${sender.senderId}${known})${RESET}` : `${sender.senderId}${DIM}${known}${RESET}`;
    say(`${mark} ${who} ${DIM}· ${sender.gatewayId}${sender.status === "blocked" ? " · blocked" : ""}${RESET}`);
    const left = sender.expiresAt ? Math.max(0, sender.expiresAt - Date.now()) : 0;
    if (sender.status === "pending" && sender.code && !sender.told) {
      say(`    ${DIM}wrote, and got no answer: only who is let in is · nouride access approve ${sender.code}${RESET}`);
    } else if (sender.status === "pending" && sender.code) {
      say(`    ${BOLD}${sender.code}${RESET} ${DIM}· expires in ${Math.round(left / 60000)}m · nouride access approve ${sender.code}${RESET}`);
    }
    if (sender.status === "denied") {
      say(`    ${DIM}denied · may ask again in ${Math.ceil(left / 3_600_000)}h · nouride access reset ${sender.gatewayId}:${sender.senderId}${RESET}`);
    }
  }
  // A list let in from a file may be thousands: the newest are listed, and one beyond them is found by its id or name.
  const shown = senders.filter((sender) => sender.status === "approved").length;
  if (!find && approvedTotal !== undefined && approvedTotal > shown && status !== "pending" && status !== "denied" && status !== "blocked") {
    say(`${DIM}the newest ${shown} of ${approvedTotal.toLocaleString("en-US")} approved are listed · nouride access approved --find <id or name>${RESET}`);
  }
  say();
  say(`${DIM}nouride access approve <code> [--me | --as <key> | --new "<name>"]${RESET}`);
  say(`${DIM}nouride access allow <gateway:sender> [--name "<name>"]${RESET}`);
  say(`${DIM}nouride access allow --from <file> --gateway <connection> [--dry-run]${RESET}`);
  say(`${DIM}nouride access deny|block|revoke|reset|unblock <gateway:sender>${RESET}`);
  say(`${DIM}nouride access mode [allowlist|pair]${RESET}`);
}

/**
 * Where `gateway:sender` parts: behind the connection's `platform:name`. The rest is the sender's, colons and all, as in
 * a pasted `https://t.me/…`.
 */
function partsAt(target: string): number {
  const first = target.indexOf(":");
  const second = target.indexOf(":", first + 1);
  return second < 0 ? first : second;
}

const MARK: Record<SenderRow["status"], string> = {
  approved: `${GREEN}✓${RESET}`,
  pending: `${YELLOW}●${RESET}`,
  denied: `${RED}✗${RESET}`,
  blocked: `${RED}⊘${RESET}`,
};

/**
 * The answers about one sender, and how each reads once done. Deny is "no, this time" — they may ask
 * again after a while, or at once after a reset; block lasts until an unblock.
 */
const ANSWERED: Record<string, string> = {
  deny: "denied",
  block: "blocked",
  revoke: "revoked",
  reset: "reset, so they may ask again:",
  unblock: "unblocked, so they may ask again:",
};

/**
 * Every verb that changes somebody's standing, `mode <x>` aside. Each must reach a person when an agent runs it —
 * `@nouride/policy`'s `own-cli.ts` copies this list.
 */
export const ACCESS_CHANGES = ["approve", "allow", ...Object.keys(ANSWERED)];
