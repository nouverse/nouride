/**
 * Which columns hold a key — a gateway, a conversation, a chat, an agent, a person — and in what shape.
 *
 * Data only. Four operations change or remove a key across the whole schema, and each used to keep its own list:
 * `nouride gateway rename` (`modules/gateways/rename.ts`), a chat its platform gave another id (`chat-move.ts`), ending
 * a conversation (`pipeline/conversation-end.ts`) and forgetting a person. A list kept by hand only ever shrinks — a
 * dropped table makes the operation throw, so somebody notices — while a table added later is missed in silence. That
 * is how the rename came to skip the room log, the event stream, the inbox, the turn journal and memory: every one of
 * them was added after its list.
 *
 * So the lists are this one, and `tests/contracts/key-columns.test.ts` walks the migrated schema against it: a
 * column whose name says it holds a key fails the build until it is classified here, an entry whose column is gone
 * fails too, and the rename and a chat's move are each run over a row in every table to prove they reach each column
 * they should.
 *
 * Read by the data layer only — the rename and the move, which build their SQL from it, and the tests.
 */

/** What a column's value is, which decides what changing that key has to do to it. */
export type KeyKind =
  /** A gateway instance id on its own: `telegram:nouva`. */
  | "gateway"
  /** A conversation's id, `ses_<agent>:<gateway>:<chat>` — the gateway sits inside it (`@nouride/shared` `sessionId`). */
  | "session"
  /** Memory's key of a chat: `<gateway>:<chat>`, and nothing after it (`modules/memory/access.ts`). */
  | "chatKey"
  /**
   * A message where its platform has it, `<gateway>:<chat>:<message>` (`inboxId`): a rename changes the front of it. A
   * chat's move changes nothing in it, since the message stays in the chat it was sent in (`placeOfMessage`).
   */
  | "placeKey"
  /** JSON, with a key at each of `paths`. */
  | "json"
  /** A platform alone (`telegram`): the half of a gateway id a rename never changes. */
  | "platform"
  /** A platform's chat id, read with the gateway column beside it (`beside`). */
  | "chatId"
  /** A platform's id of a message, read with the chat of its row, or of its document where that names one. */
  | "message"
  /** An agent id — its pack's directory name. */
  | "agent"
  /** A person: a `[[people]]` key, or a platform-qualified id (`telegram:814…`) for someone without one. */
  | "person"
  /** A platform's id for whoever sent a message, read with the gateway column beside it. */
  | "sender"
  /** A document that may mention any of them anywhere — a log line's fields. Never searched or rewritten by key. */
  | "text";

/** What a key inside a JSON document may be. */
export type DocumentKey = Extract<KeyKind, "gateway" | "session" | "chatId" | "message">;

export interface KeyColumn {
  readonly table: string;
  readonly column: string;
  readonly kind: KeyKind;
  /**
   * `json` only: where in the document a key sits, and which kind it is there. `[]` is each entry of a list. A document
   * names one chat at most.
   */
  readonly paths?: Readonly<Record<string, DocumentKey>>;
  /** `chatId` only: the column that says on which gateway or platform the chat is. `gateway_id` where it is not said. */
  readonly beside?: string;
  /** The column holds several, comma-separated. */
  readonly list?: true;
  /**
   * A record of what happened, with the key as it was then — reported, and never rewritten. Rewriting an append-only
   * history to agree with the present is how a history stops being evidence: an audit row says which gateway a thing
   * happened on, and that gateway was called what it was called at the time.
   */
  readonly record?: true;
}

