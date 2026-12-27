/**
 * Which conversations a list, a page of one or its count is about (`SessionStore.list`), and the WHERE clause that asks
 * for them.
 */

import { APP_GATEWAY_ID } from "@nouride/shared";

/** How to page and narrow the conversation list. Every field is optional; none of them is a default. */
export interface SessionListOptions {
  /** At most this many, newest first. Capped at 500 — this is a list somebody scrolls. */
  limit?: number;
  /** Only conversations last touched before this moment. The "load more" cursor. */
  before?: number;
  agentId?: string;
  /** Matched against the conversation's opening question and its chat id. */
  query?: string;
  /**
   * With `query`, a search of people too: a conversation whose opener's address holds the words, or whose opener is one
   * of these (`opened_by`: those whose name holds them, where names are kept). An open agent's page lists strangers, who
   * are looked for by name or number; the household's list is searched by what was asked, and does not pass it.
   */
  queryOpeners?: readonly string[];
  /** Only these conversations, by their ids: the ones an account pinned. None given is none of them. */
  ids?: readonly string[];
  /** Leave out one connection's conversations — the missions' own, which are not a person's chats. */
  notGateway?: string;
  /** Only one connection's conversations: an agent's newest in the dashboard, past a busy bot's chats elsewhere. */
  gateway?: string;
  /** Only the conversations in one chat: every agent's that has one there. */
  chatId?: string;
  /** Only the conversations in chats whose id starts so: one connected app's own (`mcp-server/conversations.ts`). */
  chatPrefix?: string;
  /** Only these connections' conversations: an open agent's with the public, on the connections it owns. None given is none. */
  gateways?: readonly string[];
  /**
   * Leave out each of these agents' conversations on these connections of its own: an open agent's with the public,
   * which have a place of their own. Another agent's conversation on such a connection is a known person's, and stays.
   */
  notPublic?: readonly { agentId: string; gateways: readonly string[] }[];
  /** Only the conversations one of these opened (`opened_by`): a reader's own. None given is none of them. */
  openedBy?: readonly string[];
  /** Only the conversations none of these opened, or nobody did: the ones nobody in People is known for. */
  notOpenedBy?: readonly string[];
}

/**
 * An address's own part in SQL: what comes before an `@` that is not its first character. A WhatsApp number's
 * `62812@s.whatsapp.net` is `62812`; a Telegram `@name` and an id with no `@` are themselves.
 */
const ownPart = (expr: string) => `(CASE WHEN instr(${expr}, '@') > 1 THEN substr(${expr}, 1, instr(${expr}, '@') - 1) ELSE ${expr} END)`;

/**
 * Never where a connected app makes its own calls (`gateways/app.ts` `directChat`): it is kept for whose it is, and
 * nothing is said in it. Each `_` is one character of the connection's id, the only form such a chat's own has.
 */
const NO_CONVERSATION = `NOT (s.gateway = '${APP_GATEWAY_ID}' AND s.chat_id LIKE 'mcp-____________-own-%')`;

/**
 * The shared WHERE clause, and why the search reaches into `turn_records`.
 *
 * What the dashboard shows as a conversation's name is the first thing that was asked in it, which
 * lives in the turn records rather than here — so a search that only looked at this table could
 * match nothing a reader can see on screen. The alternative was to fetch every title and filter in
 * the route, which is the same join done worse: unindexed, in application memory, and paged after
 * the fact. Same database, one statement.
 */
export function listFilter(options: SessionListOptions): { where: string; params: unknown[] } {
  const clauses: string[] = [NO_CONVERSATION];
  const params: unknown[] = [];

  if (options.agentId) {
    clauses.push("s.agent_id = ?");
    params.push(options.agentId);
  }
  if (options.ids) {
    clauses.push("s.id IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(options.ids));
  }
  if (options.notGateway) {
    clauses.push("s.gateway <> ?");
    params.push(options.notGateway);
  }
  if (options.gateway) {
    clauses.push("s.gateway = ?");
    params.push(options.gateway);
  }
  if (options.chatId) {
    clauses.push("s.chat_id = ?");
    params.push(options.chatId);
  }
  if (options.chatPrefix) {
    clauses.push("substr(s.chat_id, 1, ?) = ?");
    params.push(options.chatPrefix.length, options.chatPrefix);
  }
  if (options.gateways) {
    if (options.gateways.length === 0) clauses.push("0");
    else {
      clauses.push(`s.gateway IN (${options.gateways.map(() => "?").join(", ")})`);
      params.push(...options.gateways);
    }
  }
  for (const open of options.notPublic ?? []) {
    if (open.gateways.length === 0) continue;
    clauses.push(`NOT (s.agent_id = ? AND s.gateway IN (${open.gateways.map(() => "?").join(", ")}))`);
    params.push(open.agentId, ...open.gateways);
  }
  if (options.notOpenedBy && options.notOpenedBy.length > 0) {
    clauses.push(`(s.opened_by IS NULL OR s.opened_by NOT IN (${options.notOpenedBy.map(() => "?").join(", ")}))`);
    params.push(...options.notOpenedBy);
  }
  if (options.openedBy) {
    if (options.openedBy.length === 0) clauses.push("0");
    else {
      clauses.push(`s.opened_by IN (${options.openedBy.map(() => "?").join(", ")})`);
      params.push(...options.openedBy);
    }
  }
  if (options.before !== undefined) {
    clauses.push("s.updated_at < ?");
    params.push(options.before);
  }
  const query = options.query?.trim();
  if (query) {
    // Escaped, because `%` and `_` are wildcards and an operator searching for `100%` means it
    // literally. LIKE is case-insensitive for ASCII in SQLite, which is the whole requirement.
    const like = `%${query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const openers = options.queryOpeners;
    // A search of people: the chat's id and the opener's address on their own part, without the app's name before
    // or its domain after (`@s.whatsapp.net`, `@g.us`), which every row of that app holds and no person typed. An
    // address typed whole, `62812@s.whatsapp.net` as the page shows one with no name, is matched whole.
    const whole = query.indexOf("@") > 0;
    const own = (expr: string) => (whole ? expr : ownPart(expr));
    const chat = openers ? own("s.chat_id") : "s.chat_id";
    const people = openers
      ? ` OR ${own("substr(s.opened_by, instr(s.opened_by, ':') + 1)")} LIKE ? ESCAPE '\\'${openers.length > 0 ? ` OR s.opened_by IN (${openers.map(() => "?").join(", ")})` : ""}`
      : "";
    clauses.push(
      `((SELECT t.prompt FROM turn_records t WHERE t.session_id = s.id ORDER BY t.rowid LIMIT 1)
          LIKE ? ESCAPE '\\'
        OR s.title LIKE ? ESCAPE '\\'
        OR s.given_title LIKE ? ESCAPE '\\'
        OR ${chat} LIKE ? ESCAPE '\\'${people})`,
    );
    params.push(like, like, like, like, ...(openers ? [like, ...openers] : []));
  }

  return { where: `WHERE ${clauses.join(" AND ")}`, params };
}
