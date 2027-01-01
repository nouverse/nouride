/**
 * Parsing a leading slash command out of a message.
 */

/** A leading slash command, or null. `/model gpt-4o` → `{ command: "/model", args: ["gpt-4o"] }`. */
export function parseCommand(text: string): { command: string; args: string[] } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;

  const parts = trimmed.slice(1).split(/\s+/);
  const name = parts[0];
  if (!name) return null;

  // Telegram appends the bot username to commands in groups: `/new@nouride_bot`.
  const command = `/${name.split("@")[0]!.toLowerCase()}`;
  return { command, args: parts.slice(1) };
}

/**
 * The command of a message that may open with whom it is for: `@bot /btw …`, `nova: /btw …`, as a room has it. For what
 * must tell a command from words before routing says which agent that is; what is run is parsed from the routed text.
 */
export function commandAddressed(text: string): ReturnType<typeof parseCommand> {
  return parseCommand(afterAddress(text));
}

/** What a message says once the tags and names it opens with are taken off: the whole of it where it opens with none. */
export function afterAddress(text: string): string {
  return text.replace(/^\s*(?:(?:<@!?\d+>|@\S+)[\s,:]*|[\p{L}\p{N}_-]+:\s*)+/u, "");
}

/**
 * Whether a token is a platform mention rather than a command argument.
 *
 * Discord: `<@123>`, `<@!123>` (with or without nickname flag).
 * Telegram / plain text: `@username` — but only when it is the whole token, not an approval id
 * that happens to contain `@`.
 *
 * Used by `/approve` and `/deny` to ignore a trailing mention of the bot the operator addressed the
 * command to. Without this, `/approve @Nero | Infra Agent` on Discord produced args
 * `["<@1111111111111111111>"]`, which was treated as an explicit approval id, matched nothing, and
 * replied "not waiting for an answer any more" — while the request sat unresolved.
 */
export function isPlatformMention(token: string): boolean {
  // Discord: <@id> or <@!id>
  if (/^<@!?\d+>$/.test(token)) return true;
  // A bare @word that is not an approval id (apr_…). Telegram strips the leading @
  // before delivering, so this mainly catches Discord display-name fragments — but it
  // costs nothing to be safe.
  if (/^@\w+$/.test(token)) return true;
  return false;
}