export const KEY_COLUMNS: readonly KeyColumn[] = [
  // An agent an account pinned.
  { table: "agent_pins", column: "agent_id", kind: "agent" },
  // An account told no while a yes waits under a name on the same connection.
  { table: "access_told_no", column: "gateway_id", kind: "gateway" },
  { table: "access_told_no", column: "sender_id", kind: "sender" },
  // A guest link to a copy of an agent's artifact.
  { table: "artifact_shares", column: "agent_id", kind: "agent" },
  { table: "approvals", column: "gateway", kind: "gateway" },
  { table: "approvals", column: "agent_id", kind: "agent" },
  { table: "approvals", column: "chat_id", kind: "chatId", beside: "gateway" },

  { table: "audit_log", column: "gateway", kind: "gateway", record: true },
  { table: "audit_log", column: "agent_id", kind: "agent", record: true },
  { table: "audit_log", column: "chat_id", kind: "chatId", beside: "gateway", record: true },

  { table: "auto_approve", column: "gateway_id", kind: "gateway" },
  { table: "auto_approve", column: "sender_id", kind: "sender" },

  // `gateway` is the platform: one room's file list is one list however many of this daemon's bots see the room.
  { table: "chat_attachments", column: "gateway", kind: "platform" },
  { table: "chat_attachments", column: "gateway_id", kind: "gateway" },
  { table: "chat_attachments", column: "chat_id", kind: "chatId" },
  { table: "chat_attachments", column: "from_agent", kind: "agent" },

  { table: "chat_events", column: "gateway_id", kind: "gateway" },
  { table: "chat_events", column: "chat_id", kind: "chatId" },
  { table: "chat_events", column: "agent_id", kind: "agent" },

  { table: "chat_members", column: "gateway_id", kind: "gateway" },
  { table: "chat_members", column: "chat_id", kind: "chatId" },
  { table: "chat_members", column: "agent_id", kind: "agent" },

  { table: "chat_messages", column: "gateway_id", kind: "gateway" },
  { table: "chat_messages", column: "chat_id", kind: "chatId" },
  { table: "chat_messages", column: "sender_id", kind: "sender" },
  { table: "chat_messages", column: "id", kind: "message" },
  // The messages it answers, each `{"id":"…","text":"…"}` (`QuotedMessage`).
  { table: "chat_messages", column: "quoted", kind: "json", paths: { "$[].id": "message" } },

  // The ids a chat had before and has now, as its platform said them: what the move goes by.
  { table: "chat_moves", column: "platform", kind: "platform" },
  { table: "chat_moves", column: "from_chat", kind: "chatId", beside: "platform", record: true },
  { table: "chat_moves", column: "to_chat", kind: "chatId", beside: "platform", record: true },
  { table: "chat_moves", column: "known_as", kind: "chatId", beside: "platform", record: true },

  { table: "chat_rooms", column: "gateway_id", kind: "gateway" },
  { table: "chat_rooms", column: "chat_id", kind: "chatId" },
  // The room a topic was made in.
  { table: "chat_rooms", column: "topic_of", kind: "chatId" },

  { table: "room_pins", column: "gateway_id", kind: "gateway" },
  { table: "room_pins", column: "chat_id", kind: "chatId" },
  { table: "room_pins", column: "message_id", kind: "message" },
  { table: "room_pins", column: "agent_id", kind: "agent" },

  { table: "conversation_pins", column: "session_id", kind: "session" },
  { table: "conversation_pins", column: "agent_id", kind: "agent" },

  { table: "cron_jobs", column: "agent_id", kind: "agent" },
  { table: "cron_jobs", column: "target_gateway_id", kind: "gateway" },
  { table: "cron_jobs", column: "target_chat_id", kind: "chatId", beside: "target_gateway_id" },
  // `{"mode":"announce","gatewayId":"telegram:bot","chatId":"…"}` — where a job reports, when not where it watches.
  { table: "cron_jobs", column: "delivery", kind: "json", paths: { "$.gatewayId": "gateway", "$.chatId": "chatId" } },
  // The chat an agent proposed it in, where its card is (`cron/proposals.ts`).
  { table: "cron_jobs", column: "proposal", kind: "json", paths: { "$.gatewayId": "gateway", "$.chatId": "chatId" } },
  // The card a step asked a person on (`cron/step-asks.ts`).
  { table: "cron_runs", column: "state", kind: "json", paths: { "$.card.gatewayId": "gateway", "$.card.chatId": "chatId", "$.card.messageId": "message" } },

  { table: "events", column: "gateway_id", kind: "gateway" },
  { table: "events", column: "chat_id", kind: "chatId" },
  { table: "events", column: "agent_id", kind: "agent" },
  // A turn's start names its conversation, the message it answers and the one that was edited, and a message read while
  // it worked the same of itself (`EVENT_CONTRACT`, `turn` and `steer`).
  { table: "events", column: "data", kind: "json", paths: { "$.sessionId": "session", "$.messageId": "message", "$.editOf": "message", "$.quoted[].id": "message" } },

  { table: "exec_grants", column: "agent_id", kind: "agent" },

  { table: "inbox", column: "id", kind: "placeKey" },
  { table: "inbox", column: "gateway_id", kind: "gateway" },
  { table: "inbox", column: "chat_id", kind: "chatId" },
  {
    table: "inbox",
    column: "envelope",
    kind: "json",
    paths: {
      "$.gatewayId": "gateway",
      "$.chatId": "chatId",
      "$.id": "message",
      "$.replyTo": "message",
      "$.edit.of": "message",
      "$.mergedIds[]": "message",
      "$.alsoReplied[].replyTo": "message",
      "$.attachments[].from.message": "message",
    },
  },

  // A mission's agent, the agent that started it, and the chat it reports to with the person who started it there (0.8.0).
  { table: "missions", column: "agent_id", kind: "agent" },
  { table: "missions", column: "by_agent", kind: "agent" },
  // The agent that paused it through its `mission` tool, while it is paused: the one agent that may go on with it.
  { table: "missions", column: "paused_by_agent", kind: "agent" },
  { table: "missions", column: "gateway_id", kind: "gateway" },
  { table: "missions", column: "chat_id", kind: "chatId" },
  { table: "missions", column: "started_by", kind: "sender" },
  // Where a draft's messages are, while it waits.
  { table: "mission_cards", column: "gateway_id", kind: "gateway" },
  { table: "mission_cards", column: "chat_id", kind: "chatId" },
  { table: "mission_cards", column: "message_id", kind: "message" },
  { table: "jobs", column: "agent_id", kind: "agent" },
  { table: "jobs", column: "gateway_id", kind: "gateway" },
  { table: "jobs", column: "chat_id", kind: "chatId" },
  // Whom a helper `delegate` started in the background was working for (`069_baseline.sql`).
  { table: "jobs", column: "sender_id", kind: "sender" },

  { table: "llm_usage", column: "agent_id", kind: "agent" },
  { table: "llm_usage", column: "session_id", kind: "session" },

  { table: "log_entries", column: "agent_id", kind: "agent", record: true },
  { table: "log_entries", column: "chat_id", kind: "chatId", record: true },
  { table: "log_entries", column: "data", kind: "text", record: true },

  // A remote MCP server a person logged an agent's pack in to (`069_baseline.sql`).
  { table: "mcp_oauth", column: "agent_id", kind: "agent" },

  { table: "mcp_tokens", column: "person", kind: "person" },
  { table: "mcp_tokens", column: "agents", kind: "agent", list: true },

  { table: "memory_changes", column: "subject", kind: "person" },

  // What strangers used of an open agent, by day: counts of a week at most, named by who wrote and on which connection.
  { table: "open_door", column: "agent_id", kind: "agent" },
  { table: "open_door", column: "gateway_id", kind: "gateway" },
  { table: "open_door", column: "sender_id", kind: "sender" },
  // The address a person was first counted by that day, on the same connection: one of their own (097).
  { table: "open_door", column: "person", kind: "sender" },

  { table: "memory_episode_agents", column: "agent_id", kind: "agent" },
  { table: "memory_episode_people", column: "person", kind: "person" },

  // The index columns are rebuilt from the vault, which carries the same keys (`modules/memory/rename.ts`).
  { table: "memory_episodes", column: "chat", kind: "chatKey" },
  { table: "memory_facts", column: "subject", kind: "person" },
  { table: "memory_messages", column: "chat", kind: "chatKey" },
  { table: "memory_messages", column: "gateway", kind: "gateway" },
  // A person's id on that gateway, or the agent's own where `agent` says an agent said it.
  { table: "memory_messages", column: "sender", kind: "sender" },
  { table: "memory_facts", column: "readers", kind: "person", list: true },
  { table: "memory_facts", column: "readers_chat", kind: "chatKey" },
  { table: "memory_groups", column: "chat", kind: "chatKey" },

  // A group's own answer to who answers what tags nobody (`/mention`): the room as the platform sees it, so no gateway
  // to rename, and the agent the group named.
  { table: "room_mention", column: "platform", kind: "platform" },
  { table: "room_mention", column: "chat_id", kind: "chatId", beside: "platform" },
  { table: "room_mention", column: "agent_id", kind: "agent" },

  // A room's name (0.7.24): keyed like `room_mention`, the room as the platform sees it.
  { table: "room_names", column: "platform", kind: "platform" },
  { table: "room_names", column: "chat_id", kind: "chatId", beside: "platform" },

  { table: "rsi_tool_seen", column: "agent_id", kind: "agent" },

  { table: "sender_access", column: "gateway_id", kind: "gateway" },
  { table: "sender_access", column: "sender_id", kind: "sender" },
  { table: "sender_access", column: "known_as", kind: "sender" },
  { table: "sender_access", column: "known_before", kind: "sender", list: true },
  { table: "sender_access", column: "chat_id", kind: "chatId" },

  // A site an agent is signed in to, and the agent whose sign-in it was given a copy of.
  { table: "sign_ins", column: "agent_id", kind: "agent" },
  { table: "sign_ins", column: "given_by", kind: "agent" },

  { table: "sessions", column: "id", kind: "session" },
  { table: "sessions", column: "agent_id", kind: "agent" },
  { table: "sessions", column: "gateway", kind: "gateway" },
  { table: "sessions", column: "chat_id", kind: "chatId", beside: "gateway" },

  // A conversation's messages, by its id (`069_baseline.sql`): renamed with it, deleted with it.
  { table: "session_messages", column: "session_id", kind: "session" },

  { table: "skill_candidates", column: "agent_id", kind: "agent" },
  { table: "skill_candidates", column: "session_id", kind: "session" },
  { table: "skill_drafts", column: "agent_id", kind: "agent" },
  { table: "skill_drafts", column: "gateway_id", kind: "gateway" },
  { table: "skill_drafts", column: "chat_id", kind: "chatId" },
  { table: "skill_drafts", column: "session_id", kind: "session" },

  { table: "tool_grants", column: "agent_id", kind: "agent" },

  // Row 0 of each journal is its head: `{"head":{"agentId":…,"gatewayId":…,"chatId":…}}` (`turns/journal.store.ts`).
  { table: "turn_journal", column: "entry", kind: "json", paths: { "$.head.gatewayId": "gateway", "$.head.chatId": "chatId" } },

  { table: "turn_records", column: "session_id", kind: "session" },
  { table: "turn_records", column: "agent_id", kind: "agent" },
  { table: "turn_records", column: "gateway_id", kind: "gateway" },
  { table: "turn_records", column: "chat_id", kind: "chatId" },
  { table: "turn_records", column: "sender_id", kind: "sender" },
  { table: "turn_records", column: "message_id", kind: "message" },
  // What an edited message's turn answers (`EDITED`): the message as it was first sent.
  { table: "turn_records", column: "cause", kind: "json", paths: { "$.of": "message" } },
  { table: "turn_records", column: "quoted", kind: "json", paths: { "$[].id": "message" } },
  // What one agent did for another: both agents, the chat it was asked from and the person it was for, and the
  // chat the helper answered that person in afterwards.
  { table: "work_for_another", column: "helper", kind: "agent" },
  { table: "work_for_another", column: "asker", kind: "agent" },
  { table: "work_for_another", column: "gateway_id", kind: "gateway" },
  { table: "work_for_another", column: "chat_id", kind: "chatId" },
  { table: "work_for_another", column: "sender_id", kind: "sender" },
  { table: "work_for_another", column: "said_gateway_id", kind: "gateway" },
  { table: "work_for_another", column: "said_chat_id", kind: "chatId", beside: "said_gateway_id" },
];

/**
 * Tables holding work still in flight, and which of their rows are: a message waiting for its turn, a turn that never
 * ended (`null` — every row of the journal is one). The next boot acts on these, so an operation that changes a key
 * refuses while any of them names it, rather than rewrite a document the boot is about to replay. Starting and
 * stopping the daemon once settles them.
 */
export const IN_FLIGHT: Readonly<Record<string, string | null>> = {
  inbox: "status IN ('queued', 'placed')",
  turn_journal: null,
};

/**
 * What a chat's move does where one table has a row under each of the chat's two ids and its key takes one
 * (`chat-move.ts`): a group that moved while nobody told this daemon has gone on under its new id, and what was written
 * there stays. Every table whose key names a chat or a conversation is here.
 *
 * - `joined`: both are one from then on, by a rule of its own.
 * - `newer`: the row under the new id stays and the other goes: a name, a choice or a place in a list, said again since.
 */
export const ON_CHAT_MOVE: Readonly<Record<string, "joined" | "newer">> = {
  sessions: "joined",
  session_messages: "joined",
  conversation_pins: "newer",
  chat_members: "newer",
  chat_rooms: "newer",
  room_mention: "newer",
  room_names: "newer",
  // Which page of memory a chat's own facts are written on: the facts on both are read in the chat.
  memory_groups: "newer",
  // Two messages are never one key, since each chat's numbers are kept apart: one that is there twice is the same message.
  chat_messages: "newer",
  room_pins: "newer",
};

/**
 * What deleting a conversation does to the rows a table keeps for it (`pipeline/conversation-end.ts`).
 *
 * Every table that names a conversation — a session id, or a gateway beside a chat id — is here, so a new one is a
 * decision made before it ships rather than rows left behind after a delete:
 *
 * - `deleted`: the conversation's own record goes with it.
 * - `expired`: what is still waiting on it is closed — a pending approval answered after the delete would wake the
 *   agent in a new conversation about a command it has no context for. What was settled stays, as the record.
 * - `kept`: it outlives the conversation — on purpose, and the reason is beside it.
 */
export const ON_CONVERSATION_DELETE: Readonly<Record<string, "deleted" | "expired" | "kept">> = {
  sessions: "deleted",
  // Its messages: `SessionStore.delete` takes them in the same transaction.
  session_messages: "deleted",
  // Whoever pinned it: their pins, as its messages, with the row.
  conversation_pins: "deleted",
  turn_records: "deleted",
  // A turn's rows go with the turn (`EventedTurnStore.deleteForSession`).
  events: "deleted",
  // The room's notices go with the conversation they annotate, as on `/new`.
  chat_events: "deleted",
  approvals: "expired",
  // What the conversation cost stays spent: the daily caps and the usage pages count it.
  llm_usage: "kept",
  // A proposal waits for its own decision, and carries its own excerpt of the conversation.
  skill_drafts: "kept",
  // A class of work named in a line, not what was said; it lapses by itself when the work does not come back.
  skill_candidates: "kept",
  // A process on the host, stopped from its own page; a wake-up after the delete starts the next conversation.
  jobs: "kept",
  // A schedule aimed at the chat outlives any one conversation in it.
  cron_jobs: "kept",
  // A mission reports to the chat, and outlives any one conversation in it: its notices start the next one (0.8.0).
  missions: "kept",
  // And a draft's messages there are still rewritten once it is started or dropped.
  mission_cards: "kept",
  // The files sent in it, off the disk too (`pipeline/conversation-files.ts`). A list several conversations share, a
  // group's or a room's, goes with the last of them or the room.
  chat_attachments: "deleted",
  // A room's transcript, pins and members belong to the room, which is deleted as a whole (`DELETE /rooms/:chatId`).
  chat_messages: "kept",
  chat_members: "kept",
  chat_rooms: "kept",
  room_pins: "kept",
  // A message waiting is still answered; a settled row only recognises a redelivery, for two days.
  inbox: "kept",
  // Who may talk to the daemon, not what they said.
  sender_access: "kept",
  // Records.
  audit_log: "kept",
  // What was asked from it, and what its agent answered in it, are not said in another chat once it is gone.
  work_for_another: "deleted",
};

/**
 * What deleting an agent does to the rows that name it (`db/agent-rows.ts`, `web/control/agent-delete.ts`), by column.
 *
 * Every column that holds an agent's id is here, so a table added later is a decision made before it ships and not a
 * row that keeps an agent running, or a credential of it, after it is gone. The rule: what makes the agent run, and
 * any credential, goes; what happened stays, so that its chats, what it remembered and its records can still be read,
 * and an agent made later under the same id is joined to them.
 *
 * - `deleted`: the rows go.
 * - `unlisted`: the agent is taken out of a list the row keeps; the row stays for the others in it.
 * - `stopped`: what is still open is ended first, by its own service; the row stays as the record of it.
 * - `expired`: what still waits on a person is closed; what was settled stays as the record.
 * - `kept`: a record of what happened, or somebody else's row that only names the agent.
 */
export type AgentDeleteRule = "deleted" | "unlisted" | "stopped" | "expired" | "kept";

export const ON_AGENT_DELETE: Readonly<Record<string, AgentDeleteRule>> = {
  // Its place in the lists of those who pinned it: an agent made later under the id is pinned by nobody.
  "agent_pins.agent_id": "deleted",
  // An approval still pending would be answered into nothing; a settled one is the record of what was asked.
  "approvals.agent_id": "expired",
  // Its guest links: they open nothing once it is gone, and their copies go with the rows.
  "artifact_shares.agent_id": "deleted",
  "audit_log.agent_id": "kept",
  // Files in a room's chat, with who sent them: the room's history.
  "chat_attachments.from_agent": "kept",
  "chat_events.agent_id": "kept",
  // Its seat in rooms: what the others wrote there stays, the agent only leaves.
  "chat_members.agent_id": "deleted",
  // Its automations: schedules that start by themselves under an agent made later with the id would surprise.
  "cron_jobs.agent_id": "deleted",
  "events.agent_id": "kept",
  // Standing permissions for its commands and tools: an agent of the same id must earn its own.
  "exec_grants.agent_id": "deleted",
  "tool_grants.agent_id": "deleted",
  // Its open missions are stopped first; every mission's row stays as the record of the work.
  "missions.agent_id": "stopped",
  // Another agent's mission it started or paused: that agent's work, which goes on.
  "missions.by_agent": "kept",
  "missions.paused_by_agent": "kept",
  // Its background jobs: ended first, then the rows and their logs go with what made it run.
  "jobs.agent_id": "deleted",
  "llm_usage.agent_id": "kept",
  "log_entries.agent_id": "kept",
  // Stored sign-ins to connectors: credentials. Their tokens go from the secret store with them.
  "mcp_oauth.agent_id": "deleted",
  // A token another tool reaches Nouride with, for the agents it lists: this one is taken out of the list.
  "mcp_tokens.agents": "unlisted",
  // What it remembered, and the graph: kept, and joined again by an agent of the same id.
  "memory_episode_agents.agent_id": "kept",
  // What strangers used of it while it was open: its own counts, and an agent made later under the id starts its own.
  "open_door.agent_id": "deleted",
  // Whether a room addresses it only when named, and which tools it has been seen to use: its own settings and counts.
  "room_mention.agent_id": "deleted",
  // What it said that somebody pinned: the room's, like the rest of its history.
  "room_pins.agent_id": "kept",
  // Its chats stay to be read, and the ones pinned stay pinned.
  "conversation_pins.agent_id": "kept",
  "rsi_tool_seen.agent_id": "deleted",
  // Its chats.
  "sessions.agent_id": "kept",
  "turn_records.agent_id": "kept",
  // Its sign-ins at sites, which went with its private folder; a copy another agent was given of one stays that agent's.
  "sign_ins.agent_id": "deleted",
  "sign_ins.given_by": "kept",
  // Skills proposed from its work wait for a person's decision of their own.
  "skill_candidates.agent_id": "kept",
  "skill_drafts.agent_id": "kept",
  // Work one agent did for another, on the asker's record as much as the helper's.
  "work_for_another.helper": "kept",
  "work_for_another.asker": "kept",
};

