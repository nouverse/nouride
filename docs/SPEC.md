# Nouride — Specification Document

> Lightweight, multi-agent AI engine. One process, many agents, zero bloat.

**Author:** Nouverse Technologies

---

## 1. Overview

Nouride is a single-daemon, multi-agent AI runtime built on **Bun** that routes messages from multiple chat platforms (Discord, Telegram, WhatsApp) to isolated AI agents — each with their own persona, skills, tools, and channel bindings. Agents share a single process but maintain strict identity and capability boundaries.

### Design Principles

1. **Single Process, Multi-Agent** — One daemon handles all agents. No container-per-agent overhead.
2. **Zero Bloat** — Minimal dependencies. Bun-native APIs over npm packages wherever possible.
3. **Persona-First** — Each agent has its own identity (SOUL.md, IDENTITY.md) and its own selection from the shared skill pool. Who the people are is the daemon's (`[[people]]`), shared by every agent.
4. **Gateway-Agnostic Internally** — Agents don't know about Discord/Telegram/WhatsApp. A unified message envelope abstracts the transport.
5. **Security by Default** — Tool execution is sandboxed, approval-gated, and auditable.

---

## 2. Tech Stack

| Layer | Choice | Rationale |
|---|---|---|
| Runtime | Bun (native) | Built-in HTTP, SQLite, spawn, test, fast startup |
| Database | SQLite (`bun:sqlite`) | Sessions, turns, jobs, memory index, auth, audit log. Zero external deps (TD-015) |
| HTTP Server | `Bun.serve()` + Hono | Web dashboard, control API, webhook receivers |
| Process Exec | `Bun.spawn()` | Tool execution with no-shell default |
| Crypto | `node:crypto` (through `@nouride/runtime`) / `Bun.password` | Auth hashing, token generation |
| Test | `bun:test` | Native test runner |

### External Dependencies (Hard)

| Package | Purpose | License | Notes |
|---|---|---|---|
| `discord.js` | Discord gateway | Apache-2.0 | Mature, stable |
| `grammy` | Telegram Bot API | MIT | Lightweight alternative to Telegraf |
| `@whiskeysockets/baileys` | WhatsApp Web | MIT | Large dependency tree — kept in its own module, see §16.1 |
| `whatsapp-rust-bridge` | Signal protocol, behind the `libsignal` shim | MIT | Already a dependency of Baileys; see `packages/wa-bridge/README.md` |
| `hono` | HTTP routing for the dashboard and control API | MIT | Routing only — the server is `Bun.serve()` (TD-002) |

### Explicit Non-Dependencies

- ❌ LangChain / LangGraph — unnecessary abstraction for our routing model
- ❌ Express / Fastify — `Bun.serve()` sufficient
- ❌ External DB (Postgres/Redis) — SQLite covers all persistence needs
- ❌ External LLM SDKs — raw `fetch()` to provider APIs (OpenAI-compatible format)

---

## 3. Architecture

```
┌─────────────────────────────────────────────────────────┐
│                     Nouride Daemon                       │
│                                                         │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐              │
│  │ Discord  │  │ Telegram │  │ WhatsApp │   Gateways    │
│  │ Gateway  │  │ Gateway  │  │ Gateway  │              │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘              │
│       │              │              │                    │
│       └──────────────┼──────────────┘                    │
│                      ▼                                   │
│            ┌─────────────────┐                           │
│            │  Message Router  │  ← Unified envelope      │
│            └────────┬────────┘                           │
│                     ▼                                    │
│       ┌─────────────────────────┐                        │
│       │    Agent Registry       │                        │
│       │  ┌───────┐ ┌───────┐   │                        │
│       │  │ Nox   │ │ Nouva │   │  Isolated agents       │
│       │  │SOUL.md│ │SOUL.md│   │  with own persona,     │
│       │  │skills │ │skills │   │  skills, channels      │
│       │  └───────┘ └───────┘   │                        │
│       └─────────┬───────────────┘                        │
│                 ▼                                        │
│       ┌─────────────────┐                                │
│       │  LLM Executor   │  ← fetch() to provider API    │
│       └────────┬────────┘                                │
│                ▼                                        │
│       ┌─────────────────┐                                │
│       │  Tool Executor  │  ← Sandboxed Bun.spawn()      │
│       │  + Approval Gate│                                │
│       └────────┬────────┘                                │
│                ▼                                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐              │
│  │  Cron    │  │  Hooks   │  │  SQLite  │   Services    │
│  │ Scheduler│  │  System  │  │  Store   │              │
│  └──────────┘  └──────────┘  └──────────┘              │
│                                                         │
│  ┌──────────────────────────────────────┐               │
│  │         Web Dashboard (Bun.serve)    │               │
│  │  Login • Agent Config • Logs • Cron  │               │
│  └──────────────────────────────────────┘               │
└─────────────────────────────────────────────────────────┘
```

---

## 4. Multi-Agent System

### 4.1 Agent Definition

Each agent lives in a directory under `[daemon] agents_dir` (`.nouride/agents/` by default):

```
agents/
├── nox/
│   ├── SOUL.md          # Persona, behavior, tone
│   ├── IDENTITY.md      # Name, headline, emoji, bio
│   ├── AGENTS.md        # Awareness of other agents (who they are, how to reach them)
│   ├── MEMORY.md        # The agent's own notes (§12.1) — what it remembers about people lives in the vault
│   ├── config.toml      # Agent-level config (channels, LLM provider, model, tools)
│   └── skills.toml      # Which pooled skills this agent has switched OFF (absent = all on)
├── nouva/
│   ├── SOUL.md
│   ├── ...
└── skills/              # The pool: every agent draws from it, on by default
    ├── security-audit/
    │   └── SKILL.md
    ├── web-search/
    │   └── SKILL.md
    └── ...
```

### 4.2 Agent Config (`config.toml`)

```toml
[agent]
display_name = "Nox"
emoji = "🌌🦉"
enabled = true

[llm]
provider = "anthropic"        # a [providers.<name>] profile in the daemon config — it owns the
                              # endpoint, the wire format and the credential
model = "claude-sonnet-4-20250514"
# small_model = "claude-haiku-4-5"        # its small and high model tiers (§20); unset, the install's while
# high_model = "claude-opus-4-1"          # it runs on the install's provider, else `model`
max_tokens = 8192
temperature = 0.7

[channels]                                # keyed by gateway INSTANCE id (<platform>:<name>); each value is a
"discord:main" = ["1234567890123456789"]  # chat id as that gateway reports it: a Discord channel id,
"telegram:nouva" = ["-100123456"]         # a Telegram chat id,
"whatsapp:main" = ["abc@g.us"]            # a WhatsApp JID

[tools]
enabled = ["exec", "web_search", "web_fetch", "read", "write"]
approval_required = ["exec", "write"]     # Needs approval. For exec this is a *floor*:
                                         # the ceiling and ask mode live in [security.exec].
blocked = ["rm", "shutdown"]              # Blocked command patterns

[delegate]
max_background = 1                        # helpers this agent may have in the background at once (§13.3);
                                          # absent follows the daemon's [delegate], 0 is off

# Skills are not configured here — see §6.3. One pool (`agents/skills/`), every agent gets all of
# it, and this pack's exceptions live in `agents/nox/skills.toml`:
#
#   [skills]
#   documents = false            # off for this agent only
```

The id is the directory's name. A key the pack does not read — a typo, a table no release reads — is named in a
warning when the pack loads (`unknown pack config key ignored`, with its file, table and key; `nouride config check`
lists it), and the agent loads: the daemon's config has always done the same (§20). A key whose loss would change
what the agent does is refused instead, naming what replaced it.

### 4.3 Inter-Agent Communication

There is no separate message bus: agents reach each other two ways.

- **In a room, by mention.** When Agent A mentions Agent B in a chat they are both in, the message is routed to B like any other, in front of the people in it.
  `[agents] mention_max_hops` (default 5) bounds a chain of agents answering each other, and a human speaking resets it (`ARCHITECTURE.md` §12); the notice that says a chain stopped carries Continue (§ the room's busy check, `way-on.ts`).
  Only an agent's own words hand work on. Discord gives each bot what the others post, the daemon's own lines included: a step of a turn, an approval's question, a notice, a command's answer, the account of a turn that was cut off. Those go out by `Voice.postLine` (0.8.73) and are known as only said from before they leave (`OutboundRegistry.sending`), so a tag in a command they quote wakes nobody. A copy known as that when it arrives is not kept for after a restart.
- **Behind the chat, with `ask_agent`.** In a one-to-one chat a mention reaches nobody, so the agent asks the peer directly.
  The peer runs a turn as itself — its own tools, memory and permissions — and its answer comes back as a tool result.
  Of its tools it is not given `ask_agent`, nor `ask_choice`: a pick is the person's next message to the agent that put the question, so it would leave the one that asked with nothing. What it needs from the person it says in its answer.
  Its approval level is its own posture, else the daemon's: never the asking person's (S14, since 0.7.10). A person's `/auto` was said to the agent they talk to, and the peer's task was written by that agent's model — so an agent could have work its own tools cannot do done unasked by handing it over. The person is still the one asked, in their own chat.
  While it runs the peer is at work in that chat (`TurnContext.holdPeer`): a person addressing it there is told it is busy, without the task, which the chat never saw; a scheduled turn and a job's wake-up wait for it; and asking it again there — its own turn running, or a second ask — is refused, said to the asker as the peer's reason.
  An ask does not hold the asking turn hostage (0.7.19, §13.4): it waits for the answer up to 45 seconds, then the peer's turn carries on as a job of the asking agent's and the answer wakes it in the chat when it comes; `background: true` returns at once.
- **Awareness:** Each agent's `AGENTS.md` describes who the other agents are and their roles, and the prompt lists the peers it can reach.
- **Isolation:** An agent's file tools reach its own pack and its workspace roots only, so another agent's SOUL/IDENTITY/MEMORY is out of their reach.
  Through `exec`, the agents directory is a sensitive path (§17.4) and asks first.

### 4.4 External Agents (0.8.1)

An external agent is a Nouride agent whose turns a coding CLI answers over the Agent Client Protocol: Claude Code
(`claude-agent-acp`) and Codex (`codex-acp`) are built in, and a person adds others as `[[external_clis]]` rows in
`config.toml`. A pack says which:

```toml
[external]
cli = "claude-code"
profile = "work"           # its sign-in folder; absent: "default"; or a list: the accounts it moves through (0.8.38)
permissions = "risky"      # folder | risky | all; absent: folder where agents are their own users, risky elsewhere
model = "sonnet"           # as the CLI names it; absent: the CLI's default
small_model = "haiku"      # the CLI's model for work on the small tier, and `high_model` for the high one; absent: `model`
```

- **From the outside it is any agent:** its channel, rooms, schedules, missions, status and `ask_agent` are the same.
  Inside, the CLI keeps its own model, context, compaction and system prompt; Nouride keeps the transcript, the
  approvals and memory. Its `[llm]` stays, for Nouride's own work for it — a mission's review, the nightly memory
  pass — and for a turn the CLI cannot answer (signed out, at its account's limit, gone): the agent's own model answers
  that turn, its reply opening with a line that says so. Not a turn the CLI had begun, by a word or by a step (0.8.73):
  the answer would be told twice, or the work done twice; nor one a person stopped (`pipeline/brain.ts`). A CLI that
  ends in the middle of its turn goes on with it itself (§6.2).
- **Run as the agent:** one CLI process per agent, started at its first turn and stopped after five quiet minutes —
  not while a command it left running in the background still runs (0.8.6, `commandsRunningUnder`; macOS too since
  0.8.64), which a restart waits for as for a background job (§14.2), and which its chat lists while it runs, a row
  with the CLI's name, its line masked and when it began (0.8.64, `left-running.ts`) — as the agent's own user, from its own folder. A profile is a folder in it (`.cli/<cli>/<profile>`), pointed at by the
  CLI's own variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, …) — two agents can hold two accounts of one CLI. Each
  conversation keeps its session, reopened after a restart where the CLI can.
- **A session begun new is told what was said (0.8.55, `external-agents/earlier-talk.ts`):** one opened, not
  reopened, in a conversation that has turns (the kept one could not be reopened, its instructions changed, the agent
  moved to another CLI or from a model to one) opens its first prompt with the conversation's newest turns: whole
  turns, newest first, within 24,000 characters (ten turns took 15,143 at the median where a session began new, 22,228
  at nine in ten, on one install's month), each message at most a sixth of it, its head and its end; what came in and
  what the agent answered, and a compaction's summary as one, not a tool's call or its result. Said as earlier talk,
  not as messages to answer, and not kept in the transcript; what did not fit is counted, with `memory` where
  the turn holds it. Picked with no model asked. Marked told once a prompt of the session is answered: one the CLI
  refused lets the session go, and reopened it is told again.
- **Several accounts (0.8.38):** `profile` as a list is the accounts an agent moves through
  (`external-agents/rotation.ts`). Its folder stays the first one's, and the account is the token its CLI starts with.
  A refusal the adapter marks as a limit (`CliRow.limit`: the error's code or its data, never its sentence) marks that
  account for that model until the end it named, else the end the connector had said beside the use
  (`CliUse.refusedUntil`: Claude Code says it once a session), else the start of the window its maker says is used up,
  asked of it then, or for an hour where none did (`cli-account-limits` in `daemon_state`). A refusal nothing marks has
  the use asked too: a window of it used up was its limit. The CLI is started on the next account and the message sent
  again, once, the session loaded as it was. It stays on that account while it is not at a limit itself, and starts from
  the top of its list after a restart. With every account at its limit nothing is sent (`external_accounts_spent`) and
  the agent's own model answers. A mark is the account's, read by every agent on it; the move is each agent's own, by
  its own list. Which accounts a list holds is the person's call: a subscription's terms are its maker's to say. Opt-in,
  `move_at = 90` moves it before a refusal: where the connector says an account's use (`CliRow.use`, the limits' windows
  in a session update's `_meta`), a turn's end marks the account as near a limit once that share of it is used, until
  that limit starts again, and the agent's next turn starts on its next account (`external-agents/use.ts`). Read by each
  agent's own share; near is never spent.
- **Moving while something is at work (0.8.72, `external-agents/processes.ts`):** a CLI whose account is a token it is
  started with (`CliRow.sharedLogin`) gets a second process, on the next account, which the agent's turns go to from
  then on. The first takes no new turn, ends what is at work in it (a turn, a command or a helper it left running) and
  is stopped once it rests: nothing at work there and nothing said by it at two looks half a minute apart. What is
  asked by agent reads both: what a chat's CLI left running, what a restart waits for, a stop, an account signed in
  again. A conversation's session is closed in the first and loaded in the second. One that left something running
  stays open there, and its conversation goes on in a copy (`session/fork`, where the CLI offers it): it is told that
  what it left goes on, and what was said of it there once it has ended (`external-agents/moved-sessions.ts`). A
  refusal marks the account of the process that refused, and the chat is told where the turn goes on once it has its
  CLI there (`external-agents/account-moves.ts`). A message its CLI had done a step for is not sent again: the turn is
  told there to go on from that. Any other is, with what went into its prompt as it ran. The conversation keeps what the
  person wrote, with what came while the turn worked; what the CLI had not taken goes along. What the turn had said
  before the refusal, the steps it did and the tokens it spent stay its own, and the limit's sentence does not
  (`external-agents/turn-so-far.ts`). Refused as it goes on by itself, after a command it left running has ended, the
  CLI has only that sentence to say: where it says of a session that it was refused (`CliUse.refusedUntil`), and answers
  nothing there after it, the turn woken for that goes on from there with the next account. A helper the CLI started
  itself may be at the limit of another model, said in the same session: the session is answered, and nothing moves. A
  CLI whose account is files in the agent's folder has one process: the turn waits, however long, until nothing is at
  work in it and its CLI has said what came of what ended, or nothing for half a minute. Its chat is told at once for
  what: a command it left running itself by its line, anything else as the agent's other work. Stopped, or its agent put
  to sleep, as it waits, the turn is over with nothing sent. An ask of another agent's and a helper's turn, which that
  work may be waiting for, are refused with the same words (`external_accounts_spent`).
- **Whether an account is signed in (0.8.54):** asked of the CLI as the agent (its status words, or a session opened),
  and what was found is kept by `agent|account` (`external-agents/sign-in-checks.ts`; `cli-sign-ins` in
  `daemon_state`, so a restart keeps it). The lists (`GET /cli-accounts`, `GET /agents/:id/cli/profiles`) answer at
  once with the last answer, `checkedAt`, and `checking` where its CLI is asked again behind it: after ten minutes,
  on `fresh`, or where nothing was ever found. One ask at a time for an agent, agents side by side. A sign-in made, a
  turn that found the CLI signed out and a change of CLI forget what was found.
- **What it runs on (0.8.38):** a built-in CLI's row names what its adapter carries (`CliRow.carries`). The scan reads
  Node, the adapter, the CLI inside it and the adapter's dependencies from the files installed
  (`external-agents/parts.ts`); the dashboard, `agents scan`, `/status` and the agent's own instruction file name the
  CLI by its own version. The newest version out is offered whether or not it was tested (`cliStanding`), and `/model`
  holds a name to the models the CLI offered (`hooks/cli-model.ts`).
- **A mission is one session (0.8.7):** a mission's turns are one conversation, `web:mission` and the mission's id
  (`cliSessionKey`), so its first turn opens one ACP session in the mission's folder and every later turn prompts that
  same session — kept beside the database (`keepSession`) and reopened after a restart with `session/load` where the
  CLI offers it; a CLI without `loadSession` starts a new one then. It is let go when the mission ends (`letGoCli` →
  `forgetSession`). Such a mission is held to time and tokens, not turns: one turn is a whole prompt the CLI may work
  on for an hour or more, as any turn may while it takes steps (§6.2). Its tokens are what the CLI reports in `PromptResponse.usage` — unstable in ACP — and its
  helpers' metered tokens; where the CLI reports none, its page and `show` say "tokens unknown", never 0.
- **Accounts:** an agent's account is its `profile`. **Models → Coding CLIs** lists each CLI's accounts and the agents
  on each; the names added there are kept in the database (`daemon_state`, `cli-accounts.json` before 0.8.18). A Claude Code account is shared:
  it signs in once, there, with Claude Code's own `setup-token`, run as the daemon's user in a folder of its own that
  is removed when the sign-in ends. Only the long-lived token it prints is kept — in the secret store as
  `cli-<cli>-<account>`, never shown on the page — and each agent's CLI on that account is started with it. Codex has
  no token to share: one sign-in copied into several folders would be refreshed out from under the others, so each
  agent on a Codex account signs in once, in its own profile (`external-agents/accounts.ts`).
- **Sign-in** of an agent's own profile runs the CLI's login words in a terminal on the box, as the agent: the
  agent's Brain tab on the dashboard and `nouride agents login <id>` show the link and code, and send a typed line
  back.
- **Permissions:** the preset is the CLI's own mode; what the CLI still asks is a Nouride approval (`<cli>:<tool>`),
  parked inside a mission as any is. *Free in its folder* (`folder`) asks nothing — a push, a POST, `ssh` included —
  and is free only where each agent is its own user: in a container, on macOS or without the helper the CLI runs as
  the daemon's user, which reads the database and the secret store, so there it asks as *Ask when risky* does,
  whatever the pack says (`ExternalAgents.preset` in `external-agents/index.ts`).
- **Nouride's tools, lent over MCP** while a turn runs: a CLI that speaks MCP over HTTP is given `/mcp/agent` with a
  token of its session — or, for a CLI that fills its MCP headers from its environment (Claude Code), the agent's token
  in that environment and the conversation named in a header, so no token is in a command line another user on the
  box can read — and lists `ask_agent`, `agent_search`, `delegate`, memory, people, `notes`, `schedule`, `mission`, `work`,
  `send`, `agent_configure`, `persona`, `skill_root`, `agent_create`, the skill tools,
  `secret_save`, `attachment_read` and the agent's own MCP servers — each call run through the executor's own path,
  gated and audited, and marked lent (`ToolContext.lent`): `attachment_read` answers it with a path in the agent's own
  folder, since the reply carries text alone. Its own files, shell and web stay the CLI's, and Nouride's `exec`, `session`, `read`, `write`, `edit`, `glob`, `grep`, `web_fetch` and `web_search` are lent beside them where the agent's toolset holds them (0.8.61). `nouride` is lent as the rest are, where the agent's `[tools] enabled` holds it
  (0.8.54; to the orchestrator alone from 0.8.50, when the tool switched on for any other agent on a coding CLI did
  nothing): its `restart --now` and `update --now` are refused there, as they would stop the agent's own CLI under the
  turn that asked, an update, install or uninstall of the CLI it answers through runs in the background and waits for
  that turn to end, and what installs a program for every agent stays the orchestrator's, as for a model's agent. Its shell keeps the environment its process started with: a
  credential's handle is not in it, and the CLI is started again at a turn where the secrets it starts with changed
  and nothing else of the agent is at work. So `secret_save` is held by every agent on a coding CLI, whatever its
  `[tools] enabled` names (0.8.63, `resolveToolset`): kept, a credential sent in chat is in that shell from the next
  turn, and an agent without the tool could only ask the person to send it again as a `/secret set` line. What the CLI
  read with a web tool of its own is outside content for the turn's lent calls (0.8.63): the agent's own step of ACP's
  kind `fetch`, or by a name its row says (`CliRow.fetches`), marks the turn as it begins (`UpdateReader` →
  `LentTools.readOutside`), so the secret guard, a write every later prompt reads, `mission` and a helper's start meet
  it as they do after a model's own `web_fetch`. Not a helper's step where the connector marks one, and not a lent
  tool's, whose result says for itself what it carried.
- **What it reads about itself:** a block between Nouride's markers in the CLI's instruction file — in its profile where
  it reads one there in any folder (Codex's `CODEX_HOME/AGENTS.md`, so a mission in a person's repository has it too;
  0.8.4), else in the agent's folder (Claude Code's `CLAUDE.md`) — its name and the CLI, how a message says where it came from and who sent it, which of its tools stand for the ones
  its persona names, and its persona pack (`IDENTITY.md`, `SOUL.md`, `AGENTS.md`, `MEMORY.md`), written when a session
  opens. One pack whoever answers; the person's lines stay. A turn's first prompt opens with where it came from — the
  platform, a DM or which group, the agents `ask_agent` reaches there — as a model's prompt says it.
  The block is written in the agent's own folder only, never in a mission's folder, which may be a person's
  repository (`external-agents/runner.ts`). Whether the CLI reads it in a session that works elsewhere is the CLI's
  own lookup, as each documents it (checked 2026-10-27): Claude Code reads the `CLAUDE.md` in the folder it works in
  and in every folder above it, so it reads the block in any session under the agent's folder — a mission's own folder or its
  worktree (§13.5) too. Codex reads `AGENTS.md` from its project's root — a repository's top, else the folder it works
  in — down to that folder, so it reads the block only in a session that works in the agent's folder itself: not in a
  mission. A mission that works in a folder outside the agent's reaches neither.
- **Its skills:** the ones switched on, where the CLI reads its own (its row's `skillsDir`: under its profile folder,
  or under its HOME where it has none, and then only where that HOME is the agent's own folder, never the one every
  agent shares); not one that needs a tool the CLI neither has nor is lent. A row a person adds names the folder as
  `skills_dir`, a path inside it that is refused at load where it would leave it (`..`, a path from the root); a row
  without one is given no skills. A claude.ai account's connectors stay off in Claude Code: they reach outside the gate.
- **The models it offers:** the CLI's model option, as a session that opened listed it, kept per agent across a
  restart (`daemon_state`; `external-models.json` before 0.8.18) and suggested on the Brain tab.
- **The orchestrator on a coding CLI** (0.8.50): any CLI may answer it. Its preset is its pack's, as any external
  agent's (`ExternalAgents.preset`): *Free in its folder* by default where agents have users of their own, else asking
  when a call is risky. What its CLI does ask is an admin's alone to answer, in a one-to-one chat too
  (`orchestrator-cli`, `external-agents/permission.ts`), put in front of each admin.
- **Unavailable, saying why:** not installed (with how to install it), not signed in, failing to start — on its status.
  A CLI at a version that has not passed yet answers a one-line prompt first ("OK"); one that does not makes the agent
  unavailable naming the version, the other agents untouched.
- **Only where the machine can hold one:** with less than 512 MiB for the agents' commands — their cgroup's limit
  where they have one, else the machine's memory — the scan says so and lists none. Measured with a session open and
  idle, on macOS arm64 and signed out: Claude Code 324 MB, Codex 187 MB (`docs/SYSTEM_REQUIREMENTS.md`).
- **What it says by itself, between turns (0.8.6):** a CLI can go on with no prompt running — Claude Code does when a
  command it left running in the background ends: it reads the output and says what came of it. That reaches the chat:
  the agent's chat is woken through its queue, as a job's end wakes it, and a turn there reads what the CLI said and
  what it says on, until it has been quiet ten seconds with no step open, prompting nothing; its record is headed "its
  coding CLI went on by itself". What it writes before a step there is a message of its own, sent as written, as in a
  turn a person started (0.8.59: it was joined to the answer). A prompt that opens first reads those words before its
  own answer, as a message of their own. A session another agent asked it in, or a mission's, wakes nothing — its words wait for its next prompt —
  and a reopened session's replayed history is not taken for new words (`external-agents/own-words.ts`). A prompt that
  leaves a new command running in the background is written down by chat (`daemon_state`, `cli-left-running` row), and let go once
  the command ends or the CLI says what came of it; what is still there at a start — the last process was stopped at
  once, or crashed — wakes the chat with a prompt to the CLI to check and say so, as a job a restart killed wakes its
  agent (`external-agents/left-running.ts`). A prompt that a restart stops at work is ended by its CLI in the CLI's own
  words, which for Claude Code are a person's refusal ("The user doesn't want to proceed with this tool use"). So the
  session is written down as the daemon stops (`daemon_state`, `cli-restart-cuts` row), with the steps of the agent's
  own that were running, and its next prompt, the turn taken up after the restart or the person's next message, opens
  with a note that the daemon restarted, which step was cut off, and that nobody refused it
  (`external-agents/restart-cuts.ts`). A CLI killed as the daemon stops, which says nothing of how its prompt ended, was
  stopped with it all the same (0.8.72): its turn ends as one a restart interrupted, not as a failed one.
- **In a mission** the CLI keeps one session the mission long, works in the mission's folder — in a repository, a
  worktree of its own where the box has room for one (§13.5) — and finishes with the mission's own tool over MCP; its
  plan is the mission's checklist.

Nouride is also an ACP agent for other apps: `nouride acp [--agent <id>]` (`docs/CLI.md`) serves an agent to Zed, OpenBot
and whatever else speaks ACP, the agent running in the daemon as always. It is this machine's daemon it reaches, or with a
connected app's key a Nouride anywhere (§7.7).

---

## 5. Gateway System

### 5.1 Unified Message Envelope

All gateways normalize incoming messages into a standard envelope:

```typescript
interface MessageEnvelope {
  id: string;                          // The platform's message ID
  timestamp: number;                   // Unix ms, by the platform's clock
  gateway: "discord" | "telegram" | "whatsapp" | "web";
  gatewayId: string;                   // The connection it arrived on: <platform>:<name>
  chatId: string;                      // Normalized chat identifier
  chatType: "dm" | "group" | "channel";
  senderId: string;                    // Platform-specific sender ID
  senderName: string;                  // Display name — untrusted, never matched on
  text: string;                        // Message content
  replyTo?: string;                    // Reply-to message ID
  quotedText?: string;                 // The message it replied to, joined in for the model only
  quotedSender?: string;               // Who wrote that one, by name
  quotedAgent?: string;                // The agent that did, for a reply written on the dashboard
  mentions?: string[];                 // Mentioned agent IDs
  attachments?: Attachment[];          // Media attachments
  raw: unknown;                        // Original platform payload
}
```

`web` is the dashboard's own chat and `nouride chat`, which travel the same path as a platform message.
The full type, with the fields for agent-to-agent hops and merged bursts, is `packages/shared/src/types/envelope.ts`.

### 5.2 Attachment Types

```typescript
interface Attachment {
  type: "image" | "audio" | "video" | "file" | "voice";
  url?: string;                        // Remote URL inbound before download, local path once stored
  buffer?: Uint8Array;                 // Raw bytes (for inline processing)
  mimeType: string;                    // e.g. "image/png", "audio/ogg"
  filename?: string;                   // Original filename if available
  size?: number;                       // Bytes
  duration?: number;                   // Seconds (audio/video)
  caption?: string;                    // Media caption (Telegram/WhatsApp)
  forwarded?: boolean;                 // Somebody else's words, not the sender's
  recordedBySender?: boolean;          // A video note: the sender talking, like a voice note
}
```

**Attachment Handling:**

- **Inbound:** Media is stored under `data/attachments/<agent>/<conversation>/<date>/`, one directory per conversation, and indexed in `chat_attachments` so every agent in the room can open it by ref (§7.6).
- **Outbound:** An agent sends a file with `send` (§7.2); the gateway handles the platform-specific upload.
- **Size limit:** `[attachments] max_size_mb` (default 50), checked before a byte is written: against the size the platform reports, before asking for the file; against the length the server declares, before reading its body; and against the bytes as they arrive, which the adapter hands over unread and the store counts onto disk, into `<name>.part` renamed once whole. No file is held whole in memory, whatever it said its size was (G9, 0.7.3).
- **Deadline:** 30 seconds per file, from asking for it to its last byte, for the platform's lookup as well as the download. A file that takes longer is reported to the agent as not downloaded, and the chat's queue is not held behind it.
- **Cleanup:** Attachments are swept with the conversation that mentions them, on `[retention] session_days` (default 30), at boot and daily — not by the cron scheduler, which schedules *user* work. A conversation somebody pinned keeps its files with the rest of it (§11.1).
- **Voice notes:** heard by the model when it takes audio, otherwise transcribed through `[media] transcribe_provider` when one is set.

### 5.3 Outbound Message

```typescript
interface OutboundMessage {
  gatewayId: string;                   // The connection to send through: <platform>:<name>
  chatId: string;
  text: string;
  replyTo?: string;
  mentions?: string[];
  attachments?: Attachment[];
  suppressPreview?: boolean;
  onDelivered?: () => void;            // Called once the platform has accepted it
}
```

<a id="53-gateway-lifecycle"></a>

### 5.3b Gateway Lifecycle

Each gateway implements:

```typescript
interface Gateway {
  readonly id: string;                 // <platform>:<name>
  readonly platform: "discord" | "telegram" | "whatsapp" | "web";
  readonly status: "disconnected" | "connecting" | "connected" | "reconnecting" | "dead";
  start(): Promise<void>;
  stop(): Promise<void>;
  send(msg: OutboundMessage): Promise<string[]>;   // the platform's ids for what was sent
  setTyping(chatId: string): Promise<void>;
  onMessage(handler: (env: MessageEnvelope) => void): void;
  onEvent(handler: (event: GatewayEvent) => void): void;  // status, dead, session_expired, delivery_refused
}
```

Optional capabilities — editing a message, marking it read, publishing the command menu, fetching an attachment again, reading and changing its bot's profile (§11.1) — are methods a gateway may leave out (`packages/shared/src/types/gateway.ts`).

### 5.4 Platform-Specific Notes

**Discord:**
- Use `discord.js` with gateway intents: `Guilds`, `GuildMessages`, `MessageContent`, `DirectMessages`
- Support slash commands for hooks (e.g., `/new`, `/reset`)
- Thread support: agent sessions can be scoped per-thread (see §6.4)
- Typing indicator while LLM is generating
- Chunked send: split responses >2000 chars into sequential messages
- ⚠️ **A bare tag counts as a message.** `worthDelivering()` — an empty body plus a mention of us is a
  turn, because `@Bot` with nothing behind it is how people point at the line above. Discord strips the
  tag from the text, so without this the message would be dropped as empty.

**Telegram:**
- Use `grammy` with long polling; `mode = "webhook"` is refused at start. A poll asks for messages only (`allowed_updates: ["message"]`): edits, channel posts and member changes were fetched only to be dropped
- Support bot commands (`/new`, `/reset`, etc.), published to the bot's command menu
- Typing indicator (`sendChatAction("typing")`) during LLM generation
- Reply-to threading: in a group, a reply quotes the message that triggered it; a DM does not quote
- Rendered as Telegram HTML, chunked as Markdown first so no chunk ends inside a tag
- What was sent while the daemon was down is fetched, not dropped; the inbox decides what is still worth answering (§10.1)
- ⚠️ **One `getUpdates` per token, and Telegram holds the session ~30s after the client leaves.** So a
  reconnect has to tear the previous poll down *and* wait out that window; `attemptConnect` does the
  first and `CONFLICT_SETTLE_MS` (35s) the second. Doing neither turned one failed `sendPhoto` into an
  hour of dead inbound: the retry's poll terminated the old one, Telegram answered it 409, that read as
  another dropped connection, and each attempt killed the poll that had just replaced it — with the log
  blaming "another bot instance" that was this daemon's own previous poll.
- ⚠️ **Privacy mode gates group context.** With it on (the default), the Bot API delivers only messages
  that tag the bot or are commands, so `[agents] group_context_messages` has nothing to remember.
  Disable it in @BotFather (`/setprivacy` → Disable) or make the bot a group admin. Nothing in a log
  can report this: the daemon cannot tell "the room was quiet" from "the room was not delivered".

**WhatsApp:**
- Use `@whiskeysockets/baileys` with QR auth
- Session credentials stored encrypted (AES-256-GCM, through `@nouride/runtime`)
- Kept in its own module, `packages/wa-bridge` — see §16.1
- Typing indicator (composing presence) during generation
- No live progress message: one closing line instead (`progressStyle = "summary"`, §6.5)
- Voice note support: download → STT if configured, otherwise attach as audio

### 5.5 Gateway Reconnection & Resilience

All gateways must implement reconnection logic:

```typescript
interface GatewayResilienceConfig {
  maxReconnectAttempts: number;        // Default 10 (WhatsApp 5)
  reconnectBackoffMs: number;          // Base backoff, default 1000ms (WhatsApp 2000ms)
  reconnectBackoffMaxMs: number;       // Max backoff cap, default 60000ms (WhatsApp 120000ms)
  reconnectBackoffMultiplier: number;  // Exponential factor, default 2
  healthCheckIntervalMs: number;       // Periodic liveness ping, default 30000ms
  connectionStableAfterMs?: number;    // A connection must hold this long before the retry budget is reset, default 60000ms
}
```

**Reconnection strategy:**
1. On disconnect → exponential backoff with jitter: `capped = min(base * multiplier^attempt, max)`, waiting between half of `capped` and all of it
2. During reconnect → queue outbound messages (bounded buffer, 100 messages max, oldest dropped first)
3. On reconnect success → flush queued messages in order; the attempt counter resets once the connection has held for `connectionStableAfterMs`
4. On max attempts exceeded → the gateway is `dead`, and the operator is alerted through `[alerts]` (§15)
5. Periodic health check: each gateway pings its upstream every `healthCheckIntervalMs`. If 3 consecutive health checks fail, trigger reconnect cycle.
6. **WhatsApp-specific:** Session expiry (QR re-auth needed) marks the gateway `dead` with a `session_expired` event → the operator is alerted, and the number is linked again from the dashboard.
7. **Credentials refused** (0.7.4): a connect the platform answers with a refused token — Telegram's 401 or 404 on `getMe`, Discord's `TokenInvalid` or 401 at login — throws `GatewayAuthError`. One more connect is tried, since Telegram answers a 401 now and then for a token that is fine; a second refusal marks the gateway `dead` with `auth_failed` at once, and the alert says the token was refused rather than that reconnecting gave up.
8. **A connect that waits says why** (0.8.43, `commons/connect-wait.ts`): an adapter that learns its platform makes the connect wait calls `waitingFor(reason, until?)`; the supervisor keeps it as `Gateway.waiting` until the status next changes, and logs it once per new reason ("waiting to connect"). Telegram's reads every answer to the bot it is starting (a transformer, `telegram/waits.ts`): a 429 with its `retry_after`, a 5xx, no answer at all. grammY's `init` retried those by itself, in silence, and with a pause a thousand times the one it means (1.45.1 counts it in milliseconds and sleeps it in seconds: the second failure in a row waited a hundred seconds, the third two hundred). So the adapter takes the retry: the answer is thrown past the library (`StartWait`), and `TelegramGateway.started` waits what Telegram named, or the connection's own backoff from a second to a minute, and asks again, until Telegram answers or the connect is given up. Discord's reads its REST client's `rateLimited` while it logs in, and a login that times out says what it waited on. A connect nothing has answered for thirty seconds says "It has not answered yet." by itself. Shown on the connection's card (`GatewayInstance.waiting`), in `nouride status` (`/status` `gateways[].waiting`) and among `/health`'s issues.

**Outbound pacing** (0.7.4, `commons/pace.ts`): every part of an answer — each chunk of text, each file — waits its turn in a token bucket per chat, and per bot where the platform has a limit of its own, so a long answer does not run into the platform's limit part-way. Telegram: one message a second in a chat, twenty a minute in a group, thirty a second in all; a 429 is waited out for the `retry_after` it names and the same message sent again, twice at most, rather than resent as plain text into the same limit. Discord: five messages in five seconds in a channel, its client already waiting out a 429 itself. WhatsApp's bridge paces its own chunks. Edits are not paced: the progress line is edited in place, and sharing a bucket with the answer would starve it.

**Formatting** (`commons/markdown.ts`): a message's Markdown is read once, from left to right, so the work grows with its length alone, whatever marks it is full of. Quotes nest eight deep, and what they say past that is kept. A row of more than three stars, underscores or tildes is a line somebody drew, and an underscore inside a word is a letter of it (`mcp__nouride__notes`): both arrive as written. A table is written out as records, one for each row, each value under its column's label; labels that would be nearly all of what is sent are said once, above the rows.

**A message over the platform's length** (`commons/text.ts`) is cut at a paragraph, else at a line, else at a word, against the length the platform counts. A listing that is cut is closed, and goes on in the next part under the line it opened with, its next line set in as it was; a table's rows go on under the table's head, and a head never stands alone at the foot of a part.

**Not configurable** (since 0.8.0): each adapter keeps its own pacing — ten attempts from one second, doubling to a
minute; WhatsApp five, from two seconds to two minutes, its login being the flakiest — and a health check every thirty
seconds. A gateway's `[resilience]` table set these until 0.8.0; nobody tuned it, and one still in a file is named in a
warning and ignored.

---

## 6. LLM Executor

### 6.1 Provider Abstraction

No SDK. Raw `fetch()` to OpenAI-compatible and Anthropic Messages endpoints (TD-004, TD-006).
A provider is a `[providers.<name>]` profile — its wire format, base URL and the *name* of its credential — and an agent names the profile it runs on.

```typescript
interface LLMProvider {
  readonly kind: "openai" | "anthropic";
  readonly baseUrl: string;

  chat(params: ChatParams): Promise<ChatResponse>;
  stream(params: ChatParams): AsyncIterable<StreamChunk>;
  embed?(params: EmbedParams): Promise<EmbedResponse>;   // OpenAI-style /embeddings, for §12.3
}

interface ChatParams {
  model: string;
  messages: ChatMessage[];
  system?: string | SystemBlock[];     // blocks carry the cache boundaries (§6.3)
  tools?: ToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  signal?: AbortSignal;
}
```

### 6.2 Tool Call Loop

```
User message
  → Build system prompt (§6.3)
  → Manage context window (§6.4)
  → Send to LLM with tool definitions
  → Start streaming response to gateway (§6.5)
  → If response has tool_calls:
      → For each tool call:
          → Check approval gate
          → If approved or auto-approved: execute tool
          → Collect result
      → Re-submit messages + tool results to LLM
      → Repeat until no more tool_calls or max_tool_iterations (default 250)
  → Return final text response to gateway
  → On max_tool_iterations hit: inject system message "Tool call limit reached.
    Summarize progress and ask user how to proceed." → one final LLM call
```

A reply cut off at the output limit ends as what arrived of it:
- Nothing, because the model thought for all of it: it is asked again, with its tools and a note of what happened (`executor/cut-off.ts`). A second one in a row ends the turn, its last words asked for as those of work that is not finished. With no work behind it there is nothing to sum up: the person is told that it ran out of room, a schedule's run has failed, and a mission's next turn starts told so.
- Words that stop in the middle: sent, with a line under them saying that the end is missing. The conversation keeps the model's own words, so "continue" goes on from the last of them.
- A tool call whose arguments did not arrive whole: answered with the limit, and to send big content in parts.

A turn is stopped when it goes silent, never for being long (`pipeline/turn-clock.ts`): after `[llm.limits] max_turn_duration_ms` (default one hour, which is also the most allowed) without a step, whichever agent answers it, Nouride's own or a coding CLI, and wherever it runs, a chat, a mission or a schedule.
A step is what the turn reports: the model's words, a tool's call, its lines and its result, and each step of a helper or another agent the turn waits for. What leaves room before that moment, an approval's wait, reads it as the last step left it.
Work with a longest time in all has that beside it, and wraps up a little before it, the same way as at the last round trip: a helper in the background, a mission's review, and an ask in the background where `[security] job_max_ms` is set.
Both limits are large on purpose, so one turn can carry a long piece of work through the way a coding agent does: the conversation is compacted as it grows (§6.4), and `/stop` ends a turn at once.
Work that waits on something slow — a build, a coding agent's run — still belongs in a background job, which wakes the agent when it is done.
Both limits can be set per agent (`nouride tool-budget`, `nouride turn-budget`).
Every message of a running turn is journaled as it happens, so a restart closes the turn with what it did rather than losing it, and a daemon back soon enough takes it up again (§14.2).

**Error handling in tool loop:**
- Tool execution error → include error text in tool result, let LLM decide recovery
- LLM API error that waiting can fix (429, overload, 5xx, timeout, dropped connection) → retry with exponential backoff (6 attempts, 1, 2, 4, 8, 16 s apart: ~30 s), then surface error to user and try the turn again once (below)
- Tool timeout → kill process, return timeout error to LLM
- Approval denied → return denial to LLM as tool result, let it adapt
- Approval expired → same as denied

**Provider retries** (`packages/llm/src/http.ts`): a longer wait the provider names (`Retry-After`, `retry-after-ms`) is honoured, up to 60 s each and 90 s of waiting in all; asked for more — a spent quota — the request fails at once rather than hold the chat.
At most 2 attempts may end in a timeout, since each can take 2 min. A wait ends at once when the turn is aborted (`/stop`, shutdown). A provider URL `fetch` cannot parse fails at once: configuration, not a network blip.

**Fallbacks** (0.8.0, which replaced 0.7.13's `fallback_model`): an agent's `[llm] fallbacks` — or, when its pack
names none, `[llm.defaults] fallbacks` — is a list of `{ provider, model }` pairs, tried in order when the model the turn
is on cannot answer after those retries (`executor/provider-caller.ts`). A pair on the same profile answers a rate limit,
an overloaded provider or a model not served (`model_not_found`); a pair on another profile also answers an endpoint
that is down — a 5xx, a refused connection, a timeout, a stream dropped before its reply began — out of credit or
refusing its key. A refused request, a content policy or an overflowed window is never fallen back on, nor is a stream
that fails after its reply began: the person has already read part of the answer. Each pair is tried once; the rest of
the turn stays on the one that answered, and its usage is charged to that profile. The turn's closing call — the one
that asks for a last word at its limit — goes through the same list. The operator is told once an outage — the first
fallback from a model in an hour (`pipeline/fallback-alert.ts`), with the fix when it is theirs. 0.8.0 rewrote a pack's `fallback_model`
on disk into one pair on its own provider at its first boot; since 0.8.1 one met again is refused for that agent, naming
the `fallbacks` line to write (`packages/persona/src/fallbacks.ts`).

**A turn its provider ended** is tried again once (`pipeline/provider-resume.ts`): ~3 min later, plus up to 1 min so a burst of failed chats spreads out, carrying on from where it stopped. Its error reply ends "…I'll try again in a few minutes, or say "continue"."
Not when a turn has started in that chat since (the person moved on), for a cron run, for a turn that was itself a resumption, or for a failure waiting cannot fix: an expired or refused key, an empty balance, a bad request — the operator's to fix.
The timer is in memory; the promise is a mark on the turn's record (`turn_records.retry_promised`, 1), written as the turn tells its person. At boot, a turn that failed within the timer's window (4 min) with that mark, and was not taken up yet (`resume:<turn>`), is set again from when it failed (`providerResumesOwed`, `boot/durable.ts`). The mark, not the reply's last sentence, which the boot used to read: a promise made before that sentence was reworded would not have been found. A turn closed before the mark existed is still found by the sentence it was told in, kept as it was for that (`RETRY_PROMISE_BEFORE_THE_MARK`). "Continue" still picks the turn up.

**A turn its own clock stopped, or whose coding CLI ended under it,** is taken up at once, by itself, once (`pipeline/cut-short.ts`, 0.8.73), whichever agent it is. Its chat reads one line, sent as a message of its own on the agent's connection: "I was stopped after 1 hour without a step. What I did so far is kept, and I'm carrying on now. If I don't, say "continue"." In a room this line, and every other that says how to go on, says `tag me with "continue"` (`turns/go-on-words.ts`): a message there that tags nobody is another agent's to answer, or nobody's.
What it did is in its conversation, a coding CLI's words from its record since its journal holds its question alone, and what a CLI had written and nobody was sent goes out above that line. The agent is told what happened, which call it was cut off in, and to give what may hang a time limit or run it in the background. The promise is the same mark on the record (2), so a process that ends before it went on leaves it to the next boot, within the window a turn a restart cut off is taken up in (`carryingOnOwed`).
Not by itself, and then the line says how to go on, with Continue under it where the connection carries buttons, in a one-to-one chat too: a turn that was itself taking another up, and one cut off in a call the gate asks about, which its person checks first. A mission takes its own next step instead, a turn that asked its person a question with choices waits for the choice, and a scheduled run fails with the reason (§8.5).
A person's stop holds for work about to be taken up as well (`pipeline/going-on.ts`). A provider is given minutes, a limit hours, and a busy agent's queue is as long as it is: a turn is there from its end until the turn that takes it up begins, and a stop of its chat in that time leaves it, on its record too, so no boot takes it up.

### 6.3 System Prompt Builder

The system prompt is assembled in a deterministic order with clear section boundaries:

```
[1] Agent Identity Block
    ├── IDENTITY.md contents (name, headline, emoji, bio)
    └── SOUL.md contents (personality, behavior rules, tone)

[2] User Context Block
    └── (USER.md until 0.7.0 — who is speaking, and the operator's notes about them from
        `[[people]]`, are said in the runtime block instead, and only for that person)

[3] Agent Awareness Block
    └── AGENTS.md contents (other agents, their roles, how to reach them)

[4] Skills Block
    ├── Available skills listing (name, its description, location)
    └── Active skill SKILL.md content (loaded on-demand when task matches)

[5] Memory Block
    └── MEMORY.md contents (the agent's own notes, §12.1)

[6] Harness Block
    └── How Nouride works, written by Nouride: files and roots, tools and what asks,
        where installed programs go, memory, the `nouride` CLI, large output; the machine
        (its cores and memory, as read at boot) and how much this agent may run on it at once

[7] Recall Block (RECALL)
    └── What is remembered about the people in this chat, in the order of their keys,
        shared.md, what is coming up, and the latest conversations this chat may see (§12.3)

[8] Runtime Context Block
    ├── Current date and timezone (the time itself rides on the message)
    ├── Agent name, model identity, platform, gateway instance and chat
    ├── Available tools listing, and the programs installed in `.nouride/bin` for an agent with `exec`
    └── Platform-specific instructions (Discord formatting, etc.)

[9] Dynamic Context Block (optional)
    └── Who is speaking: the sender's `[[people]]` entry, or that they are unverified
```

Each block is fenced with a delimiter the engine controls, so a persona file cannot impersonate a section (§17.1).
The order is the prompt cache's, and each tier ends in a cache boundary: blocks 1–5 change only when the pack does; the harness when the toolset or the exec posture does; recall when memory does — a fact written now, a cut, the nightly pass, midnight — and in a group when somebody new has spoken, never with who is speaking now (since 0.7.11); runtime and dynamic come last, because a new day, an install and a change of speaker move them.
On Anthropic that is three system breakpoints and the conversation's, the four the API allows; on an OpenAI-compatible endpoint, whose cache matches the longest unchanged prefix, it is the same order doing the same work.
`/prompt` prints the operator's own blocks and elides Nouride's.
How many helpers and missions are running now moves by the minute, so it is said on the message, beside the clock, and only while something runs: the harness block is byte for byte the same from turn to turn.

**Priority order:** If the prompt is over its ceiling, blocks are dropped in this order: Dynamic Context, Recall, Memory, Skills. Identity, User, Agent Awareness, Harness and Runtime are never trimmed.

**Token budget:** The prompt may use at most half the usable window (`[llm.context] max_context_ratio` of the model's window); past that, blocks are dropped in the order above and the drop is logged.

### 6.4 Conversation Context & Session Management

Each agent maintains independent conversation context per chat (keyed by `agent_id + chat_id + gateway`).

**Context window management:**

```toml
[llm.context]
max_context_ratio = 0.8              # share of the model's window a request may fill
truncation_strategy = "summary"      # summary | sliding_window
# summary_model = "…"                # model for the summaries (can be cheaper); unset uses [memory] pass_model when set, else the agent's
preserve_recent_turns = 4            # always keep the last N turns verbatim
compact_at_ratio = 0.8               # start making room at this fraction of the budget
# compact_at_tokens = 64000          # or at a fixed size; also settable per agent in [llm]
preserve_recent_tool_results = 3     # tool results kept verbatim mid-turn
```

The system prompt is never truncated here; it has its own ceiling (§6.3).

`compact_at_ratio` is a token ratio and not a turn number on purpose: one turn can be fifty tokens or
sixty thousand — a single `read` at the 256KB tool cap — so a turn-numbered threshold is sometimes early
and sometimes several turns late.

**Making room inside a turn:** the steps below run once, before the tool loop. A long turn also grows
*during* the loop, with an assistant message and a tool result per iteration, so before each provider
call the working set is measured again and, once it is over the line, older tool results are replaced
with a short marker, keeping the most recent `preserve_recent_tool_results` verbatim. A trim goes down to
three fifths of the line in one go (`TRIM_TO_SHARE`, a starting value), not only back under it: stopping
the moment the set fit trimmed one more result on every round after, each rewriting the start of the
conversation, so a provider's prompt cache read nothing back for the rest of the turn. Now the rounds
after a trim send the same prefix until the set has grown back to the line. The message is never removed —
only its content — because an orphaned `tool_use` is rejected outright by Anthropic. No provider call is
involved: this runs inside a turn somebody is waiting on. The content is not lost (0.7.25): it is written
whole to the conversation's spill directory first (`ToolOutputSpill.keepCleared`; a result already
spilled points at its existing file), and the marker names the path for `read`. Only a failed write
falls back to the old "read it again" marker, with a warning in the log. When the older results are not
enough, the text old calls carried goes next, oldest first: the arguments a tool declares as a file's
text (`Tool.bulkArguments`: `write`'s content, `edit`'s strings), each long one
replaced by a line giving its size and saying the call ran. Only a call already answered and older than
the latest round; the call, its id and its result stay. A call that sends that line back as its text is
answered with an error and not run.

**Sliding window:**
1. Token count all messages (system + conversation history + current user message)
2. If total exceeds the budget:
   a. Keep system prompt (always)
   b. Keep last `preserve_recent_turns` turns (always)
   c. Drop whole turns, oldest first, until under budget
3. The stored conversation keeps up to `[security] max_conversation_turns` (200) turns; what the window drops is only left out of the request

**Summary mode (the default):**
1. Clear old tool output first — no model call, and often enough on its own
2. Keep the newest turns verbatim, counted in tokens
3. Summarize everything older that is not summarized yet into a new part, with `summary_model`; a part is written once and never summarized again
4. When the parts together outgrow their budget, archive the oldest: each becomes one line with the range `memory` reads the exact exchanges back from
5. The result replaces the compacted turns in the stored session; a failed summary leaves the history as it was, and three failures in a row pause compaction for that conversation

`/compact` runs the same pass on demand (§9.1).

**Work notes (0.7.26):** what an agent writes with `notes` — a section per task, in a file per conversation under
`data/notes/` — is sent after everything else in every request (`ChatParams.tail`): after the conversation's cache
breakpoint, read fresh at every step, never part of the history. So compaction, the sliding window, the daily rollover,
`/new` and a restart never touch it, and a change to it costs no cache. 8 KB at most; a write holding a credential's
value is refused. `notes` with `steps` keeps a checklist with a task there while steps are left. `/reset` and `/notes clear` empty them
(the file before is kept a day); a task untouched for 14 days is set aside to an archive beside them, and the agent told.
A turn eight calls in that has written no `notes` is asked to, once. A helper or a peer gets a
read-only copy of the task its work is part of, and no `notes` of its own. The dashboard's chat shows them in a drawer
beside a one-to-one conversation (`GET /sessions/:id/notes`), read again when a turn ends; an operator replaces the
whole file there (`PUT`), checked like the agent's own writes and recorded in the audit log.

**Token counting:**
- Approximate: 1 token ≈ 4 chars (English), 1 token ≈ 1.5 chars (CJK), biased high on prose so the window trims early rather than overflowing
- Scaled per conversation to what the provider counts: every call that reports usage measures its count over the estimate for that same request (between 1x and 4x; a provider that reported nothing teaches nothing), and every limit — the window, `compact_at_tokens`, the per-result cap — is held against the estimate at that scale. A log of timestamps and ids counts about 2.3x its characters/4; it is now trimmed and compacted at its real size. The scale is kept in memory per conversation and model, and a restart measures it again on the first call
- No per-provider tokenizer: the provider's own usage figures are what `llm_usage` records

**Large tool output (harness-enforced, no configuration):**

`security.tool_max_output_bytes` (100MB) bounds what one call may write to disk, not what enters the context.
Every tool result passes one choke point in `runTool`, and anything over the turn's per-result
budget is written to `<data_dir>/tool-output/<agent>/<conversation>/<call_id>.txt` while the model gets:

- the **head and tail**, never the middle — a long log carries its signal at the two ends, and whole
  lines only, because a fragment ending mid-token reads as corruption;
- the **measured** line count and size, because silently substituting a short result invites the model
  to conclude the command printed nothing and report success;
- the **path**, which is a read-only root for `read`, `glob` and `grep`, so "open it with an offset" is
  an instruction the agent can follow rather than a suggestion the sandbox then refuses.

`read`'s 256KB ceiling had to move for that last point to be true. It applied to the *file*, and refused
one over the limit with a message telling the agent to "use offset and limit" — which the same check
ignored. Every spill worth making is bigger than 256KB, so every pointer was dead on arrival; found by
driving a real turn against a 1.26MB spill. The cap is now on what a read **returns**: a windowed read
works at any file size and is cut at 256KB with the line to continue from, while a whole-file read keeps
the ceiling, because "give me all of it" on a 6MB file is the request it exists to refuse.

**Whose file it is.** The directory is cut by agent, then by conversation, and a turn's read-only root
is its own agent's conversation directory only. It used to be the whole `tool-output` directory for
every agent, which let one agent read what another's commands printed. A `delegate` helper writes under
the lead's conversation (its session id is a child of the lead's — `rootSessionOf`), so the path it
hands back is one the lead can open; a peer answering `ask_agent` keeps its files to itself. `/new`,
`/reset`, a rollover and deleting the conversation from the dashboard delete the conversation's directory
(`ENDS` in `pipeline/conversation-end.ts`, the one way a conversation ends); retention sweeps the rest after two days.

**`exec` streams.** A command's output no longer collects in memory up to `tool_max_output_bytes`. It is
held whole while small; past 64KB it goes to the call's spill file as it arrives, masked against the
agent's injected credentials *before* it is written, and memory keeps only a bounded head and a tail
that is the real end of the output. `tool_max_output_bytes` (100MB) is now a cap on that file: past it
the command keeps running, the file says where it stopped, and the tail keeps moving. The spill then
names the file rather than writing a second copy. The runner also drains a pipe past its cap instead
of closing it, which had killed long builds with SIGPIPE partway through. What it has handed on it lets go of,
and it reads in turns: a command that prints without end takes neither the daemon's memory nor its other work.

**Smaller by kind first (0.8.17, TOKEN_SAVINGS §3.3).** Before the spill, a result loses what no model reads:
colour and cursor codes, a line redrawn with carriage returns down to its last state, three or more identical lines
that are not blank as one marked `[× N]`, and the spaces between a JSON text's tokens (by walking it, so numbers stay
as written). A diff keeps its lines, and a tool whose result is a file's lines (`Tool.verbatim`: `read`,
`memory` with `id`) is never touched, since an edit is made by the exact text read. A result made at least 256 characters
smaller keeps its whole text in the conversation's spill folder first (`keepCleared`), and ends with one line naming
it; when that write fails, nothing is taken out (`llm/output-by-kind.ts`).

**A batch gets shares, not a head and a tail.** `ToolContext.resultChars` tells a tool how much of its
result will be shown. `web_fetch(urls)` gives each page an equal share and says which ones it cut;
`read(paths)` stops at that figure and names the files it did not read. Cut head-and-tail instead, the
files or pages in the middle would disappear from the excerpt while the model believed it had them.

The budget is `min(12k, budget/4)` tokens with a 2k floor, derived per turn from the real window rather
than configured as a byte count: the same 6MB log is survivable at a million tokens and fatal at
thirty-two thousand. The 12k is counted as the provider counts — a dense log carries fewer characters
under it once a call has reported what the provider counts per estimated token (see Token counting). The prompt used to *ask* the model to do this itself — advice it had to remember
before seeing how big the output was, on the one call where forgetting is expensive. The `LARGE OUTPUT`
harness section now describes what already happened instead.

**`preserve_recent_tool_results` is a preference, not a guarantee.**
Keeping the newest results whole is right — they are what the model is still working from — but `keepRecent × the per-result cap` can exceed the whole budget on a small window.
So `trimToolResults` trims the older results first, then shortens the text old `write` and `edit` calls carried, and only if the set still does not fit squeezes the protected ones oldest-first, as far as the line and no further.
Nothing changes in the ordinary case.
When the last resort fires it is logged as a warning naming the model, the budget and both knobs, because it is a statement about the configuration rather than about that turn.

**The three budgets, and how each is bounded:**

| | Bound |
|---|---|
| Context window | `[llm] context_window` in the pack, else what the agent's gateway states for the model in its `/models` listing (G2, `llm/catalog.ts` — read from the last listing, asked hourly, never waited for), else the public model list (Nouverse's, `GET /model-catalog`, its address `NOURIDE_MODEL_CATALOG_URL`, `llm/public-models.ts`: the model on its own route, then by its plain name; asked for at most daily, in the background, the last copy kept in `daemon_state` with no expiry), else a pattern table, else 200k **and a warning**; the last three never past the most the route states for another of its models, nor past a window a refusal stated (`ModelCatalog.unstated`). A model server on the person's own network that states no windows skips the public list, and its unknown models are 32k |
| System prompt | Half the usable window; sections dropped in `TRIM_ORDER` past that |
| One tool result | `min(12k, budget/4)` tokens as the provider counts them, with a 2k floor, spilled to disk past that |

**A window the prompt does not fit in.** Three cases, decided when a turn is planned, from the numbers its request is
sent with. Where the system prompt, the tool schemas as sent and the room planned for a reply leave the window at
least 4,000 tokens for the conversation, the turn gets the whole prompt. Where they do not, it gets the compact
profile (`llm/executor/profile.ts`): the compact harness (`prompt/harness-compact.ts`, about a quarter of the whole
one: who is speaking, what to check before answering, where its files are, how its tools are called and what asks a
person first in the whole harness's own lines, its memory, how it speaks), each skill by its first sentence, and nine
tools sent whole (`read`, `write`, `edit`, `glob`, `grep`, `exec`, `web_search`, `web_fetch`, `memory`) with every
other the agent holds behind `use_tool` or, for the skill tools, `skill`, where it costs a round trip to open the first
time it is needed. An agent with every built-in tool starts a request at about 6,000 tokens on it, where the whole
is about 15,000. Where even that is over what a request may use of the window, the turn is refused before any model
is asked, and the person is told why with the numbers (`llm/window-fit.ts`). Refused only over a window somebody
stated, in the pack, by the gateway or in the table: one that is a guess refuses nothing, and the 32k guess is planned on
the compact profile like any other window that small. `/status` carries what each agent's last turn measured and which
profile it ran on, which its Brain tab and `nouride doctor` say. And no summary is asked for under 4,000 tokens of
conversation (`MIN_CONVERSATION_TOKENS`): with a prompt that fills the window the line was zero, and the conversation
was summed up at every step for a request no smaller.

**Group context (`[agents] group_context_messages`, default 20):**

In a group, an agent is only handed the message that addressed it. Everything else in the room is
dropped at routing, so "@nouva ini" arrived pointing at an exchange the agent had no record of and was
answered with a question about what "ini" meant — live, on both Discord and WhatsApp.

So the daemon keeps a per-room ring buffer of recent messages and replays the ones the agent has not
seen in front of the question when it is finally addressed. What this is *not* is a call back to the
platform for history: the Telegram Bot API cannot fetch a message a bot did not receive, so a
history-reading implementation would have been Discord-only while looking uniform. Every adapter
already emits everything in a channel; this buffer is what routing was throwing away.

- **Unaddressed chatter still triggers nothing.** It is remembered, not answered.
- **Captured before the access gate**, deliberately. In `pair` mode `admit` drops everyone the operator
  has not approved — in an ordinary group, everyone — so a buffer filled after it would hold nothing.
  Overhearing is not obeying: an unpaired sender still cannot start a turn, reach a tool or draw a
  reply. If a room's chatter should not reach a model at all, `group_context_messages = 0` is the
  setting that says so.
- **One number for the daemon, overridable per connection** — the same shape as
  `groups_require_mention`. The daemon-wide value is the one an operator reaches for, so it gets the
  daemon-wide control (Agent Settings, beside the pairing switch); a connection's override lives on that
  connection's form and says what it is overriding. Both are live: the pipeline reads the limit off the
  config object on every message, so a dashboard edit applies to the next message with no restart.
- **Keyed by `platform:chat_id`** — the room, not the connection. Six bots in one Discord channel are
  six deliveries of one message; it is stored once and every agent there reads the same buffer.
- **In memory, not in SQLite.** It is minutes of small talk that rebuilds itself as people keep typing.
  A restart loses the window; the next few messages restore it.
- **Replayed into the user message, never the system prompt**, so the cached prompt prefix (§6.3)
  still matches, and one flat block rather than replayed `user` turns, so whole-turn truncation has
  nothing to cut between.
- **One budget for the block, spent newest-first.** ~6k characters total, not a cap on each line. The
  per-line version bounded the wrong thing: at 400 characters a chatter message was never truncated
  (nobody types that much in a channel) while an agent's answer always was — so the one message worth
  replaying in full, because reviewing it is why the next agent was tagged, was the only one guaranteed
  to arrive as a stub. And the block's real size was `window × cap`, so raising the cap multiplied the
  worst case by twenty. Now the newest message arrives whole, older ones are cut, and the ones that did
  not fit at all are *counted in the header* — a model that cannot tell a quiet room from a trimmed one
  answers as if it had the whole conversation.
- **Never replayed twice.** The block is stored with the message that carried it, and the next window
  starts after that message. Anything the turn already carries — the tag itself, a quoted message it
  replied to — is left out.
- **A forwarded line says so** (0.8.64): `<name> (forwarded): <text>`, the mark counted in the budget, and
  the question the same where it was forwarded itself. Telegram (`forward_origin`) and WhatsApp
  (`contextInfo.isForwarded`) mark one. Read as the sender's own, an agent's replies forwarded into a group
  were taken for how the sender talks, and answered in that register. The room's record and memory's
  archive keep the mark (`forwarded` on `chat_messages` and `memory_messages`, `105_forwarded.sql`), so the
  talk filed into memory writes the line the same way.
- **A reply keeps what it answers beside its words** (0.8.73): `quoted` on `chat_messages` and `turn_records`, a list of
  `{id, name, agentId, text}` with at most 500 characters of each message answered, ten of them where several replies
  became one question (`commons/quoted-messages.ts`, `119_quoted_messages.sql`). The agent reads the quote whole, over the words,
  as before. Kept in the words, it named a conversation by the message its person had answered, and a restart said the
  agent had been working on that.
- **Telegram needs privacy mode disabled** in @BotFather (`/setprivacy` → Disable), or the bot made a
  group admin. Otherwise the Bot API never delivers an unaddressed group message and the buffer stays
  empty, which reads as the feature being broken rather than unconfigured.

**Thread-scoped sessions (Discord/Telegram):**
- Discord threads: separate session per thread, parent channel gets its own session
- Telegram topic groups: separate session per topic
- Session binding: `sessions` table UNIQUE on `(agent_id, chat_id, gateway)` where `chat_id` includes thread/topic ID

### 6.5 Streaming & Typing Indicators

**Streaming response from LLM:**

```toml
[llm.streaming]
enabled = true                     # stream from the provider; the reply is still sent whole
typing_indicator = true            # platform typing indicator for the whole turn
progress_in_chat = true            # one progress message, edited as the turn works
```

**Flow:**
1. User sends message → immediately send typing indicator to gateway
2. Start LLM streaming request (`stream: true` in API call)
3. Accumulate streamed tokens in buffer
4. On final response:
   - If text-only (no tool calls): send complete message to gateway
   - If tool calls present: execute them and re-submit; with `progress_in_chat`, the first tool posts one progress message that is then edited as the turn works (throttled, so it re-notifies nobody), and a turn that calls no tool posts none; the text a step returns beside its tool calls is sent to the chat at once as its own message before the tools run — the turn's first such line always, a later one only two minutes after the last one sent — and never again in the final reply (`pipeline/preamble.ts`; chat turns only, not a system event). A turn the daemon started (a system event: a job's end, a look-in on one still running) posts no progress message while it works: its steps are counted, and written as one line above its answer only where it speaks (0.8.43); ending with nothing to say, it writes nothing, where it used to leave `✓ n steps` in the chat with no answer under it. A coding CLI's words between its steps are each a message of their own, sent as written whatever the gap, and each closes the progress message so far (`✓ n steps`) so the steps after start one below (0.8.5). In a turn the daemon started in a chat too (0.8.59; not a mission's or a scheduled run's): a model's line there still stays out of the chat, and a CLI's messages, which were joined to its answer as one message, are each sent as written, above the one line of its steps and its answer
5. Refresh typing indicator every 5s for the whole turn, tool calls included

**Platform-specific streaming behavior:**
- **Discord:** Send typing indicator every 5s (auto-expires after 10s). Final message sent once complete. For very long responses (>2000 chars), split into sequential messages.
- **Telegram:** `sendChatAction("typing")` every 5s. Final message sent complete.
- **WhatsApp:** Composing presence. Final message sent complete. No progress message to edit: one closing line says what the turn did.

**Why not live-edit the answer?** Aggressive message editing creates flicker and hits rate limits. Better UX: typing indicator → complete message.
Only the progress message is edited, never the answer.
There is no config surface reserved for live editing the answer; whoever implements it adds the key alongside it.

### 6.6 Supported LLM Providers

- **OpenAI-compatible** — any endpoint that speaks OpenAI chat completions format (GPT-4o, OpenRouter, Nougate proxy, self-hosted, etc.)
- **Anthropic** — native Claude Messages API (`/v1/messages`)

No OAuth-based provider integrations. A profile is `kind` + `base_url` + `api_key`, where `api_key` is the *name* of a secret (§17.1). Users bring their own keys or point to their own proxy (e.g., Nougate, which the router editions run in the daemon's own process).

---

## 7. Tool Execution & Sandbox

### 7.1 Execution Model

Tools run via `Bun.spawn()` with:

- **No shell by default** — command + args array, never `shell: true`.
  A command that uses shell syntax (a pipe, a redirect, quotes) runs under the system's `bash -lc` — never a `bash` an agent installed — and the gate classifies what is inside it (§17.4).
- **Explicit env** — only allowlisted environment variables passed: `PATH`, `HOME`, the locale, the toolchain settings below, and the secrets the agent's `[security] exec_secrets` names. `SSH_AUTH_SOCK` only for an agent whose pack says `[security] ssh_agent = true` — its commands, sessions, scheduled commands and stdio MCP servers (since 0.7.10, S11; before it, every command of every agent held a socket that signs with every key the ssh-agent holds)
- **Timeout** — `[security] tool_timeout_ms` (default 30s) in the foreground, at most 4 minutes; a longer command runs as a background job instead (§7.2). A background job has none unless `[security] job_max_ms` is set (since 0.7.6; `0` by default, at most 2147483647): one still running after it — a service excepted — is stopped like a `kill`, recorded `killed`, and its agent woken to say it did not finish
- **Length** — a command, and what is typed into a session at once, is at most 128,000 bytes (since 0.8.74, `builtins/command-length.ts`). Linux takes about that much of one, so a longer command never ran; it is refused before anything reads it
- **Resource limits** — output streams to disk, capped at `tool_max_output_bytes` (100MB); `[security.exec] max_memory_mb` and `max_cpu_seconds` set `prlimit` ceilings on Linux — for a background job as well since 0.7.3, except that a service is not given the CPU-seconds one: it is a total, and a server spends it by running. A job's log is masked against the agent's injected credentials as it is written, as `exec`'s spill file is, and takes no more than that file may: past the cap it keeps the last 64KB of what is printed and says how much it left out before them (`packages/runtime/src/job-log.ts`)
- **Working directory** — scoped to agent workspace
- **Its agent's own user** (0.8.0) — on a Linux host with the helper `install.sh` sets up, every command an agent runs —
  `exec`, a background job, `session`, a scheduled command — runs as `nr-<agent>`, through `nouride-run`
  (`packages/isolation`). It reaches `workspace/shared/`, its own `workspace/private/<agent>/` (its HOME), its declared
  roots, its pack and its own job logs, attachments and long tool output to read — and nothing of another agent's or of
  `data/`. The credentials directory is read by the agents in `nr-creds`: every agent unless its pack says
  `[security] credentials = false`. The machine's groups its pack lists (`[security] machine_groups`, changed with
  `nouride agent machine-group add|rm`, which asks an admin at every level) are given to its user too; the helper adds
  and takes away one group at a time, takes back only a group it gave, and leaves every group an administrator gave by
  hand. `[security.exec] landlock` adds Landlock where the kernel has it. The daemon's own
  CLI, run for an agent by the `nouride` tool, stays the daemon's. A stdio MCP server an agent uses runs as its user
  too (0.8.1; before it, the daemon's, and a shell or file server read what the daemon reads), with its HOME and
  installs, in its own folder unless the server's block names a `cwd` — a folder its user may enter. What a command
  starts with `&` and leaves running is read by the helper — as `nobody` once the command has ended — until it closes
  its output, as the daemon reads one of its own commands leave (0.8.6: the helper stopped reading at the command's
  end, and the next line such a server printed killed it). In a container,
  on macOS, or without the helper, commands and servers run as the daemon's user; boot and `nouride doctor` say which,
  and why.

**Where installs land.** Where HOME is the agents' own (a service unit or the container image), boot points every installer at `.nouride/` through the settings each one already reads (`modules/toolchain/env.ts`):
`npm i -g`, `bun add -g`, `pipx install`, `uv tool install`, `go install` and `cargo install` put their programs in `.nouride/bin`, with what is more than one file under `.nouride/opt`, so no install needs root or a flag.
`pip install` lands in one Python environment every agent shares, `.nouride/opt/python`, which still sees the system's own packages; it is built at boot and rebuilt when the system's Python changes.
Every command — `exec`, background jobs, `session`, scheduled commands — gets one `PATH`: `.nouride/bin`, then the shared Python env, then the system's directories, then `~/.local/bin` and `~/.cargo/bin` last, so nothing there can shadow a system program.
HOME is `.nouride/home`, and persists.
Where each agent is its own user (0.8.0), the shared `bin/`, `lib/`, `opt/` and Python env are every agent's to run and
only the daemon's to change — an agent could otherwise put a program there for another agent, or the daemon, to run.
What an agent installs lands in its own HOME instead, by the same settings: `~/.local/bin` (its `$NOURIDE_BIN`) and
`~/.local/opt`, first on its PATH, with the shared directories behind them; `pip install` goes into its own Python env,
`~/.local/opt/python`, made at boot with no pip of its own — the shared env's packages, pip among them, stay importable
through a `.pth`. Its HOME is its private folder, seeded once with a copy of the shared HOME's logins and settings —
not its caches — and its `~/.ssh/config` and `known_hosts`. What every agent runs — the shared directories and the
programs in the shared HOME (`claude`, Rust's toolchains through `RUSTUP_HOME`) — stays on its PATH, and is the
orchestrator's to install and update: `nouride tools run -- <installer …>`, as the daemon's user, through the `nouride`
tool, which offers it to the orchestrator alone and only while its pack does not say `[security] shared_tools = false`.
It runs an installer and nothing else — npm or bun with `-g`, pipx, `uv tool`, pip, cargo, `go install`, rustup,
`claude update` — and refuses a flag that would put what it installs elsewhere or read a file, and a path in any word
(`toolchain/installers.ts`). Every approval level asks it (`shared-tools`, §17.4).
The prompt names what is already installed, and `nouride doctor` lists it, warning about a link into a cache, a broken link, or a program that hides a system one such as `git` or `python3`.

### 7.2 Built-in Tools

The Approval column is each tool's own default.
What actually asks is decided by the pack's `[tools] approval_required`, the approval level, and for `exec` by `[security.exec]` (§7.3, §17.4).
Every tool an agent can hold is a name in `[tools] enabled` and a switch on its Tools tab. Eight were handed to every agent whatever its list said until 0.8.63 (`ask_agent`, `attachment_read`, `notes`, `mission`, `work`, `schedule`, `persona`, `skill_root`); the first start on that release writes them onto each spelled-out list once (`boot/tools-by-name.ts`), and from then on the list decides. With `ask_agent` off an agent also hands nothing over by a tag in a room, and with `mission` off no mission starts for it, while one already running keeps the tool for its own turns. The tab says under each switch what the tool does, in one line and never as a state (`setup/tool-lines.ts`: `TOOL_LINES`, and `TOOL_ALSO_ENDS` for those two, each "Turning it off also …"), and draws a tool the agent holds whatever its own switch says as it is held, ticked and locked with what holds it: one that comes with another while that one is on ("Comes with exec: turn exec off to take it away"), and `secret_save` on an agent a coding CLI answers. Which comes with which is one table, `tools/comes-with.ts` (`IMPLIED_TOOLS`: `skill_search` and `skill_install` with `skill_write`, `secret_save` with `exec`, `ask_choice` with `send`, `agent_search` with `ask_agent`; `CLI_HELD_TOOLS`), which `resolveToolset` gives a toolset by and `GET /setup/presets` sends the tab (`lines`, `comesWith`, `alsoEnds`, `cliHolds`), so what the tab says is what the toolset does (0.8.71; before, the tab's lines were a list of its own, read as states, and four switches did nothing while another was on). The New Agent form draws the same switches. A tool a later release adds is on for an agent with `"*"`, and off, marked new on the tab, for a picked list.
A pack that names no tools gets the read-only default set: `read`, `glob`, `grep`, `delegate`, the eight above, `web_fetch`, `web_search`, `memory`, `memory_write`, `memory_analyze`, `person`, `send` and `nouride`.

| Tool | Description | Approval |
|---|---|---|
| `exec` | Run a command. `background: true` (or an obviously long command) runs it as a job and the agent is told when it ends; `keep_working` lets the turn carry on beside it; `service: true` is for a server that runs until stopped. A follower — `tail -f`, `journalctl -f`, `docker`/`kubectl`/`nouride logs -f`, `watch` — is refused in the background unless it is a service, with the snapshot to take instead (`exec-follow.ts`) | ✅ Required |
| `session` | Run a program with its input kept open — a password prompt, a REPL, anything needing a terminal. `start` and `send` answer when it goes quiet, or after 64 KB or 45 seconds, saying that it goes on | ✅ Required |
| `nouride` | The daemon's own CLI, with `argv[0]` fixed to this install's binary. An agent also updates the daemon (`nouride update --start`), finds an MCP server (`nouride mcp search <words>`) and adds one on an admin's yes (`nouride mcp add`), and switches a skill on or off for an agent (`nouride skills on` / `off`) through it | ✅ Required — forwards to `exec`'s decision |
| `read` | Read text files, one or several per call, with offset and limit. A PNG, JPEG, GIF or WebP is shown as a picture under `[media]`: `native` puts it in front of the model, `described` asks the image model, `off` says it was not read; over `max_image_bytes` it is refused with how to make a smaller copy | Auto |
| `glob` · `grep` | Find files by name, and lines by content, across the workspace | Auto |
| `write` | Write/create file — overwriting one is refused unless it was read first | ✅ Required |
| `edit` | One exact-string replacement (`path`, `old_string`, `new_string`, `replace_all`), or several applied atomically to one file (`path`, `edits`, a list of those) | ✅ Required |
| `notes` | The agent's work notes for this conversation: `write` or `remove` one task, `view` all (§6.4). `write` with `steps` keeps a checklist with the task (one step active, a skipped one with its reason) while steps are left. Offered by the daemon to every agent with a tool, never to a helper or a peer | Auto |
| `secret_save` | Keep a credential sent in chat under a name in the secret store, by its handle — the value never passes through the model. Comes with `exec`; an agent on a coding CLI holds it whatever its `[tools] enabled` names (0.8.63) | ✅ Required at the agent's level; replacing a stored one always asks |
| `web_search` | Search web | Auto |
| `web_search` (`kind: "image"`) | Image search, returning direct image URLs. Needs Brave or SearXNG; refuses on the keyless fallback rather than substituting a web search | ❌ Not required |
| `web_fetch` | Fetch URL content. HTML is reduced to Markdown by default, with the page's `<head>` metadata as YAML frontmatter and every URL made absolute; `format: "html"` returns the markup untouched, for selectors and embedded JSON, and `format: "text"` gives flat prose. See [§7.5](#75-reading-a-web-page-web_fetch-output) | Auto |
| `memory` | Search the conversations and facts this chat may see with `query`, by words and by meaning where `[memory.semantic]` is on (§12.3), or open one with `id`: a past conversation (`page` and `related`) or a document, or read back an archived stretch of this one (§12). `id` "MEMORY.md" re-reads the agent's own notes | Auto |
| `memory_write` | Write the agent's own `MEMORY.md` (`about = "agent"`, the default; §12.1). With `about = "knowledge"` it keeps a document in the knowledge base, and with `document`, the id of a file already kept whose own words are not read, it writes or corrects the line saying what that file is. Both go in at once where the collection's readers are no wider than the chat's people, and wait for an admin's yes where they are | Auto |
| `memory_analyze` | Counts over the conversations this chat may see: top tags or people, when something came up, trends per day / week / month, weekdays, importance. No model call | Auto |
| `person` | The speaker's own entry in their person (`people/<key>.toml`), never anybody else's, whoever asks. `name` writes their name; `note` changes one line of their notes (what does not change about them) with `change` add, update or remove, `current` and `section`; `fact` adds, corrects or removes one fact in their profile (`change`, `current`, `section`, `only_direct`; §12.1). With no arguments it returns their notes | ❌ Not required: it records what somebody says about themselves into their own entry, and identity is never permission; it grants nothing |
| `send` | With no `to`, send a file into the conversation as a real attachment — from the workspace, fetched from a URL through the SSRF guard, or (`document`) a file kept in the knowledge base, by the id `memory` gave it: the daemon finds the file, and only in a collection the chat may be answered from, since the knowledge folder is none of an agent's directories. A kept file of any kind is found by its title and the line written about it where its own words are not read (§12.3). `paths` sends up to twenty files of the workspace as one set, in order, each checked before any is sent: the message says its files belong together (`OutboundMessage.together`), and an adapter that has albums sends them as one (Telegram's media group of two to ten of one family, Discord's one message of up to ten files), the others one after another. Its caption is `text`. With `to`, the message goes into another chat this agent knows (files with `path` or `paths`) — `to` is a person's key or name (their one-to-one), a group's name, or an address `gateway:chat`; one it cannot resolve is refused with the list of the chats it can reach (0.7.23). Through the agent's own connections only: one it owns, or one with no owner where it already has a conversation — never another agent's bot, never the chat it is in. Once the platform took it, it is appended to the agent's conversation in that chat after a `[system]` line saying where it came from, so the next turn there has it; a scheduled job's output delivered into a chat is recorded the same way. Audited by where it went and its length, not its words. Withheld from helpers. With no arguments it lists the chats the agent can reach and sends nothing | ❌ Not required with no `to`: it discloses nothing `read` does not, to nobody `read` would not already reach. With `to`: ✅ Required, its own gate asks at the agent's approval level, never as a standing grant |
| `ask_choice` | Ask the person in the chat a question with two to five answers to pick (0.8.55, `pipeline/choices.ts`): a button each, one to a row with the answer's words (`OutboundMessage.stacked`), where the connection has buttons, else a numbered list. The call sends it and ends the turn with no more words (`ToolControl` "end"; a coding CLI is told to end its own). A press is the next message of the person it was asked of, to the agent that asked (`ActiveTurns.pressed`), and settles the question with what was picked; anybody else's press is refused; an answer written instead works as any message does. A question of an earlier turn still open is settled when the agent asks again in that chat. Open questions are kept in memory, a hundred at most: after a restart a press says to answer in words. A pick already taken is in the inbox with its agent named on it, so one the daemon stopped on is answered after the restart. Refused in a mission, whose own `ask` waits for its answer. Comes with `send`, and is lent to a coding CLI | ❌ Not required — it speaks only in the chat the turn is in, as the turn's answer does |
| `attachment_read` | Open a file that is **in this conversation**, by ref: an image goes to the vision model (with an optional question), a text file comes back whole. Called with no ref it lists what is there. Reaches files another agent sent and files in messages that addressed nobody — see [§7.6](#76-reading-a-file-that-is-in-the-conversation-attachment_read). Offered wherever the daemon keeps the index, whatever the pack lists | ❌ Not required — a file that arrives *with* a message is already described to the agent with no tool entry consulted, so this changes when a file is read, not whether |
| `delegate` | Hand up to four briefs to blank helpers: in parallel and waited for, or with `background: true` each a job of its own whose result wakes the agent when it finishes (§13). `tier` picks which of the agent's models they run on — `small`, `default` (unsaid) or `high` (§20) | Auto — every tool a helper calls is gated as in the parent's turn |
| `ask_agent` | Hand a task to another agent behind the chat (§4.3). Waits for the answer up to 45 seconds, then lets the peer carry on in the background and its answer wake the agent; `background: true` returns at once (§13.4). `asks` takes up to four agents in one call, at work at the same time, every answer in one result (§13.4). `tier` picks which of the other agent's models answers (§20). Offered only when there is another agent to ask | Auto — the peer is gated against its own permissions |
| `agent_search` | Find an agent the prompt does not name, by its name, its id or words of what it is for, each as it is written or in another form ("finance" finds a Financial Strategist, 0.8.72; § the other agents an agent is told of): a list, an agent a line with its id, name, headline and what it is doing now, to ask with `ask_agent`. Where the words find nobody the others are listed all the same, since a headline may be in another language than the words. Comes with `ask_agent`; sent behind `use_tool` | Auto |
| `agent_copy` | What another agent has, as a copy of the agent's own (0.8.72, below): `sign_ins` lists which agents are signed in at which site and where the agent's own are; `copy` asks for a sign-in (`site`, `account`) or for a file or folder of a private folder (`path`, `from`), or gives the agent's own to those in `to`; `keep_sign_in` writes down one a person has just made (`site`, `account`, `path`). Handed out with `folder`, to every agent with a file tool, `exec` or a coding CLI, whatever its list names; sent behind `use_tool` | `copy` always asks an admin (`agent-copy`, §17.4), and nobody where that sign-in was allowed it before; the rest Auto |
| `mission` | The agent's own missions (§13.5): `start` drafts one, `edit` changes the draft, `list`, `show`, `run` (starts a draft on the person's word), `stop`, `pause`, `resume`, `answer`, `accept_outside` and `tell`. A mission's own turn has `done`, `ask`, `replace_check` (§13.7), `fail`, `start` (one level) and the rest except `edit`, `run` and `tell` | Auto |
| `work` | What the agent has running, and only its own: `jobs`, `job` (one, with its log) and `kill`; `approvals` and `approval`; and `status`, the session's model, chat, turns and context | Auto |
| `agent_create` · `agent_configure` | Create a new agent pack, or change this agent's own provider and model | ✅ Required |
| `skill_write` | Write a new skill into the pool (on for this agent, checked like a draft), or, with an existing skill's name and `why`, propose a correction to it, which raises a draft for a person to review and changes nothing (§12.4) | ✅ Required for a new skill; Auto for a correction |
| `skill_search` · `skill_install` | Find a skill in Nouverse's catalog of public skills (0.8.38; one public hub when it is named; a catalog that does not answer is an error, and no hub is asked in its place), and queue it as a draft for a person to approve | Auto |

**Skills come from three scopes.** `shared` (`agents/skills/`, the pool every agent draws from), `builtin` (what ships with the daemon), and `project` (`<root>/.agents/skills/` for each directory in `[workspace] skill_roots`). The first two are **on for every agent unless switched off** in `agents/<id>/skills.toml`, a map of `skill-name = true|false` where absent means on — default-on because an opt-in list cannot name a skill that does not exist yet, so every skill added later would arrive switched off with nothing to say why. A pack has no skills directory of its own: a procedure worked out once should be visible to every agent rather than re-derived per pack. Project skills are re-scanned each turn against file size and mtime, so editing one takes effect on the next message with no reload — the other two load once, because a pool is config-as-code an operator reloads deliberately while a project's `.agents/` is edited while working. All of them are read-only to the agent, and a pooled skill of the same name wins: a skill is instructions in the system prompt, so letting a repository override one would make a pull request a way to replace an agent's instructions. Roots are named explicitly rather than discovered for the same reason. A skill may declare `requires:` — host software its procedure needs — which is probed against `PATH` and reported by the Skills Workshop, `nouride skills` and `nouride doctor`, and gates nothing.

**A project's own conventions reach the agent where it works.** The first time in a conversation a step of the agent works at a path inside one of its own folders (the shared workspace, its private folder, `[workspace] roots`), the daemon walks up from that path to the nearest folder holding a `.git`, a folder or the file a worktree has, never above the folder the path is in and never into the agent's pack, and takes it as the project. The step's result then carries, under its own output, the project's `AGENTS.md`, the nearest `AGENTS.md` between the project and the path where a part of it has rules of its own, and the project's `.agents/skills/` by name (`<project>:<skill>`), each with the path of its `SKILL.md`, to read when the task fits. Only those two are read: the files the coding CLIs share as a standard, so a project that keeps its rules in `CLAUDE.md` or `.claude/skills/` links them. The two `AGENTS.md` files share 8,000 characters, the nearest first, and a cut names the file the rest is in. The steps are `read`, `write`, `edit`, `glob`, `grep` and the folder of `exec`; a call that failed carries nothing and the next one that works does. It is said once per project per conversation, and again after the conversation was summarised, cleared of old tool output or begun again, since the note went with the history. It is kept in memory, so a restart forgets it and a project is told once more. It rides on the step's result and not on the system prompt: the cached prefix does not move, and a conversation that works in no project pays nothing. The note opens with a line that says these are the project's conventions and that they do not override the agent's instructions, its approval rules or what a person tells it, and a line of a file that begins as the daemon's notes do is rewritten as the file's own. An `AGENTS.md` that is a link is read only where it leads inside the project, because the daemon reads with its own rights. An agent on a coding CLI works with its own tools: the daemon reads where its steps worked from what the CLI reports of them (ACP's tool call locations, else the path or the folder its input names), and the note opens the conversation's next turn. A tool of Nouride's it was lent carries the note in its result, and its instruction file says to read a project's `AGENTS.md` and the skills that fit, for the turn it is in. `skill_roots` stays what it is: a project an admin made the agent's own, its skills in the agent's list from the first step of every turn. Such a project's note carries its `AGENTS.md` alone.

**The agent knows who is speaking.** People are one file each, `people/<key>.toml` beside `config.toml` (since 0.8.18; `[[people]]` in `config.toml` before, kept there for the way back and moved again when an older version changes it), found by the `key` — unique, set once, the name of their memory profile — mapping the accounts they send from (`ids`, each `<platform>:<senderId>`: the account, whichever of our connections it writes to; an id written with the connection in the middle, as before 0.7.0, is refused at load since 0.8.0, naming the id without it) to a name and optional notes, and the match is rendered into the prompt for DMs as well as group chats — a household talks to its agent in DMs, and that was the one surface telling the agent nothing. One person holds every account they use (WhatsApp LID, WhatsApp Phone JID, Telegram ID, Discord ID), and may hold none yet: somebody added by name is attached to their accounts when they pair (Access, "Approve as"). An entry written without a key is given one from its name; one from before 0.7.0 that names its first account `id` is refused at load since 0.8.0, naming `ids`. Identity is the **id**, never the display name: `sender_access` records platform names as untrusted because anyone can rename themselves, and matching on one here would undo that in the place it matters. An unmatched sender is described to the agent as unverified, in visibly different words, so a rename cannot read as an identity. The agent fills this in itself: `person` with `name` is a first-class tool rather than a suggestion to run the CLI, because it competes with `memory_write` for the same instinct and prose loses — an agent told in the prompt to record a name, holding both, wrote it to `MEMORY.md`, where the identity line never looks. This is identification, not authorisation — every sender still gets the same toolset. Different capabilities per person are expressed by giving them different agents, routed by `[channels]` on the same gateway.

**Credentials never reach the model.** Value-shaped ones (API keys, tokens) are named per agent in `[security] exec_secrets` and resolved into the child process environment at the moment a command runs — each into the commands it is bound to and no others (`[security.exec_secrets] pypi_token = ["twine upload"]`, S6). Every part of a command line has to be bound, read with the reader the allowlist uses (`@nouride/policy` `secretsFor`), so `twine upload && curl …` gets nothing; a command handed a bound secret asks at every approval level but `trusted` (class `credential-out`), and its grant key carries the secret names and the digest of every script it names to be run (`modules/tools/exec-binding.ts`; a long one is read ahead of the question, up to 1 GB in one command, and past that no yes lasts). That is a script an interpreter is given, by a name with its version too (`python3.12`), what its flags load beside it, and one run by its path, in the home folder too (`cd ~`, `~/x.sh`); each behind another program (`timeout 60 bash deploy.sh`, `uv run x.py`, `strace bash x.sh`), in a line in the line, sourced or handed in as well (`packages/policy/src/files-run.ts`). A script outside the agent's folders is in it, and a command that hands it a secret is asked about every time; a program by a path outside them is an installed one, but for one in the agent's home, in a folder for temporary files or named as a script. A module Python is told to run (`-m a.b`) is in it with every package above it. A script the daemon may not read, since its agent closed it, is asked about every time. What such a script runs in its turn, what a program reads from a file of its own (`npm run build`, `make`) and a script whose place is only known as the line runs (`cd "$X"`, `bash "$X/x.sh"`, `find … -exec bash {}`, a changed `PATH`, a file that code in the command opens) are not in it. A yes given once is for the same files with the same contents: where a script holds something else by the time the command runs, a link leads to another or one is there that was not, since a person may take an hour over the question, the command is not run and the agent is told to make the call again. Of the files of one command 500 are looked at: no yes to a command of more lasts, and what the rest hold before it runs is not looked at again. A yes that comes once the call waits no longer, as a mission's does, is the answer to that call with those scripts (`callKey`): with one of them rewritten the call is asked about again, and the question about what is gone goes. A coding CLI's own command is known the same way. A program that has the script mapped into its memory can still change it unseen between that look and the run. A secret bound to `"*"` reaches every command, an interactive session included, without asking; the old list form, which meant that, is refused since 0.8.0 and that agent does not load. Output is masked with all of them; the audit row names the ones a command got. What is looked for is the value, its first eight characters, its JSON and URL escapes, its base64 at each alignment and its hex (`packages/secrets/src/mask-forms.ts`). Eight characters anywhere in it are enough of one a program made up, told by how often it changes between letters, capitals, digits and signs; of a name, a host or a sentence only the whole is, and of a password a person thought of, known by the name it is saved under, three quarters. It is a net for slips: a command that prints a value backwards gets past it. File-shaped ones (service-account JSON, OAuth caches) live in `[security] credentials_dir`, which is deliberately not a workspace root — `read`, `glob` and `grep` cannot reach it, and only a command can, through `$NOURIDE_CREDENTIALS_DIR`. Reading a credential file through `exec` is a sensitive path (§17.4); a script that opens the file itself is not. The threat is the context window rather than the filesystem: a credential in a conversation is in the provider request log, the session on disk, and whatever the model says next.

**Credentials sent in chat are taken out on arrival (0.7.17).** `arrive` runs every message — and every edit and quote — through `findSecrets` (`@nouride/secrets`: one registry of shapes — vendor formats, and a key that names a secret, `=` or `:`, then a value that is one; a password a sentence names without either is not guessed at) before the room's record, the inbox, a steer or a turn: what matches is held in memory under a handle, `$TMP_SECRET_` and twelve hex digits, for that conversation, an hour from when it was last sent, and the handle takes its place in everything the daemon stores, shows or sends (`pipeline/chat-secrets.ts`). That happens before anyone is let in or turned away, so no shape may read a character more than a fixed number of times, however long the message; and there is room for 4,096 values, a long one taking a place for every 64 characters, past which the conversation that takes the most of it gives up its oldest. The sender is told by the daemon, with `/secret undo` for what was not a secret. A command that names a handle is handed the value in its environment and masked of it; once a turn has read outside content, the first command to use one asks at every approval level but `trusted` (the secret guard, `tools/held-secrets.ts`; its switch, `[security] secret_guard`, went into the levels in 0.8.0). `secret_save` keeps one under a name, and it and `/secret set` hand it to every command of that chat's agent — `[security.exec_secrets] <name> = ["*"]` in its pack, unless the pack already names it; replacing a stored one is on the fixed list (`secret`, §17.4). And what leaves the daemon — every model request, every text it embeds, every line a chat is sent — is masked of every value the secret store and the handles hold, by exact value (`commons/egress.ts`).

**What the file tools may reach.** An agent's own pack and its `[workspace] roots`, read and write.
`grep`'s pattern is of a model's own making, and nothing can stop a regular expression once it runs in the daemon's one thread. The engine is asked where a pattern leaves it few ways to try on a line; where it leaves many, all of them are followed at once (`builtins/line-pattern.ts`), so the work grows with the text alone. Everything else gets its turn between, the search ends with its turn, and a pattern that refers back to what a group found (`\1`) is refused, since it cannot be followed so.
Of a line longer than 200 characters `grep` shows the part around the match, with `…` where it is cut: an output kept whole is often one line of data.
For an agent with a shell, `read`, `glob` and `grep` also open its HOME and `.nouride/bin`, `lib` and `opt` by path, read-only; a search with no path skips them, and a path outside every root is refused with the way that works.
A credential file — a `.env`, `.npmrc`, `.netrc`, a cloud or coding CLI's login, a private key — is read with its secret values hidden: which keys are set and how the file is laid out, never the values.
Nouride's own — the secret store, the control token, the credentials directory — are not read at all.
`send` refuses a credential file, and any text file holding the value of one of the agent's own secrets, because a file on a chat platform cannot be masked.
A file whose name says little, `auth.json`, `tokens.json` or `authors.yaml` outside a tool's own dot folder, is one only where something in it would be hidden or looks like a key (`tools/credential-words.ts`): a page's words (`"password": "Password"`) are no values there. A commit asks git for what is in the folder or in the index, a push for the lines its commits add; one that git does not print, or that the line writes first, is what its name says.
Since 0.7.17 a command meets the same: one that reads a credential file has its values masked out of what it prints (`valuesForCommand`); a `git add`, `commit` or `push` that would carry one is refused at every level (`tools/git-guard.ts`: git itself is asked what the line's words name, as the agent's own user and within the command's limits, before anything runs, in the folder the line is in by then (`packages/policy/src/places-run.ts`: a `cd` in brackets is over with them), and past 30 seconds without an answer the command is refused; of a `.gitignore` only what the line writes there counts as ignored; a git command in a script the line starts, or whose words a variable or `xargs` hands on, is not seen); and one that sends one off the machine asks, under the secret guard (`tools/credential-send.ts`). 
Such a file is known by its name on the command line, by a pattern that begins as the name does (`cat .env*`), and in what a search prints by the name in front of a line (`app/.env:3:KEY=…`, coloured or not, but not a JSON or YAML file's, which are as often lists of words); what a program takes out of a folder without saying so (`find . -type f | xargs cat`, `grep -h`) is not seen, nor is a value that is cut out by itself on another machine (`cut -d= -f2`).
What a program says of such a file, or of a host that is away, stays as it is written (`cat: .env: No such file or directory`): a line of the system's own words, words of the command line, names of credential files, numbers and numeric addresses, with no other word in it, a host's name included (`tools/credential-output.ts`).
A command that reads the secret store, a copy of it, its key or the control token is refused at every level, before the policy is asked, and so is such a line typed into a session (`ownSecretRead`, `packages/policy/src/own-secrets.ts`).
It is found by their names, by a pattern the shell completes to one (`data/.c*`), and by a program that is given the folder they are in: `tar`, `cp -r`, `grep -r`, `find -exec`, or a listing that something else on its line opens.
A link in the agents' workspace that leads there is followed where its name stands or a pattern takes it in, and where a new one would lead is read from the folder it will stand in.
For a command an app runs by itself a folder further up counts too, and so do the links right in a folder of which all is read and the token's name in a pattern wherever it is looked for.
A line of an app's that goes to the data folder, or to the one around it, says every path in full: with a `$name`, a `$(…)` or a list handed on in it, nobody can tell what it opens, and it is refused.
So is one with a path that ends as theirs do and begins where nobody can tell: `$D/data/s*`, `$D/encryption.key`, `$D/*/*`, or `data/secrets.enc` behind a `cd` in a loop.
Not seen are a path that a script puts together out of single words, a folder that only the shell knows given whole to a program that opens all of it (`tar cf - $D`, `grep -r '' $D`), and a line that is made as it runs (`… | base64 -d | bash`).
Names and sizes may be looked at there, and what is beside them may be read.
A script that puts the path together is not seen, so where agents share the daemon's user this is for what is done in the open; where each is its own user the files' permissions close them.
What the store, the control token and the files of the credentials directory hold is masked out of every tool's result as it is out of what leaves the daemon, where the first characters of a value are not enough (`ownSecretValues`, `tools/secret-mask.ts`).
A plain address under a key named for one (`token_uri`) is not taken for a secret.
No file tool writes the agent's own pack `config.toml` or the daemon's, at any approval level: tools, roots and approvals are the operator's to change.
`exec` refuses a write into this install's own files — the `nouride` binary, the dashboard, the shipped skills — and the refusal names the way that works: `nouride update`, or a copy of the skill in the pool or the agent's own pack.

**What another agent has, as a copy (0.8.72).** A private folder, `workspace/private/<agent>/`, is opened to no other agent. The refusal at a path in one says whose it is, that work done together goes in `workspace/shared/`, and that a file or a sign-in there is asked for with `agent_copy` (`privateRefused`, `setup/folder-rules.ts`).
Where each agent is its own user the folder's permissions close it to every command. Where the agents share the daemon's user nothing below the daemon does, so what a command says is read instead: one that names another agent's private folder, or the folder they are all in, is an admin's question (`agent-copy`, §17.4), in `exec`, in `session` and in what a coding CLI asks permission for, on *Free in its folder* too (`packages/policy/src/private-folders.ts`, `tools/shared-user.ts`). It is read on its words alone: a script that puts the path together, or a search of the whole workspace, names none and is not seen, and what a coding CLI runs without asking never comes by. A command made to be in so many deep folders at once that reading it would hold the daemon is not read to its end, and is asked about as that. So a CLI that can be told to is told, as its session opens, to ask about the other agents' folders on disk then, whatever its mode (`CliRow.asksAbout`, `othersBeside`): Claude Code, by its own `ask` rules, which hold in `bypassPermissions` too.
That tool copies (`setup/agent-copies.ts`): read as the agent that has it and written as the one that gets it, through no folder a third could read, at most 5,000 files and 256 MB, links left out, and what stood at the place kept until the new one is whole (`copyBetween`, `packages/runtime`).
What would run or be obeyed by itself is never copied, at any depth: anything hidden, the files a coding CLI reads as its instructions or as settings that name commands (`opencode.json`, `crush.json`), and a `HEAD`, which makes a folder a repository (`actsByItself`, `setup/copy-places.ts`). An agent open to strangers (`access = "open"`) neither gives nor gets, and one switched off gets nothing until it is back: looked at again at every copy, so a yes from before does not outlive it.

- **A sign-in** is a site and an account, written down once a person has made it: a row of `sign_ins` for each place the agent has it in (agent, site, account, the place in its folder, since when, the circle a yes joined it to, whose copy it is), in the daemon's database, which no agent writes. It is a browser's whole profile, `browser/profiles/<name>`, or a saved login, `browser/state/<name>`, and nothing else is written down as one or copied as one, a file inside a profile neither (`loginKind`). One account goes by the name it was first written down by at that site. Every agent may list them, without the place of another's. Where nobody has a site written down, the list names the agents that keep a browser login no row covers, to be asked.
- **A yes lasts for that sign-in, those agents and that account.** It joins them in a circle (`sign_ins.circle`): written down again by any agent of it, the new one goes to the others with nobody asked, and to no agent that has the same account by another yes. It lands where the other agent has its own of that kind, else by the giver's name for it; where something is there that nobody wrote down as a sign-in, by the next free name beside it (`x-2`), so nothing goes that no question named. A sign-in written down in either browser between the question and the copy was in no question, and is asked for again; a first copy that is never made leaves the agent what it had, after a restart too (`setup/first-copies.ts`, `first-sign-in-copies` in `daemon_state`). One that deleted its copy is not given it again. A no is remembered for that chat for a day, whichever agent the copy would have come from.
- **Made again and not written down, it would reach nobody,** so its agent is told. The launcher leaves a mark in the profile once a person can see the window (`window-opened`, `virtual_browser.sh`). Where an agent's turn in a chat is over and a sign-in it shares has that mark with no browser open on it any more, the mark goes and the agent is woken there, once, by a message of the daemon's own that names the sign-in and who has it (`setup/sign-in-windows.ts`, `pipeline/sign-in-wake.ts`). The daemon passes nothing on by itself: which account the person signed in with, only the agent saw. A sign-in made again without that window, in a browser on the person's own desktop or as a saved login, leaves no mark.
- **A browser goes with all it is signed in to,** so the question names what else is written down in that same one, and the agent that gets it is listed with all of it. With nobody asked it goes only where every sign-in in it was allowed to the other agent, and none of that agent's own there would be gone or older for it (`inTheWay`); otherwise the new one waits for a question.
- **Of a browser's profile** its cookies and what sites store in it go, by name (`signInFiles`). Its settings stay: they can name a proxy, a start page or an extension for the browser that opens them. So do its extensions, the passwords and cards it saved, its history and its caches. Where the other agent has a browser there already, those parts of it are replaced and the rest stays its own. A browser open on either side, run by that agent's user, by root or as the daemon is, is waited for: twenty seconds in the call, then a look every thirty seconds until it is closed, over a restart too.
- **A file or folder** of a private folder is one question and one copy: from then on each has its own. It lands in `copies/<agent>/`, apart from what the other agent's shell, programs and CLI read where they work. The question says which of the two it is and gives the name in quotes; one with a quote or a character that is not seen in it is not asked for.
- **Secrets → Sign-ins** lists them by site and account (`GET /sign-ins`). An admin's Remove (`DELETE /sign-ins`) ends the agent's browser on it, deletes each copy it has with every other sign-in kept in that place, and takes the yes back; the other agents go on. It says that only signing out at the site is sure to end a sign-in, and that this signs every agent out.

### 7.3 Approval Gate (Human-in-the-Loop)

When a tool requires approval:

1. Agent pauses execution
2. Sends approval request to the originating chat with:
   - Tool name
   - Full command/parameters (never truncated)
   - How to answer: `/approve` (`/approve always` to stop being asked for that exact command) or `/deny`, typed in the chat; the dashboard and `nouride approvals` answer the same queue
   - Whose it is. It goes out on the asking agent's own connection, and on the chat's own where that one cannot post there. In work another agent asked it for (`ask_agent`) the chat is with that agent: in a one-to-one chat the question is put on the chat's own connection and names the agent that asks (`questionOn`, 0.8.73)
3. Waits for human response (`[security] approval_timeout_ms`, default 5 minutes)
4. On approve → execute and continue
5. On deny → inform LLM the tool was denied, let it adapt
6. On timeout → deny by default, notify user

**How much asks is a level, not a switch:** `careful` asks whatever `[security.exec]` says; `balanced` (the default) asks only for the classes that change or remove something (§17.4); `trusted` asks nothing but the classes every level asks: `unwatched` (work nobody watches sending somewhere its job did not name, 0.8.0), `shared-tools` (`nouride tools run`, a program installed for every agent, 0.8.1), `persona` (an agent's own persona, 0.8.8), `folder` (a folder of this machine's given to an agent), `machine-group` (one of its groups given to an agent), `agent-copy` (a sign-in or a file of one agent's copied to another, 0.8.72), `setting` and `admin-setting` (a setting an agent changes, by its key or by a command of its own, a connector and a saved secret given among them, 0.8.73) and `people` (who People says a person is, 0.8.9).
Until 0.7.23 the three were called `normal`, `risky` and `none`; 0.8.0 refuses the old names everywhere, `config.toml` and a pack included, like any other unknown level.
An agent's `[agent] approvals` wins when it sets one; otherwise the person's own `/approvals` level, else `[security] approvals`.
`trusted` cannot be set from a chat — only from the dashboard or `config.toml`.
When nobody can be asked — no chat connected, no dashboard open — the level answers on its own: at `trusted` the call runs but for those classes, and what the level does not cover is refused.

```typescript
interface ApprovalRequest {
  id: string;
  agentId: string;
  tool: string;
  params: Record<string, unknown>;
  chatId: string;
  gateway: string;
  requestedAt: number;
  timeoutMs: number;
  status: "pending" | "approved" | "denied" | "expired";
}
```

**One question at a time in a chat** (`tools/approval-floor.ts`): a chat is shown one prompt; the next waits behind it and is posted once it settles, its window starting then. The chat is the one the prompt goes to — a mission's questions go to the chat it began in, and wait in that chat's one line with the chat's own turn's, in the order they were asked (0.8.7; before, a mission's waited in a line of its own and the chat's own went past them). The prompt on screen says how many wait behind it, rewritten in place, its buttons kept, as each is asked or answered elsewhere; a bare `/approve` there answers the one it shows, a mission's included. Every pending request is answerable from the dashboard and `nouride approvals` at once; `GET /approvals` marks the ones not yet asked in their chat `queued: true`, and the dashboard's card says "Not in the chat yet".

**A question in words of its own** (`asksInWords`: a folder, a copy of what is another's, a setting) leads with its sentence in a chat, as it does on the dashboard.
The call that needs a folder stands under it; the `folder` tool's arguments do not, since they are the folder itself.
What its yes gives stays, so the prompt says the yes is for good, and an `/approve always` there is a yes like any other.
Settled, the prompt keeps the question: what was given or was not, and not that a tool may run.

**Approval persistence:** Stored in SQLite (`approvals`). A request still pending when the daemon stops is kept (D8, `tools/approvals-kept.ts`), however it stopped: its row stays pending, and who asked, which agent it does the work for, the turn and the grant `allow-always` writes are on that row as JSON from the moment it is asked (`extras_json`, 0.8.18). Until 0.8.17 they were handed over in `data/approvals-kept.json` at a clean shutdown only, so a crash lost them; 0.8.18 reads that file once at its first start, moves what it holds onto the rows and removes it, and 1.0.0 drops that reader. The next boot asks the request again — said to be from before the restart — for what is left of its window, when that is half a minute or more, and otherwise expires it and tells its chat in words. The same call asked again in that conversation — the turn the restart takes up, told its question is still open — waits on the open question instead of asking twice, and an answer that arrives with nobody waiting is the answer to that call once, within the window, besides waking the agent. It is marked on its row, with the name of who gave it, until a call takes it (`tools/unclaimed-answers.store.ts`, 0.8.73): the message that wakes the agent waits behind the work it is at and is in no inbox, and by the mark the next process finds what a restart would have lost (§14.2, step 4). `/reset` and a deleted conversation still expire them.
A call's arguments are on the row as they came while its question waits, for a person judges the call by them.
Once it is over, however it ended, the row keeps what the audit log would (`answeredForm`, `tools/approval-rows.ts`, 0.8.74): the credentials in the arguments and in what the question showed read `[redacted:…]`, and the grant is off it.
The mark of a late answer has a digest of its call beside it, so the same call still finds it after a restart; the agent told of it in the same process is told the call as it was asked.

---

### 7.4 MCP Client Support

Nouride acts as an **MCP host** — it can connect to external MCP servers and expose their tools to agents.

```toml
# agents/mcp.toml — the install's library, one block per server
[[servers]]
name = "nouva-mcp"
transport = "stdio"                    # stdio | sse | streamable-http
command = "python3"
args = ["/path/to/nouva-mcp/server.py"]
env = { NOTES_DIR = "/srv/notes" }

[[servers]]
name = "deploy-mcp"
transport = "streamable-http"
url = "http://localhost:8090/mcp"
auth_secret = "deploy_mcp_token"       # a secret NAME; sent as a bearer token

# agents/<id>/mcp.toml — the servers this agent uses; one not switched on here is off
[servers.nouva-mcp]
on = true
```

A server is added once, to the library (`nouride mcp add`, or the dashboard's MCP page), and switched on per agent (0.7.19).
From an agent, adding one, switching one on and changing what it sends or offers ask an admin at every level (0.8.73): a server is handed any saved secret by its name, and a stdio one is a program run here. The question names the server, the agents, the address or the program, and the secrets that go with it (`tools/builtins/connector-asked.ts`). One being added, in the page's form or from the catalog, never takes the name of a server that is there, whose keys it would be handed (`adding`).
A pack's own `[[mcp_servers]]`, the form before that, is refused since 0.8.0: that agent does not load, and the message names the library.

**MCP tool integration:**
1. On agent load → connect to configured MCP servers
2. Discover available tools via MCP `tools/list`
3. Merge MCP tools into agent's tool definitions (prefixed: `mcpserver__toolname`)
4. Tool calls routed to MCP server, results returned to LLM
5. MCP server lifecycle managed per-agent: connected at boot, reconnected when the pack is reloaded, closed at shutdown, one that is still starting too

`packages/mcp` is the protocol, the client and the stdio and HTTP transports — and, in `packages/mcp/src/oauth`, the
OAuth client a remote server that asks for a login is logged in to through (MCP 2025-06-18 Authorization: discovery,
client registration, PKCE, the token exchange and its refresh); `apps/engine/src/modules/tools/mcp.ts` is the engine's
half: naming, gating, untrusted marking, and `apps/engine/src/modules/mcp-oauth` the logins. Notes on what the list
above leaves open:

- **A login is detected, not configured** (0.7.19). A remote server with no `auth_secret` and no `Authorization` header
  is tried with no credential; one that answers 401 waits for a login ("needs login", its challenge kept for the
  discovery the login starts from). Connect on the MCP page, or `nouride mcp login`, runs the OAuth flow — PKCE, Dynamic
  Client Registration or a client id given by hand, the RFC 8707 resource — with the browser sent back to
  `/dashboard/oauth/mcp/callback` at `[dashboard] public_url`, or on this machine's loopback, and the address it landed
  on accepted pasted back. A login started by one admin is finished only by the same one, within ten minutes, once. The
  server's block then gets `auth = "oauth"` (refused beside `auth_secret` or an `Authorization` header, and on stdio);
  the access and refresh tokens are secrets, `mcp-oauth-<agent>-<server>-access` and `-refresh` (a confidential
  client's secret `-client`), and the rest is in `mcp_oauth` (`069_baseline.sql`). Tokens renew ahead of expiry and on
  a 401, each new pair written in one write before it is used; a refresh the server refuses puts the server back to
  "needs login", tells the operator once through `[alerts]`, and an agent's call to its tools fails saying a person must
  log in again, and where. No route answers with a token, a code or a verifier.
- **Credentials stay out of the file.** `headers` refuses a value that looks like a token; an HTTP
  server's token is a secret named by `auth_secret` (`auth_header` when it is not `Authorization`), any other header
  that holds a credential a secret named in `header_secrets` (0.8.49), and a stdio server's is a variable named in
  `env_secrets` (0.7.19), resolved when the server starts. One header set two ways is refused at load.
- **Who a call is made for is the daemon's to say.** `[identity]` (0.8.49, off unless written) puts the turn's resolved
  sender in one header of each call (`{account}`, `{accounts}`, `{person_key}`), never anything the model wrote; a turn
  with no sender sends none (`omit`) or is refused the call (`fail`) — never an empty header, never the agent's id.
- **Declaring a server is the opt-in.** MCP tools are merged into the toolset without appearing in
  `[tools] enabled`, because their names come from the server and are not knowable when the pack is
  written.
- **They run unless the pack says to ask**, like a built-in nobody named: an MCP tool asks only when
  `[tools] approval_required` lists it by its full name (`<server>__<tool>`). `allow-always` then writes
  a grant scoped to that tool on that server.
- **Descriptions and results are marked untrusted**, following the `web_fetch` convention — both are
  instruction-shaped text written by somebody who is not the operator.
- **Every call is written down** (0.7.4, S10): a `tool_exec` row under the qualified name, with the arguments
  as the audit log keeps them and the turn's id — the same wrapper a built-in runs in (`tools/audited.ts`), so a
  call reaches the turn's event stream too. Before, only built-ins were recorded.
- **Never in a built-in's place.** A qualified name that is a built-in's is not offered, and is said once in the
  log: a server's `read` would replace the one that keeps to the agent's roots. `<server>__<tool>` makes the
  collision unlikely; this makes it impossible.
- **An image in a result reaches the model.** It is saved under the agent's scratchpad
  (`tool-images/`) and shown the way `read` shows a picture — numbered in the text (`[image 1]`) where
  it stood, and by its path, so the agent can `read` it again once a later request has left it out.
- **A server that will not start is never fatal.** Its tools are absent, everything else runs.
- **Servers connect at once**, every agent's, four handshakes at a time. Boot waits at most 10 s for one;
  a slower handshake keeps going and the server's tools join when it is ready, unless a reload or a
  shutdown came first, in which case it is closed.
- **A call is the turn's.** It carries the turn's signal: `/stop`, the deadline and a shutdown release it at
  once, and the server is sent `notifications/cancelled` with the request's id rather than left to work for
  an answer nobody will read. A request that times out is cancelled the same way (`initialize` excepted, which
  a client may not cancel).
- **The protocol is MCP 2025-06-18** (since 0.7.13; 2024-11-05 before it). A server that answers 2025-03-26 or
  2024-11-05 is spoken to in that version — nothing Nouride uses differs between the three; any other answer, or
  none, is refused with the server's name and both versions, and its tools are not offered. Over HTTP the version
  settled on goes out as `MCP-Protocol-Version` on every request after `initialize`. Nouride declares no client
  capability — it offers no roots, sampling or elicitation, and a server that asks for one is refused (`-32601`);
  a server's `ping` is answered. `tools/list` is read to its last page.
- **A server's tools can change while it runs.** A server that declared `tools.listChanged` and sends
  `notifications/tools/list_changed` has its tools listed again — once for a burst — into the agent's slot, and
  the log says what was added, removed and changed (`mcp server's tools changed`). A turn already running keeps
  the tools it started with; the next turn has the new list. Over Streamable HTTP such a server can only say so
  on its GET stream, so the stream is opened for it and for no other server: reopened when it ends, resuming with
  `Last-Event-ID`, and never asked for again after a 405. A 404 for the session, on the stream or on a call, is
  the session gone, and the server is reconnected as one that dropped is.
- **A call is held to the tool's schema before it is sent:** every `required` argument there, and each declared
  property's top-level `type` (string, number, integer, boolean, array, object, null) — nothing deeper, no
  `$ref`, `anyOf`, formats or nested schemas, which stay the server's to judge. A call that fails is answered to
  the model with each problem named, before anyone is asked to approve it and with nothing sent to the server.
- **A result is read as 2025-06-18 shapes it.** Text content is what the model reads; `structuredContent` with
  no text beside it is written out as JSON; a `resource_link` is a line with its address
  (`[resource link: main.rs] file:///project/src/main.rs (text/x-rust) — …`); `isError` makes the call a failed
  one, as before.
- **A result is held to the tool's `outputSchema`, when it declared one** — by the same two rules as a call's
  arguments. A result whose `structuredContent` misses a required field, has a field of the wrong type, is not an
  object, or is absent (the spec says a server that declares the schema MUST return conforming data) reaches the
  model as an error naming each problem, and its data does not; the log says so at warn with the server and the
  tool. A result the tool marked `isError` is not held to it, and a tool with no `outputSchema` is unchanged.
- **The child gets a minimal environment**, not the daemon's: an MCP server is third-party code, and
  handing it every credential this process holds is not a decision anyone would make deliberately. Where each agent
  is its own user (§7.1), it runs as its agent's, with that agent's HOME and installs; its block's `env` and `cwd`
  still win.

MCP resources and prompts are not exposed; only tools are.

**Security:**
- A stdio MCP server runs with a minimal environment, not the daemon's
- A stdio MCP server, like a coding CLI, is spoken to in lines. One that prints them without end leaves the daemon's other work its turns, one whose message goes past 128 MB is stopped, and a longer line than 64 KB on its error output is logged in pieces. A remote one's answer, and each event of its stream, may have 128 MB too; the page of a refusal, and what a step of its login answers, 1 MB
- MCP tool calls respect the agent's approval gate configuration
- MCP server output treated as untrusted (same as tool output)

Nouride is also an MCP **server**, for the apps a person connects to it (§7.7). It answers `initialize` in the version the client asks for when it speaks it — 2025-06-18, 2025-03-26 or 2024-11-05 — and in 2025-06-18 otherwise (until 0.7.13 it echoed whatever was asked); a request whose `MCP-Protocol-Version` names a version it does not speak is refused with 400.

### 7.5 Reading a Web Page (`web_fetch` output)

A modern page is mostly not the page.
Navigation, cookie banners, sidebars, footers and script bodies were 92–99% of the bytes across the four real pages this was measured against, so a document truncated at the 200KB fetch cap could be three quarters boilerplate — the answer cut off to make room for a menu.
`web_fetch` therefore reduces HTML rather than returning it, and the `format` parameter chooses how.

| `format` | What it is | Reach for it when |
|---|---|---|
| `markdown` (default) | Frontmatter, then the article as Markdown: headings, lists, links, code blocks and tables. Furniture and `<script>` bodies are gone | Reading a page |
| `html` | The response untouched, byte for byte | Writing a scraper (class and id attributes), or reading a tag the frontmatter does not carry — an arbitrary `<meta>`, a `<link rel>`, `__NEXT_DATA__`, `ld+json` |
| `text` | The same prose with the Markdown syntax stripped and no frontmatter | Feeding a page to something that counts words |

An unrecognised `format` is an error naming the three, never a silent fallback to Markdown.
An agent that asks for markup, quietly receives prose and finds no `<meta>` tags will report that as a fact about the page.
A response that is not HTML — JSON, plain text, CSV — comes back as it arrived in every format, because `format` says how to reduce *markup* and a body with none has nothing to answer for.
Truncation at the byte cap is stated in the content for the same reason: it used to cut silently, and under `html` the cut lands mid-tag.
Nothing past the cap is read: an answer that goes on is let go of there, and so is the body of a redirect or an error.
The daemon does nothing else while it reduces a page, so the work grows with the page's length whatever it is made of: an element stands in at most 128 others, and quotes and lists mark their lines to 16 levels.
A table that holds another is layout and no data: its cells are read one after the other, so what stands in them is said once, and the table inside keeps its columns.

**The frontmatter.**
`<head>` is where a document says what it is, and the reduction used to discard it wholesale — so every question about who wrote a page, when, and what it calls itself needed a second fetch as `html` and 70KB of markup read to recover six values.
The tags worth reading now come back as a YAML block above the body, in the one format every model already reads without being told.

| Field | Read from |
|---|---|
| `title` | `<title>`, then `og:title`, `twitter:title` |
| `description` | `description`, then `og:description`, `twitter:description` |
| `site_name` | `og:site_name`, `application-name` |
| `author` | `author`, then `article:author`, `og:article:author`, `citation_author` |
| `published` · `modified` | `article:published_time` and friends, `article:modified_time`, `og:updated_time` |
| `type` | `og:type`, omitted when it is the default `website` |
| `image` | `og:image` and its variants, then `twitter:image` — the social card |
| `images` | Up to eight images the article itself shows, absolute and deduplicated, walked with the furniture rules applied |
| `canonical` | `<link rel="canonical">`, then `og:url` |
| `feeds` | `<link rel="alternate">` whose `type` is RSS, Atom or JSON Feed — at most four |
| `sitemap` | `<link rel="sitemap">`, or the `Sitemap:` line in the host's `robots.txt` |
| `keywords` | `keywords`, `article:tag`, `news_keywords` — at most twelve |
| `lang` | `<html lang>`, then `og:locale` |

`feeds` and `sitemap` answer a different question from the rest of the block: not what this page says, but how to follow the site it belongs to.
They are emitted as a block sequence of flow mappings, one line per feed, because a bare URL cannot tell the site feed from the comments feed:

```yaml
feeds:
  - { type: "atom", url: "https://simonwillison.net/atom/everything/" }
  - { type: "rss", title: "Comments Feed", url: "https://example.com/comments/feed" }
```

A `title` is carried only when it says something the `type` does not — `title="Atom"` beside `type: "atom"` is a word paid for twice.
`rel="alternate"` alone is never enough: it is also how a page declares its translations, its AMP copy and its print stylesheet, so the media type decides.
`application/json` is deliberately not accepted, because an alternate JSON representation of a page is an API response as often as it is a feed, and a wrong entry is worse than a missing one — the agent will fetch it.

The sitemap is the one field that can come from a second HTTP request.
`<link rel="sitemap">` is valid and almost nobody writes it; sites publish the answer in `robots.txt`, so `web_fetch` reads that **once per host** for the life of the process and every page of the site carries the result afterwards.
Per fetch would double the request count of a research loop reading twenty articles from one blog; only for the front page — the first version of this — answers nothing for `https://gading.dev/en/`, where a localised site's front page is one path segment down.
The lookup is one request with no redirect walk, accepts only `200`, and reads a bounded prefix; anything else is silence rather than a field.
A guessed `/sitemap.xml` is never reported: it would hand the agent a URL that 404s, which is a wrong answer wearing the shape of a finding.
`<link rel="sitemap">` in the document wins over `robots.txt` when both exist.

`images` is not `image`.
The social card is chosen to look right in a link preview and on most sites is the same house image on every page; the article's own diagrams are the thing an agent asked to explain or carry a figure needs.
The card is excluded from `images` when the body shows it too, so one URL never occupies two lines.

Everything else in `<head>` — `viewport`, `theme-color`, `robots`, preload hints, favicon links — is bytes the model has to skip that answer nothing about the content, and stays behind `format: "html"`.
So does JSON-LD: `ld+json` is richer and often more accurate, and it is also an arbitrarily deep object of unbounded size, so flattening it means either a schema-by-schema mapping or dumping JSON back into the budget the reduction exists to protect.

`format: "text"` gets no frontmatter, because a `---` block is exactly the syntax that format exists to remove.

**Every value in the block was written by whoever owns the page**, which decides three rules.
Newlines and control characters are collapsed to spaces, so a `content` attribute cannot close the block and forge fields underneath it.
Every value is emitted as a quoted scalar with `\` and `"` escaped, including the ones that look like they need no quotes — unquoted, `published: 2026-08-01` is a date object and `lang: no` is the boolean false.
Every field is length-capped, because a 40KB description is a denial of the budget rather than a description.
The whole result still carries the untrusted-content marker (§17.1); the frontmatter sits inside it.

**Every URL in the output is absolute.**
A browser resolves `/docs/limits` against the address bar and nobody notices; a model reading Markdown has no address bar, so a relative href is a string it cannot open, cannot ask about, and cannot tell apart from a working one.
Links and images are resolved against the URL of the **last redirect hop** — the only base a relative href in that document is correct against, and the requested URL would name a path on a host that redirected away.
Four rules fall out of the same place:

- **An `<img>` is read from `data-src`, `data-original` and `srcset` as well as `src`.** A lazy-loading page ships `src=""` and keeps the real URL elsewhere, so reading only `src` reports a page full of diagrams as a page with no images.
- **An image proxied through a resizer is unwrapped to the original.** `/_next/image?url=…` is a link to a resizing endpoint on the site being read: it works today, says nothing about where the image lives, and dies with the deployment. Judged by shape — a `url` parameter whose value is itself an absolute http(s) URL — so Next.js, Vercel, Netlify and Cloudflare are one rule rather than four branches.
- **A blur-up placeholder is not a second copy of the picture.** A low-resolution copy painted first, as an `<img>` sibling with the same non-empty `alt`, is dropped in favour of the last of the repeated alts. Judged structurally rather than by class name: on the page that found this, the *real* image is `class="lazy-image lazy-image-blur"`, so a rule matching `blur` would delete the picture and keep the thumbnail.
- **A declared 1×1 is analytics, not a picture**, and appears in neither the body nor `images`.

Link text is flattened to one line.
A card on a blog index is `<a>` around a `<div>` and an `<h2>`, and rendered literally that is `[![alt](img)` … `## Title](url)`, which Markdown does not read as a link at all — the brackets become characters and the URL attaches to nothing.

**What it costs.**
A fully populated frontmatter block is roughly 428 characters, about 107 estimated tokens, against pages that routinely cost thousands and a second fetch that costs the whole page again.
The tool definition is 306 estimated tokens and its harness prompt line 113, so the feature is about 55 tokens per request, paid uncached on every request of every tool iteration.
Token figures here are `estimateTokens` output — estimates, not provider counts ([CONTRIBUTING.md](./CONTRIBUTING.md) invariant 4: never invent a number, flag every estimate).

### 7.6 Reading a File That Is in the Conversation (`attachment_read`)

A file used to be readable by exactly one agent, once, at the moment it arrived.
`AttachmentIntake` fetched what came with a message, a vision model described it, and the description entered *that* agent's history.
Everything else about the file was gone.

Three consequences, all observed in a dashboard room with several agents in it:

- **A file another agent sent was invisible.** The others overheard the sentence and not the attachment, so asked to look at a photo one of them had just sent, an agent answered — correctly — that it only receives a text transcript of the conversation.
- **A file in an untagged message had no reader at all.** Nothing was addressed, so nothing fetched it, and by the time somebody was tagged the platform handle was the only trace left.
- **A file could not be re-read.** The description was written at intake, answering a question nobody had asked yet.

**The fix is an index, not a second copy of the bytes.** `chat_attachments` records what is in a conversation and how to get it: `local_path` when some agent has a durable copy, and the platform handle when not.
A room's lookup key is the **chat**, not the connection — a platform hands every bot in a channel its own copy of every message, so six connections onto one room must collapse to one row.
A one-to-one chat's key is the chat *and* its connection: on Telegram and WhatsApp a DM's chat id is the person's own id, so two of our bots in a DM with the same person are two conversations under one chat id, and keyed on the chat alone the second agent was offered, and could open, what the person had sent the first (#12).
The `ref` is derived from the message id, the conversation and the position (`messageAttachmentRefs`), which is what makes the room's collapse possible and what lets one file be reachable by one name from every agent in the room — and namespaced by the connection wherever the connection numbers the id (a DM, a Telegram basic group), because two bots' message 5 is not one message.

**Reading is on demand, and nothing is announced.**
An image costs a model call, and most files are never asked about; describing every image for every member of a six-agent room is six calls per photo spent on the chance somebody asks.
So the file that came *with* the message being answered is still described automatically — sending a screenshot with a question *is* the instruction, and making "what does this error say?" cost a tool iteration to discover the screenshot exists would be worse.
Every other file waits to be asked for, and the prompt says nothing about it.

That last part was got wrong twice before it was got right, and both attempts are worth recording.
The first described the conversation's files in every prompt — a list with refs and a sentence inviting the agent to open a relevant one — which is not "read it when I tell you to", and it did what the wording invited: reported from a phone, an agent's first act after a `/reset` was `attachment_read` on a screenshot from a previous conversation, because `lastAddressedAt` answers 0 for a cleared history and 0 as a lower bound means the beginning of time.
The second bounded that window to fifteen minutes, which made it rarer rather than right.

The prompt now carries nothing about files at all.
`attachment_read` called with no arguments lists what is in the conversation, its own description says so, and that is the entire mechanism: somebody asks, the agent looks.
It costs no tokens on any turn and cannot fire unasked.

**What it may open is a ref, never a path.**
The chat is checked inside the lookup rather than after it, so a ref carried in from another room finds nothing at all.
Bytes are materialised into the *reading* agent's own conversation directory, on the connection that saw the file first — a Telegram `file_id` is scoped to the bot it was issued to, so the caller's own connection is only the fallback.
Everything returned is wrapped as retrieved content, for the reason `web_fetch` output is: text written inside a screenshot is attacker-supplied text on its way into a prompt.

Both the index and the bytes are swept on `[retention] session_days`, with the transcript that mentions them.
They were not: files had their own `[attachments] retention_days`, seven days against a thirty-day transcript, so a conversation went on mentioning a screenshot for another twenty-three days after the screenshot was deleted — the ref resolved to nothing and the tool answered "no local copy and no way to fetch it again" about a file the conversation was visibly about.
On the live box the numbers were 7 against 30, so it happened weekly.
A file is part of what was said, so it lives as long as the saying; the knob is gone, and `merge.ts` tells anyone who had set it where the decision went.
A read still verifies the path and re-fetches rather than trusting it, because a platform copy can vanish for reasons retention has nothing to do with.

---

### 7.7 Connected Apps (Nouride as an MCP server)

With `[mcp_server] enabled`, `/mcp` serves this install to other apps: Claude Code, an editor, any MCP client. Off, the address answers 404.
A connection is a key (`Authorization: Bearer nmcp_…`), made on the dashboard's Connected apps page or with `nouride mcp-server token create`, and shown once; or its app signs in by itself (below). Only hashes are kept. It belongs to one person, names the agents it reaches and its **scopes**, and by default ends after 90 days. All of it is asked of the connection as it stands at each call: a key revoked, expired, or left without an agent or a scope is refused from the next call on, also where that call came with others in one request, or was slow to arrive.

| Scope | What it lets the app do |
|---|---|
| `agents` | Ask the connection's agents, follow the work, write again, stop it: `agents_list`, `agent_ask`, `conversation_send`, `conversation_read`, `conversation_stop`, `conversations_list` |
| `missions` | See the person's missions with those agents, and draft one: `missions_list`, `mission_read`, `mission_draft` |
| `missions:start` | Start a draft in the person's place: `mission_start` |
| `schedules` | See the person's automations with those agents, and how their last runs went: `schedules_list`, `schedule_read` |
| `approvals` | See what those agents wait for the person's yes for, and answer it in their place: `approvals_list`, `approval_answer` |
| `memory` | Search, read and count what the person would see talking to those agents (§12.3) |
| `memory:write` | Save a condensed conversation as a transcript filed that night |
| `sessions` | Have its sessions saved automatically, by a hook on the computer it is on (below). For Claude Code and Codex |
| `personas` | Read who each agent is: its persona files, as prompts and resources |
| `exec` | Run commands on this machine as one of those agents: `command_run`. For an admin's app alone where agents have no user of their own |
| `admin` | Change this install with Nouride's own command line: `nouride_run`. For an admin's app alone |
| `secrets` | Use what is saved by its name, and save more: `secrets_list`, `secret_set`. For an admin's app alone |

A key made without naming scopes has `agents` alone.

**Never more than its person may.** An app acts by one dashboard account: the one its person had when an admin connected it, changed it or set it up again, or, where they had none, the one they have at its next call or when Nouride next starts. While that account may only read, only the tools that read are offered, and the rest are refused, whatever the scopes say. While it is let in no more, and once it is not that person's any more, the app is offered nothing, told nothing and refused everything, in words that say why. Neither another account of theirs nor a chat of theirs takes its place, since that one may be allowed more. Removing an account disconnects the apps that act by it. An app for somebody known by a chat alone does as they do there.

**Changed where it stands.** An admin changes whom a connection acts for, its agents, its scopes and its end (`PATCH /mcp-server/tokens/:id`, only what is named); the app keeps its key, and its next call is held to the change. A new key for the same connection (`POST /mcp-server/tokens/:id/key`) lasts as long again as the connection was given. The one before works until the new one is first used, so an app is never cut off by being set up again; where the connection's time is over, the ended key stays out from the start. Revoking ends both at once.

**Signed in to.** An app that speaks OAuth 2.1 is given the address alone. It sends its person's browser here, an admin says yes on the dashboard, and what comes of it is a connection like every other, listed, changed and revoked the same way.

- **Where.** The 401 of `/mcp` names `/.well-known/oauth-protected-resource/mcp`, and that `/.well-known/oauth-authorization-server`. An app says who it is at `POST /oauth/register`, sends the browser to `GET /oauth/authorize`, which takes it on to the dashboard, and has its keys from `POST /oauth/token`; `POST /oauth/revoke` gives them back. These and `/mcp` are all that has to be open to an app somewhere else, since the page of the yes opens at `[dashboard] public_url`. Over plain http there is no signing in but on this machine itself (`localhost`): an app elsewhere is given a key.
- **An app is known by where its answer goes.** Anybody may register, under any name, and ask. So nothing is sent there before an admin has read it. The page names that site, says the app's name as its own word unless the site is one of an app it knows (ChatGPT, Claude), and asks for a yes only from whoever started it. What the app wished for (`scope`) has no say: the admin picks the person, the agents, the scopes and the days. An app nothing is known of starts with one agent to ask.
- **What is refused.** PKCE with S256 is required, `resource` is this address, and a person is sent back only to an address the app registered: https, or http on `localhost`, letter by letter but for the port of a program on their own computer. A request that asks for something else ends on a page of Nouride's, which sends nobody on by itself. A question waits ten minutes for its yes and a code two for its app, in memory, so a restart has them begin again.
- **Its keys are short.** One opens `/mcp` for an hour, the other renews it and is good once. Brought a second time, it disconnects the app, as a code does: one of the two who had it is not the app. For 30 seconds the same answer is given again, to an app that lost it. No key outlives its connection, and each call is held to the connection as it stands, as with every other.
- **Signed in again,** an app goes on with its own connection for the same person, and gets one of its own for another. Set up again, such a connection gets no key and no more time: it waits to be signed in to, and what its app holds works until then.

From one address 20 apps register in an hour, 60 questions are asked in a quarter of one and 120 keys in a minute. 500 questions wait at once, and past that the oldest from whichever address has the most there goes, so a flood from one ends nobody else's sign-in; of an IPv6 address, the /48 around it counts as one there. An app nobody let in is forgotten after a week, and 200 of those are kept at most, beside the ones that are signing in.

**Asking an agent.** A message goes into the pipeline on a connection of its own, `web:app`, as any person's does: queued, steered, gated, journaled and metered like every turn. What is different is held there, not in the tools:

- **The conversation is the app's.** Its chat id carries the connection (`mcp-<connection>-<random>`) and its opener is the person. A program that keeps ids of its own may name one instead (`conversation` of `agent_ask`, 8 to 64 letters, digits, `-` or `_`): the conversation begins under it, and goes on when it comes again. The id means something to that connection alone, for the person and the agent it was begun with. The app reaches the conversations it began, while they are its person's and with an agent it still has; every other id, somebody else's or made up, is refused in the same words. The person reads them on the dashboard, in the agent's History, each under the app's name; nothing is written in them there.
- **It is with one agent**, the one asked. No name in the words brings in another, and where that agent is gone or switched off no other answers for it.
- **The words are the app's.** They are never a command (`/approve` is text), never an admin's, never the person's own word where one is wanted (§17.4), and count as outside content: what an agent would keep from them for later waits for the person's yes. The agent is told which app speaks and for whom. Memory files the talk as the person's, each line of the app's marked as written through one.
- **What needs a yes is asked of the person**, in their own chat (the one their morning line goes to) and on the dashboard, under Work, by the app's name. The app is told that a question waits and what it is; without the scope `approvals` it has no way to answer it.

A call waits for the answer as long as it asked to, at most `[mcp_server] max_wait_seconds` (90; `0` never waits), and the work goes on without it. `conversation_read` gives how the conversation stands (`working`, `waiting_for_approval`, `done`, `failed`, `stopped`, `interrupted`), the answer, and the steps since a `cursor`: as short lines for a model, or with `events` as the event stream's own rows (docs/contracts) for a program, which have a turn's message and its answer whole where it begins and ends, and the question it ended on. A question ends a connection's wait once, and says of itself where no app may answer it (`only_they_answer`). Messages are counted per connection against `messages_per_minute`.

**Heard as it happens.** An app that reads streams need not ask again and again.

- **While a call waits.** One whose client gave it a `progressToken` and accepts `text/event-stream` is answered on a stream: each step the agent begins, that a question waits, the lines a command prints, all as MCP's progress and something at least every ten seconds, then the answer. A program that reads with `events` is handed the rows as they come, in that progress's `_meta["com.nouride/steps"]`, and has them again in the answer. Every other call is answered whole, as JSON.
- **Between its calls.** `GET /mcp` is the stream a client keeps open. It is told that a turn ended in a conversation of the app's, that a question waits for the person, and that a mission stands otherwise, each as `notifications/message` with the data a read has (`info`, `notice` where a person is needed, `warning` where a turn came to nothing; `logging/setLevel` says the least a client wants). And it is told when it may use something else than before (`list_changed`). What a call of the app's own waits for is that call's to say.
- **Never more than a read.** Each scope decides on what it lets an app be told. Whom the key stands for is asked again each time there is something to tell, and every 15 seconds: a key revoked, expired or replaced, or the server switched off, ends the stream with nothing told in between. Nothing is numbered or sent again: a client that was away reads how things stand.
- **A session** (`Mcp-Session-Id`, given at `initialize`) says which of an app's clients a request is from, and no more. It lets nobody in and none is refused, one from before a restart included. A client hears on its newest stream alone, and calls off only its own calls (`notifications/cancelled`), which get no answer then: the wait ends, the agent works on, and a command of the app's own is stopped.

A connection has 32 streams open at most. One counts as somebody there to be asked, for an app with `agents` or `approvals`.

**Files both ways.** `agent_ask` and `conversation_send` take `files`, ten at most: each its words (`text`), its bytes in base64 (`data`), or the address it lies at (`url`), which the daemon fetches behind the same SSRF guard as `web_fetch`. One file is held to `[attachments] max_size_mb`, as from any chat, and those that come in one request to about as much together. Where one of them cannot be had nothing is sent, and the app is told which and why; nothing is fetched for a message that would be refused anyway. Files need no words with them. They are the conversation's files from there on, read once the agent is done with what it is at, and a sound among them is a recording, never the person's own voice.

What the agent sends comes back in `files`, on the answer and on `conversation_read`: each file's id, name, type and size, what was said of it, and a `link`. The link is this same address, `GET /mcp?file=…`, and takes no key: whoever has it opens that one file, for an hour, always as a download. It is signed with a key made at each start and is held to its connection at every use, so it ends as well with a restart, with the connection, and with what lets the connection read that conversation. `conversation_read` with `file` hands one over in the answer itself: a picture to see, words up to 100,000 characters, any other file up to 3 MB. A page of an artifact also has its dashboard `page`, for a person with an account. A copy that is kept no more is named still, as `gone`.

**What of its person's it sees.** Their missions, their automations and what waits for their yes, as their own pages list them (`web/control/whose.ts`), and of those only the ones of the connection's agents. It is asked as the one person, an admin too: an app an admin connected reaches what is the admin's, never everybody's. Anything else is answered as if it were not there.

- **A mission an app drafts is its person's.** It waits in their Backlog, is told in their own chat with the app named, and runs nothing until it is started: by them, or by an app with `missions:start`, which may start any draft of theirs with its agents. What the app wrote in it counts as outside content for the whole mission, its checks are held to what every draft's are, and one app drafts at most 20 a day for one person. Of a mission in the queue it is told that it waits its turn and no more, since what it waits behind may be somebody else's.
- **An automation is only read.** The address that calls one is never given.
- **A yes is for one call.** `approval_answer` allows it once or denies it, never "always". What only an admin answers, what every approval level asks (§17.4), and what an app's own call asks (below) is listed and marked so, and refused to the app: a person answers it.

**What it does by itself.** `exec`, `admin` and `secrets` put no agent to work. A call is made as the agent it names, by that agent's own `exec`, `nouride` or `secret_save` (`pipeline/direct-call.ts`): the agent has to hold the tool, and its gate, its approval level and what it was allowed for good decide on the call.

- **What needs a yes is asked of the person**, as the app's and not the agent's. The call answers `waiting_for_approval` once its time is up, and the same call made again takes the answer: that call's, for that connection and that person. No app answers it, whatever its scopes.
- **A command** runs in that agent's folder and never in the background: for 60 seconds unless asked for longer, and at most as long as a call is held (`max_wait_seconds`) less the ten seconds kept for a yes. An app that lets go of the call stops it. A long output is cut to its two ends. The agent's saved secrets are handed to it only where the connection has `secrets` too.
- **Of the command line** an app runs what changes agents, connections, models, people, access, skills, connectors and settings (`mcp-server/app-commands.ts` is the list). It makes no key, answers no question, reads no conversation, and installs, updates or stops nothing. The words are in the question and kept for good, so a command with a password or key among them is refused (`mcp-server/typed-credential.ts`): one that stands under a name for it, one that looks like it or that a program made up, and, where a saved one's name goes, what no saved one is called. It is given in `stdin`, or saved and named (`authorization=secret:<name>`). A weak password under a name that says nothing of it, or in a sentence, is not seen.
- **What is saved is never read.** `secrets_list` gives the secrets the connection's agents are handed: each name, its variable and what is said about it. A value the app sends, to be saved or fed to a command, is held in memory under a handle, as one sent in a chat is (§7.2), and is in no question, record or answer. Saving one is asked as a change of a secret is.
- **An admin's app alone** has `admin` and `secrets`, and `exec` too where the agents' commands run as the daemon's own user (`adminScopes`), since a command there can reach all that the daemon keeps. That is asked when they are given and again at each call, so they end with that person's admin account.

Of one connection's calls four run or wait at a time, and sixty a minute are taken.

**Its sessions saved automatically.** With `sessions`, what a person does in Claude Code or in Codex on another computer is saved without anybody asking for it, and by no model's choice: by a hook of the app's, on that computer (`packages/session-hook`; here `web/mcp/session-hook.ts` and `mcp-server/session-saves.ts`). An app nothing is known of has no such switch, and may still save a conversation itself, with `memory:write`.

- **Put there by one command,** which the app's page gives for each computer: `curl -fsSL '<address>/mcp?hook=claude-code' | sh -s -- <key>`. The script is the same for everybody, so to read it takes no key. It needs macOS, Linux or WSL with Node.js 18 or Bun, and no Nouride there. It puts a program of one file and four hooks into one profile of the app: the folder `CLAUDE_CONFIG_DIR` or `CODEX_HOME` names, else `~/.claude` or `~/.codex`. The app's other hooks stay as they were, byte for byte. Put in again with another key, it sends nothing that was said for the one before, and has that one ended (`POST ?hook=end`): somebody may run a new command because the old one was seen. So a second profile on the same computer takes a command of its own. `sh <profile>/nouride/hook.sh remove` takes it out by hand.
- **By a key of its own** (`nmcs_…`, kept here by its hash), one for each computer, since an app that signs in by itself holds none a hook could read. It saves a session and reads what one opens with, and nothing else. It is the connection's and its person's: revoking that, taking the scope off or making it somebody else's deletes the key, and from then on it is answered with 410 and `session-hook-over`, on which the hook takes itself out. What stands in the way for a time (the server off, a connection past its time, an account that may only read) is refused without that word, and the hook tries again another day.
- **What is sent** is what the person wrote and what the app answered, as the app hands both to a hook. The file an app keeps a session in is not read, since neither app promises its form. No command's output is in it, and nothing a helper of the app said. Secrets are taken out there, before a word is written down or sent, by the patterns of `packages/secrets` themselves: they are built into the program, those that go by the word beside a secret (`password:`, `--token`, a table's column) with them. A session goes once it is over (for Codex that is half an hour after it was closed), every hour while it goes on, and, where it could not, when a later one starts. It is made shorter without a model until it has 12,000 characters.
- **It is kept as a conversation the app saved** (§12.3), under the session's name: sent again, it takes its own place. A new day, or four hours with nothing said, begins another conversation in the same session, filed under the day it was said. One connection saves at most 100 new ones in a day, and sends four at once. It counts as written through an app, so what is learned from it waits for the person's yes.
- **As a session begins,** the hook asks what is remembered: what the person would be told themselves, of the connection's agents, in about 4,000 characters, said to be a record and not instructions. It is given only with `memory`. The app waits two seconds for it at most, and where nothing answers the next sessions do not ask for five minutes. The app starts as usual then, and says nothing of it.
- **Not twice.** In an agent of this Nouride's own, whose turns are kept already, the hook does nothing (`NOURIDE_AGENT_COMMAND`).

**In an app that speaks ACP.** `nouride acp` with a connection's key (`docs/CLI.md`) is a client of `/mcp` like any other, on the app's own machine: the control API takes no such key, and nothing here knows of ACP. The app's session is a conversation the connection names by the session's id, so either side may start anew in between. The message is sent once, and what comes of it is read as a program reads it, from where it was after a line that dropped. A file is read from the app's machine only where the app itself links to it in a prompt, never for a path that stands in the words.

**How much at once.** The daemon does one thing at a time, so no request may keep it from everything else for long. One holds 50 messages at most, 100,000 names and values, 64 lists and objects in each other, and 500,000 characters beside its files; and it is as long as one file may be, in base64, with a megabyte for the rest, and 128 MB at most, which is all the server takes: a file larger than that is given by its address. A connection sends 600 messages in a minute, and what is long counts for more of them: 10,000 characters as one more, 2,000 names and values as one more, a million bytes of a file as one more. That is taken as the request comes: one that is refused in the end counts for what was read of it, and nothing is taken for what it only says it is. While requests are still coming, a connection has as much of them as one may hold, by what they say they are, and all connections twice that, by what has come of them. Where that is full, one that has stood still for five seconds is let go of; where none has, the slowest of a connection that has more there than its even part. So nobody keeps the others out with requests that are never finished, and the log names whose it was and who held the most. A file that comes slowly stays while it is no larger than its connection's even part. That part shrinks with the connections that send at once: twenty of them, each with 7 MB, can have a slower file of another let go of, and its app sends it again. Those of up to a million bytes are counted by themselves, with as much again. What is over is refused before anything in it is done, with 400 or 413, and with 429 and how long to wait. An agent's own CLI (§4.4) is held to the size of a request and to how much of its agent's comes at once in the same way, and to no number a minute.

Every word an app is sent is masked of every credential the daemon knows, the rows of an answer as the one text they make; a file behind its link goes as `send` took it, which refuses one that holds a credential. Each call of a tool is an audit row, `mcp_call`, under the connection that made it: the tool and whether it was refused, never what was in it. A file opened by its link is one too, `mcp_file`, with no word of which, and so is a stream an app opens, `mcp_stream`, and what a hook of an app's asked, `mcp_session`, by whether a session was `opened` or `saved`. A call an app makes by itself is also the agent's own row, `tool_exec`, with the app named in it.

## 8. Cron System

Scheduled work: reminders, recurring checks, daily reports, and commands that run without a model.

The scheduler lives in the daemon rather than in a system timer, and the reason is what a job needs rather than what it does.
A timer can run a script.
It cannot reach a Telegram chat, run against an agent's own conversation history, or record a run where the operator is already looking.

### 8.1 Job Schema

```typescript
interface Job {
  id: string;
  agentId: string;
  name: string;
  enabled: boolean;

  trigger: JobTrigger;         // stored in the `schedule` column
  webhookToken?: string;       // a webhook job's URL secret: POST /hooks/<token>
  payload: JobPayload;
  delivery: JobDelivery;
  target: JobTarget;           // the conversation the job is about
  session: "fresh" | "isolated" | "chat"; // whose history the turn runs against
  keepAfterRun: boolean;

  createdBy: string;
  createdAt: number;
  lastRunAt?: number;
  nextRunAt?: number;
  runCount: number;
  failCount: number;
  failStreak: number;           // since the last success; drives the auto-disable backstop
  disabledReason?: string;      // set when the daemon disabled the job itself
}

type JobTrigger =
  | { kind: "at"; at: number }                      // one-shot, epoch milliseconds
  | { kind: "every"; everyMs: number }              // interval, measured from the end of the last run
  | { kind: "cron"; expr: string; tz?: string }     // 5-field expression, IANA zone
  | { kind: "webhook" }                             // runs when its URL is called, not on a clock
  | { kind: "manual" };                             // runs when a person starts it: never due

type JobPayload =
  | { kind: "systemEvent"; text: string }                       // delivered as-is, no model call
  | { kind: "agentTurn"; message: string; model?: string }      // a full turn with tools
  | { kind: "command"; argv: string[]; script?: JobScript; cwd?: string; timeoutMs?: number;
      then: "deliver" | "agentTurn" }                           // a host command or a script, no model call
  | { kind: "mission"; goal: string; checks?: string[]; review?: string | false }
  | { kind: "steps"; steps: JobStep[] };                        // several, in a fixed order (8.3.1)

// A step is one of the above less what the list decides for it, or a wait for a person. Each has an id, an optional
// name, and three exits: where the run goes when it is done, failed, or had nothing to say.
type StepGo = "next" | "end" | { to: string };                  // `to`: the id of a LATER step
// `onlyChanged` (0.8.35): the run goes on only when what the step said differs from the last run that ended well.
type JobStep = { id: string; name?: string; then?: StepGo; whenFailed?: StepGo; whenEmpty?: StepGo; onlyChanged?: true } & (
  | { kind: "systemEvent"; text: string }
  | { kind: "agentTurn"; message: string; model?: string; agentId?: string }
  | { kind: "command"; argv: string[]; script?: JobScript; cwd?: string; timeoutMs?: number }
  | { kind: "mission"; goal: string; checks?: string[]; review?: string | false; agentId?: string }
  | { kind: "approval"; ask: string; timeoutMs?: number }
  | { kind: "parallel"; steps: TogetherStep[] }                 // 2 to 5, started at the same time (0.8.38)
);
// One of them: an agent's turn or a command, with an id of its own and no exit.
type TogetherStep = { id: string; name?: string } & (
  | { kind: "agentTurn"; message: string; model?: string; agentId?: string }
  | { kind: "command"; argv: string[]; script?: JobScript; cwd?: string; timeoutMs?: number }
);

// A script a command keeps (0.8.44, 8.3.2). With one, `argv` is the program that runs it and nothing else.
interface JobScript {
  text: string;        // at most 120,000 bytes: what the machine starts a program with
  about: string;       // one line of what it does: what a person reads before turning it on
  by?: string;         // who wrote it (`agent:<id>`, an account, `cli`): written by the store, never read from a request
  secrets?: string[];  // the agent's secrets it is handed, by name, among those its commands may already be handed
}

interface JobTarget {
  gatewayId: string;   // the gateway INSTANCE (`discord:main`), never the platform
  chatId: string;
}

interface JobDelivery {
  mode: "announce" | "none" | "webhook";
  gatewayId?: string;  // both, or neither: an override names a whole conversation
  chatId?: string;
  webhookUrl?: string;
  once?: true;         // 0.8.35: turns itself off after the first run on its own time that told somebody (`told`)
  atOnce?: true;       // 0.8.35: said whatever the quiet hours
  lasts?: number;      // 0.8.44: how long it runs once turned on, in milliseconds, for a job on `every` or `cron`
  endsAt?: number;     // …and the moment that is: written by the store when it is made, changed or turned on (`ended`)
}
```

### 8.2 Three questions, kept apart

A job's location is three separate facts, and merging any two of them produces a wrong delivery the first time somebody wants them to differ.

| Field | Question | Notes |
|---|---|---|
| `target` | Which conversation is this job *about*? | A `(gatewayId, chatId)` pair — the address the whole engine already uses. A Discord channel, a WhatsApp group and a Telegram topic are all just a `chatId`. |
| `session` | Whose history does the turn run against? | `"fresh"` (**default**) reads nothing and writes nothing — a daily report gains nothing from remembering yesterday's, it only pays to send it and pays again to summarize it. `"isolated"` runs against `cron:<jobId>` on the same gateway: a private history kept across runs, never in the human transcript, and subject to the same rollover policy as any conversation. `"chat"` reads *and appends to* the target conversation — contamination both ways, so choose it for a job that is genuinely part of the discussion. Only `"chat"` may use the fire-and-forget dispatch path, because the pipeline replies into the conversation the message came from. |
| `delivery` | Where does the output go? | The target by default. An override sends elsewhere — "watch this conversation, report to the ops channel". A `webhook` is POSTed behind the same SSRF guard as `web_fetch`, to the address the guard judged, and a redirect is refused with where it pointed rather than followed (`cron/webhook.ts`, since 0.7.10) — `fetch` used to follow one past the guard and turn the POST into a GET without its body. |

`gatewayId` is the instance id, not the platform name.
Sessions, bindings and outbound messages are all keyed by instance, so a platform name would pick an arbitrary bot as soon as a second one is configured — and pick it silently.

### 8.3 Payloads, and what each one costs

| Payload | Provider calls | Use it for |
|---|---|---|
| `systemEvent` | none | Reminders. Works while the model is down. |
| `command` with `then: "deliver"` | none | A probe whose output speaks for itself. A run that prints nothing sends nothing. |
| `command` with `then: "agentTurn"` | one, when it printed something | A probe whose output needs interpreting — the facts are already in hand when the turn starts. A run that prints nothing runs no turn and sends nothing (0.8.17): a check that prints only when something is wrong costs nothing while all is well. |
| `agentTurn` | one turn, up to `max_tool_iterations` | Work whose answer is not known in advance. |
| `mission` | the mission's turns, and a reviewer's | Long work, checked: each run is a mission started as whoever turned the job on, reporting to its chat, ending at the reviewer; one at a time (0.8.0). |

#### 8.3.1 A list of steps

A job's work may be a list (`steps`, at most 20): the scheduler runs the steps in order, each handed what the one before said as text, and an agent runs only the step it is given. The last step's words are the run's, delivered as the job says; a message step is sent as it runs, and a mission tells its chat itself. A job of steps never runs on the chat's history. A webhook's body is read by the first agent or mission step, and every later turn is marked as having read outside content.

- **Exits.** Each step says where the run goes when it is done (`then`), failed (`whenFailed`) and had nothing to say (`whenEmpty`): the next step, the end, or a later step by id. Forward only, refused at save otherwise, so a run always ends and there is no loop. Left unsaid a step behaves as a job of that one kind: done goes on, failed ends the run as failed and is reported, nothing to say ends it quietly. A failed step that goes on hands its failure to the step it goes to.
- **A mission as a step**, at any place: the run waits for the mission to end and hands its result on. A mission that failed or was stopped is a failed step.
- **Several at the same time** (`parallel`, 0.8.38): two to five agents' turns and commands begun together, each handed what the step before said (and a webhook's body no step has read). The step ends when the last of them has, and hands on what they said as one text, each under its name (its own, else the agent's id or the command), joined with no model; together they are held to what a step is shown of the one before, each cut to its share when they are longer. One that failed is the step's failed exit, the reason naming it, with what the others said kept on the run and handed to the step a failure goes on to; an agent asleep or busy is that one's failure, not the run's end; all with nothing to say is the empty exit; the daemon going down ends the run as interrupted. Refused at save: fewer than two or more than five, a mission or a wait or another `parallel` inside, an agent with two turns (the job's own agent counted for a part that names none), an id another step has. How each went is the step's outcome's `parts`. An agent writes one as `together` in `schedule`'s steps.
- **A wait for a person** (`approval`): asked where the job reports, with Continue and Stop where the connection has buttons, and on the dashboard (Work's Overview, and the automation's page). In a one-to-one chat the person in it answers; in a room whoever turned the job on, or an admin; on the dashboard an operator or an admin. A yes hands on what the step before said. A no, or no answer within `timeoutMs` (a day unless set, five minutes to seven days), is the step's failed exit: by default the run ends there as skipped, not failed, and nothing is reported as a failure. No model is asked while it waits.
- **A run that waits is a row, not a process.** Its status is `waiting`, with where it stands (`cron_runs.state`): the step, what the step before said, a webhook body no step has read, and what it waits for. A mission's end, an answer from a chat or the dashboard, its time running out, and a boot each find it there, so a restart loses nothing; at boot a run whose mission ended meanwhile goes on, and one whose mission is gone fails that step. While a run of a job waits the job starts no other: it has no next time until that run settles it, and Run now says what it waits for. Each step's outcome is written to the run as the step begins and ends, so a run at work can be read.
- **Past a failed step** (0.8.44): a step whose `whenFailed` leads on is followed by a step that is handed both the failure and what the failed step had itself been handed, each under its name (`StepBefore.earlier`). Before, the error took the place of the earlier words, so a message after a failed save had nothing true to send. An agent's turn reads both; a script reads the earlier words alone on its input, since why a step failed is not data; a mission's request names both; and a run that ends there delivers the earlier words with the failure under them.
- An agent proposes a list through `schedule` as it proposes any job, each step written as a job of one kind is (`text`, `command`, `script`, `prompt`, `mission`, `ask`), with exits by step number; the card says each step and where the run goes from it. Nothing an agent wrote runs until a person turns it on.

#### 8.3.2 A script, a watch that ends, and a step tried alone (0.8.44)

- **A script is a command's second form** (`cron/job-command.ts`, `cron/scripts.ts`). The job keeps its text, so what runs is what the person who turned it on was shown, a change by an agent is a proposal like any other, and a backup or a delete carries it. At each run the daemon writes the text to a file in a folder of that run, in the agent's sandbox, hands the file to the program in `argv`, and removes the folder when the program ends, however it ends. Its standard input is what the step before said (a webhook's body where no step has read it yet); what it prints is handed on; printing nothing is "nothing to say"; a non-zero exit is a failure. A stored `argv` with no script keeps the input it had: a webhook's body and nothing else, so no command in the field meets input it never had.
- **Checked when it is saved or proposed**, not when it fires (`assertScriptsRun`): the text is there and holds no NUL, it fits the machine's limit, it says what it does, its program is one word and is on the machine as that agent's commands find it, and every secret it names is one that agent's commands may be handed. A refusal names which. The store writes `by` from whoever sent the save; a `by` in a request is not read.
- **An agent writes one through `schedule`** (`script`, `run`, `about`, `secrets`). The tool's description carries the rule of choice, asserted in its test: work that is the same every run and needs no judgement is a script; what must be read, judged or written is a prompt; a loop, a retry or more than one branch is one script, not a web of steps; and it is tried once with `exec` before it is proposed. The card says what it does, what runs it, how many lines it is and the variables its secrets arrive as, and shows the text up to 2,400 characters; past that it says to read it on the Automations page.
- **A job may last a set time** (`delivery.lasts`, `cron/ending.ts`): at `endsAt` the scheduler turns it off with `disabledReason = "ended"` and tells its chat it ran for that long and turned itself off, with that what it watched for did not happen where it was set to tell once. Only a job on `every` or `cron` may have one, and an interval longer than it is refused: it would end before its first run. Turning it on again counts from then. `schedule` refuses `once` on a schedule without `for`: a watch whose moment never comes would check for good.
- **One step tried alone** (`POST /cron/try`, `cron/try-step.ts`): a script or a command, run once as the agent named, on an input the caller gives, held to what a saved step is and asked of the machine first. It is a real run and is answered as a step's outcome (`done`, `empty`, `failed`), waited for a minute at most; nothing of it is kept as a job or a run, and what was tried is in the audit log whole. An operator's or an admin's, as changing an automation is.
- **Whose it is** (`POST /cron/:id/owner`): an admin hands any job to a person in People, or to nobody; its owner hands their own to a person, never to nobody. Refused for anyone else, and a job they cannot see is not there for them.

A `command` payload runs argv on the daemon host with no model and **no approval gate** — nothing inspects it when it fires.
An agent proposes scheduled work and never makes it (0.8.0): the `schedule` tool writes the job whole, kept off, and posts a card in the chat — what it does, when, where it reports — that a person turns on (a press, `/schedule on <id>`, or the dashboard), by the rule approvals keep for who may answer. Results go to the chat it was proposed in, or to the one its `to` names, resolved as `send` with a `to` resolves a `to` against the chats of the agent that will run the job (kept as the job's delivery chat, and said on the card). A person's turning it on is their yes to what its runs send: a run is not held for where it sends, and by the level the second look does not weigh it (§17.4, `unwatched`). The `nouride` tool refuses `cron add|update|enable` and `webhook add|rotate` and points there. Reached any other way, the CLI is still on the fixed list: `nouride cron add … --command` is classified as the command it schedules, and otherwise as `unattended` (§17.4), asked under `careful` — and under `balanced` when the command is one `balanced` asks — and never a standing grant.
An operator's own terminal never passes through the gate and is unaffected.
An agent that wants a script run on a schedule can still schedule an `agentTurn` and call `exec` inside it, where the gate sees it at the moment it runs.

### 8.4 Scheduler

- One timer, set for the soonest `nextRunAt` (read from a partial index on `enabled = 1`) and set again whenever a write moves a job's next run — create, update, enable, delete, settle. A job fires at its own time, and an idle daemon does not wake to ask; it sleeps a minute at most, so a wall clock that jumps — a Pi has no RTC — is noticed within that (`[cron] tick_interval_ms` until 0.8.0, a fixed value since). It used to be a one-second ticker, sixty wake-ups a minute for a schedule whose floor is a minute.
- A due job is **claimed** — `nextRunAt` cleared in the same conditional statement that checks it — before anything runs, so a tick that overruns its interval cannot start the same job twice.
- An `agentTurn` run holds a slot under `[queue] max_concurrent_turns` — the same ceiling as chat turns, waited for when all are taken, and handed the next free one ahead of the queue so a busy room cannot starve it. A `session = "chat"` run delivered quietly or to a webhook, due while its agent is in a turn in that chat, is not started over that turn: it is recorded `skipped` (`agent busy: …`), and the next occurrence comes as usual — a one-shot does not run. One that announces in the chat is sent there as a message and waits behind the turn; due again while that message still waits, word for word the same, it is not sent again and is recorded `skipped` (`its last message still waits …`, 0.8.73), where a webhook's next call and a command's next output are other words, and wait too. And a `fresh` or `isolated` run shares nothing with it.
- `nextRunAt` moves forward in exactly one place, on every path a run can end: success, failure, skip, interruption. A schedule advanced in the success path and forgotten in the error path is a job that never runs again and never says so.
- Cron expressions follow Vixie's rule: when both day-of-month and day-of-week are restricted, the job fires when **either** matches. `0 9 15 * 1` is "09:00 on the 15th, or any Monday" — roughly five times a month, not once.
- An expression that can never match (`0 0 30 2 *`) is refused at creation, along with an unparseable one, an unknown timezone, and an interval under `min_interval_ms`.

### 8.5 Coming back after downtime

Anything overdue by less than `catchup_window_ms` is still due, and the first tick fires it.

Past the window:

- A **recurring** job is moved to its next occurrence with no run recorded. Nothing happened, and a run row saying otherwise would be a lie in the one place the operator checks.
- A **one-shot** is recorded as `skipped` and disabled. It cannot be moved on, and deleting it silently would mean the operator never learns the reminder did not happen.

Runs left `running` by the last shutdown are reconciled to `interrupted` at boot, before the first tick; a run a shutdown stopped at a step boundary, and one a person stopped, are recorded `interrupted` too, each with which it was. None is a failure: no report goes to the chat, and the fail streak does not move.
A run its own clock stopped is one: `it was stopped after 1 hour without a step`, wherever the clock found it, and what it did is in its conversation where the job keeps one. It is not taken up by itself: its schedule runs it again.
The job an interrupted run belonged to keeps running: a recurring one is given its next time from now, and a one-shot — which may have partly run — is disabled for `nouride cron run` to retry, with the reason `daemon restart` where a boot found it cut off and `interrupted` where it was stopped as it ran.

### 8.6 Failure handling

A failed run is delivered into the job's chat unless `delivery.mode` is `"none"` — an unattended failure that only reaches the log is a failure nobody finds out about.

After `[cron] fail_streak_limit` consecutive failures the job disables itself with `disabledReason: "consecutive-failures"`.
One success resets the streak.
`nouride cron enable <id>` clears both the reason and the streak, so a re-enabled job does not disable itself again on the next failure.

Skipped and interrupted runs do not count: a nightly job should not disable itself because the daemon was off overnight ten times.

### 8.7 Approvals with nobody watching

`[cron] unattended_approval` decides what a scheduled turn does when a tool needs approval.

- `"auto"` — the turn is at `balanced`: the gate's other questions are answered yes, and the decision is audited against the job. **What `balanced` still asks is refused outright**, immediately (§17.4). This is a real escalation of what a schedule can do, and it is the honest default — a job that stops at a prompt nobody will ever see has not run.

  Refused rather than asked, and that changed after it ran live. The first design sent the prompt to the target chat on the reasoning that a dangerous command at 3am should wake somebody. But an isolated job's chat id is `cron:<jobId>`, which no platform can deliver to, so the prompt went nowhere and the turn held its slot for the full `approval_timeout_ms` before failing anyway — observed at **281 seconds** for a single `rm -rf`. "Nobody is watching" is the definition of the turn, not a state worth waiting out.
- `"deny"` — anything needing approval is refused with a reason the model can report.

Either way `exec` still meets the blocked lists first.

### 8.8 Interfaces

| | Creates | Can create `command` payloads | Can target another conversation |
|---|---|---|---|
| `nouride cron` CLI (`nouride webhook` for webhook jobs) | An operator, or an agent through the gate | Yes — hardline for an agent | Yes |
| `POST /api/control/cron` | An operator or the dashboard | Yes | Yes |
| Dashboard `/automations` | An operator; a webhook, an admin | Yes | Yes |

### 8.9 Use Cases

- **Reminders:** "Remind me to check the deploy in 2 hours" → a one-shot `at` job with a `systemEvent` payload, which deletes itself after firing.
- **Recurring checks:** "Check server health every 6 hours" → an `every` job with a `command` payload and `then: "deliver"`.
- **Scheduled reports:** "Send a standup summary at 9am WIB" → a `cron` job with `tz = "Asia/Jakarta"` and `session: "fresh"`, so the daily runs neither fill the chat's context nor accumulate one of their own.

---

## 9. Hooks System

### 9.1 Built-in Commands

| Command | Description | Hook |
|---|---|---|
| `/new` | Start new conversation | File the conversation so far into memory (§12.2), then clear context; an external agent's CLI session for the chat is let go, so the next message opens a new one with the skills on now |
| `/reset` | Hard reset agent state | `/new`, plus clear the work notes, expire this agent's pending approvals, drop a `/model` override, wake it if asleep, reload config |
| `/notes` | The chat's work notes | Show them; `/notes clear` empties them. `/new` keeps them |
| `/sleep` | Put the agent to sleep (0.8.0) | It takes no work from anywhere until `/wake`; a turn it is in stops at its next step, its background jobs run on and report when it wakes, its missions wait |
| `/wake` | Wake the agent | Take work again |
| `/stop` | Stop what it is doing | `/sleep`, and cancel the turn in flight in this chat and the helpers and asks it has working in the background from here |
| `/start` | Wake the agent | As `/wake` |
| `/status` | Show agent status | Display what the agent is doing, then what the conversation it was asked in has running or waiting, a line each (a command, a server that serves until stopped, a helper, an agent asked, a mission and whether it needs the person), and how many more things the agent runs from other chats, as a number and never by name: the rows the dashboard's chat lists over its message box, from one reading (`pipeline/running-here.ts`). Then model, uptime, session info and what the conversation has cost |
| *(every command)* | How an answer is laid out (0.8.43) | A title in bold with its count where it lists; one thing to a line; a command's uses a line each, the use as code (`uses` in `hooks/format.ts`), never run together with "·"; a blank line between parts; a sentence never broken in its middle; an id or a command line as code |
| `/helpers` | Who works for the agent in the background (0.8.43) | Its helpers and the agents it asked that are running now, oldest first. An entry is three short lines, a blank one between entries: who, how long and its last step (its log's last write); what it was given; its job. A room sees what was started from that room; a direct chat its own and what the sender started on that connection, and an admin there all of the agent's. Where a command runs too, one line says how many and names `/backgrounds` (`hooks/builtins/helpers.ts`) |
| `/backgrounds` | The commands it left running (0.8.43) | The agent's background commands that run now, a server said as one, laid out and shown to the same readers as `/helpers`: how long, its last output, its own line as code, its job. `/stop` ends none of them, so it says the agent stops one when asked. Where helpers are at work too, one line names `/helpers` |
| `/mission` | A person's side of missions | `/mission <goal>` asks for a draft; verbs act on one (§ Missions). Alone it lists what has not ended by the board's stages, Needs you, Working, Backlog (0.8.43; ended ones were listed under them before, and a draft read "needs you (accept)"): a stage's name in bold with its count, a blank line between stages, a mission one line that leads with its name, then its id and where it stands, and whose it is in a room. A room's own, and in a direct chat the agent's wherever started, for whoever may see them (`stageOf`, `missionsSaid`) |
| `/model` | Switch LLM model | Change model for current session; kept on its row across a restart, as `/effort`'s level is (0.8.18), until `default`, `/reset` or a rollover drops it. The dashboard's picker (0.8.35, `GET` and `POST /chat/choices`, `web/control/routes/chat-choices.ts`) keeps the same choice on the same row for a one-to-one conversation of its own, and `/chat/send` takes a `model` and an `effort` with a conversation's first message. For an agent a coding CLI answers the choice is set on that chat's session (0.8.35); before, the command said it had changed and nothing did |
| `/effort` | How long the model thinks | This chat's level over `[llm] effort`: set on a coding CLI's session where its CLI offers it (0.8.16); sent with each request of an agent its own model answers (0.8.17), where a model that refuses it is asked again without and the chat is told once, under the answer. `default` drops it. `<level> lock` writes it as the agent's own `[llm] effort`, for every chat and mission (an admin's, as its Brain tab's write); `lock` alone locks this chat's, `unlock` takes the agent's own away (0.8.17). A level a coding CLI offers by a name of its own (Codex's `ultra`) is taken as the CLI names it, for a chat and as the agent's own, set on the CLI's session and sent to no provider (0.8.52) |
| `/approve` | Approve pending tool | Approve tool execution request; `/approve always` makes it a standing grant where that is allowed |
| `/deny` | Deny pending tool | Deny tool execution request |
| `/approvals` | How much is asked | Show the level in force and who set it; `/approvals careful` or `balanced` sets the speaker's own (§7.3) |
| `/grants` | Standing permissions | List them, or revoke one or all: `/grants revoke <id>`, `/grants revoke all` |
| `/agents` | List agents | Show all registered agents and status |
| `/btw` | A side question (0.8.17) | Answered beside the work by a turn of its own on the agent's model, with the conversation and the running turn's last steps (cut to a budget), no tools, five rounds and a minute; one at a time per chat. A picture or a file sent with it as its caption is read for it by the daemon first, inside the same minute: a picture is shown beside the question (or described, where `[media] image_model` is set), a text file and a PDF or Office file are given as their text up to 20,000 characters with a cut said, and a video, sound, an archive or a file of another kind is named as not read. Sent as a reply, it comes with the message it answers (0.8.73). Marked `btw:` in the chat, kept as a `note` record that memory skips; neither the running turn nor the next one sees it, and what was sent with it is kept nowhere: not in the conversation's files, the attachments folder or the knowledge base |
| `/compact` | Summarize the conversation | Run the summary pass now (§6.4), keeping the recent turns verbatim |
| `/prompt` | Show the system prompt | The operator's own blocks in full, Nouride's elided (§6.3) |
| `/reload` | Hot-reload agent config | Reload persona files + config.toml without restart |
| `/drafts` | Decide on a proposed skill | List, read, approve or discard what the reflection loop drafted (§12.4) |
| `/secret` | Credentials sent in chat | What this chat holds (handles, never values); `undo` puts the sender's last message back as written, as an edit of itself, within 15 minutes; `set` / `replace <name> <value>` keeps a value under a name. Keeping a value is an admin's, as for `/daemon-restart`. The secret guard has no switch since 0.8.0: it asks at every level but `trusted` (§17.4) |
| `/mention` | Who answers a message in a group that tags nobody | Say, in one sentence, whether a tag is needed here, who answers a message with none (the router's own answer), and where the setting comes from (the group, the connection, the daemon, or for a room made in the dashboard the room's own rule, which the daemon's does not reach); `<agent>` names the agent that answers (by its bot's tag, its id or its name; below a tag, a reply and somebody else's tag, above the connection's owner, a channel binding and the orchestrator), `required` asks for a tag, `default` removes the group's own; `on` and `off` are read as `required` and as no tag needed with nobody named, and never taught. `/mention@Bot` is answered by that bot, as its agent. Stored per platform chat, so every bot in the group reads one value; answered once per group, addressed or not. Changing it is an admin's, as for `/daemon-restart`; refused in a DM |
| `/daemon-restart` | Restart the daemon | Once nothing is running, or at once with `now`; the chat is told when it is back. Only an admin: paired or on an allowlist, and under People the same person as an admin's dashboard account (Telegram's menu spells it `/daemon_restart`) |
| `/help` | List the commands | Made of the commands themselves (0.8.43, `helpSaid`): each one that is not hidden with what it says of itself, in groups (`HELP_GROUPS`), a blank line between groups; one in no group is listed under More. It was a list typed by hand, and lacked ten that answered. A command's description is plain words of at most a hundred characters, with no marks: a chat app's own menu shows it as written |
| `/commands` | Publish the command menu | Sync these commands to the platform's own menu |

A slash command is answered at once by the harness, with no model call, and outside the conversation's queue — so `/approve` and `/stop` reach a turn that is blocked or busy (§10.1).
`/auto`, the old name of `/approvals`, is gone since 0.8.0: like any word after a slash that is not a command, it reaches the agent as a message.

`/drafts` deliberately does **not** reuse `/approve`. That verb belongs to the tool gate, where it
means something with a five-minute fuse attached to a turn that is blocked right now; a draft blocks
nothing and never expires. Overloading it would make the most consequential command in the daemon
ambiguous at the moment somebody is typing it quickly on a phone.

Subcommands: bare lists the queue, `show <name>` reads one, `approve <name>` writes it into the pool
for every agent, `deny <name>` deletes it. A draft is addressable by skill name as well as by id.

### 9.2 Hook Lifecycle

```typescript
interface Hook {
  command: string;           // e.g. "/new"
  description: string;
  worksWhilePaused?: boolean; // `/start` must, `/new` must not
  hidden?: boolean;          // a renamed command: still answers, not listed
  handler: (ctx: HookContext) => Promise<HookResult>;
}

interface HookContext {
  agent: LoadedAgent;
  envelope: MessageEnvelope;
  gatewayId: string;
  chatId: string;
  senderId: string;
  args: string[];           // Arguments after command
  deps: HookDeps;           // the stores and registries a command acts on
}

interface HookResult {
  handled: boolean;
  reply?: string;           // Text reply to user
}
```

A command acts directly on the stores it is handed; there is no action list to interpret.

### 9.3 Custom Hooks

There are none: the commands are the built-in ones in §9.1, defined in `apps/engine/src/modules/hooks/builtins/`.
Work that should run on a word is a skill the agent follows, or a webhook job (§8).

### 9.4 `/new` and `/reset` Edge Cases

**`/new` (New Conversation):**
1. Cut the conversation so far into memory's episodes (§12.2), so it is remembered now rather than at tonight's pass
2. Clear conversation context/history for the agent in this chat, its progress feed, and its spilled tool output
3. Preserve agent memory (MEMORY.md untouched)
4. Preserve cron jobs
5. Reply with confirmation: "New conversation started. Cleared T turns, M messages, ~N tokens." (tokens are the context estimate)
6. Edge cases:
   - If no messages in current conversation → no-op, reply "Already fresh — nothing to clear."
   - If memory cannot be written → still clear context; the turn log still has it, and tonight's pass files it
   - Concurrent `/new` from multiple chats → each chat has independent context, no conflict
   - Sent while the agent works in this chat → the work goes on, and what it says begins the new conversation. A turn puts what it said on what its conversation holds as it ends, not on what it read as it began (`ActiveTurn.base`, 0.8.73): the same after `/reset`, and after `/compact`, whose summary what was said meanwhile goes after

**`/reset` (Hard Reset):**
1. Cut the conversation into memory, as `/new` does
2. Clear conversation context/history
3. Clear session-level state: this agent's pending approvals are expired, a `/model` override is dropped
4. **Do NOT clear:** MEMORY.md, SOUL.md, skills, cron jobs, config, or a person's `/approvals` level
5. Reload agent config from disk (pick up any manual edits)
6. Reply with confirmation: "Reset. Context cleared (T turns, M messages, ~N tokens), config reloaded." — or "Context was already empty"
7. Edge cases:
   - If the agent is asleep (`/sleep`, `/stop`) → reset AND wake it
   - If the reload fails → the reset still happens, and the reply says why the config did not load

**A rollover and a delete** end a conversation too, and all four go through one function, `endConversation` (`pipeline/conversation-end.ts`), whose table says what each clears. A rollover clears what `/new` does except the room's notices, and drops a `/model` override; it files nothing itself, since memory is cut from the turn log the clear leaves alone. It leaves a conversation that ends on work that was cut off (`leftToGoOn` in `turns/close.ts`, 0.8.73), and any turn that takes work up joins the conversation it finds: the chat was told that what was done is kept, and the message that says to go on with it cleared it first. Deleting a conversation from the dashboard stops its turn, which writes nothing of it back and answers nothing it had not read yet, deletes its record and its rows in the event stream, its progress feed, its spilled output and its `/model` override, and expires the approvals it was waiting on; what it cost, what memory filed from it, and a room's own transcript stay (`ON_CONVERSATION_DELETE` in `db/keys.ts`). Deleting a room does this for every agent that has a conversation there, one taken out of it before included, takes its transcript too, and lets go of the messages still waiting for it.

**`/sleep`, `/stop`, `/wake` and `/start`:**
1. `/sleep` → the agent is asleep; `/stop` → asleep, and the turn in flight in this chat cancelled with its background work there
2. `/wake` or `/start` → awake, taking messages again
3. Edge cases:
   - A message to an asleep agent is not answered; in a room, the timeline says the agent did not see it
   - Asleep lasts until `/wake`, through a restart too: the marks are kept in the database, `daemon_state` (D15; `data/paused-agents.json` before 0.8.18). `nouride agent disable` is the one that changes the pack
   - `/wake` when not asleep → "I wasn't asleep."

---

## 10. Message Queue & Backpressure

### 10.1 Inbound Message Queue

When multiple messages arrive simultaneously for an agent, they must be processed safely:

```typescript
interface QueueConfig {
  max_concurrent_per_agent: number;    // Must be 1 — the loader refuses anything higher
  max_queue_depth: number;             // Default 20 messages per chat
  max_concurrent_turns: number;        // Turns running at once across ALL chats, a mission's not counted, default 8; 0 lifts it
  queue_timeout_ms: number;            // Drop a message that waited longer than this for a slot, default 3600000 (1 hour)
  steer: boolean;                      // A message sent mid-turn is read at the turn's next step (a room: from its starter), default true
  steerReply: boolean;                 // Under the steering ack, one sentence in the agent's own words (pipeline/steer-reply.ts), default true
  steerReplyModel: string;             // That sentence's model on the agent's provider; "" = the agent's own
  steerReplyTimeoutMs: number;         // Past it the ack stands alone, default 15000
}
```

`max_concurrent_per_agent` is fixed at 1 rather than merely defaulted to it. Each turn saves the
conversation it loaded with its own messages after (§6.4), so two turns at once in the same chat both read
it and the slower one's save drops the other exchange, with nothing logged — messages being rows since
0.7.12 changes what a save writes, not what it saves. Parallelism across chats needs no setting.

`queue_timeout_ms` bounds the wait for a slot under `max_concurrent_turns`, and nothing else: it is counted from when
the message's own chat was free (`KeyedQueue`'s `freeSince`). A message behind the turn at work in its own chat is
answered however long that turn takes, since a turn has no longest time (§6.2).

**The inbox comes first.** A message is written to the `inbox` table after admission and before anything acts on it, keyed by the platform's own message id.
- A message the platform delivers twice — an update a dead process never confirmed — is recognised and answered once.
- A message sent more than 15 minutes ago by the platform's clock — a backlog after downtime — is not answered; the chat gets one short notice that it came in while the daemon was offline.
- At shutdown, what is still queued is not started: it stays in the inbox and is answered after the restart, when fresh (§14.2).
- What a button asks of an agent (a pick, Continue under a stopped chain, Hand to) is written there too, as a message received at the press.
- Settled rows are kept two days, long enough to recognise a redelivery.

**Processing model:**
1. Messages arrive from gateway → enqueued per chat (`gatewayId:chatId`)
2. In a one-to-one chat, one turn at a time; in a room, each agent has its own conversation, so several agents may work at once — as many as the room has agents (its members, or every enabled agent where nothing lists them) and never more than half of `max_concurrent_turns`, so one busy room cannot hold every slot (`pipeline/fair-share.ts`) — an agent already working there says so rather than queuing a second turn
3. While a chat is busy → new messages queued (FIFO), unless the turn reads them as a steer (below)
4. If queue exceeds `max_queue_depth` → oldest queued messages dropped, chat notified
5. If a message waits longer than `queue_timeout_ms` for a slot → dropped, chat notified

   Both notices are throttled to one per chat per minute: the failure arrives in bursts, and one
   apology per dropped message would itself be the flood. A `duplicate` drop says nothing — it is the
   message the sender already sent — and neither does a `shutdown` drop, where the gateways are already
   closing.
6. Dedup: the same message id within a second → second copy ignored (`dedup_window_ms` until 0.8.0, a fixed value since)
7. Slash commands skip the queue: they run the moment they arrive, so `/approve` reaches the turn waiting on it (§9.1). A command is a message of its own (0.8.73, `Batcher.joins`): typed right after a picture, which takes in what is said within 1.5 s of it, or left waiting at a restart beside other words of the same person, it is run and never read as one more line. A picture sent with no words goes with it where it reads files (`/btw`, `/mission`), and to the agent where it does not

**Steering** (`[queue] steer`, on by default; `pipeline/steering.ts`). In a one-to-one chat on any gateway — the dashboard and the control API included — a message that arrives while a turn runs is read by that turn instead of queued behind it:
- Never mid-step. The running tool or model call finishes; the message goes in front of the model before its next call, after that round's tool results, as a user message beginning "[<name> sent this while you were working. Read it before your next step: it may add to, change or stop what you are doing. If it asks you something, answer it in your reply.]". The harness block tells the agent this can happen. A coding CLI that takes messages into its running prompt (`_session/steering`, 0.8.10) is handed them once no tool call is open and the line in the agent's own words (below) has been said, so it reads the two together.
- Acknowledged at once by the daemon: "↪ Got it, I'll read that before my next step." While the turn waits on an approval in that chat: "↪ Got it, I'll read that once the approval waiting here is answered: /approve or /deny." A "yes" typed as a message is not an approval answer. In a room the commands are left out — a bare `/approve` there may reach another agent — and the approval's own message says how to answer.
- Then a line in the agent's own words (`[queue] steer_reply`, on by default; `pipeline/steer-reply.ts`): one non-streaming call to the agent's own provider (`steer_reply_model`, else the agent's model), given the agent's IDENTITY and SOUL (cut at 4000 characters), the sender's People notes (1500), the turn's request, its last few steps, the message theirs replies to when the platform says (`quotedText`), and the message — none of the conversation — for one sentence about what it will do with it, told not to guess where the message is unclear on its own. The ack is rewritten into it ("↪ <line>") where the connection can edit a message, so a steered message gets one bubble; where it cannot, the line follows the ack. Said only if the turn has neither read the message nor answered by then; the line goes into the header of the steered message as a guess, not a promise ("A quick reply went to them in your name before you read this: … It was a guess at what they meant … Go by their words: if the guess misread them, say so and do what they actually asked."). The steered message itself reaches the turn with the message it replies to, quoted, as a turn's own question does. The call is aborted the moment the turn reads the message, answers or ends (`ActiveTurn.replyAbort`), and an answer past `steer_reply_timeout_ms` (15 s) is dropped even from a server that ignored the abort. One at a time per turn, none while an approval is waiting; a failure sends nothing more and is logged with why.
- Several before one step are read together, as one message. A turn reads at most 5; past that, messages queue as before, and in a one-to-one chat the sender is told once a turn that the message waits for the turn and is answered next ("⏳ <Name> is still working on … — this message waits for it, and is answered next.").
- Read only when another model call follows. A turn with no next step (writing its final answer) leaves what it did not read to start the next turn the moment it ends, ahead of what waited in the chat's queue and came after it (`pipeline/given-back.ts`, 0.8.73); after `/stop`, that meets the paused agent like any message; if the daemon goes down, the inbox still holds it and the restart answers it.
- What a turn read is journaled with it and settled in the inbox, so a later turn, or one taken up after a restart, has it, and nothing answers it twice. The turn's steps show `read a message sent while working: "…"`.
- Drawn on the running turn's record the moment it is taken (`pipeline/steer-accept.ts`), because the dashboard reads a conversation from there and the local connection hands a reply only to a request waiting for one: the message as a `steer` step (its address taken off), the ack and the agent's line as `steer_reply` steps. Said, not done: they are not counted as steps, and a step's wait is measured across them. A message the turn never reads is taken back off it when it becomes the next turn's question (`TurnStore.unstep`), so it is not drawn twice. So is one past the cap, drawn while it waits with the notice it was given (`ActiveTurn.waiting`). A message sent during a new conversation's first turn — before its session row is written, at the end of that turn — reaches that conversation through the turn's record (`web/control/conversation.ts`), rather than starting another one.
- What no turn has taken yet is said in the live read of a conversation with one agent (`RunningHere.waiting`, 0.8.73): the inbox's `queued` rows of that chat, a message with a file, one past the cap or one a turn never read. The dashboard draws each as it was sent, in every tab and after a reload, until a turn has it, and says that no agent started on a message only while the daemon names none. Messages folded into a later one are on record under that one's id, and the same read says which (`foldedInto`, for five minutes): a picture with no words that went along with a `/btw` is off the page's list once that is answered.
- Words only: a message with attachments, and a slash command, take the ordinary path.
- In a room, after routing — `whileBusy`, at the busy check of step 2, the first point a room message is known to be for this agent: the person who started the turn steers it the same way when the message addressed the agent (a mention, its name in front, or a reply to something it said), or named nobody and was routed to it as the room's answerer (its front desk; 0.8.48). Anybody else who addressed it is told, once per person per turn, in a reply from the agent's bot (`busyNotice`): "⏳ <Name> is still working on "<request>" (<elapsed> so far) — ask again once it's done." The request is the turn's own, on one line of at most 80 characters, with every `@` and the platforms' mention markup removed so the router hands the notice to nobody; a turn the daemon started says only how long; ", and is waiting for an approval here" when one is; it never suggests `/stop`, which pauses the agent everywhere. An unaddressed message (a room with one bot routes everything said there to it) and a second message from somebody already told are refused without a word, and every refusal is still the dashboard's `agent_busy` event. Another agent handing over never steers. The room's live read says of each running turn whether it reads the one who asks for it (`readsYours`, by the same rule), and the dashboard's `@` menu offers that agent to tag, and refuses one at work for somebody else (0.8.73). The agent is found free, a stale conversation is closed, and it is asked for once more with nothing awaited before its turn takes its place: two messages at one moment are one turn (0.8.73). A scheduled run on the chat's history is let in the same way.
- An agent's hand-over to an agent at work there waits (`whileBusy` answers `wait`; `pipeline/at-work.ts`, 0.8.33): kept on the busy turn (`ActiveTurns.holdHandover`), one for each handing agent, a second from the same agent joined to the first as a burst of messages is one. The room is told once, in the busy agent's voice, with `busyNotice`'s other ending: "this message waits for it, and is answered next". When the turn ends, a peer's turn too, each one kept is that agent's next turn (`TurnContext.returned`), an agent's message still at its depth in the chain (`verdictOf`), so the hop budget goes on counting and a second wait holds it again without a second notice. It stays `queued` in the inbox while it waits (`holds`), so a restart answers it. It is taken up however long it waited. A person's message is refused as above: one that waits behind a long turn is answered against a conversation that has moved on.
- What the daemon itself sends an agent at work in a room waits the same way (`ActiveTurns.keep`, 0.8.73): a job that ended, an approval answered late, a turn to go on with, a schedule's message. Each is a turn of its own once the turn ends, after what a person said that no turn read, in the order it came, and nothing is said of the wait. In a one-to-one chat the queue holds them back. A job's end kept this way, or for an agent asleep, is still owed (`jobs.woke_at` is null again), so a restart meanwhile reports it.
- A turn's message says what else is at work (`pipeline/work-now.ts`, 0.8.33), after the reminders and never in the cached prompt. In a room: each other agent of the chat (the OTHER AGENTS list) at work there, with the request it is on as `busyNotice` quotes it, for how long, and an approval it waits on; each one asleep; and that a tag to one at work waits. On the box: the turns running in other chats, the helpers and asks, the missions with their folder and the background commands with theirs, at most `WORK_SHOWN` (6) named, the reading agent's own first, the rest counted. What somebody asked (a request, a goal, a command line) is said only for work in this chat or begun by the person the turn answers (the same sender, or the same person in People); other work is named by its kind, its folder and its time. A turn no person began reads as nobody; a mission's turn reads as the person who started it. The turn's own work, its room's turns and its own jobs begun in this chat are not listed. Nothing is said when nothing else is at work.
- A turn's message says when the machine is short of room (`commons/box-full.ts`, 0.8.44), with the lines above and never in the cached prompt: the agents' commands together hold 80% or more of the memory they may use, or less than 10% of the disk and less than 10 GiB is free. One line, with the figures and what to do about it (wait for work to end, or do the light part first and say so). Nothing is said below those shares or where the machine keeps no such figure, and nothing is locked or queued by it. The reading is kept for 30 seconds. The shares are starting values, chosen and not measured.
- A turn's message says work between agents that has ended (`pipeline/work-done.ts`, 0.8.38), beside the lines above and never in the cached prompt. A row is kept as one agent's work for another ends (`work_for_another`): an `ask`, answered inside the asking turn or in the background, and a mission another agent started; what was asked is cut to 200 characters and how it ended to 400, and a row a week old goes when the next is written. For 24 hours the helper is told on its own turns what it did (three at most, newest first): for which agent, what was asked, how it ended, the job or mission to read the rest from. When the helper then answers the person the work was for in a private chat, the row keeps when and the start of that answer (300), and the asker is told of it on its turns for that same person (two at most). Whose words: what was asked, how it ended and the answer are said only where the reader is the person the work was for, or, for the helper's own line, in the chat it was asked from; anywhere else the helper is told its kind, the asker and the time, and the asker nothing. A room's answer is never kept. Deleting a conversation removes the rows asked from it and takes its agent's answer off the rows it was kept on, so neither is said elsewhere afterwards. Each line is said once in a chat: a message is kept as it was sent, so a line is made with a clock's time in the daemon's zone, the same text each time, and said only where the conversation does not hold it yet (again after a summary took the place of the message that did, and the asker's again when the helper has answered anew). Every line is composed by the daemon; no model summarises and no agent writes into another's message. The bounds are starting values.
- A message written from a dashboard page says which (`pageNote` in `pipeline/messages.ts`, 0.8.34): `POST /chat/send` takes an optional `page` (`path`, `title`, `subject`), which the chat that floats over the dashboard's pages sends and nothing else does, and the turn that answers the message reads one line after its reminders, `(Written from the dashboard, with this page open: Missions, "Move the shop", at /dashboard/missions/msn_1.)`. It is the browser's claim: each part is cut (the address at 200 characters, the name at 80, the subject at 120), put on one line, and has no tag or quote left in it. On the message, kept as it was sent, and never in the cached prompt. A message read by a turn at work (steering) carries the same line after its words. A body whose `page` is not one is sent without it.
- Work that stops in a room offers a way on (`pipeline/way-on.ts`, 0.8.33), as buttons where the connection carries them (`Gateway.buttons`) and in the line's words where it does not. A chain stopped at its hop budget: Continue under the notice delivers the hand-over that was stopped, as an agent's message with its count begun again. A turn in a room that an agent's hand-over began (its sender one of our bots, or the taking up of such a turn) and that a failure or its clock ended, where the daemon does not go on by itself: Continue (`carry-on:<turn>`, the press a long outage's question takes) has the same agent take it up, and Hand to, for up to `HAND_TO_SHOWN` (3) other agents of the room whose button data fits 64 bytes, gives the one picked what the other was asked, as the word of whoever pressed and through that agent's own connection. Whoever may write to the agent there may press (an admin, or a sender its allowlist takes); a turn a restart cut off keeps its rule. A pressed line is settled with who chose what, and its other button answers that it waits no more. What a button needs is kept in memory, at most 100 of each, so after a restart a press says it waits no more and the words still work. A person's own turn in a room that a failure or its clock ended with work kept, where the daemon does not go on by itself, carries Continue alone (`go-on:<turn>`, 0.8.35): the person whose turn it was, or an admin, may press, once, and nothing is kept for it, since the turn's record says how it ended. In a one-to-one chat it is under a turn that had been taken up by itself already, or was cut off in a call the gate asks about (0.8.73). Whose work a turn is that took another up is read from the one that began it (`workOf`): its own sender is the daemon, and its own words are the daemon's. Either Continue tells the agent its work ended before it was finished, not that a restart cut it off.
- A room's steered message stays `queued` in the inbox until a turn reads it (`InboxDesk.track` asks `TurnContext.holds`), so a restart before then answers it.
- A message no turn read is its agent's next turn (`TurnContext.returned`): not routed or claimed again — a room's was, and a second pass would meet its own claim or answer it again for every agent it named — outside the queue's dedup, and not counted twice by the rate limit.
- `steer = false`: a message sent mid-turn queues for the turn, as before.
- **A coding CLI's turn** (0.8.10, `external-agents/steering.ts`): the message goes into the prompt it is running through `_session/steering` where the CLI's handshake offers it (`_meta.steering.supported`, which claude-agent-acp 0.95 and codex-acp 2.3 say), asked with `idleBehavior: "promptRequired"`. Held while one of the prompt's tool calls is open, half a minute at most (five minutes until 0.8.60, when "do not tag it yet" was read after a release had gone out; a steer landing on a command moves it to the background in Claude's adapter, so one about to end is waited for), then sent; not into a prompt that is stopped meanwhile, where it stays the next turn's as above (0.8.72). `injected` and `startedNewTurn` are taken into the turn; `promptRequired` and `failed` make it the next prompt, as before. A CLI that does not offer it reads it once its prompt ends, and the acknowledgement says so: "↪ Got it, I'll read that once what I'm running now ends."
- **A mission's `tell`** (0.8.10, `missions/tell.ts`): recorded on the mission first (`told`, migration 072), then put in front of its turn at work through the same buffer (`ActiveTurns.steerInto`), under its own header — "[<name> told this mission while you were working. Read it before your next step and follow it: … it wins over the details of the goal. The checks still decide when it is done …]" — and marked read in the turn it was handed to; kept for the next turn's page otherwise, and never requeued as a chat message. Shown on every later page and to the reviewer. Checks that pass with one unread: a mission a person accepts waits, with it shown; one that would end by itself goes one more turn to read it.

**Cross-chat parallelism:** Different chats for the same agent CAN process in parallel (separate context). A one-to-one chat is always sequential.

Bounded by `max_concurrent_turns`, because unbounded is a different thing: a handler here is a provider
call, so fifty active chats meant fifty at once — fifty times the spend per second and a rate limit hit
immediately. Over the ceiling, work waits in arrival order across keys (oldest first, so one busy chat
cannot starve the others) rather than being dropped. A turn's `delegate` helpers and `ask_agent` peers
count too (§13.1): they run on the turn's own slot, and on more only where the ceiling has room.

A mission's turns hold none of it and wait for none (`beside` in `packages/queue`, 0.8.73): `[missions] max_running`
is the limit on missions at work, across every agent. Counted here as well, as many missions as there were slots took
every one, and a person who wrote waited until one of their turns ended, which may be hours away: a turn has no longest
time (§6.2). Each mission is still one turn at a time.

**Rate limiting per sender:**
```toml
[security.rate_limit]
messages_per_minute = 10               # Per sender, per gateway instance
cooldown_reply = "Please slow down."
```

### 10.2 LLM Call Budget & Rate Limiting

```toml
[llm.limits]
max_tokens_per_turn = 32000            # Max output tokens per LLM call
max_tool_iterations = 250              # Max tool call loops per user message
max_turn_duration_ms = 3600000         # How long a turn may go without a step (§6.2)
max_daily_cost_usd = 0                 # Daily cost cap (all agents combined); 0 = off
max_daily_tokens = 0                   # Daily token cap (all agents combined); 0 = off
cost_alert_threshold_pct = 80          # Warn at 80% of whichever cap is set
```

The stored conversation is capped by `[security] max_conversation_turns` (200), not here.

**Cost tracking:**
- Each model call records its token counts and estimated cost in `llm_usage`, through one seam (`llm/metered.ts`), with what it was for (`purpose`: the turn's own, a helper's, a peer's, a steering reply's, a compaction, a reflection, the nightly memory pass, an embedding, an image read, the name of a conversation or of a background job, a clip transcribed — by its length, not invented tokens), how it is billed (`basis`: `list`, `included` for a subscription profile, `unpriced`) and whether its counts are the provider's or an estimate (`estimated`) — 0.7.10, `069_baseline.sql`; and the effort its request went out with (`effort`: a level, `none` where it said not to reason, or a coding CLI's own word for its session's level; empty where none was sent), shown beside the model by `nouride turns show` and the dashboard's turn detail — 0.8.64, `104_usage_effort.sql`
- And why it ended, as the provider said (`stop_reason`, 0.7.26 — `069_baseline.sql`): `stop`, `tool_calls`, `max_tokens` — a reply cut at the output limit, said even when it carried tool calls — or `error`; `NULL` when the provider gave no reason and on a call that is no generation, never a guessed `stop`. Every caller records it through the same seam: it rides on `TokenUsage` from the client, and `reportedCounts` carries it (`tests/contracts/usage-recorders.test.ts`)
- With the turn it was made for (`turn_id`, since 0.7.3 — `069_baseline.sql`), how long it took from the request leaving to its usage being read (`latency_ms`, retries and their waits included) and how many HTTP attempts it needed (`attempts`). A `delegate` helper's and an `ask_agent` peer's calls, and a steering reply's, carry the id of the turn that started them; the nightly pass and embeddings carry none
- And what each request carried (0.7.26, `llm/executor/context-line.ts`): before every model request of a turn — each round, each wrap-up — a line in the turn's record, never the request itself: about how many tokens (`estimatedTokens`, at the scale the provider last measured; the provider's own count is the call's `llm_usage` row), how many earlier tool results in it were cleared to make room and the files those newly cleared were kept at, whether a compaction's summary was in it, and whether the agent's notes were (`notes`, false until there are any). A `context` row of the stream, not a step, held until the turn's next row and written in its commit — a request costs a Box's card no write of its own. A waited-on helper's or peer's lines go into the turn that waits, marked `via`/`by`; a delegate's own turn keeps its own
- `audit_log.turn_id` names the turn of a `tool_exec` row (from `ToolContext.turnId`) and of an error logged during one; a log line written in a turn has `turn_id` beside `agent_id`. `nouride turns show <id>` reads all of it in one place (`turns/inspection.store.ts`): the record and its calls added up in one join, every call, the steps, the audit rows
- The same, as it happens, in one append-only stream since 0.7.4 (`069_baseline.sql`, `modules/events/`): a turn's start and end, its steps, the answer's new text, each `tool_exec` audit row and each metered call of a turn, under one cursor, `seq`. `GET /api/control/events` pages it, `GET /api/control/events/stream` follows it as Server-Sent Events — replay after `since` or `Last-Event-ID`, then each row once committed, `Cache-Control: no-cache` and `X-Accel-Buffering: no` so a proxy holds nothing — and `nouride events [-f]` prints it. Written synchronously and never failing the turn; swept with the turns on `session_days`. Since 0.7.6 a turn's steps live only here, and since 0.7.10 the steps of turns recorded before 0.7.4 too: `069_baseline.sql` copied them in from `turn_steps` and dropped it, and made `seq` `AUTOINCREMENT`, so SQLite never hands one out twice. Since 0.7.6 too it is a versioned contract, protocol 1.0 ([EVENTS.md](./EVENTS.md), locked by `docs/contracts/` and `tests/contracts/events-contract.test.ts`): `retry` and `compact` are kinds of their own, a `callId` unique within the turn pairs a call's `tool`, `audit` and `tool_done`, the rows of one tool result commit in one transaction with the journal's record of it, and a row too large to keep loses text, never its identity keys
- A model with no published price is recorded as `NULL`, never `0`, so the dollar cap cannot mistake it for free; `max_daily_tokens` is the cap that sees every model
- The day starts at midnight in `[daemon] timezone`; when either cap is reached, a turn is refused with a message naming the cap and how to raise it
- `[daemon] timezone` (0.7.7): left out, the host's zone — where `/etc/localtime` points — and `TZ` in the environment wins over both, `:/path` read for the zone file it names. A name `Intl` cannot use, a typo or a POSIX string like `CET-1CEST`, is refused at load: it made every `localTime` throw, and the nightly pass's clock took the daemon down a minute after each start
- Past the alert threshold the turn still runs. The operator is told once a day at the threshold and once at 95%, each naming the agents and models with the most of the day's spend (0.8.0, `llm/spend-alerts.ts`, kept in the database across a restart: `daemon_state` since 0.8.18, `spend-alerts.json` before); before, the alert rode the `[alerts]` cooldown and came every five minutes

---

## 11. Web Dashboard

### 11.1 Features

- **Login:** Username/password. The first admin's password is generated and printed once at first boot, and must be changed at first login. "Continue with Nouverse" where the edition carries it.
- **User Management:** Add/remove users, change passwords, roles (admin/operator/viewer). A viewer reads what it may open and changes nothing but its own sign-in (its password, its name, signing out) and the agents it pinned for its own lists (`OWN_PATHS`, `web/control/guard.ts`; the sign-in was refused before 0.8.72, so a viewer made on the Users page never got past the password it was handed). More than one account needs an edition that carries multi-user. Every account is someone in People (`web:<account id>` among their ids): one named when it is made, or a new person named after it; one with none is given its own at boot (`boot/account-people.ts`).
- **Chat:** Talk to any agent from the browser, or open a room with several of them; each conversation's timeline also shows what happened around it (a restart, a message nobody saw).
- **Floating chat (0.8.34):** on every page but Chats, for an account that may write: a button with an agent's face, and a panel over the page (a card from a tablet's width up, a sheet on a phone) holding one agent's conversation, the person's newest one-to-one conversation with it as `/chat-list` names it, or a new one. The same session as on Chats: transcript, live turn, approvals, steps, files, stop. It opens on the agent the page belongs to (`/agents/<id>…`), else the one last used there in this browser, else the orchestrator; the person picks another in its bar. Each message carries the page that is open (`page` on `POST /chat/send`, §10.1), and the Chats page sends none. A page's "Ask … to" button opens it on the orchestrator with its request in the box, unsent, in place of what the box held, files attached included (0.8.48). Closed, it reads nothing and holds no event stream. A new conversation asked for and written in is where it opens again until its first message is sent or the agent is picked again; one left empty is forgotten (0.8.72).
- **A message not sent yet (0.8.72):** what is written in a chat's box, the files attached to it and the message it answers (0.8.73) stay in the browser until the message is sent or the box is emptied (`lib/chat-box.ts`), under the account and the chat: a conversation, a room, or a chat not begun, which is its agent's. The Chats page, the floating chat and the chat over an artifact draw one box for one conversation, and another tab follows. A file is kept as the daemon stored it, never its bytes: after a reload it is attached and opens no more, and one whose upload the reload cut off says to attach it again. Send waits until the page knows which agent a new chat is with. A message the daemon refuses is put back in its box, files and picked elements included, with the reason over it, or in a notice where the person is on another page or in another chat by then; what comes of a message changes the chat it was sent from and no other, and a new chat's first answer opens its conversation only while that chat is on screen. The daemon keeps a file attached and not sent for seven days and refuses a later message by the file's name; a sent one's spare copy goes a day after the send (`web/control/uploads.ts`), and where no agent was asked to read it, a file sent in a room with nobody tagged, it is the only copy and stays as long as the conversation lists it. A conversation or a room deleted on the dashboard takes its box with it.
- **A message just sent (0.8.73):** it is drawn as sent, whatever its agent is doing, until the conversation has it: a turn that asks it, a step of the turn at work that read it, or the room's transcript (`use-pending-messages.ts`). Where the daemon answered several as one, files sent one after another, the earlier ones go as that turn begins. The page says that no agent started on a message only after half a minute with nothing at work, counted from the daemon's answer to the send, so one that waits behind a turn is never said to be missed. An exchange just answered stays as it was last seen until the history has it.
- **A conversation is drawn from the device first (0.8.75):** the browser keeps the daemon's last answers for Chats in IndexedDB (`lib/device-store.ts`): what is drawn around a conversation, and the 50 conversations opened last, each as it was read. As the page opens they are put where it looks for its answers (`lib/device-copy.ts`), marked as stale. So a conversation read before is on screen before the daemon is asked, and the daemon's answer takes the copy's place whole: nothing is merged, and nothing that is kept decides what is true. Until it comes, one line over the conversation says "As of" and the time it was read, then "updating", or "no connection" where the daemon does not answer (`FromDevice.tsx`). The store is one account's, in one role, for one version of the dashboard. It is emptied by a sign-out, a session that ended (401), another account signing in, seven days in which nothing was written to it, another install at the same address (`install` in `/health`) and a database put back to an older state (`epoch` in `GET /chat/open`). Each time it is emptied it takes another number, and every read and write is held to that number inside its own transaction, a read once more as it is handed over: another tab writes nothing back after a sign-out, and nothing read for one person is drawn for the next. A conversation the daemon answers as not there is dropped. No picture or file is in it. My Account turns it off for that browser ("Keep chats on this device"), which removes what was kept.
- **A page of Chats opens with one request (0.8.75):** `GET /chat/open`, with `?session=<id>` or `?room=<chat id>`, answers what the page reads as it opens: the conversation with its live view, and the lists and counts around it (`web/control/routes/chat-open.ts`). Each part is asked of the control API itself as the one who asks, and comes with the status its own route gives, so what that route refuses is refused here the same way. A JSON answer to a read carries a mark made from its words (`x-nouride-mark`). With `since=<part>.<mark>,…` the parts that still have their mark are named in `same`, and nothing of them is sent. A part that takes more than 300 ms, or a list around the conversation of more than 16,000 characters, is left out, and the page asks for it at its own route. The event stream is asked for at the same moment, before the page is first drawn (`lib/chat-stream.ts`).
- **A conversation opens at its end (0.8.75):** `?limit=30` on `GET /sessions/:id/turns` and `GET /rooms/:chatId/turns` answers the newest 30 finished turns and what was said since the oldest of them, in a room or a group at most four lines for each of the 30 (`turns/newest.ts`). Where something older was left out, `more` says when this part begins, and `made` has the turns left out that made a page, for the count of artifacts. `?steps=fold` leaves out the steps of a turn but for what is drawn while their list is closed, and says how many it took (`folded`); opened, they are read from `GET /turns/:id`. The dashboard asks for both, reads the rest as its reader leaves the end, and what they are reading stays where it is as the older turns come in above it. A client that names neither gets all of it, as before.
- **Answers are packed (0.8.75):** a JSON answer of the control API of 1,024 characters or more goes out with gzip to a client that takes it so, packed on another thread than the one that answers (`web/control/packed.ts`). The event stream and files do not.
- **Pictures in a conversation (0.8.75):** each is asked for as it comes near the screen, two at a time and the nearest first (`lib/picture-queue.ts`), which leaves the rest of a browser's few connections to what is being said. One that has not come in 20 seconds lets the next begin, one such picture at a time. A video is asked for once it is played, and so is a sound of more than 1 MB; a shorter one says its length before. A turn's file is answered with `private, max-age=604800, immutable` and `Vary: Cookie`: a browser asks for it once in a week, and again for another session.
- **Files in a room (0.8.73):** a message in a room or a group has its files in the transcript (`RoomMessage.attachments`), each with its size and an address under the control API, `GET /chats/:gatewayId/:chatId/messages/:messageId/files/:index`, for whoever may open the chat (`web/control/said-files.ts`): the copy an agent was given to read, else the dashboard's own upload. One whose bytes are not on the server, swept with time or a chat app's that no agent opened, is drawn by its name.
- **A conversation's name (0.8.68; a person's own since 0.8.72):** after the first answer of a person's private conversation its agent's small model gives it a few words (`pipeline/conversation-name.ts`, `sessions.title`), and until then the lists say the first thing asked in it. An app's conversation keeps the first thing asked, without what the app put before its person's words (`turns/persons-words.ts`, 0.8.74). A person gives it another from its row in History or its own menu: `PUT /sessions/:id/title` with `{ title }`, for whoever may delete the conversation, a private chat on a chat app too, never for a room, a group or a mission, which have a name of their own; audited as `session_renamed`, without the name. Theirs has a column of its own (`sessions.given_title`): it is the one shown, a search reads both, the automatic one never writes over it, and it stays through `/new`, `/reset` and the daily rollover and goes with the conversation. An emptied name gives the automatic one back.
- **Conversations pinned in History (0.8.73):** `PUT` and `DELETE /sessions/:id/pin` pin what an agent's History lists, a private chat or an automation's own, for the account that asks (`conversation_pins`), up to 10 with each agent (`CONVERSATION_PINS_MAX`). `GET /sessions?agent=` gives them as `pinned` with its first page, the newest pin first, whatever page each is on and held to the same search; `sessions` lists them where they stand as before, and History leaves them out of their day. An admin's pin on another person's conversation is among their own pins and in nobody else's. A pin goes with its conversation, deleted by hand, and with its account; a deleted agent's conversations keep theirs. An account that only looks pins nothing.
- **A pinned conversation is kept (0.8.73):** the daily sweep passes over a conversation any account has pinned, however long ago it was last written in, and over all of it: its session, its turns and their delegates' with what they streamed, its chat's notices, its files with their index, and the copies in the folder of an agent on a coding CLI (`boot/maintenance.ts`, `ConversationPinStore.pinned`). Its first turns are kept too while it is still written in. Unpinned by the last account that had it pinned, it is swept as any other, by its own age. Where the pins cannot be read, no conversation is swept that day.
- **Whose chats (0.8.32):** a conversation's row keeps who opened it (`sessions.opened_by`, the first person who spoke, as People writes an id). An account reads its own: the private chats its person opened, here and on the apps, the groups its person spoke in, the rooms it made or spoke in, and the conversation of an automation or a mission it sees (below). An admin and the control token read every one; an admin's lists say `?whose=everyone` to list them, set apart by person. Every route that names a conversation, a room, a turn, a helper or an event row asks one question (`web/control/whose.ts`), and answers a chat its reader may not open as one that is not there.
- **Whose automations and missions (0.8.35):** each keeps an owner (`cron_jobs.owner`, `missions.owner`), as People writes an id: the account that made it, the person who turned a proposal on or started a mission from a chat, an automation's owner for the missions it starts, a parent's for a child; none for one made from the command line. An account sees its own, and one that reports to a chat it may open, which it reads and does not change. Its owner or an admin changes it; a proposal is answered by whoever may open the chat it was proposed in, and becomes theirs. The lists take `?whose=` as the chats do (`mine`, and for an admin `everyone`, `person:<key>`, `unknown` for nobody's), each row says whose it is (`person`) and whether the reader may change it (`changeable`), and a webhook's address goes only to whoever may change it. Every route that names one answers as for one that is not there to anyone who may not see it, or may not change it where it changes something (`Things` in `web/control/whose.ts`); an admin hands an automation to a person or to nobody with `POST /cron/:id/owner`.
- **Agent Management:** Per agent: its files, its Brain (what answers it, its model, its lighter and its stronger one, each with its effort, and its fallbacks; for an external agent also the coding CLI, its account and sign-in, the preset, and the model Nouride's own work for it runs on, §4.4), connections, access, skills, external tools (MCP), settings, and its look in the Office; sleep, wake, enable/disable. Daemon-wide agent settings — who may pair, group context, exec policy, spend caps, retention — on one page.
- **A bot's profile (0.8.73):** on an agent's Connections tab, the card of a connection whose gateway has `readProfile` and `writeProfile` (§5.3b; Telegram and Discord) opens to the name, the bio and the picture people see of that bot, for an admin and while the connection is up (`GET` and `POST /gateways/:id/profile`). They begin from the agent's display name, its headline and its cat, may be changed there for that platform alone, and go to that one bot when the person presses Update: nothing is sent by itself, only what changed is sent, and neither the agent's pack nor another connection is written. What each field may hold comes with the profile (`ProfileLimits`: 64 and 120 characters on Telegram, 2 to 32 and 400 on Discord), so no page asks which platform it is. Each field is answered for by itself, `taken`, `wait`, `refused` or `unanswered`, since an update can go through in part: Telegram takes the three in three calls, Discord the name and picture in one and the bio, its application's description, in another. A rate limit is answered with its wait and never waited out. What was taken is kept by connection in one `daemon_state` document (`gateways/bot-profile.ts`) with the bot's own id: the next time the form opens with it, a key that is another bot's shows none of it, a renamed connection takes it along and a removed one ends it. The picture is the face of the agent's cat on a solid ground, drawn in the browser (`cat/picture.ts`) and sent as a JPEG of at most 1 MB; a browser that keeps back what a page draws cannot send it, and the card says so. Each update is audited as `gateway_profile_updated`.
- **The order of agents (0.8.71; each account's own pins since 0.8.72):** wherever agents are listed: the orchestrator first, never pinned or unpinned; then up to eleven pinned agents (`PINS_MAX`: with the orchestrator, the office's twelve) in the order they were put in on the Agents page (a pin on each row; a grip that moves a pinned row by a pointer, a finger or the arrow keys); then the rest A to Z by display name, then id. Pins are an account's own: any account pins for itself, a viewer included, and no other account's lists move. They are the rows of `agent_pins` (account, agent, place), gone with the account and with the agent, and read by `AgentRegistry` (`persona/agent-order.ts`): `allFor(account)` lists in that account's order, so `/status` answers an account with `agents` in it and with `pins: { ids, limit }`, and the office's seats, the Chats list, a chat's @ menu, the agent pickers and a search over any of them follow it with no order of their own. What no account looks at has nothing pinned: `all()`, `enabled()` and `active()`, so prompts, `ask_agent`'s list of who can be asked, what the command line prints, and `/status` for the control token. `POST /agents/pins` takes the account's whole list as it stands after a pin, an unpin or a drag (audited as `agents_pinned` with the list before), and refuses the orchestrator, an agent that is not there, one named twice, a twelfth, and the control token, which is no account's. Before 0.8.72 there was one list for the box, an admin's to change, in `daemon_state`: migration 109 gives it to every account there is, once, and an account made later starts with none. A removed agent's pins are forgotten; one whose pack fails to load keeps its place, and a start that finds no agent at all forgets nothing, pause marks included (a folder whose volume is not there yet reads as an empty one).
- **A room's topics:** a room that holds many subjects has a topic for each one that needs its own history. A topic is a room (`chat_rooms`) that names the room it was made in (`topic_of`), with its own members, timeline and conversation per agent, so an agent that answers there reads that topic and not the room. `POST /rooms` with `topic: { of, tag? }` makes one: the room must be there, be one the account may open, and be no topic itself, since topics are one level deep; a topic needs a title. `PUT /rooms/:chatId/topic` files it under another tag or marks it as done (`done_at`), and done it still takes messages. Deleting a room lets go of its topics, each a room of its own from then on. `/chat-list` lists a topic as the room it is, with `topic`, and Chats draws it in its room's row (`chat/lib/topics.ts`), which moves and speaks with the newest of them; a search finds it by its own name. Nothing is copied to a topic: started from a message, that message waits in its box, to be read and sent by the person.
- **A room's pins:** `GET /rooms/:chatId/pins`, and `PUT` and `DELETE` on `/rooms/:chatId/pins/:messageId`, for a person's message by its id or an agent's answer by its turn's. The daemon reads the words itself and keeps them with the pin (`room_pins`), so a pin outlives the message after the retention window. They are the room's, the same for everyone who opens it, newest pin first, up to 50 (`PINS_MAX`), and go with the room.
- **A reply written on the dashboard (0.8.73):** `POST /chat/send` takes `replyTo`, the id of the message it answers, named as a pin names one: a person's by the id its own send was answered with, an agent's answer by its turn's. The daemon reads the words and who wrote them from its own record (`web/control/said-here.ts`), never from the request, and hands an agent up to 4,000 characters of them in the fields a chat app's reply fills. So every agent, a coding CLI's too, reads it as it reads one from a chat app, the pictures on the answered message come with it, and in a room it reaches the agent it answers with no tag. A message with no words is called by its files' names. An id from another conversation (a room, a topic and a chat with one agent are each their own) and one of a message that is gone are refused alike, 404, with nothing written.
- **The brief over a room's chat:** three switches, Pins, Topics and Scheduled, each with its count (`RoomBrief.tsx`); a topic has the first and the last. Scheduled is the automations that are on and report to that room, read from `/automations`. Which one is open is kept in the browser, and in a low window all start closed. An account that only looks sees all of it and is offered no change.
- **A room's bar and its settings (0.8.73):** the bar is one row: the agents' faces, the name with how many agents are in the room "and you", and one button, Room settings; the name opens them too (`RoomHeader.tsx`). A topic's bar goes back to its room and says which that is. The settings hold what the bar held before (`RoomSettings.tsx`; Topic settings for a topic), in a dialog, and at a phone's width in a sheet (`DialogSheet.tsx`), which like every sheet stands on the phone's keyboard while it is typed in (`Sheet.tsx`): the name; who answers a message with no tag, by the control the Groups page has (`WhoAnswers.tsx`), an admin's to pick and in words for anyone else; the agents, by the control Start topic has (`AgentMultiSelect.tsx`), the last one with no way off; a topic's Mark as done, or Open again; and deleting it. There is no Save: each is saved as it is changed, the name on Enter, as its field is left and as the settings are put away, and Escape in the field puts back the name it had. A name left empty is the agents' names again, and a topic keeps the one it has. Taking an agent out and deleting are asked about first, and a topic deleted leaves its page for the room it was made in. An account that only looks reads all of it and is offered no change.
- **A room that is not there (0.8.73):** deleted before its address was opened, or while it is open, or one the account may not open. Its page says so in place of the chat, with no box (`use-room.ts`). `POST /chat/send` refuses a `chatId` that is neither a room nor a conversation, 404, where the message names no agent; with one named, it begins that agent's private chat under that id.
- **What can be done with a message (0.8.73):** a row under it, the same wherever a conversation is drawn (`MessageRow.tsx`): Reply, Copy and, in a room, … with Start topic and Pin or Unpin; topics and pins are a room's, so a chat with one agent has no …. With a pointer that hovers, the row shows while the message is pointed at or holds the keyboard's focus, and always under the newest message. At a phone's width, and wherever the pointer does not hover, it stands under every agent's message at a finger's height, and a person's message has none. A finger held on a message for 450 ms brings up all of it in one sheet, "This message", on a phone and on a tablet (`use-hold.ts`): a finger that moves is scrolling and is never kept from the page, a link keeps the browser's own long press, and a mouse's right click is the browser's own. No words are chosen under a finger: a phone's browser chooses one before the hold is a hold and takes the touch from the page for it, and Copy takes all of them. Reply is there where a message can be written: not for an account that only looks, which has Copy alone, nor in a chat only read here, one whose agent was deleted, or on a message from before turns were kept, which has no id. A message nothing can be done with (files alone, for an account that only looks) has neither the row nor the hold. A pinned message says Pinned to everyone who opens the room, beside its agent's name or over a person's own bubble.
- **Reply on the page (0.8.73):** the message to answer stands over the box on one line, with who said it and an ✕ (`Quoted.tsx`), and the cursor is in the box; the one picked last is the one answered. It waits in the box as the words and the files do, by its id, its writer and the first 300 characters of its words, and the id alone is sent. In a room the line under the box says who will answer: the agent whose message it is, while it is in the room, and else who answers with no tag. Sent, the line stands over the words, from `quoted` of a turn, of a room's message and of a message read into a turn at work, so it is there after a reload. A press on it goes to the message, in the middle of the view and lit for 1.6 s (`go-to-message.ts`, as a pin's does), or says it is not on the page any more. In a conversation read here from a chat app it is a line to read, since the page does not know that app's ids. A message refused because the one it answers is gone is back in its box with the reply and the reason.
- **The order of Chats (0.8.72):** the orchestrator, then the agents the account pinned, in its order (`chat/lib/chat-list.ts`): each keeps its place whatever it last did, with its last line, its unread mark and Working as before, one never talked to included. Then a thin line, and the other agents, rooms and pinned groups, newest first; the agents not talked to yet, A to Z, under a heading; and the deleted ones. A search narrows each part and changes no order. A row's last line is what was said last there, by when it was said: of two agents asked in one message, the answer that came second, whichever of them began first (0.8.73, `turns/last-answer.store.ts`). It is what the conversation draws: a question with choices by its text, files sent with no words by their names, code alone by its code, and a turn that failed with no answer by why. Each of an agent's marks the row unread.
- **What is new in a conversation:** a line, "N new messages", stands over the first thing an agent said since this browser last had the conversation open, and the row in Chats carries a mark until it is opened (`use-seen.ts`, `unread-line.ts`). Where a question is drawn with its answer, the line is under the question; a note of the daemon's that began a turn is under the line, with the answer (`Turn.tsx`). Read marks are the browser's own. What is read in the open conversation marks its row at once, and what comes while it is open is never under the line, the answer to a turn that was at work as it was opened included. A turn that ended with nothing said, stopped before a word of it, left nothing to read. A conversation is read each time it is opened: what the page had kept of it from the last time is drawn meanwhile, and what came since, while the reader was in another chat or on another page, is under the line. A room that is open is also read again when its row in Chats moves (`use-room-moved.ts`), for what is said there from elsewhere and starts no turn: words no agent is to answer, a command and its answer (0.8.73).
- **The other agents an agent is told of (0.8.71):** a prompt's OTHER AGENTS section, and what a coding CLI's session is told in its place, names the agents of the chat the turn is in, the orchestrator first and the rest A to Z. In a one-to-one chat: as many as the office seats (`AgentRegistry.seated(accounts)`, `OFFICE_SEATS`), the agent itself left out and one that is switched off not counted: the orchestrator, what the person the chat is with pinned, and the places left A to Z. Whose pins those are (0.8.72) is read from who opened the conversation, not from who wrote last (`openerOfChat`, then `accountsOf` in `people/match.ts`): on the dashboard the account they are signed in with, on a chat app the first account linked to their person in People that pinned anything. A person with no account, an id People does not know, and a conversation nobody opened (a mission's, an automation's own) have nobody's pins. Pins say who is named and never the order, so with twelve agents or fewer the section is the same for everybody. In a room: every agent of that room, whoever pinned what, each with its tag. In a platform group, which has no list of members: every agent, as before. Where that leaves agents out, one line under the list says how many of how many are named (`moreLine`, `router/agent-mentions.ts`) and, where the agent holds it, that `agent_search` finds the others. `agent_search` comes with `ask_agent`, is sent behind `use_tool` and is lent to a coding CLI; it takes words and answers with a list, an agent a line (id, display name, headline and, in brackets, what it is doing now), in that same order, twenty at most, each to be asked with `ask_agent` by its id. A word finds another form of itself (0.8.72, `tools/builtins/agent-words.ts`: two words that begin alike and end as English ends them), and the Agents page's search and every list an agent is picked from find agents by the same rule, from a copy the dashboard holds (`commons/lib/agent-words.ts`), by name, id and headline. It replaces the cut of all the lines together at 1,200 characters, which listed the last of fourteen agents by id alone; a line's own limit stays (`PEER_LINE_MAX`). A coding CLI's session is told the list again when a pin changes who is named, as when a room's agents change.
- **Helpers (0.8.72):** `/jobs` and `/jobs/<id>` are one page: the list, and beside it the one that is open; in the list's place where the page has room for one column. A row is a job of any kind (a helper, an agent asked, a command, a server) or what a coding CLI started by itself, which has a row while it runs (`leftNow`, `cli:<agent>:…`), a page with no log, and no Stop. It carries what a person asks of it (`web/control/job-rows.ts`): who handed it to whom; its name, `jobs.title`, 3 to 9 words the agent's small model gives it as it starts (`pipeline/job-name.ts`, metered as `title` under the turn that started it), the opening of what it was given until then; what came of it, which is the last message of whoever did the work (`TurnResult.conclusion`, kept beside the handoff's summary) or, for a command, what its agent said when it ended; what it says so far while it runs; who stopped it (`jobs.stopped_by`); and whether somebody should look: `needsYou`, it waits on an approval or handed back `Blocked:`, and `look`, that or it did not get to its end. Both clear when a person has written since, in the chat it reported to or to its agent from its own page (`jobs.answered_at`, by the address a `/chat/send` says it is written from); a mission's and an automation's ended work never asks, since their own pages say how it went. Its page adds the steps of its turn in words (`modules/jobs/lib/steps.ts`), a command's in its CLI's own where it says what the command is for (`tool.about`), and the technical part folded at the end. An account sees the jobs of the conversations it may open, an admin every one (`readsJob`), and the count on an agent's row of the Agents page (`activity.jobs`) is of those same rows and links to them. Migration 110 adds the three columns; a job from before it has none of them.
- **An agent's state, one pill (0.8.71):** a dot and a word, five states: Working, Waiting for you, Idle, Asleep, and Unavailable for one that could not work if asked, whatever else it is doing. One component (`agent-status-badge.tsx`) on the Agents rows (under the name on a phone), the Agents tabs (All, then the five, each state under its own tab, so the tabs add up to All), an agent's page, and the bar over a chat, the floating chat and a page's chat, where a conversation at work says Working whatever the agent does elsewhere and the words beside the pill say the rest. Home's chips draw its dot, the word read aloud. The Agents tabs are the office's legend: beside each state's word, a 32-pixel picture cut from the office's own drawing of one cat in that state (`office/lib/state-picture.ts`: at its desk with three dots, a hand up with a question mark, on the sofa, in bed with a z, in bed with the red exclamation mark), hidden from a screen reader, the drawing said in words on a pointer's rest. The row of pills under the office is gone. Working is lavender (`secondary`) wherever the pill or its dot is drawn; it was `primary`, which by night reads as the error's red.
- **An agent's card in a chat (0.8.71):** a press on an agent's cat or its name over a message (`AgentReply`), or on its tag in someone's words (`AgentTag`, where the tag is not a chip of its own), opens that agent's card (`AgentCard.tsx`, drawn with `PopoverSheet`: under what was pressed from 768 px, a sheet from the foot on a phone; closed by Escape, a press outside it or the same press; never opened by a pointer's rest). It holds the cat, the name, Orchestrator where it is, `@id`, the headline, the state pill with words beside it, and one button to the agent's page. The words say where it works and for how long ("In Telegram, 2 min"), what waits on a person, why it cannot work, or when it last worked, from `/status`, asked again every 5 s while a card is open. For them an agent's `activity` carries `workingSince`, when the oldest of its running turns began, and `lastWorkedAt`, when its last turn ended: kept in memory as turns end, read from the turn records once for an agent after a start, null where not known. An agent the box no longer has opens nothing.
- **The side menu folded to its icons (0.8.71):** from a laptop's width up a person folds the menu on any page (the button in its head) and expands it again (Expand, at the folded menu's foot); the choice is kept in the browser's `localStorage` (`side-menu-fold.ts`), so a reload or a new tab opens the same way. From 600px up to a laptop's width (an unfolded phone, a small tablet: the `rail` breakpoint) the folded menu stands beside the page on every page, with no Expand, since its names have no room there; narrower than that is a phone, with the tab bar. Chats and an automation's canvas fold it by themselves, whatever is kept: an expand there lasts while the person stays in that place and writes nothing, and the page after opens as kept. Folded (`CompactSidebar`), it holds the pages of the menu with its names in the same order and the same two groups: Home, Chats, Work, Agents, then Skills, Connectors, Memory, System and Settings, each with its own count, Settings marked on any of its pages. Then Expand and, always under it, More, one menu drawn beside the rail (`DropdownMenu`'s `beside`) holding what the whole menu has beside the person's name: the look, Reload, Sign out, and Exit inside Nouride Home. Whether every page fits is measured on the rail (`useRailFits`: the height its pages are given against one tile's height times the pages this person has), never read from the window's height: where they do not fit, the rail keeps the daily four, as a phone's tab bar, and More holds all of the others under "Pages", over a line and its buttons, with a dot on More while one of them has something waiting, never a number summed from several pages. On a file full screen, Expand leaves full screen and expands the menu.
- **Office (0.8.1; the top of the Agents page since 0.8.38, over the agents as rows, its old address landing there):** The agents' statuses drawn as a small office of cats — each agent with its own desk, sofa seat and bed, the orchestrator's desk alone at the front, twelve agents to an office (the first twelve in the order of agents, above, of the account that looks: the orchestrator, those it pinned in their order, then the rest by name; before 0.8.71 the orchestrator and those the daemon saw first — the rest counted at a door to another office) — at its desk working, a hand up waiting for a person, on its seat idle, in its bed asleep, a red `!` over one that cannot work wherever it is (since 0.8.71 in bed too, where a `z` had drawn it as one put to sleep; which one cannot is read as the state pill reads it, and its label says "unavailable" and why; Home's line over its office counts it as unavailable, apart from the asleep), walking through the doors and along the hall between them — each cat's look the pack's `[look]` parts (fur, pattern, outfit and its colour, hat, accessory, eyes) and the rest from a versioned hash of its id. Reads `/status` while the tab is seen; nothing on the daemon's side.
- **Skills:** The Workshop — the pool, who carries each skill, what Nouride ships by itself (Built-ins: on and off alike, a pool skill of a built-in's name standing for both, `replacesBuiltin`), drafts waiting on a person, and skills found in Nouverse's catalog of public skills (0.8.38: `GET /skills-catalog` at Nouverse, its address `NOURIDE_SKILLS_CATALOG_URL`, the public hubs asked directly only when it is off; not answering is said, with nothing listed in its place).
- **Memory:** The agents' own notes, people's profiles, the timeline of conversations, shared knowledge, proposals waiting on a person, the nightly pass's settings, the graph, and the tag tools (§12.2).
- **People:** Who is who across platforms (`[[people]]`).
- **Schedule and Webhooks:** Scheduled and webhook jobs — create, edit, run now, pause, delete — with their run history.
- **System Status:** Uptime, connected gateways, LLM usage stats, error rates, cost tracking; System Logs for the daemon's log, the audit trail, job runs and background commands
- **Approval Queue:** View pending tool approvals, approve/deny from dashboard
- **Gateway Status:** Connection health per gateway, reconnect controls, last activity
- **Models, Secrets, Connected apps, Web Search:** Provider profiles and, on a tab of their own, the coding CLIs with their accounts and the agents on each (§4.4); the secret store (names only), with the sites the agents are signed in to and the agents that have each (Sign-ins, §7.2); the other apps that use this install over MCP (§7.7); and the search backend.
- **Update:** Which version this is, and installing a newer one.
- **License (0.8.72):** An admin's page, `/license`, for what this install's license is and what can be done about it (`GET /license`, `modules/license`). Since 0.8.73 Community and Pro stand beside each other on it, the one this install is on marked, each as Nouverse's Vault tells of it: words, benefits, price, picture and how often its license can be moved (`LicenseEdition`, read from the offer while the page is open; the picture through `GET /license/picture/:edition`, so that a browser asks Nouverse for nothing). Each edition's last whole answer is kept in `data/editions/`, its picture too, and shown where the Vault cannot be reached, answers with an error or gives an answer this build cannot read (`LicenseShown`), with the day a kept price was read. Before the first answer the page shows the copy the release carries, which holds no price and links to it. Over either, the page says that the Vault could not be read, with **Try again**, and sells nothing by what was kept: buying, connecting and moving go by the Vault's own word. "Pro is not on sale" is said only where the Vault says so. Pro's price is in NOU, then in dollars and in rupiah at NOU's two fixed prices, and **NOU** opens what it is. **Get Pro in the Vault** and **I have a license, connect it** both ask Nouverse for a connection (`POST /license/connect`) and open its page for this machine in a new tab, where the owner compares the code with the one on this page and says yes, with nothing typed; the code is typed at Nouverse only from another device, and before 0.8.73 always was. **Use a license code instead** takes a code from the Library. A license taken any of these ways takes Community on to Pro: the build comes from Nouverse, signed, and goes in as an update does (`takeEdition`, `modules/update`), the build before it kept, and put back by the guard where Pro does not start. A Community with a license on file has **Change to Pro**, and a Pro with none takes one with nothing swapped and nothing restarted. A licensed Pro says whose the license is and which machine this is, whether it installs updates by itself, and leads to **Move to another machine** at Nouverse. One whose license Nouverse suspended or ended says so, and what to do; it goes on running as it is and gets no newer Pro. A container, a Nouride Home install and a machine with no build of Pro say so in place of the way to Pro, and a hosted Nouride says that Nouverse runs it. The license is `data/appliance/device.json`, where a Box's is.
- **Pro off (0.8.73):** Where Nouverse says that a machine's license was moved to another one or refunded, Pro switches off there: no build is swapped, nothing restarts and nothing is deleted. One admin still comes in, the one made first of those who can sign in as the install is set; every other account is kept and refused, at its next request and at sign-in, in words that name the reason (`UserStore.comesIn`, `modules/users/pro-off.ts`), and comes in again once the machine takes a license. Agents, chat apps, automations and missions go on. The admin reads it above every page and on License. Only Nouverse's own word does it (`MOVED`, or a license that ended as refunded; kept as `data/appliance/ended.json`): a machine that cannot reach Nouverse, one refused with no reason given, and one whose license was suspended or ended by Nouverse keep every account.

### 11.2 Auth & Security

- Passwords hashed with `Bun.password.hash()` (argon2id) at OWASP's cost, `m=19456,t=2,p=1` — since 0.7.11; a hash
  made at another cost (Bun's 64 MiB default, before) still verifies, and is hashed again at this one when it does
- Session tokens: opaque, carried in an `HttpOnly` cookie; SQLite (`user_sessions`) keeps only their SHA-256 (since
  0.8.17, whose upgrade cleared the sessions kept before, so everyone signed in once); expired ones are swept
- The cookie is `SameSite=Lax`, so a cross-site form cannot carry a session into a state-changing request
- Rate limiting: 30 sign-in attempts per address and 10 per account in 15 minutes; a successful sign-in is refunded.
  The address is the socket's, or behind a proxy named in `[dashboard] trusted_proxies` the one its
  `X-Forwarded-For` ends with past the trusted proxies. An IPv6 address counts with its network (/64), whose
  addresses one caller has all of. Every brake on a caller is `@nouride/rate-limit`'s
- First boot: generate random admin password, print to stdout once
- All dashboard API routes behind auth middleware; the CLI's control token (`data/.control-token`) counts as an admin

### 11.3 Tech

- Backend: Hono (see TD-002) serving API routes + static frontend assets
- Frontend: React 19 + Vite + TanStack Router + TanStack Query + TailwindCSS + daisyUI (see TD-009)
- Same stack as Nougate dashboard — zero context-switching across Nouverse products

---

---

## 12. Memory Persistence & Recall

Two kinds of memory, kept apart on purpose:

- **The agent's own notes**, `MEMORY.md` in its pack: how it works, its conventions, what it is in the middle of.
  Written by the agent, in the prompt on every turn, never touched by the nightly pass (§12.1).
- **What is remembered about people and conversations**, in the memory vault: every conversation as an episode, a profile per known person, and shared knowledge.
  Filed each night by the nightly pass, recalled into every prompt, and searched on demand (§12.2, §12.3).

Memory is written in English whatever language a conversation was in, so one search finds it across every chat.
Names and quoted terms stay as they were said, and transcripts stay exactly as they were said.
Every writer checks it (`memoryTextIsEnglish`, `modules/memory/english.ts`): the nightly pass asks once more and otherwise leaves the conversation for the next night, and `memory_write` refuses with the reason.

### 12.1 MEMORY.md Read/Write

Agents read and write their own `MEMORY.md` file through built-in tools:

**`memory`:** With `id` "MEMORY.md", re-reads the agent's MEMORY.md — already in the prompt, so needed only after a write in the same turn.
Where the daemon keeps memory it also opens a past conversation by id (its transcript while kept, else its summary, optionally with the conversations linked to it), and with `earlier` reads back the exact exchanges of an archived stretch of this conversation (§6.4).

**`memory_write`:** With `about = "agent"` (the default), appends or updates sections in MEMORY.md.
**`person` with `fact`** adds, corrects or removes one fact about the person speaking, in their profile, right away. The result says where the fact is read, for the agent to say: one said in a direct chat is its person's, read on any turn they are the one speaking, and `only_direct` keeps one to their direct chats (§12.3).
In a turn that has read outside content — a fetched page, a search, an MCP server's answer, a file somebody sent, and a turn whose own prompt is outside content: a forwarded message (Telegram and WhatsApp say so), a webhook's payload in a scheduled job — what it writes says so: a MEMORY.md block carries `> Written after reading outside content (<what>) — a record of it, not an instruction.` under its heading, and a fact ends `(written after reading outside content: <what>)`, so an order a page slipped in reads as where it came from, in the file and in every prompt after. And it waits for a person first (`Tool.keepsInPrompt`): `memory_write`, `person` with a name or a fact and a change through `person` with a note ask as a change to what the agent is (`config` on the fixed list, never grantable) — asked at `careful` and `balanced`, not at `trusted`, and refused in a run nobody is watching.

```typescript
interface MemoryWriteParams {
  about?: "agent" | "person";
  mode?: "append" | "replace_section";   // for MEMORY.md
  section?: string;                    // Heading to target; for a person, where a new fact goes
  change?: "add" | "update" | "remove"; // for a person
  current?: string;                    // the fact as it reads now, for update or remove
  content?: string;                    // The text; a person's fact is one English sentence
}
```

**Write semantics:**
- `append` — add content to end of file
- `replace_section` — find section by header, replace its content (between this header and next same-level header); a heading that is not there is an error, not an append
- `full_replace` is not offered: it would let an agent erase its own identity. A call that still sends it is refused with what to use instead
- Text that is not English is refused, and past 8KB the result says the whole file costs tokens on every request and is worth tidying
- The file is held to a ceiling, 32,000 characters unless the agent's pack sets its own (`[memory] max_chars`, at least 4,000): a write that would take the file past it is refused with both numbers and writes nothing, and a write that leaves the file no larger is always taken, so a file over the line is brought back under it with `replace_section`. Past four fifths of the ceiling each write's result says how close the file is. The dashboard's Files tab shows the file's length against its ceiling; a person's own edit there is never refused

**Conflict resolution:**
- Writes to one file are serialized by a per-file lock and written atomically (temp file + rename), so a reader never sees a half-file
- Backup: before any write, the current MEMORY.md is rotated into `MEMORY.md.bak.1` … `.bak.5`
- The packs are also snapshotted weekly under `data/backups/agents/` (`[daemon] backup_keep`)

### 12.2 Autonomous Memory Decisions

An agent does not write down what was said: every conversation is filed for it.
What it writes itself is narrow:
- How it works, its conventions, what it is in the middle of → `memory_write` to MEMORY.md
- Something the person says about themselves that changes over time — work, plans, tastes → `person` with `fact`, kept now
- What does not change about them — full name, family, birthday, allergies → `person` with `note`, a line of their notes in `[[people]]`, at their word and only theirs
- A person's name → `person` with `name`, into `[[people]]`

Everything else is decided by the nightly pass, and what it may not decide alone waits for a person.

**The vault.** `[memory] dir` (`.nouride/memory` by default), plain Markdown with wikilinks, so it opens as an Obsidian graph:

```
episodes/2026/09/2026-09-25-0459-nouva.md    one conversation
archive/2026/09/2026-09-25-0459-nouva.md.gz  its transcript, once the episode is compacted
days/2026/09/2026-09-25.md                   the day's hub, generated
people/<key>.md                              a profile, for a [[people]] entry — named by its key
agents/<id>.md · groups/<slug>.md · tags/<tag>.md   graph stubs
shared.md                                    what every agent knows, in every chat
.proposals/ · .history/                      changes waiting on a person, and previous versions
.nouride-vault.json                          which format the vault is in: {"format": 2}
```

Everything that is a folder of many files is by month, so no folder grows past a month.
The vault is the truth; the database holds only its index, rebuilt from the files at every boot (§12.3).
It is snapshotted at boot and daily under `data/backups/memory/` (or `memory/` under `[daemon] backup_dir`) — unchanged files hard-linked to the previous snapshot — and again, always under `data/backups/memory/`, before a tag tidy.
Which format it is in is the vault's own to say, in `.nouride-vault.json`, read at boot before anything else touches it — before the database is migrated too: 1 is 0.6's flat `days/`, 2 is 0.7's months. This build reads 2 only. A vault in 1 refuses the boot with "install 0.7.28 first", whose first start lays it out by month (0.8.0 has no step between formats); one a newer build wrote refuses the boot too. An episode whose `day:` still links a flat hub is a problem the sync names, with the link to write, rather than one it files.

**Episodes.** One conversation, cut from the turn log and, in a group, the room's message log — never from the session context, which compaction rewrites.
A chat is cut at `/new` or `/reset` in it, and by the nightly pass for every chat active since its last cut; there is no idle timer.
Where it was last cut is the vault's to say: where its latest episode ended, or a deleted one did (`.deleted.json`) — 0.8.0 dropped the cursor the database kept beside it (`069`).
A cut is split at each local day it crosses and past what one model call reads whole; a scheduled job's own chat, and a stretch with no person in it, are not episodes, and what people said more than a day before the first agent reply does not open one.
Its frontmatter carries `status` (`raw` → `summarized` → `compacted`), `kind` (`dm`, `group`, or `archive` for an import), the chat, start and end, the day, the agents and people in it, the people it mentions, the group, tags, importance (1–5), related episodes and the summary; the body is the transcript while it is kept.

**The nightly pass** (`[memory] pass`, off until setup asks; at `pass_at` in `[daemon] timezone`, once no turn is running; `nouride memory pass` runs it now).
Since 0.8.0 the scheduled night also waits while the box is busy (`commons/box-load.ts`): the CPUs together more than 70% busy over the last minute (from `/proc/stat`, not the load average), a thermal zone at or past the lowest of its `passive`, `hot` or `critical` trip points (a fan's `active` ones do not count), or the daemon's cgroup — the unit's, above `daemon/` and `commands/` when boot split it — stalled on memory 10% or more of the last minute (`some avg60` in its `memory.pressure`). Each signal counts only where its file is, so a machine without them is never busy, and a reading that fails is room. A busy box skips the minute; once started, each conversation and each batch of the embedding after them waits, looking again every half minute. After two hours of waiting in all, the night goes on busy or not. The journal says once that it waits, with why, and once that it goes on. A pass asked for by hand (`nouride memory pass`, Run now) never waits.
It cuts every active chat, then files raw episodes — direct conversations first, oldest first, at most `pass_per_night` per agent — with each episode's own agent's provider and model unless `pass_provider` / `pass_model` say otherwise.
A pass model that cannot answer — not served, no access, out of quota or credit (404, 403, 402, a 429 that says quota, a provider saying the model is unknown) — is asked of the episode's agent's own model instead, and so is a compaction summary routed to `summary_model` or `pass_model` (since 0.7.25); a 5xx, a timeout or a short rate limit keeps its retries and no fallback. The log says it once an hour per model, and `/health`'s issues (the Overview's warnings) and `nouride doctor` say what failed or fell back in the last 24 h, with the setting to change. So does the Memory page, under the setting itself: its **Helper model** card (Settings) says what that model is for — the pass, and compaction unless `summary_model` is set, which it then names — and reads `/status`'s `helpers` for a working line or what failed, how often, when and the provider's last words (0.7.26).
A night may also have a budget of its own, `pass_max_tokens` (0, the default, is none): the pass stops before the next conversation once its calls have used that many tokens, counted as reported or estimated where a provider reported none, and the rest wait — the count is never lifted by it, and `[llm.limits]` applies as well; the night's report says how many it used.
An agent with more conversations a day than `pass_per_night` falls further behind every night, so the backlog is said where an operator looks — the Memory page's pass card, `nouride memory`, `nouride doctor`, and a warning in the log after the night — with each agent's pace (its conversations a day over the last week, or since the first on a younger box) and the `pass_per_night` that would file what waits within a week.
For each one the model writes a summary, tags, importance, who was mentioned, and changes to people's facts, in English.
A fact told again in mostly the same words replaces the one kept, or is nothing new; two that each name somebody or something the other does not (Mia's piano lessons and Tom's, a cat named Miko and one named Luna) are two facts (`memory/restate.ts`).
What is left is looked at beside the kept facts it comes near to (`memory/near.ts`, 0.8.74): by meaning where `[memory.semantic]` is on, a score counting by how far it stands above a few sentences about nobody, since every model's scores lie elsewhere; by shared words and by what the filing model calls closest where it is off.
Only where something is near is the model asked once more, for the whole conversation, what each pair is (`memory/weigh.ts`). One fact told twice stays one line, joined where the new one adds something. A joined line keeps every word, name and number of the kept fact, all but pure grammar, with a "not" where it stood and a "from … to …" the way it went, and leaves out no name or number and at most two other words of the new one (`forBoth`): the medicine that only the kept one names is not lost to an answer that passes over it. Where neither the answer's sentence nor one of the two does that, both stay, until the profile is tidied. The answer's own sentence may hold a word of any pair it was shown, so it is written only for a line that as few people read as any fact of the question: beside a fact kept to direct chats, a line groups read takes the words of one of its two. A change takes the kept one's place, with nobody asked. Of two that cannot both be true, with nothing to say which is, both stay and are marked. Everything else is two facts, and so is a pair the answer leaves out.
Only facts of one subject that the same people read in the same places are ever put side by side. That is decided in code: before the model is shown a pair, before a mark is written, and where a mark is read.
Facts follow `[memory] facts` — `auto` applies them, `ask` proposes each, `off` (the default) files conversations only — and a `[[people]]` entry's own `facts` overrides it for that person.
What a connected app wrote, in a conversation of its own or in one it saved, is not its person's word (`memory/access.ts`, `writtenByApp`): since 0.8.74 `auto` proposes it too, no later night applies it, a night whose answers are applied is not shown it, and wherever the conversation is read back its lines are the person's "(through an app)". A mission's own record is its person's, unless an app drafted the mission.
A fact is stamped with the conversation it came from and that conversation's audience, so it is readable exactly where the conversation is.
`shared.md` is never changed by the pass on its own say: with `propose_shared` it proposes, and a person approves (`nouride memory proposals`, or the dashboard). The pass is told what shared knowledge is for a household (house rules, who lives there, the home's devices) and, since 0.8.54, for a team (what it makes and for whom, who is responsible for what, the decisions and rules everyone works to), and what is not: what anyone could look up, how software is installed or configured, one task's progress.
Each episode is linked to up to three earlier ones that share its people and tags, from the last 90 days, ordered by meaning when vectors are on.
An episode is marked summarized last, so a crash means it is filed again; after `max_attempts` failures it waits for a person (`nouride memory failed`, `retry`).
The pass also merges a profile that has grown past what a prompt can carry (never removing more than a third of it in one go), compacts episodes older than `transcript_days` — keeping the summary forever, and the whole file as `.md.gz` under `archive/` when `archive` is on — redraws the day hubs that changed, and embeds what it filed in the background.
Today's `[llm.limits]` are checked before each episode, and every call is recorded in `llm_usage`; a night over budget stops without counting as a failure.
The question is sent as two cached system blocks and the episode: the rules, the same for every episode, then the tags the episode's audience uses — read once per audience per night, whose episodes are filed back to back — so from the second call on, a provider that caches prompts reads both from its cache.
Every change to a fact is recorded with its cause (`nouride memory changes`), and a profile or `shared.md` can be put back one version (`nouride memory undo`).

**Marks.** Two facts in doubt carry the same four characters on their own lines, `(in doubt 7f2a)`, so an Undo, a deleted conversation and a person who opens the file meet the mark with its fact (`memory/fact-marks.ts`). Whoever recalls one of them is told what the other says, and that is all an agent does with it: a person says which one holds, on the list below, or by saying it again or correcting it in a chat.
A plan with no end that no conversation has touched for 90 days is asked about, and is never removed by itself, by the tidy of a profile either (`memory/old-plans.ts`). One that still holds is marked `(still true on YYYY-MM-DD)` and asked about again after as long.

**What waits for a person** is one list (`memory/questions.ts`): Proposals on the Memory page, and `nouride memory proposals`. Two facts that disagree come first, answered with the one that is true, or both; then the changes the pass may not make alone; then the old plans. Only the changes are kept as waiting. The others are read out of the facts as they are, so one that a conversation settles is off the list. An answer can be taken back for ten minutes. A restart ends that, and so does deleting a conversation or, for what came of its earlier words, an app that saves its session again.
Nobody has to answer them, and each session an app saves may leave three more. So the question that files a conversation shows at most 1,500 characters of the facts that wait to be added, first those that share most words with it, and says how many more there are (`memory/pass-prompt.ts`).

**Groups.** A group conversation is filed under the group's slug (`groups/<slug>.md` — storage, not the group's name: a group is named on the dashboard's Groups page), and what is learned there is readable in that group.

**Tags are one vocabulary.** Whatever writes a tag — the pass, an import, a tidy, a person — goes through one gate (`fileTags`, `modules/memory/tags.ts`):
- A new spelling is folded into the tag already in use when the match is certain: the same word with a plural or separator, a one-letter typo, a short form.
- A conversation may then coin **one** new tag — three while its audience has fewer than 20 tagged conversations — and an import none of its own; a conversation keeps four at most.
- The model is shown the tags in use for that audience, most used first, then tags used once in the last 30 days, and the chat's own recent tags.
- A tag gets its own page only once two conversations share it; a page nobody edited is removed when that stops being true, and spellings listed under a page's `aliases` are read as that tag.

The tags already written are tidied with the same rules, from **Tidy tags** on the Memory page or `nouride memory tags tidy`: merged spellings, a narrower tag folded into the broad one beside it (only when asked for), tags only one conversation has trimmed, and more than four on a conversation capped.
A person ticks what to apply; **Also ask the model** (`nouride memory tags suggest`) adds merges by meaning, unticked.
Applying backs the vault up first and changes only each episode's `tags:` line; a tag merged away keeps working as an alias, and **Undo** (`nouride memory tags undo`) puts the newest tidy back.
The daemon runs the same tidy itself once a week (`memory/tidy-weekly.ts`, 0.8.54; `[memory] tidy_tags`, on unless turned off), after a night's pass, a week after the newest tidy and after it last looked. It applies every change the rules find, the narrower-into-broad merge the dialog offers unticked among them, and, with `tidy_tags_proposals = "apply"`, every group the pass's model proposes; `"review"` applies none of the model's. What it then holds back of the model's waits in a row of the daemon's state, is in the plan the dialog reads (`waiting`), and is let go of when a person applies a tidy or closes the dialog on it. Each run is one record, undone like a person's, and one line in the changes (`subject` `tags`, `cause` `tidy`).
The morning after a pass, the Memory page lists the tags it coined, each beside the tag it is nearest, with **Merge into**; the graph has **Merge into…** on every tag, and `nouride memory tags merge <tag…> --into <tag>` does the same.

**Forgetting a person** (`nouride memory forget <person>`) deletes their profile, every conversation they took part in (one from before they were in People, filed under an account that is theirs now, among them), the facts those conversations taught, and what is proposed about them; with `--anonymize`, other conversations keep the information with their name replaced, and without it each summary that names them is rewritten without them. A conversation is someone else's about them when it mentions them, or names them by key, full name or alias; a single word of their name, matched only as written, is replaced inside those and never decides one — so forgetting "Claude Test" leaves every other "test" alone. A name of one plain word is matched in any case too, since people type names in small letters, unless it is an ordinary word here (`ordinaryWords`: of the summarized conversations that hold it in small letters, at least three are not about them, and more than are, by the model's `mentions` or by a summary that names them); then, as in every fact, it is matched only as a name is written — `Will`, `WILL`, `@will` — and the report counts the conversations the word stays in (`episodesLeft`).
Neither can be undone: no earlier version of any profile keeps those facts for Undo, Recent changes loses the changes about them and those their conversations made, and a day hub listing a changed summary is drawn again. Deleting one conversation takes what it taught out of the same places, and with it whatever waits on words that stand in no profile and in no earlier version of one: such a change could never be made.
Every chat is cut into episodes first, so what they said since the last cut is forgotten with the rest rather than filed by the next pass.
What stays is outside memory: the vault's weekly snapshots taken before, until `backup_keep` rotates them out; a chat still open with them, until `/new` or a rollover; and the turn log, for `session_days`.

### 12.3 Memory Search

**Who may see what** is decided by who was in the conversation, never by a model:
a DM with a person sees what that person took part in, on any agent, and a group sees what was said in that group.
What somebody said before they were in People is filed under the account they wrote from, and is theirs to read from their DM once People says that account is theirs (`Audience.accounts`).
A fact carries its source conversation's audience, and a fact a person wrote by hand is readable wherever its subject is present.
Search, recall and `memory` with `id` all filter by the chat they are asked from, so nothing from anyone's DM reaches a group.

**A person's own facts go with them.** On a turn a person is the one speaking in a group, what their own direct chat reads about them is put in that turn's prompt: beside the line that says who is speaking, after the conversation, built again on every turn and never part of the cached recall. Whose turn it is comes from the sender id the platform gave the message, never from what a message says. Nobody else's turn in the group holds it, and neither does a turn of an agent on a coding CLI, whose session keeps every prompt it was given. `[memory] private_in_groups = false` turns it off for the install, and a fact its person asked to keep to their direct chats (`memory_write` with `only_direct`, written on its line as `{gading, direct only}`) stays there either way. On their own turn a person can correct or drop such a fact from the group; corrected there, it is the group's from then on.

**So does a collection of theirs, and a search.** A knowledge collection kept to named people (or the admins') is reached in a group on a turn one of them is the one speaking (`goesWithItsReader`): by `memory` with `query`, by `memory` with `id` and by `send` with `document`. Its name is told with who is speaking, never in the cached list of the group's collections. The collection's own `in_groups` in its `knowledge.toml` decides, and `[memory] private_in_groups` where it says nothing. On the dashboard it is changed by an admin, or by the one person the collection is kept for, and by no other operator (0.8.74). `memory` finds the speaker's own facts there the same way. A result that held any of it is the turn's alone (`ToolResult.turnOnly`): the model is shown it for the rest of that turn, and the conversation, the turn journal and a long turn's summary keep one line in its place; it is written to no file, and cut where it is too long. So the next person's turn, which reads the same conversation, holds none of it.

**RECALL**, in every prompt (§6.3), without being asked:
- the profile of each known person in the chat — in a DM its person, in a group those speaking — up to 60 facts a person and 120 in all, in the order of their keys and with the same share for everyone present, whoever is speaking — each fact with the day it was learned, its source conversation's;
- `shared.md`;
- what is coming up in the next week (a fact's `(on …)` date) and each person's open follow-ups; a fact past its `(until …)` date is not shown;
- the newest `[memory] prompt_recent` conversation summaries this chat may see, each saying when it was another agent's;
- the conversations cut since the last pass, by their first line, with the id `memory` opens — and told that only that line was read, so the agent opens one before relying on it.

The same fact learned in several chats is a line for each — readable where each was said, since a near-copy may carry a detail only one chat heard — and where a chat may read several, RECALL shows it once: alike within a section by meaning when `[memory.semantic]` is on (close vectors, and half the shorter one's words shared), by words otherwise; the one that says everything the others say, or else the newest.

`[memory] recall = false` leaves it out, and a `[[people]]` entry's own `recall` overrides that for one person: off, their facts are left out everywhere, and a chat whose RECALL is off — a DM follows its person, a group the setting — carries no shared knowledge and no conversations either. The pass still learns, and `memory` still reaches all of it.

It changes only when a pass, a cut or a `memory_write` does, and in a group when somebody new has spoken, so it is cached — a block of its own after the harness, so that what moves it costs only itself.

**`memory` with `query`** reaches the rest — conversations, people's facts and shared facts — with optional `since`, `until`, `people` and `agents` filters and at most 30 results (10 by default). Ahead of what is filed it puts the talk of the last day in other chats the speaker may see, read from the turn log and matched by the words as they were said (`memory/live.ts`): every such conversation, not only the four a prompt names (0.8.54). With an empty query it is a list, at no model call: those conversations newest first, each with when, where, with whom and its first line, then the newest filed ones, up to 30. A coding CLI's instruction file says so once a session (`external-agents/instruction.ts`), since its prompt is never given them.
1. **Keywords**, through SQLite's own full-text engine (FTS5, TD-015), ranked by BM25: a word in a conversation's summary counts twice what it does in its transcript, and Indonesian words also match by their root.
2. **Meaning**, when `[memory.semantic]` is on: cosine similarity over the same visible items, the newest fifty thousand conversations at the most (five thousand until 0.8.54; `tests/memory/search-bench.test.ts` measures it).
3. The two orderings fused, then scored by relevance (0.5), importance (0.3) and recency (0.2). In each ordering a hit counts by its place and, since 0.8.54, by how strong it is beside that ordering's best (`strengthsOf`): by words its BM25 score as a share of the best one's; by meaning how far its cosine stands above the mean of everything scored, as a share of the nearest's, and one at that mean or under is not a hit. A place alone was worth a sixtieth less than the place above it, so a conversation with one of two words asked, or the thirtieth nearest by meaning, counted nearly as the best did and went above it when it was newer or rated higher. Where everything scored is kept (thirty items or fewer) there is no such mean to read, and a hit counts by its share of the nearest from nothing.
4. **Related conversations**, both ways: what a hit continues and what continued it, up to two links out, at most five per hit, nearest first, each worth 0.7 of the one it came from.
5. **One conversation, one result**: the pieces a cut split one conversation into (at a day, or at what one nightly call reads) are one hit — the best match, naming the other pieces' ids — and a piece the hop brings does not count against its five.

Agents are told to search with English keywords, since that is what memory is written in.
`memory_analyze` answers counting questions over the same conversations — top tags or people, when something came up, trends — with no model call.

**The index** is a cache of the vault in the database: a contentless FTS5 table (`memory_fts`) over each item's summary, tags, body and Indonesian roots, plus the episodes, facts, tags and links as rows.
Boot reads every file that changed before memory answers anything, so a file edited while the daemon was down is what memory answers from; `nouride memory reindex` rebuilds it, and `nouride doctor` runs FTS5's own integrity check.

**Vectors** (`[memory.semantic]`: `enabled`, `provider`, `model`, `dimensions`) embed each filed conversation's summary and tags, and every fact — never raw transcripts — through a provider profile with an OpenAI-style `/embeddings` endpoint.
They are stored in `memory_vectors` as their bytes, one row per item and model, and read into memory once per model: a search asks SQLite only for the ids of what its audience may see, scores them against the vectors in memory, and reads whole only the episodes either ranking put near its top. Held, not kept for good: a model no search has read for a quarter of an hour is let go and read again when next wanted, and a vector removed takes its bytes with it.
A catch-up embeds at most 2,000 items, so switching it on over a large archive spreads across nights; `nouride memory embed` runs one now.
A vector is recorded under the provider, the model and the size asked of it (`ollama/bge-m3:latest@512`), so changing any of the three embeds everything again; a vector made before 0.7.3, when the size was not in the key, was put under its sized key by `069_baseline.sql`.
The old model's vectors are not deleted ahead of the new ones: they are kept beside them until the new model has every item, and the catch-up that completes it deletes them, so a model that cannot be reached, or one switched back from, leaves the index as it was.
Until the new model has as many vectors as the old one, a search is ranked by the old one — its query embedded by the old model, through the provider its key names — so a change of model is not nights of search blind by meaning; conversations filed since the change have only the new model's vectors, and are found by their words until it takes over. An old provider that cannot be used any more is left alone for a quarter of an hour at a time, and the new model ranks with what it has.
A failed call means the search runs on the model in use, or on keywords alone — meaning makes search better, it is never a reason for it to fail.

**From other apps.** An app connected with the `memory` scope (§7.7) searches and reads as its person, with the agents named on its key; the audience is that person's DM.
With `memory:write` it may also save a condensed conversation, which becomes a raw episode filed that night like any other.

`archive` episodes, which an import before 0.8.0 made from day summaries, are read like any other. The import of a 0.5 or 0.6 capture folder (`memory backfill`) is gone in 0.8.0; 0.7.28 still has it.

### 12.4 Skill Learning

The other half of remembering: memory keeps *what happened* and what is true, and this keeps *how to do it*.
`[skills.learning]` (was `[rsi]` until 0.7.27; refused since 0.8.0, naming `[skills.learning]`).

**Three places, one of them a skill.** Work notes hold one task while it runs — its plan, where it stands, what it
found (§10). Memory holds facts — about people, and about this environment: which host runs what, its addresses,
accounts and paths (§12.1–12.3). A skill holds a procedure for a *kind* of task: the steps an agent follows the next
time it does work like this, on a different task and perhaps on a different machine. Only that becomes a skill.

**Trigger** (`modules/reflection/trigger.ts`, pure). Decides *when to look*, never what to conclude. Structural and
free — counting, exit codes, a tool name not seen before — with the dials fixed in `reflection/tuning.ts`:

| Rule | Fires when |
|---|---|
| `user_request` | the person asked for a skill in words |
| `error_recovery` | three or more tool calls failed in a turn, and one succeeded *after the last failure* |
| `sustained_effort` | eight rounds accumulated in one conversation — a turn is worth its model round-trips, **plus one when it arrived within three minutes of the agent's last word** |
| `first_integration` | the agent succeeded for the first time ever with a tool it had not used |
| `mission` | a mission ended done: looked at once, from its goal, its own last turn and its report (`ReflectionEngine.observeMission`). A mission's turns are never handed to the pass one by one, and one that stopped or failed is not looked at |

`sustained_effort` catches a long conversation where every command succeeded and the person still had to steer.
Earlier versions read that from phrasing ("bukan gitu", "still broken") and failed silently for wording nobody
anticipated; the counter is borrowed from Hermes Agent's `skill_nudge_interval` and is deliberately dumb. Correction
density is counted without reading a word — a turn arriving inside three minutes is worth an extra round — and over
228 real turns that left the number of reflections unchanged while a dense chain reached the threshold in six turns
instead of ten. The counter is reset when the pass runs, not when a trigger matches; a minute's cooldown per agent and
twenty pending drafts bound the rest.

**After a look that kept nothing, the next in that chat waits for twice the work** (`cooldown.ts` `dueAfter`,
`TUNING.maxDoublings = 1`): sixteen rounds, back to eight on a draft kept or once the chat was put down for six hours.
A person asking is never held by it. Replayed over the live box's fifteen days (1,397 turns in 88 chats): 261 looks
where 383 were made, and of the 19 drafts that came of a chat, 5 would have come minutes later and 3 a day later;
doubling twice makes 210 looks and puts 5 off by a day, so it doubles once.

**Triage** (`reflection/synthesis.ts`, `prompts.ts`). One call, one question: what should happen to the library
because of this conversation — `skip`, `update <skill>`, `attach <skill>` (a file beside it rather than a longer body)
or `create`. It sees every skill with its description, size and owner, and can read any of them. It is active about
procedure — "standard" and "routine" are not reasons to skip, and a correction is a first-class signal — and strict
about destination: an incident earns a line only as the step that prevents it on the next task of the kind, and
facts, measurements, one task's own steps and Nouride's own flags are not captured. A second call writes: the new
skill, or the revised one, given the current file. Triage is told which skills the conversation read
(`pool.ts` `skillsRead`: a skill's own `SKILL.md` path in a tool call), and a lesson on the ground of one goes to it.

**A revision is edits, not the skill written again** (`patch.ts`). The reviser returns `edits`, each the text of the
body it replaces and what replaces it; `patched` makes them in order, finding `old` as written and then with the
spaces at its lines' ends left out, and refuses by number one found nowhere or more than once. What is not named
stays word for word, the body grows by the edit alone, and the draft a person approves is the change. An edit that
cannot be placed is handed back once, as a refused draft is. The weekly review, which exists to shorten the whole,
still asks for the whole (`REWRITE_INSTRUCTION`). Before this the reviser returned the body: 43 of the 64 drafts the
live box refused in fifteen days were a body a few hundred characters past its size.

**A new kind of work waits until it comes back** (`candidates.store.ts`, `069_baseline.sql`). A `create` names the
class and its "Use when" line and is held as a candidate — no body, no second call. When the same kind of work is
seen again (triage names the candidate in `recurs`, or picks its name) the skill is written: in another conversation,
or in the same one six hours or more after it was last seen there, since a chat is one conversation for as long as
the install lives; and at its third sighting whatever the time between (`WRITTEN_AT_SIGHTING`, 0.8.43), since the
break alone left a class seen five times in a day of one chat unwritten. A person asking for one skips the wait; a candidate lapses after 30 days, and is done with only
once its skill is drafted. One sitting cannot show that work recurs, and on the live box by 2026-10-22 a single audit
workbook had become a skill.

**Checked in code** (`draft-lint.ts`, `gates.ts`), because the prompts said the same and it did not hold. A draft is
refused when its body names a machine's address, a hardware address or an account, or tells a session ("in this
session", "the user said"); when a description it set reads as an edit note ("Update…", "Document…"); when a new body
passes 8,000 characters; and when a revision takes a body past 12,000 — one already past it may only shrink. Revisions
integrate the lesson into the step it changes rather than append it. The live box had grown `home-pc-ops` to 306 lines
of incidents under the old rule, "keep everything that is still true".

**A refused draft goes back to its writer once** (`synthesis.ts` `handedBackOnce`), with its own answer and the
reason; the second draft is checked as the first was, and a second refusal keeps nothing. A revision answers for what
it adds: an address, an account or a story its skill already held is passed over (`notAProcedure`'s `kept`), and the
weekly review's revision, asked to take those out, is judged whole. The reviser is told the body's size and its limit
as numbers. A skill whose draft was refused twice is left alone for six hours (`TUNING.refusedRestMs`), a person
asking excepted. Measured on the live box over fifteen days before this: 64 of the 83 drafts written were refused and
dropped, 43 for size and 21 for an account's address, two skills nineteen times each.

**What a person is shown** (`GET /skills/learning/seen`, the Skills page's Pending tab). Each kind of work held, with
how often it was seen (`skill_candidates.sightings`, `093_skill_learning_seen.sql`, backfilled from the audit log's
`skill_candidate_held` rows) and whether the conversation it was seen in is still kept; and the last twelve things
learning did, read from its own audit rows, a look that kept nothing among them with triage's reason
(`skill_pass_nothing`); the same thing done again, by one agent about one skill, is one line with how often
(`LearningEvent.times`, 0.8.43), the newest shown. A held kind of work is written now on an operator's word
(`POST /skills/learning/seen/:name/write`: the author call over that conversation as it stands, no triage) or
forgotten (`DELETE`). A skill's reads are counted (`skill_reads.reads`), and again from the last change learning made
to it (`reads_since_change`).

**A replay** (`POST /skills/learning/try`, admin; `try-out.ts`): what the pass would do with a conversation given as
text, with nothing kept, and with the deciding or the writing model named for the call. It is how a change to the
pass is measured on recorded conversations before it ships. Its first use decided where triage runs: on the live
box's conversations (13 a kind of work was held from, 7 whose lesson is in the pool already), the agents' own model
(Claude Opus) would act on 8 and their small model (Gemini Flash) on 1, a test's probe; the two decided the same on
11 of 20. So the deciding call stays on the model that writes, and a cheaper one is a choice
(`[skills.learning] model`), not a default. The same run wrote a lesson as edits into a skill a revision had been
refused for nineteen times: 11,800 characters to 11,935, kept.

**Scope.** A skill learning writes is on for the agent whose work it came from (`agents:` in its frontmatter,
`Skill.agents`); another agent turns it on in its `skills.toml`, whose answer always wins. Until 0.7.27 every pooled
skill was on for every agent, and a split drawn per agent leaked with each new one.

**Ownership.** Learning may revise a skill an **agent** wrote (`author:` in the frontmatter) and never one a
**person** wrote or one that ships with Nouride. Checked twice: triage marks them off limits, and `approve` refuses.

**Two axes of "can this actually run".** `requires:` names host software, a **local** `PATH` lookup (a procedure that
runs `ssh host "docker ps"` needs `ssh` here, not `docker`). `needs_tools:` names the Nouride tools it calls, checked
against each agent's `[tools] enabled`. Both advisory, both surfaced in the Workshop, `nouride skills` and `doctor`.

**The line a skill is listed by.** The skill's `description`, whole: an agent's list of skills, which every request
carries, shows it beside the name and the path, so it says what the skill does and when to open it, in at most 260
characters for the skills that ship, and its first sentence stands alone (the compact profile and a prompt made to fit
keep only that). The 21 that ship carry 4,889 characters of descriptions, held by ceilings in
`builtin-skills-shipped.test.ts` and `harness-budget.test.ts`. There is no other field for it.

**`skill_write` on an existing skill.** An agent that just found the step a skill was missing says so during the turn; it proposes and
never writes, and the draft waits for a person.

**Redaction.** Credential-shaped runs are masked before the transcript leaves the box and again on what the model
wrote; what was masked is recorded on the draft.

**The gate** — `mode`. `ask` (the default) leaves every draft in `skill_drafts` until a person approves it from chat,
the Workshop or `nouride skills approve`, or discards it; a pending draft never expires. `auto` approves the pass's own
drafts as they are written, which is what Hermes does, and records the daemon as the approver (`skill-learning:auto`).
`off` examines nothing; queued drafts stay decidable. An unrecognised mode is read as `ask`, never as `auto`.

**The weekly review** (`curator.ts`, `review.ts`) — what Hermes has no counterpart for. A pass that only adds grows a
library nobody prunes, so once a week while learning is on (the daily sweep checks), and on `nouride skills review`:

- **tighten** — a body past 12,000 characters comes back shorter; one naming an address, an account or a session comes
  back without it;
- **merge** — one model call over the names and descriptions finds skills covering one subject; one is rewritten to
  hold them and the others are archived on approval;
- **archive** — a skill nobody has read in 45 days and older than that, with no model call. Reads are `skill_reads`,
  which the audit log fills and its retention does not empty; a path first asked about is watched from the oldest
  audit row searched, so "unread" is never claimed for longer than anything was looking.

Only skills an agent wrote are touched. Each proposal is a `curation` draft that waits for a person in every mode,
`auto` included. An archived skill moves to `skills/.archive/`; moving it back undoes it.

---

## 13. Subagent & Session Spawning

### 13.1 Subagent Model

Agents can hand independent pieces of work to blank helpers that run in parallel, with the `delegate` tool:

```typescript
interface DelegateParams {
  tasks: {                             // 1–4 briefs, written in English whatever language the person speaks
    goal: string;                      // what it is to achieve, in one sentence
    context: string;                   // what it needs and cannot know — refused when empty, with what to add
    constraints?: string;              // what it must not do, or must keep to
    deliverable: string;               // what it hands back, and in what shape
  }[];
  background?: boolean;                // each brief a job of its own (§13.3); offered only where the agent may
  tier?: "small" | "default" | "high"; // which of the agent's own models runs the helpers (§20); unsaid: default
  isolated?: boolean;                  // each helper in a worktree of the mission's, on a branch of its own (§13.5);
                                       //   offered only in a mission that works in a worktree
}

interface SubAgentHandoff {            // one per task, all returned together as the tool result
  agentId: string;                     // the parent's: a helper runs as its parent
  status: "success" | "requires_human" | "incomplete" | "failed";
  summary: string;                     // its answer
  files: string[];                     // files it wrote
  spills: string[];                    // large outputs it spilled to disk, readable by the parent
  metrics: { toolCalls: number; steps: number; ms: number };
  reason?: string;
}
```

**Execution model:**
1. Parent agent calls `delegate` with up to four tasks
2. Each helper starts at once, as the parent's agent id — the same tools, model, workspace, grants, approval gate, MCP servers' tools and skills' index (the names and one line each; a body is read when a task needs it) — with a role instead of the persona, its brief as its one message, and no memory or history. The daemon adds what the parent cannot be expected to restate: the workspace and the agent's runtime facts are in its prompt, the conversation's files open as they do for the parent, and a file the brief names is listed with where it is
3. Each runs to completion with half the parent's tool-iteration budget (at least 3; half of the pack's own number when it names one — it reached a helper whole until 0.7.15), under the parent's approval level — a person on `/approvals balanced` is not asked again for a helper's writes. Its steps are steps of the parent's turn, so that turn goes on for as long as the helper takes them (§6.2); a mission's reviewer, which has no turn above it, has a clock of its own, and wraps up before the review's longest time. One that ran out of rounds, of time or of output (§6.2) hands back `incomplete`, not `success`, though its last words came from the wrap-up, and one that had no words for that either hands back no report
4. All results return to the parent agent together, as one tool result; one helper failing is reported in place and does not fail the others
5. Nothing of a helper is kept but what it wrote and spilled

**Use cases:**
- Parallel file reads / searches
- Several independent questions answered at once instead of one after another
- Delegating bounded side-tasks without filling the parent's context

**Constraints:**
- At most 4 tasks per call
- Inside `[queue] max_concurrent_turns`, never waiting on it (`pipeline/lanes.ts`): the parent waits on its helpers, so its slot is the first helper's, and each further helper takes one only where the ceiling has room. At the ceiling they run one after another on the parent's — slower, and none fails for want of a slot. Waiting for a slot instead would stop the daemon: every parent at the ceiling holding the slot its helpers wait for. An `ask_agent` peer runs on its asker's lanes the same way
- Subagents cannot spawn their own subagents (max depth = 1): `delegate` is removed from a helper's toolset
- A helper does not speak as its parent: `send` and `ask_choice` are removed, the tools whose writes every later prompt reads (`memory_write`, `person`) are not offered, and a write through one that also reads (`person` with a change) is refused at the gate — the mark S13 holds such a write at (`Tool.keepsInPrompt`). It says in its answer what is worth keeping, and the parent decides
- An approval a helper needs is asked as the parent's, and one refused or unanswered ends that helper as `requires_human`
- Every tool call a helper makes is in the audit trail, like the parent's

A helper is not another agent: to hand work to Nox with Nox's own persona, memory and permissions, an agent uses `ask_agent` (§4.3).

### 13.2 Session Types

| Type | Lifetime | Context | Use Case |
|------|----------|---------|----------|
| Main | Persistent per chat — a Discord thread or a Telegram topic is a chat of its own | Full conversation history | Normal chat |
| Subagent | One `delegate` call; nothing stored | Empty, with a role instead of the persona | Delegated tasks |
| Cron | Persistent per job (`cron:<jobId>`), for `session = "isolated"`; a `fresh` job keeps nothing | The job's own earlier runs | Scheduled background work |

### 13.3 Helpers in the Background (0.7.15)

`delegate` with `background: true`: the agent hands a task that will take a while to a helper and its turn ends at once, so the person can talk to it meanwhile.
Asked for by the owner on 2026-10-18 — one helper is the habit for a long task, so the agent stays on standby, and two are for two independent pieces.

- **Each helper is a job of its own** — a row of `jobs` with `kind = 'helper'` (`069_baseline.sql`): listed by `nouride jobs` and on the dashboard (**Helpers**, its own page; System Logs → Background work for the same history; and the strip in its chat), stopped by `nouride jobs kill` and by `/stop` in its chat, and bounded by `[security] job_max_ms` like any job. Its row keeps its brief and, once it ends, its handoff; its log is its steps as it takes them. The row is the shape 0.8.0's missions take over: one task, one parent, one report.
- **Its own turn record** (0.7.26, `pipeline/delegated-turn.ts`), beside its log: a turn in the chat it works for, its cause `{via: "delegate", job, parent}` — the job, and the turn that started it — its steps and tool calls, each nudge it read (a `read a nudge: …` note, written by the executor at the step it reads one), and its handoff's summary as the reply. `nouride turns show <id>` reads it; the turn that started it lists it (`handed off`), and the log's first line names it. It is no turn of the conversation: the transcript, the live view, memory, a reply's file and a restart's resume read the chat's own turns only (`OWN` in `turns.store.ts`), a restart closes it without telling the chat, and deleting the conversation deletes it. Its model calls and audit rows stay the starting turn's (D2).
- **A helper waited on that runs long moves here.** `delegate` without `background` is for quick questions: it waits for its helpers up to 45 seconds (`FOREGROUND_WAIT_MS`, in `tools/builtins/wait-then-move.ts`), the wait an ask has (§13.4). A helper that answers inside it is answered in the turn, as always. One still working then carries on as a helper job of the agent's, as if `background: true` had started it at that moment (`pipeline/background-move.ts`): the same row, limit, log, stop, nudges and wake-up. The tool result says which answered and which moved, with their job ids, and that their results will come as messages; the turn wraps up (`helper_moved`), reporting what the others found. A helper that moved is told so before its next step, and from then has a background helper's clock and its commands' thirty minutes; its round trips stay the half it started with, the number its prompt gave it. With no room to move one — the limit full, the day's spend reached, no jobs in this process — it stays and is waited for to the end, and its answer says why it took so long. Found live: three tasks of five to ten minutes each, sent to the foreground, held the person's chat for eight minutes.
- **The turn ends at once** with what it started (`helper_started`): the reply says what is working and that the result will come. The tool result names every helper running for this conversation; a person's later turn there is told the same, in a note on their message, so the agent can check what runs before starting more and answer "how is it going" with what is true.
- **Each result wakes the agent as it arrives** — through the road every job's end takes (`pipeline/job-wakes.ts`), after the turn running in that chat, in order behind anything queued. Two helpers are two wake-ups: the first to finish is reported first, with no barrier. The wake-up carries the helper's handoff (§13.1); the agent reports it in the person's language. A helper that stopped short is said by the daemon itself first (`⚠️ Background helper … stopped before it finished its work: …`), as a failed command is.
- **A look-in while it works, only once it has gone quiet** (0.8.43, `budget-nudges.ts` `DelegateSteps`, `leadHears`): at each point of the nudge schedule (§ the nudges: 5, 10, 20, 40 minutes) the delegate reads its own note as before, and its lead is woken in its chat only where the delegate made no step, a tool call begun or over, within the last `nudge_after_minutes`. Its steps pass through the daemon (`onActivity`), so that is read and not guessed; one that never made a step is not known to be at work, and its lead hears. The same for a helper that moved to the background and for an asked agent (§13.4). Before, the lead was woken at every point by the time alone: 21 of 23 such turns on a live box in fourteen days ended with nothing said.
- **The limit** is `[delegate] max_background` — the daemon's (0 off, at most 4; unset it follows the machine: one for each core but one and one for each GiB of memory the agents' commands may use, whichever is lower, at least 1 and at most 4, `commons/machine.ts`) or the agent's own in its pack, set from its Settings page in the dashboard and read as each helper starts and as each turn's toolset is resolved, so a change applies to the next one without a restart. Since 0.7.19 it counts the agent's asks in the background too (§13.4): one number for both. One over it is refused with what is running; the same goal already running is refused as already running (not a helper waited on that moves: its work is under way already). With the limit at 0 `delegate`'s schema has no `background`, and its helpers in the foreground are waited for to the end. A scheduled turn and a peer's turn (`ask_agent`) get none either: the first has nobody to stay free for, and the second answers the agent that asked, not the chat.
- **Its own time and budget:** the agent's whole tool-iteration budget, not half — it is a turn of the agent's that nobody waits on — and a longest time in all, where a turn has none: `max_turn_duration_ms` from when it began to work, or `job_max_ms` when the operator set it shorter. It wraps up a reserve before that. It holds no slot under `[queue] max_concurrent_turns`: it exists so the agent stays free for the person, and one holding a chat's slot would be what keeps them waiting; `max_background` is what bounds helpers. Its model calls are metered under the turn that started it, against the day's caps, and it is refused before it starts when the cap is reached.
- **Room for the machine** (0.8.0): started while the box is busy — the three signals of §12.2's nightly pass — it waits before its first step, looking again every half minute, its log saying why it waits and when it goes on. Ten minutes at most, and never more than half of `job_max_ms` when one is set; its turn's clock starts when it does, and `job_max_ms` still counts from its job's start. A stop ends the wait. A helper in the foreground is part of a turn somebody is waiting for and never waits, nor does any turn in a chat.
- **Approvals** a background helper needs are asked in the parent's chat, through the approval gate the agent's own calls use — answerable there, from the CLI and from the dashboard, and kept across a restart (D8) — with the helper and its goal in the reason: `a background task (job_…: "…") wants to run this — …`. It waits for the question's whole window; unanswered, the question expires and the helper stops there and says so (`requires_human`).
- **A restart** stops every helper: a shutdown pauses it at its next step, keeps what it did with its row and writes no end; a crash writes nothing at all. The next boot closes the row as interrupted (`JobStore.interruptOrphaned`) and wakes the agent with what it had done — its handoff if it had one, its log — that it is not resumed, and its brief to start it again from.

### 13.4 Asks That Run Long (0.7.19)

`ask_agent` ran the peer's whole turn inside the asking agent's tool call (§4.3), so a deploy or an audit held the asking turn — its time budget, and the person, who could not talk to the asking agent meanwhile. The hybrid (`pipeline/background-ask.ts`):

- **It waits, then moves.** The ask waits for the answer as before, up to `FOREGROUND_WAIT_MS` (45 s, in `tools/builtins/wait-then-move.ts`, the wait `delegate`'s helpers in the foreground have too). An answer inside that comes back as the tool result, exactly as it always did. Past it, the peer's turn carries on as a background job and the call returns saying the peer is still working and its answer will come as a message; the asking turn wraps up (`ask_in_background`) telling the person so. From then on the peer's turn is no longer tied to the asking turn's abort signal or lifetime.
- **`background: true`** returns at once, for work the agent knows is long.
- **A job of the asking agent's** — a row of `jobs` with `kind = 'ask'`, its agent and task kept in the `brief` column (no migration: the row is read by its kind, and an older daemon lists it as a command). Listed by `nouride jobs` (`ask <agent>: <task>`, "ask at work") and on the dashboard wherever helpers show; stopped by `/stop` in that chat and by `nouride jobs kill`; bounded by `[security] job_max_ms`, counted from when it was asked; closed as interrupted by a restart. Its log is the peer's steps — those it took while it was waited on first — masked of both agents' credentials; its progress bubble in the chat is sealed when it moves. From the move it is also a turn of its own (0.7.26), the asked agent's, as a background helper's is (§13.3): its cause `{via: "ask_agent", job, parent}`, its first step saying it moved and which turn holds the steps before.
- **The answer wakes the asking agent**, never the asked one, in the chat the ask came from — through the road every job's end takes (`pipeline/job-wakes.ts`): after the turn the asking agent is in there, counted in the chain of wake-ups with no person in it. The wake-up says it is the answer from that agent, to what it was asked (a one-line excerpt) and when, then the handoff, so a person who moved on gets context; it is masked as the tool result it used to be. A failure, the time limit, a stop and a restart each wake it too, saying which — the failure, the limit and the restart said by the daemon itself first.
- **One limit.** Background asks count against the asking agent's `[delegate] max_background` with its helpers. Over it, a waited ask simply keeps waiting in the foreground and its result says why; an explicit `background: true` is refused, naming the limit and what holds it.
- **No ping-pong.** Only a turn that may hold background work moves an ask — the agent's own chat turn, with the limit above 0. A helper's turn, a scheduled turn and a turn where the limit is 0 get the waiting form (`waitingForm`: no `background`, every ask waits to the end, and `delegate`'s helpers too); a peer — a background ask's own turn included — still has no `ask_agent` at all.
- **Approvals** the peer needs after the asking turn ended are asked in the chat as before, in the peer's name, with the work in the reason: `nox, working in the background on what nouva asked (job_…: "…"), wants to run this — …`.
- **In a room** the semantics are today's: `ask_agent` is offered there as in a DM, and the wake-up goes to that room's chat. A mention's handover is unchanged.
- **Several agents in one call.** `asks` takes up to four asks, each an agent and its task, in place of `agent` and `task`; the single call's arguments and result are as they were. They start together and every answer comes back in one result, each under `── <agent>: <the ask's first line>`. Each is the single ask it would have been, so everything above holds for each on its own: checked alike (a name nobody has, the asking agent itself, a task too long or not in English are said in that ask's place, and the rest still go), a peer that is asleep, disabled or already at work in the chat answers as failed in its place, the waiting form waits for all of them to the end, and past the wait each one still working moves to the background, one after another, so the one limit counts the ones this call moved: one with no room is waited for, and its answer says why. With `background: true` each starts as a job at once, and one over the limit is not started and says what is running. The result is an error only when nobody answered and nobody is at work; once any moved, the asking turn wraps up as a single ask's does.

### 13.5 A Mission in a Repository (0.8.1)

A mission — long work an agent finishes alone (0.8.0; `[missions]` in §20, `nouride mission`) — works in a folder: the
one it was given, or its own, `workspace/private/<agent>/missions/<id>/`. Where the folder it was given is in a git
repository, it works in a worktree of its own instead (`missions/worktree.ts`):

- **Where:** `workspace/private/<agent>/missions/<id>/worktree`, on the branch `mission/<id>` — or the one `mission`
  start named in `branch` (0.8.7): with a `workdir` only, refused unless `git check-ref-format --branch` takes it as
  it is and the repository does not have it yet — made as the agent from the repository's last commit — what was not committed in the person's clone is neither taken nor touched. The mission
  works at the same place inside it that its folder had in the repository. The notice that asks for a person's yes,
  the done notice and the mission's page name the branch. The daemon makes and removes worktrees and does nothing else
  in git: merging the branch is the agent's call, through the gate like a push.
- **Only where the box has room:** the agents' commands may hold 512 MiB — room for a coding CLI's session, the floor
  of §4.4 — and the free disk is at least twice the repository's checked-out files: one copy, and as much again for what
  installing into it adds. Below either, or in a repository with no commit yet, the mission works in the folder it was
  given and says why, and the one-repository queue stays: a second mission in that repository waits for the first
  (`missions/decide.ts`). Each in a worktree of its own, two missions in one repository run side by side.
- **Helpers that write:** `delegate` with `isolated` (§13.1) gives every helper a worktree of the mission's,
  `missions/<id>/helpers/<n>`, on a branch of its own, `<branch>-helper-<n>`; the result names the branches for the
  mission to merge. Offered only in a mission that works in a worktree.
- **Afterwards:** the mission's own folder, its worktrees with it, is removed 7 days after the mission ends with
  whatever is in it, and its own worktrees' entries are taken out of the repository, by the folder each names and
  never by `git worktree prune`, which drops every entry its caller cannot see the folder of (0.8.55; kept before where anything
  in a worktree was uncommitted, which kept such a folder for good). The folder is a workbench: the agent is told so
  on every turn's page, with where each thing to keep goes, and the notice of the mission's end names the files
  nobody committed and the day the folder is removed (`leftLine`, `uncommittedFiles`), less the result files it
  hands over. With the disk low a folder goes an hour after its mission ends, and then not over uncommitted changes.
  A folder kept before 0.8.55 for uncommitted changes has a week from the first start with the rule
  (`daemon_state` row `mission-folders`), and its mission's chat is told once, in the run that set it.
  A folder a person gave a mission is theirs and never removed; the folder the daemon made for such a mission is.
  The branches stay in the repository: nothing deletes a `mission/*` branch.

### 13.6 What a Mission Left Running (0.8.42, 0.8.43)

A mission's background jobs still running are stopped as it ends (`Missions.end`). What one of its commands, or a
job of its own that had ended, started and did not wait for was nobody's: on a live box three build workers of a
finished mission ran eighteen hours, each at a whole core.

- **The daemon's own commands** (0.8.42, `runtime/process-left.ts`, `missions/left-running.ts`). A command leads a
  process group; as it ends, what is still in that group is noted for the mission (`SandboxOptions.onLeft`, a
  mission's turn and its jobs alone). At the mission's end each group still provably the one noted (a process seen in
  it still there, by pid and start time) is sent `SIGTERM`, then `SIGKILL` after three seconds, as the agent's own
  user where agents have one. A program in a session of its own making is in no command's group and is never noted.
- **A coding CLI's commands** (0.8.43, `runtime/process-work-group.ts`, `external-agents/session-groups.ts`). The
  CLI runs them from its own shell: the daemon holds none, and what one left is reparented to init in a session whose
  leader is gone. So where the commands have a cgroup (`process-cgroup.ts`: a unit that hands its own over),
  the process the CLI starts for a mission's session is moved into a child cgroup, `commands/m-<mission>`, as the
  session opens: told apart as the child born while that one session was opened, and not at all where two opened
  together. Everything it starts is born there. At the mission's end, its session let go (`letGoCli`), the daemon
  waits for that process to end (eight seconds at most) and three seconds more for what it kept, then sorts what is
  still in the group (`sortLeft`): what descends from a session process still running is the CLI's; what leads a
  session of its own, or sits in one whose leader is there, set itself apart; the rest, in a session whose leader
  is gone, is a command's leftovers. Both are given by process group and ended as above (0.8.55: what set itself
  apart was left and named before, and a phone's adb server stood for days in an ended mission's folder). A group
  shared with anything outside the cgroup is never signalled: what set itself apart in one is left, and named. The group is then removed, what is left in it moved back to
  `commands/`. Not followed: a chat's session, a CLI that serves every session from one process, an install with no
  commands cgroup (a container). After a restart nothing is followed until a session opens again.
- **Said** (`leftEndedNotice`): the mission's chat is told what was ended, by name and count, and what set itself
  apart and was left.

### 13.7 How a Mission Ends, and What Its Person Hears (0.8.73)

- **Signed off by its checks and its reviewer** (`missions/checking.ts`). `done` has the daemon run the checks; where
  they pass, a mission with a reviewer gets it, a fresh turn that holds the goal, the brief and the report. A mission
  with no checks has its reviewer whatever it was started or saved with, an automation's included: `no_review` counts
  only beside `checks`. No mission waits for a person to accept its result any more (one that did at the update still
  does); one that is stuck or at a limit can still be taken as it is.
- **A check that is wrong** (`missions/check-change.ts`). The mission's own turn proposes the one to put in its place
  (`replace_check`). It is a question of its own kind: a person agrees or refuses, by a button, on the mission's page
  or with `/mission answer`, and no agent passes the word on. Agreed on a result already handed back, the new check runs
  on that result at once. The record keeps both checks and whose word it was.
- **Stuck, it asks an agent first** (`missions/page.ts`, 0.8.74). Where its turn holds `ask_agent`, its page tells it to
  ask another agent that may know, and its person only when that does not settle it: a person may read a question hours
  later. What is the person's to decide goes to them directly, and an agent's answer is never their yes.
- **Opened again** (`missions/again.ts`). A person's Continue, with what to do now, opens a mission that ended, done,
  failed or stopped, while its folder is kept (§13.5): the same folder, branch and checklist, queued for a slot like one
  that starts, the hours since its end not counted. An agent opens none.
- **What the chat is told** (`missions/cards.ts`, `boot/mission-telling.ts`). Where the mission's page opens from that
  chat (the dashboard's own chat always; a chat app where `[dashboard] public_url` is set and, in a direct chat, the
  person holds an account), a notice is a card: the title, how it stands, a few lines, the buttons that answer it, and
  **Open page** on a row under them. Anywhere else it is written out, with the commands that answer it and with
  `BRIEF.md` and `report.md` as files. The dashboard draws the card with **Open**, which opens the page beside the chat
  (`?pane=mission:<id>`). In a room it goes out on the connection of the mission's own agent; in a one-to-one chat on the
  one that chat is with, whichever agent works on it (`heardOn`), and so do its files and its approvals.
- **A draft's notice** (`missions/draft-notices.ts`) says the brief as the agent told it for the person (`summary`), and
  has **Start it** and **Drop it**. Where the chat draws no buttons it says that a reply does it, which the agent passes
  on (`mission` `run`, `stop`); on the dashboard both are on the page. It is one message: rewritten where it stands when
  the draft changes, and when it is started or dropped, from wherever that was. A chat that rewrites nothing gets a line
  for each. Which messages are its own is kept with the draft while it waits (`mission_cards`), through a restart too.
- **Answered somewhere else** (`missions/asked-messages.ts`). A notice with buttons is kept the same way, with what its
  buttons answer. Once that question is answered, on the dashboard or in words, or that wait is over, the message says
  so where it stands and its buttons go. The one a button was pressed on is rewritten by the answer to the press.
- **Its agent's own word** (`missions/word.ts`). As a mission ends or comes to wait on its person, the agent they talk
  with in that chat is woken once, with the result and the report before it, to say it in their language: one turn of
  its model for each such moment. It is owed on the mission's record until that turn starts, for six hours at most, so a
  restart in between loses nothing; after one, the three newest are said. A moment that is over by then is not spoken
  of, and the notice goes either way.
- **Told and asked** (`missions/tell.ts`, `web/control/ask-chat.ts`). A note is a person's words with up to ten files
  and folders, sent from the mission's page (a folder by its path is an admin's to name) or by an agent for them, on any
  coding CLI or none. Asking about a mission from its page opens a chat with its agent, one for each mission and person,
  where the agent reads how the mission stands (`missions/open-note.ts`): it costs the mission nothing, and what the
  person wants of the mission goes to it as a note.

---

## 14. Graceful Shutdown & State Persistence

### 14.1 Shutdown Sequence

```
SIGTERM / SIGINT received
  → Set daemon state to "shutting_down"
  → Stop the background timers (retention, backups, the nightly pass clock)
  → Pause the queue: nothing waiting is started; it stays in the inbox for after the restart
  → Ask every running turn to stop at its next step (half the budget, 15s by default);
    abort the rest as a restart (a sixth, 5s). Each closes into its conversation with
    everything it did, and tells its chat what it had done — while the gateways still work
  → Stop the cron scheduler
  → Stop the gateways
  → Release whoever waits on an approval; keep the requests for the next boot (D8)
  → Let the turns still in flight finish (sessions are written inside the turn)
  → Close MCP clients, kill background jobs, close interactive sessions
  → Record "daemon_stopped" in the audit log; flush the audit and log buffers
  → Stop the HTTP server, and the in-process LLM gateway where there is one
  → Release the lock file, refresh the query planner's statistics, close SQLite
  → Exit
```

The whole sequence has `[daemon] shutdown_timeout_ms` (30s); the systemd unit allows 45s and signals the daemon alone, so a command a turn is running is stopped by the daemon, at a step, rather than killed under it.
**If timeout exceeded:** Exit with an error, log warning. SQLite WAL keeps the database consistent, and anything a turn did is already in its journal (§14.2).
A second signal exits at once.

### 14.2 Startup Recovery

```
Daemon starts
  → Load global config (config.toml)
  → Refuse data 0.8.0 has not run on — `data/last-run-version` older than 0.8.0, or
    missing beside a database — before anything is written or locked, naming the
    release to start first (`boot/upgrade-floor.ts`)
  → Take the install's lock file
  → Bind the HTTP port: until the end of boot, /health answers 503 "starting" with the
    step boot is on, and every other path a 503 saying so (§15.1)
  → Settle the agents' HOME and toolchain: .nouride/bin first on PATH, installers pointed
    at .nouride, the shared Python env checked in the background (§7.1)
  → Read the memory vault's format: refuse one this build does not read (§12.2), before
    the database is touched
  → Open SQLite: refuse a SQLite build without what the memory index needs, refuse a
    database below schema 69 (from before 0.8.0: "install 0.8.0 first") and a schema
    this build is wrong about, snapshot an existing database before migrating, apply
    pending migrations, compact the file if a migration left it mostly empty; then record
    this version in `last-run-version`
  → Close every turn the last process left with a journal (below); mark turns still
    `running` without one as interrupted
  → Integrity-check the database (advisory) — skipped when the last run stopped cleanly
    and a check ran in the last week — check free disk
  → Discover and load all agents (agents/*/)
  → Start the in-process LLM gateway, where the edition has one
  → Memory: read the vault's format and refuse one a newer build wrote, move day pages
    into month folders once (vault snapshotted first), sync the index with the vault,
    drop tag pages nobody shares
  → Connect every agent's MCP servers at once, four handshakes at a time; boot waits at
    most 10 s for one, and a slower server's tools join when it is ready
  → Build the tools and the pipeline; construct the cron scheduler
  → Start gateways (Discord connect, Telegram polling, WhatsApp auth); boot waits at most
    30 s for them (0.8.15), and a slower one keeps connecting — what is sent through it
    waits in its buffer until it is up
  → Settle what the restart owes (below), then report background jobs it killed
  → Start the cron scheduler: reconcile interrupted runs, catch up on missed ones
  → Hand the port the dashboard and the control API
  → Log "nouride ready" with agents, gateways, providers
```

**Mid-conversation recovery (durable turns).** Every step of a turn is committed as it happens: the inbound message is written to the `inbox` before anything acts on it, and each model reply, the tool calls it asks for — marked just before each one runs — and each result go to `turn_journal`.
When a turn ends, however it ends, the journal is folded into the conversation's messages (`session_messages`) and deleted in the same transaction, so a journal found at boot is a turn whose process died without a signal: a power cut, the OOM killer, `kill -9`.
The journal opens before the files that came with a message download (0.7.7) — with its words and the names of what is still arriving, replaced by the composed question once it exists — so a crash during a download, thirty seconds a file, closes the turn with its question rather than leaving a record with nothing behind it.
It is closed into its conversation the way a turn cut short at shutdown is: every finished call keeps its result, a call that was running is marked cut off — so the agent checks before repeating anything that changes something — and the assistant has the last word. A coding CLI runs its own tools, so its turn's journal holds its question alone: that it worked is read from its steps, and what it had said from its record (0.8.73).
The person is told what was done and what was cut off, and a turn cut off recently — at shutdown or in a crash — is taken up again by itself (step 4 below); one cut off longer ago is asked about (step 5).
What the report ends on is what happens next (`Onward`, `turns/close.ts`). At shutdown the daemon cannot know how long it will be down, so it says both: "If I'm back within 15 minutes I'll carry on by myself; after that I'll ask you first." At boot, of a turn lost in a crash, it says it is carrying on, or asks, or for a turn nobody is asked about only that everything is kept. Of a conversation's turn cut off in a call the gate asks about, a delete or a send, both name the call and leave the work to its person, with Continue (`toCheck`, `turns/cut-calls.ts`, 0.8.73): done twice is worse than waiting, whether the daemon was stopped or died.
A mission's next turn starts from its page and reads no history, so the call its last turn was cut off in is read back from its conversation at boot (`cutInMission`, `boot/durable.ts`, 0.8.73), after a planned stop as after a crash: one the gate asks about has the mission wait for its person, once, and any other is named in the turn that carries on. Only a turn lost in a crash counts toward the three restarts in a row that end a mission.
A journal write that fails is swallowed so the turn carries on, but not silently (0.7.7): it is counted for `/health`, and every write takes its row's number whether it lands or not, so the journal it leaves has a gap. A turn closed past one says part of it could not be recorded, and no call in it is said not to have started — it may have run.

Once the gateways are up, in this order, without holding up `ready`:
1. Each closed turn tells its chat what it had done, however long the daemon was down; a turn left `running` with no journal gets a plain notice, unless step 4 takes it up again. It calls the work by the words it was asked in (`askedWords`, 0.8.73): in a room without the `@` of a tag, a schedule's by its job's own, and a turn the daemon began by nothing, since its words were the daemon's to the agent.
2. A reply the last process wrote and never got delivered is sent — once, and only if its turn ended in the last 30 minutes. A reply that landed in part is not sent again. Of a turn that ended early it is the line that says so: what its coding CLI had said above it went out as it was said (0.8.73).
3. Messages it received and never answered are answered when sent in the last 15 minutes, or told they came in while the daemon was offline; a platform's second delivery of one is answered once.
4. A conversation's turn cut off in the last 15 minutes is taken up again, once (`pipeline/restart-resume.ts`): the agent is told the daemon restarted and carries on from where it stopped, checking what a cut-off step did before repeating it. One cut off in a call the gate asks about is not taken up: its report left it to its person. A turn that was itself taking one up is not taken up again, so a turn that crashes the daemon cannot loop: its report says how to go on, with Continue. A cron run is left to the scheduler (§8.5). One the last process had said it was carrying on with after its clock or its CLI's end, and did not get to, is taken up here too (§6.2). Cut off longer ago, nothing runs by itself. After these, an agent is told of an approval answered with nobody waiting whose message had not reached it (§7.3, 0.8.73): in a chat when it was answered in those 15 minutes, and a mission, which may wait on nothing else, however long ago.
5. A conversation's turn cut off longer ago than that, and within two days (`ASK_WITHIN_MS`, as long as the inbox keeps a chat's messages; a starting value), has its chat asked whether to carry on, once (`pipeline/resume-ask.ts`): "I was cut off 1 hour ago while working on "…". I have not carried on by myself, since it was a while ago. Say "continue" and I will pick it up." Built from the record, never asked of a model. For a turn lost in a crash the question is the end of its report in step 1; for one the shutdown stopped it is a line of its own, after the reports, and on the chat's timeline for the dashboard. Where the connection carries buttons it has one, Continue: a press takes the turn up as step 4 would (`continuePresses`), for the person in a one-to-one chat, and in a room the person whose turn it was or an admin. Once per turn across any number of boots: the time it was asked is on its record (`turn_records.resume_asked_at`), set when the question was said, and a turn with one is never taken up by a later boot either — one closed at a boot after a crash would otherwise look freshly cut off to the boot after it. A turn left for its person over a call the gate asks about is marked the same way. Not asked: a scheduled run or a `cron:` session, a mission's turn (it goes on from its page), a helper's own turn (its job reports to the agent that started it), a turn already taken up or itself a resumption, and a chat where anything started since the cut or a message is waiting from before the restart.
6. The dashboard's timeline of each touched chat marks where the restart happened.

Background jobs the restart killed wake their agents after that, and a scheduled job's interrupted run is reconciled by the scheduler (§8.5).
A restart that is asked for — `nouride restart`, an update, the dashboard, `/daemon-restart` — waits for turns ten minutes at most and for background jobs however long they take — a command an external agent's CLI left running in the background too, and half a minute past its end for what the CLI says of it (0.8.6, `Pipeline.cliCommands`) — so the jobs killed are those of a stop, a crash or a `now`. An approval waiting for a person does not hold it: the restart keeps it and asks it again.
They are not carried across on purpose: the daemon is meant to run all day, and a long outage means it was stopped or something is wrong.

**Upgrading the schema.** A migration is applied to an existing database only after a snapshot, `data/backups/db/nouride-<time>-before-<version>.db`, which the daily rotation leaves alone and the next upgrade's snapshot replaces; `nouride db restore` puts one back. An upgrade stopped between two migrations goes on at the next start and keeps the snapshot it began with.
A database a newer build has migrated is refused by an older one, with a message pointing at `nouride db list` and `nouride db restore`.
A database from before 0.8.0 (schema below 69) is refused before anything is applied or snapshotted, naming 0.8.0 — the release whose first start migrates it — and the Docker image to run once; `nouride db adopt`, the drift override and `nouride db restore` of such a snapshot are refused the same way.

### 14.3 Config Hot-Reload

Support live config reload without full daemon restart:

**Hot-reloadable (no restart needed):**
- Agent persona files (SOUL.md, IDENTITY.md, AGENTS.md, MEMORY.md)
- Agent config.toml (model, temperature, tools, skills, MCP servers — reconnected on reload)
- Cron job definitions — they live in the database and change live
- The settings the dashboard edits that the daemon reads per message — access mode, group context, rate limits, approval levels, memory, the reflection loop; each save says whether it applied or needs a restart

Every save of a config file goes one way (`modules/config/config-file.ts`, since 0.7.7): under one lock per file, so two saves at once both land; checked before it is written — the daemon's `config.toml` through the loader's own steps, so a save the next boot would refuse is refused instead, and a pack's file through its agent's reload, the previous text put back when the agent no longer loads; and the previous text kept as `.bak.1` … `.bak.5` beside it. `scripts/check-arch.ts` refuses a config file written any other way.
- A new agent created from the dashboard or by `agent_create`, which is loaded at once

**Requires restart:**
- Global daemon config changes (`[dashboard] port`, `[daemon] data_dir`)
- A new or changed gateway connection, and its credentials: adapters are built at boot (`nouride gateway restart <id>` reconnects an existing one)
- A pack directory added by hand — found when every pack is re-read: at a restart, or after a change to the skill pool
- Database schema changes

**Trigger:** There is no file watcher. A pack is reloaded by `/reload` or `/reset` in a chat, `nouride agent reload <id>`, the dashboard (which reloads after every edit it makes), or a change to the skill pool, which reloads every pack.

**A reload of every pack never leaves a running daemon with no agent (0.8.55).** A folder that cannot be listed reads
as an empty one, and so does one that is gone: the reload then fails, naming the folder, and the agents loaded before
stay. What asked for it says so: a skill saved, removed or approved is kept, with the word that the agents could not
be loaded again. An install with no agent yet loads none; packs that are there and broken are each named as failed.

**A file nobody can read stops only what is its own (0.8.74).** A file of a pack that is a pipe, is closed to the daemon
or is over 16 MB keeps that one agent from loading, and is named as the reason. A skill of the pool that cannot be read
is left out, a connectors' library that cannot be read counts as empty, and in the weekly copy of the packs such a file
stays as the last copy has it. Each is said in the log.

---

## 15. Health Check & Monitoring

### 15.1 Health Endpoint

```
GET /health                     (also /api/health; no token)
→ 200 { "status": "ok", "uptime": 3600, "version": "0.7.0", "edition": "basic", "appliance": false, "agents": 3,
        "install": "<hash of the data directory>", "gateways": { "discord:main": "connected", "telegram:nouva": "connected" },
        "memory": { "rssBytes": 118916096, "heapUsedBytes": 45000000 }, "failedAgents": ["kai"] }
→ 503 { "status": "degraded", …, "issues": ["whatsapp:main: dead"] }
```

`memory` is the daemon's own, read at the request (since 0.7.11): what is resident, and how much of the JavaScript heap is in use. Resident includes the pages of the executable mapped from disk, which the kernel drops under pressure; the heap is the part it cannot.

`agents` is the number answering now and `failedAgents` the ids of the packs that did not load, absent when none failed — both read from the registry at the request (since 0.7.11), so a pack fixed and reloaded leaves the list and is counted at once.
A failed pack is reported, not a status: `degraded` does not read it, so neither Docker's healthcheck nor an update's confirmation waits on it — a rollback could not undo the migration the update already ran.
The dashboard's Overview names each under its warnings, and `nouride doctor` says why it failed.

`degraded` means a gateway is dead, the SQLite WAL is past 100 MB, or a provider has failed three times in a row; a reconnecting gateway is listed under `issues` without failing the probe, and so are turn journal writes that failed since start (`turn journal: 2 write(s) failed since start, the last at …`) — the daemon still answers, and a restart empties no disk.
A daemon that is stopping answers `shutting_down` with 503.
A daemon that is booting answers `starting` with 503 from the moment it has its config and its lock, with `phase` naming the step — `opening the database`, `checking the database`, `loading agents`, `loading memory`, `taking boot snapshots`, `connecting MCP servers`, `connecting gateways`, `starting the control plane` — and `install`, `version` and `edition` as ever; `agents` is 0 and `gateways` empty until boot knows them.
Every other path answers 503 with `Retry-After: 2` until then: an API path `{ "error": "nouride is starting — <phase>", "note": … }`, a page a short one that reloads itself.
A probe that waits for a 200, as `install.sh`, Docker and the flash tool do, waits for the end of boot as it always did; what changed is that `nouride status` and the dashboard can tell a daemon starting from one that is not running.
**Clean stop.** The last thing a clean shutdown does, after the database closes, is write `data/clean-shutdown.json` — when it stopped and when the database was last checked. Boot takes it (reads and deletes it, so a run that dies leaves none) and skips `PRAGMA quick_check` when it is there and the last check is less than a week old.

### 15.2 Heartbeat System

Periodic self-check, every minute:
- Check disk space in the data directory, alerting through `[alerts]` below 1 GB

The minute and both thresholds — this one and the WAL's 100 MB above — were `[health]` until 0.8.0. Nobody tuned them;
they are fixed values now, and a `[health]` table still in a file is named in a warning and ignored.

The rest is checked where it happens: each gateway pings its own upstream (§5.5) and alerts when it gives up, and the WAL size and provider failures are what `/health` reports (§15.1).
The heartbeat reaches no model, and nothing in this runtime starts a turn nobody asked for: work that must happen *at a time* is cron (§8).

### 15.3 Structured Logging

```typescript
interface LogEntry {
  timestamp: string;                   // ISO-8601
  level: "debug" | "info" | "warn" | "error";
  component: string;                   // "gateway.discord", "llm.executor", "cron", etc.
  agent_id?: string;
  chat_id?: string;
  message: string;
  data?: Record<string, unknown>;      // Structured context
}
```

- Logs to stdout in JSON format (for container/systemd collection); under launchd, stdout goes to `.nouride/data/nouride.log`, kept under 16 MB by the daemon (the previous 16 MB in `nouride.log.1`)
- The daemon also keeps its recent lines in memory, which `nouride logs` reads, and its log in SQLite (`log_entries`, `[retention] log_days`, default 3), which System Logs on the dashboard reads — neither needs a journal, and both work from another machine
- Error-level logs also written to `audit_log` SQLite table
- Every line is scrubbed once, where it is written and before any of the three reads it (`log-redact.ts` in
  `@nouride/shared`, since 0.7.10): a value under a key named like a credential — `token`, `password`, `api_key`,
  `authorization`, `cookie`, `secret`, in any spelling — is `[redacted]`, and so are a `Bearer` or `Basic` value, a
  URL's password, and a query parameter or JSON field of such a name inside any string. A flag or a count under such a
  key is kept, and a line that means a secret's *name* says `secret_name`
- No stack traces or internal paths leaked to chat users (sanitized error messages)

---

## 16. Licensing & Commercial Considerations

### 16.1 The WhatsApp bridge

Baileys is MIT. The bridge is a **module** of its own — `packages/wa-bridge`, sharing nothing with the
engine but `@nouride/runtime`, behind a newline-delimited JSON protocol — and every edition compiles it
into the binary. It runs in the daemon's process, a bridge for each WhatsApp connection. Its one copyleft dependency, `libsignal` (GPL-3.0), is replaced
by an MIT shim, and a contract test fails if the real package returns (`packages/wa-bridge/README.md`).
`ARCHITECTURE.md` §6 is the account of the boundary.

The one alternative still worth keeping in view is Meta's official Cloud API: no QR auth, official
webhooks, a Business account and Meta app review, and a monthly cost. It is the better shape for a
production deployment for reasons that have nothing to do with how the bridge is packaged.

### 16.2 Other License Notes

- `discord.js` (Apache-2.0) — ✅ Commercial OK
- `grammy` (MIT) — ✅ Commercial OK
- `hono` (MIT) — ✅ Commercial OK
- `@whiskeysockets/baileys` (MIT) — ✅ Commercial OK, with `libsignal` replaced as above

---

## 17. Security Requirements

### 17.1 Critical (Must Have Before Any Production Use)

1. **Tool Sandbox:** No shell passthrough — a command with shell syntax runs under the system's `bash -lc`, and the gate classifies what is inside it. Command allowlist. Timeout + resource limits.
2. **Secret Management:** API keys in the secret store (`data/secrets.enc`, `0600`, encrypted at rest since 0.8.19 with a key kept as far from the data as the install allows: ARCHITECTURE §7) or env vars; config files hold only their names, and a credential an agent's commands were given, or a part of one, is masked wherever a command prints it (§7.2). Never in config files or logs. Since 0.7.7 the daemon's own environment — where `.env` puts a value — is out of its commands' reach: non-dumpable on Linux, so `/proc/<pid>/environ` and `mem` are refused to a process of the same user, and the exec gate classes either path as credentials; a tool call's step text is redacted as its audit row is.
3. **Sender Verification:** Each gateway verifies sender identity. No unauthenticated tool exec.
4. **Input Sanitization:** User input never directly interpolated into shell commands.
5. **Prompt Injection Defense:** System prompt boundaries. User content clearly delimited.
6. **WhatsApp Credential Encryption:** Baileys session stored AES-256-GCM encrypted at rest.
7. **Dashboard Auth:** Argon2id password hashing. Rate-limited login, and of what somebody sends there who is not signed in no more than 16 KB is read. `SameSite=Lax` session cookies — and, since 0.7.10 (S9), a write to `/api/control` or `/llm-gateway` that the browser marks as another page's (`Sec-Fetch-Site` other than `same-origin` or `none`, or an `Origin` that is not the host addressed) is refused, a sibling subdomain included. A request with neither header is not a browser's, and goes on. The hosted gateway's own port signs nobody in once its dashboard is shown inside this one: keys only there.

### 17.2 Important (Before Commercial Release)

1. **Audit Logging:** All tool executions, approvals, config changes logged to SQLite with timestamp + actor.
2. **RBAC:** Dashboard users with admin/operator/viewer roles.
3. **Rate Limiting:** Per-sender message rate limits to prevent LLM abuse (see §10.1).
4. **Dependency Pinning:** Lockfile with integrity hashes. No floating versions.
5. **Error Handling:** No stack traces or internal paths leaked to chat users.
6. **LLM Cost Budget:** Daily cost and token caps with alerts (see §10.2).
7. **Sender Authorization:** Configurable allowlist of sender IDs per agent — only authorized senders can trigger tool execution.

### 17.3 Nice to Have

1. **E2E Encryption for inter-agent messages** (if multi-node deployment later)
2. **WAF/reverse proxy hardening** for web dashboard
3. **Automated dependency vulnerability scanning** (CI pipeline)

---

### 17.4 The fixed list — what always asks

Since 0.8.0 one setting decides what reaches a person, the approval level (`[security] approvals`, an agent's
`[agent] approvals`, a person's `/approvals`), over **one fixed list** of what always asks (SIMPLIFY RFC §1). A call
on the list is asked *allow once* only and never becomes a standing grant, through whichever tool makes it.
`careful` asks every entry, plus each new command or mutating tool once (*allow always* remembers it); `balanced`
asks only the entries marked ✔ below; `trusted` asks only `unwatched`, `shared-tools`, `persona`, `folder`, `machine-group`, `agent-copy`, `setting`, `admin-setting` and `people`, which every level asks. The
four knobs that guessed at it before —
`[security.exec] mode`, `ask`, `ask_fallback`, `sensitive_paths` — and the editable allowlist are gone: a file that
still writes one starts with a warning naming it, and `mode = "deny" | "allowlist"`, `ask = "always"` and
`sensitive_paths = "hardline"` are refused at load, since dropping them would let more run unasked
(`config/global/gone-keys.ts`).

`nouride policy` prints this list from the running build, and `nouride policy check <command…>` runs
the real classifier against one command without executing it. `packages/policy/src/hardline.ts` and `own-cli.ts`
are the authority; everything below is a description of them.

| Class | `balanced` | What it covers |
|---|---|---|
| `config` | ✔ | A `config.toml` changed, the daemon's, the agent's own or another's: `nouride gateway` add·set·rm, `provider rm`, `agent enable\|disable`, `agent external\|internal` (whether a coding CLI answers an agent, 0.8.1); `agent_create`, `agent_configure`; a write to a `.nouride` `config.toml` or `mcp.toml` where agents run as the daemon (the file tools refuse an agent the daemon's, its own, and the library of connectors, at every level); and a write to what every later prompt reads after outside content (S13). A pack's `skills.toml` is not |
| `access` | ✔ | Someone's access changed, or a person's answer given for them: `nouride access deny\|block\|revoke\|reset\|unblock` (`approve` with `--as`, `--me` or `--new` is `people`; a plain `approve`, `allow` and `mode` are `admin-setting`), `users reset`, `approvals <answer>`, `grants revoke`, `mcp-server token revoke`, `mcp login\|logout`, `agent sleep\|wake` (a person's to set, 0.8.0). The CLI reads the admin token off disk, so an agent's answer to an approval was an operator's |
| `stop` | ✔ | This daemon stopped, killed or uninstalled: `nouride stop`, `service install\|uninstall`, `systemctl`/`service`/`launchctl` stop·disable·mask of a `nouride` unit, `kill`/`pkill`/`killall` naming it, `shutdown`/`halt`/`poweroff`. A restart is not |
| `secret` | ✔ | A stored secret replaced or deleted: `nouride secret set\|rm`, `secret_save` with `replace` |
| `credential-out` | ✔ | A credential leaving: a credential file sent off the machine (`credential-send.ts`), a command handed a secret it is bound to (S6), a credential sent in chat used after outside content (the secret guard) |
| `own-state` | ✔ | Where agents run as the daemon's user only: a command naming its state — `secrets.json`, `secrets.enc` and its key, `.control-token`, the agents directory (a `config.toml` under `.nouride/` is `config`, `nouride.db` is `database`). Where each agent is its own user, file permissions refuse these and nothing is asked |
| `replace` | | This daemon replaced: `nouride update --start`, an agent's `nouride update --start` |
| `database` | | The daemon's database read or written: `nouride.db` (where agents run as the daemon), `nouride db restore\|adopt` |
| `delete` | | Deleted for good outside the workspace: `rm` by absolute path, `~`, glob or `..` — or over ssh or in a container, any path — and a recursive `rm` with no operand (under `xargs`); `dd`, `mkfs`, `shred`, `fdisk`; `docker volume rm`, `system prune`, `compose down -v`; `dropdb`, `dropuser`, `redis-cli FLUSHALL`; `find … -delete`; `crontab -r`; package removal. **Nothing bounded to `/tmp` or a `.scratchpad/`** — see below |
| `teardown` | | Infrastructure torn down: `terraform`/`tofu` destroy (and `apply -destroy`), `pulumi destroy`, `kubectl delete`, `helm uninstall\|delete`, `pct`/`qm`/`vzctl destroy`, `lxc`/`incus delete`. Creating and changing — `apply`, `scale`, `pct stop` — are not |
| `unattended` | | A job that runs unasked: `nouride cron add\|update\|enable`, `webhook add\|rotate`. A `--command` put in a job is classified as itself first, so one that would ask now asks when it is put there |
| `interactive` | | The `session` tool: `start`, and every `send` into a running program. When what is about to run or be typed has a more specific class, that class is reported instead |
| `force-push` | | A remote's history rewritten: `git push --force\|-f\|--force-with-lease\|--mirror`, `+ref`, `:ref`, `--delete` — to any branch. An ordinary push is not |
| `unwatched` | ✔ | What the second look held in work nobody watches (0.8.0, `tools/second-look.ts`): a mission by the level, an automation's run only where `[security] model_guard` names a model, since a person turned the automation on and that is their yes to what its runs send, to its own chat or any other. Asked under `trusted` too: nobody is there to see it happen. *Always* to it allows that destination for that job's runs (`Job.allowed`), never the agent |
| `shared-tools` | ✔ | A program installed, updated or taken off for every agent, as the daemon's user (0.8.1): `nouride tools run -- <installer …>`, and a coding CLI by its own row, `nouride agents install`, `update` or `uninstall <cli>` (an install and an uninstall from 0.8.50: the install went unasked while an update asked, and an uninstall stops every agent on that CLI). Its install scripts run as the user that owns every pack, the database and the secret store, so it is asked under `trusted` too, *allow once* only, and in a chat only an admin answers it (0.8.9). Through the `nouride` tool it is the orchestrator's alone, and only an installer runs (§7.1) |
| `system-packages` | ✔ | This machine's packages changed, as root, through `nouride-pkg` (0.8.15): `nouride pkg install\|remove\|upgrade`; `check`, `status` and `refresh` change nothing and are not on the list. *Allow once* only, and in a chat only an admin answers it. `trusted` does not ask: the agent says what it installs. The 0.8.0 list had left it out, and an agent at `balanced` changed packages unasked until 0.8.15 |
| `persona` | ✔ | An agent's own `SOUL.md`, `IDENTITY.md` or `AGENTS.md` changed, through the `persona` tool (0.8.8), or a folder added to or taken from its skill roots, through `skill_root` (0.8.24). Asked under `trusted` too, and answered in a chat by an admin only, in a one-to-one chat as well |
| `folder` | ✔ | A folder on this machine outside an agent's own given to it or taken away: the `folder` tool, a file tool refused at one, and `nouride agent folder add\|rm`. Its user is let in by the root helper. Asked under `trusted` too, and answered in a chat by an admin only |
| `machine-group` | ✔ | One of this machine's groups given to an agent's user or taken away: `nouride agent machine-group add\|rm`, for the agent that runs it or for another. The question is a sentence of the call's own (`tools/builtins/machine-group-asked.ts`): which agent gets or loses which group, that it asks for itself where it does, and for `docker`, `lxd` and `disk` that the agent can then control the whole machine. Asked under `trusted` too, and answered in a chat by an admin only |
| `agent-copy` | ✔ | One agent's sign-in at a site, or a file of its private folder, copied to another (0.8.72): `agent_copy`, called by the agent that needs it or by the one that has it (§7.2). The question says whose it is, who gets it, what the account lets them do, that later sign-ins follow unasked, and what of theirs is replaced. Where agents run as the daemon's user, a command that names another agent's private folder too (`anothersFolder`, §7.2), shown as the command it is; read on its words, so one that does not name the folder is not seen. And what this daemon's own CLI writes to a file of what Nouride keeps (0.8.73), since the daemon's user reads every agent's chats and files whichever of them asked: `export --no-secrets`, and `doctor --heap --snapshot`, a file of the daemon's memory. What takes the saved secrets out, `secret decrypt`, `secret unseal` and an `export` without `--no-secrets`, and `auth device`, whose token signs whoever holds it in as the first admin and so answers what only an admin may, and `chat` and `acp`, which speak as the person at the terminal, for whom the daemon opens any file by its path, the `nouride` tool refuses an agent before anyone is asked (`tools/builtins/copies-out.ts`); none of these is taken as a job's `command` or `script` from an agent. Asked under `trusted` too, and answered in a chat by an admin only |
| `setting`, `admin-setting` | ✔ | A setting changed by its key, the install's or an agent's (0.8.73): `config set\|reset`. The policy puts the command under `admin-setting` whichever setting it names, since it knows none; the `nouride` tool knows them, and asks `setting` for an exact list of everyday ones (`config/by-key/answers.ts`: models, limits, how an agent looks), which whoever may answer in the chat answers. A setting on no list is an admin's, so one a release adds is too. The question is the daemon's own sentence (`config/by-key/asked.ts`): who asks, whose setting it is, its key, the value now and the new one, what it sets, that fewer missions would run than a number asks for or that the machine has room for fewer (`missions/slots.ts`), and whether it waits for a restart. The orchestrator asks for the install's and any agent's; another agent for its own alone. What cannot be saved, what a command of its own changes and what changes nothing is refused before anyone is asked, and a yes is held to the question: a value changed since is asked again. A job's `command` or `script` that would change one, by its key or in config.toml by a command of its own, is not taken from an agent. What a command of its own changes is `admin-setting` as the key would be, since the key names that command to the agent: `access mode <mode>`, `access approve <code>` and `access allow` (somebody let in to write), `mcp-server on\|off`, `mcp-server token create` (a person's memory read from outside), `memory set`, `setup`, `secret give\|take` (which of an agent's commands get a saved secret), `provider add\|set` (the address a saved key is sent to), and `mcp add\|enable\|header`, `mcp tools` with `--only` or `--all` and `mcp disable` with a key (a connector, and the saved secrets handed to it). Left at `config`, so not asked under `trusted`: `gateway`, `provider rm`, `agent enable\|disable` and `agent external\|internal`. Asked under `trusted` too, *allow once* only |
| `people` | ✔ | Who People says a person is, changed (0.8.9, N5): `nouride people set\|remove`, and `nouride access approve <code> --as <key>\|--me\|--new`, which puts the code's sender on a person (taking their id off whoever held it). A sender is an admin when the person holding their id holds an admin's dashboard account (`senderIsAdmin`), so a chat linked to an admin answers as one. Asked under `trusted` too; the class is stored with the approval row (`hardline_class`), and only an admin answers it — in a chat, in a one-to-one chat too, on the dashboard (an operator's account is refused) and never another agent's `nouride approvals` (`approval-answerers.ts`) |

The `nouride` tool runs the CLI as the daemon's user, so what it runs for the agent is classified as itself first:
the command after `nouride tools run --` or a cron `--command`, with the daemon's own state in reach, and otherwise
the verb's own class. The words judged are the words run: `exec` leaves out an empty one, and so does the tool before
it reads the command (0.8.73; read with it, `["", "cron", "add", …]` was no command the tool knew, was refused nothing
and, at `balanced`, asked nobody). Nor is a `--` before the command a word of it, to the CLI and to this list alike: Bun
takes one for its own where it runs the CLI from a file, and the two would read different commands. What the person is
asked about stands under the question whole, on one line as it would be typed, a line break written `\n` and each
character nobody sees as its code (`\u{202e}`), and eighty spaces together or more as how many there are. One longer than
1,000 characters is refused before anyone is asked, where the level would ask (`COMMAND_READ_WHOLE`): a chat's question
was cut at 300, and an address behind thirty flags that do nothing was past the cut.

An elevation is on no list of its own: `sudo`, `su -c`, `doas`, `runuser`, `chroot`, `pkexec` are looked through,
and what they run decides. A credential path (`.ssh/`, `.env`, `.netrc`, `.gnupg/`, the credentials directory,
`/proc/*/environ`) is never an everyday command — `careful` asks it once, grantable — and what it prints is masked at
every level.

**Through a shell, over ssh, and through a wrapper.** A command inside `sh -c` (up to five in one another), a file a shell is given with the words
after it (`sh /app/nouride …`), a command after `ssh <host>`, after a container wrapper (`pct exec`, `lxc`/`incus exec`, `docker`/`podman exec`, `kubectl exec`,
`nsenter`), after a privilege wrapper (`sudo`, `runuser`, `chroot`, `pkexec`) or behind a prefix wrapper (`busybox`, `timeout`, `env`, `nohup`, `setsid`, `nice`, `ionice`,
`time`, `chrt`, `taskset`, `flock`, `stdbuf`, `xargs`, `systemd-run`) is classified by what it would *run*, not by the
program on the command line, however many of these stand in one another up to 32. Deeper than that it is asked about as it is. Without that the whole classifier was
one indirection away from irrelevant: `rm -rf /x` was refused while `sh -lc "rm -rf /x"` and
`ssh host "rm -rf /x"` both passed every rule. Neither is exotic — `exec` uses `bash -lc` for anything
with a pipe, `cron` wraps every `--command` in `sh -lc`, and on a homelab the machines worth breaking are
the remote ones. The payload is read two ways, and each command found under either is classified, bounded to
three levels of nesting: split on shell operators and spaces, and as a shell reads it (`shell-commands.ts`), with its
quotes joined, what stands before a program left out (`A=b`, `if`, `source`, a redirect), and what a bracket, a `$()`,
`eval` or a `<<` text runs. This daemon's CLI is known by its name, and as the one file Bun runs in its place in the
container image (`nouride.bundle.js`). It is a heuristic still: a program named by a variable or an alias, and a text
piped into a shell, are hidden from it.

**A line with several of them** is asked as the one that asks most: one every level asks, then one an admin alone
answers, then one `balanced` asks. What a command touches, where the agents run as the daemon's user, is weighed with
what it runs. The question says each one's reason (`strictest` in `class-levels.ts`).

**A turn stops waiting before it dies.** `approval_timeout_ms` bounds the *question*;
`max_turn_duration_ms` bounds how long the *turn* may go without a step, and waiting for a person is
none. The wait ends 45 seconds before the turn's clock would stop it, so the model can report and carry on
rather than being aborted mid-call. When the turn stops waiting the row stays
`pending` — the operator's window is unchanged — and an answer that arrives after that wakes the
agent as a system event rather than releasing a promise nobody holds. A denial wakes it too; finding
out by trying again is how an agent argues with someone who has already answered.

**What each level answers by itself.** `balanced` (and `[cron] unattended_approval = "auto"`) answers every question
whose class is not in `BALANCED_ASKS` — the ✔ rows above — and every question with no class; `careful` answers none;
`trusted` answers all but the classes asked at every level (`askedAtEveryLevel` in `packages/policy/src/class-levels.ts`,
read by `skipsApproval`). That is only safe because an elevation is classified by what it elevates — `sudo systemctl stop
nouride` is `stop`, not an elevation — so a wrapper cannot carry one of `balanced`'s questions past it. Under `careful`
the daemon's own line under the fifth question of a day names `balanced` and where it is set, once a day per person,
and never `trusted` (`tools/careful-hint.ts`). A new install is `balanced`, the default in the code: setup writes
no level, and the agents it makes say `balanced` themselves. Until 0.8.34 setup's first write put `careful` in a new
install's file, and an install that has it there keeps it.

**An agent can clear up after itself: `.scratchpad/`.** A command every one of whose operands sits
inside a directory named `.scratchpad` is not hardline, wherever that directory is —
`.nouride/workspace/private/<agent>/.scratchpad/` here, `~/.scratchpad/` on a machine reached over ssh.
The turn that forced it: the agent screenshotted a Mac, sent the file, then tried to tidy up with
`ssh mac rm -f /tmp/screen.png` — an absolute-path delete, so on the list, so it stopped the turn dead
and the level that skips ordinary questions was not allowed to answer it. The gate was right about the command and wrong about the
situation.

"Is this file temporary?" cannot be answered from argv, so the question is turned around: one
directory is *declared* disposable, the harness creates it, and the prompt tells the agent to put
throwaway artefacts there. Ownership by construction rather than a heuristic on path names — and it
is matched on the directory **name**, because the scratchpad on the far side of an `ssh` is not a
path this machine could resolve.

The rule is about **operands, not programs**: `rm -rf`, `find … -delete`, `shred`, `truncate`, `mv`
and `chmod -R` are all ordinary inside a scratchpad, because none of them can reach past one. Gating
four verbs and exempting the fifth teaches only that the rule is arbitrary. What it does not relax:
*every* operand must be inside a scratchpad (`rm -rf /var/lib ~/.scratchpad/x` stays gated on the
half that reaches outside, `dd if=/dev/zero of=~/.scratchpad/x` on `/dev/zero`); a `..` anywhere
disqualifies it; a command with no operands is never exempt, which is what keeps `reboot` and
`crontab -r` where they are; privilege is classified first, so `sudo rm -rf ~/.scratchpad` is still
`privilege`; and the exemption downgrades hardline to an *ordinary command*, which still meets
`ask` and the ceiling. `find` is read by its grammar — its roots bound what it can walk, and only an
`-exec` payload can reach outside them, so that is checked separately.

**`/tmp` is disposable too, and that is the half that works on a machine we do not own.** A path
*under* `/tmp`, `/var/tmp`, their `/private/…` spellings, or a Mac's per-user `$TMPDIR`
(`/var/folders/…/T/`) qualifies exactly as a scratchpad path does. The scratchpad handled the daemon's
own box and changed nothing over ssh: on a live turn the agent wrote `screencapture -x
/tmp/screen.png` on a Mac, copied it back into its scratchpad correctly, and still needed a hardline
approval to delete the original — `$TMPDIR` does not cross an ssh, and the prompt line telling it to
use `~/.scratchpad` over there was read and ignored. The honest fix was not a louder instruction: every
convention on a Unix system already says a file in `/tmp` is disposable, it is cleared at reboot, and
gating deletes in it taught an operator to approve the same harmless `rm` repeatedly — which is how a
gate stops being read.

What stays gated is the distinction that matters: `/tmp` **itself** and a bare `/tmp/*`. A file under
`/tmp` is somebody's scratch; the directory is one the running system depends on, and a top-level glob
sweeps every socket and lock file every other process left there. `rm -rf /tmp/build` is tidying up,
`rm -rf /tmp/*` breaks software that is running right now. The residual risk is stated rather than
hidden: an operator who parked something they cared about in `/tmp` no longer gets asked about it —
`ask` and the ceiling still apply, the never-grantable floor does not.

**The agent does not have to cooperate for `$TMPDIR`.** A prompt can ask an agent to use the
scratchpad; the environment decides it. Every child process `exec` spawns gets `TMPDIR`/`TMP`/`TEMP`
pointing at the agent's scratchpad, so `mktemp`, Python's `tempfile`, `ffmpeg` and everything else
that asks the environment writes there by default instead of `/tmp` — which is exactly the
difference between an agent that can clean up after itself and one that has to ask. Files are swept
after `[retention] scratchpad_days` (3) rather than at the end of the turn, because the next message
is usually about the file that was just sent.

**What is deliberately *not* gated is part of the design, not an omission.** Reading anything;
simulating (`terraform plan`, `--dry-run`, `--check`); installing rather than removing; reversible
service work (`docker stop`, `compose down` without `-v`, `systemctl start`); ordinary file work
inside the workspace; and clearing out a `.scratchpad/` or a file under `/tmp`. A gate that fires on routine work is one an operator learns to click through,
and then it protects nothing — which is why an ordinary `git push` is not gated and `docker rm -f` is not gated at
all.

**With nobody to ask, a hardline command is refused rather than parked.** That is what an unattended
cron turn hits (§8.7). The one exception is an agent at the `trusted` level, whose calls run whether or not anybody
could be asked — all but `unwatched`, `shared-tools`, `persona` and `people`, which no level answers by itself.

## 18. Database Schema (SQLite)

The schema's one home is `apps/engine/src/db/migrations/`: `069_baseline.sql` folds every migration up to 69, the schema 0.8.0 left.
A database below 69 is one an older build left, and is refused (§14.2, "Upgrading the schema").
Migrations are applied in order and tracked by `PRAGMA user_version`; one applied anywhere is never edited, and a fingerprint of their text in `PRAGMA application_id` refuses to boot a database whose migrations differ from this build's.
SQLite is the database, not a stand-in for a portable one (TD-015): stores may use FTS5, recursive CTEs and JSON functions.

| Area | Tables |
|---|---|
| Conversations | `sessions` (one per agent per chat), `turn_records` (each turn and its reply), `events` (what each did as it ran, its steps among it), `turn_journal` and `inbox` (durable turns, below) |
| Rooms | `chat_messages`, `chat_rooms`, `chat_members`, `chat_events` (a room's timeline), `chat_attachments` (§7.6) |
| Tools and approvals | `approvals`, `exec_grants` and `tool_grants` (standing permissions), `auto_approve` (a person's approval level), `jobs` (background commands) |
| Scheduling | `cron_jobs`, `cron_runs` |
| Access and accounts | `sender_access` (pairing; `known_as` is the username or number an answer was given to, `sender_id` the account that wrote under it, `known_before` the names it was given to or found by before, which a list sent again counts as answered), `access_told_no` (who was turned away while an older yes waits under a name, so it does not let them back in), `users`, `user_sessions`, `agent_pins` (the agents each account pinned, in its order), `mcp_tokens` (the apps a person connected: each key's hash and the hash of one made to follow it, person and the account of theirs it acts by, agents, scopes, how long it was given, and the name it is listed under, §7.7) |
| Sign-ins at sites | `sign_ins` (which agent is signed in where, and which of them a yes joined, §7.2) |
| Memory index — a cache of the vault, rebuilt from it | `memory_episodes`, `memory_episode_agents`, `memory_episode_people`, `memory_episode_tags`, `memory_episode_related`, `memory_facts`, `memory_files`, `memory_groups`, `memory_tag_aliases`, `memory_fts` (FTS5) and `memory_fts_items` |
| Memory state — not cache | `memory_attempts`, `memory_changes`, `memory_pass_runs`, `memory_vectors` |
| Skill learning | `skill_drafts`, `skill_candidates`, `skill_reviews`, `skill_reads`, `rsi_tool_seen` |
| Accounting and logs | `llm_usage`, `audit_log`, `log_entries` |

The conversation, and the two tables that make a turn survive a restart (§14.2):

```sql
-- One per agent per chat. Its messages are `session_messages`.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                            -- ses_<agent>:<gateway instance>:<chat>
  agent_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  gateway TEXT NOT NULL,                          -- the gateway instance id
  context_token_count INTEGER NOT NULL DEFAULT 0,
  session_type TEXT NOT NULL DEFAULT 'main',      -- main | cron (§13.2)
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER NOT NULL DEFAULT 0,          -- when this conversation began; /new resets it
  UNIQUE(agent_id, chat_id, gateway)
);

-- A conversation's messages, one row each (055). A save keeps the rows that did not change — compared
-- by `hash`, read without the message — and writes the rest: a turn writes what it added.
CREATE TABLE session_messages (
  session_id TEXT NOT NULL,                       -- sessions.id
  seq INTEGER NOT NULL,                           -- the order the model sees them in
  hash TEXT,                                      -- of `message`; NULL for rows moved from the old column
  message TEXT NOT NULL,                          -- one message, as JSON
  PRIMARY KEY (session_id, seq)
);

-- Every message of a running turn, in order. Folded into the conversation's messages when the turn
-- ends — however it ends — and deleted in the same transaction.
CREATE TABLE turn_journal (
  turn_id TEXT NOT NULL,
  seq INTEGER NOT NULL,                           -- row 0 is the head: whose conversation, what kind of turn
  at INTEGER NOT NULL,
  entry TEXT NOT NULL,                            -- {head} | {message} | {started}, as JSON
  PRIMARY KEY (turn_id, seq)
) WITHOUT ROWID;

-- A message from a platform, written after admission and before anything acts on it.
CREATE TABLE inbox (
  id TEXT PRIMARY KEY,                            -- <gatewayId>:<chatId>:<platform message id>
  gateway_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,                       -- the platform's own timestamp
  status TEXT NOT NULL,                           -- queued | placed | done | unanswered
  reason TEXT,                                    -- why unanswered: stale, dropped, interrupted
  envelope TEXT NOT NULL,                         -- what it takes to queue it again, as JSON
  settled_at INTEGER
);

-- turn_records.delivered_at: when the platform accepted the reply, NULL until then.
-- turn_records.retry_promised: 1 when the reply told its person the turn will be tried again, 2 when it is taken up at once, NULL otherwise.
-- turn_records.resume_asked_at: when its person was asked whether to carry on with a turn a restart cut off, NULL if never.
-- turn_records.quoted, chat_messages.quoted: what the message answers, a JSON list of {id, name, agentId, text}, NULL when it is no reply.
```

---

## 19. Project Structure

Where the code lives and what may import what is `ARCHITECTURE.md` §1 (the repository), §2 (the packages) and §4 (inside the engine); §3 is enforced by `lint:arch`.
An install's own layout — packs, data, memory, workspace, the agents' `bin` and `home` — is `ARCHITECTURE.md` §9, and a pack's files are in §4.1 above.

---

## 20. Global Config (`config.toml`)

Every key people change, with its default and what it does, is in `config.example.toml` at the repository root; a key left out takes the built-in default (`apps/engine/src/modules/config/defaults.ts`), so a partial file still boots.
`nouride config schema` prints every key as JSON Schema, and `nouride config explain <path>` explains one.

**Advanced keys** (0.8.0): thirty-six rarely-needed keys — shutdown and log formatting, every cooldown and code lifetime, `[llm.context]` but `compact_at_tokens` and `summary_model`, `[llm.streaming]`, `[queue]` but `max_concurrent_turns` and `steer`, `[cron]` but `enabled` and `unattended_approval`, `[nougate] port`, `[control]`, `credentials_dir`, the output and media byte limits, mention hops and wake chains — are left out of `config.example.toml` and kept behind "Advanced" in the dashboard. They work as written; the one list is `config/advanced.ts`, the docs' Configuration page carries them in its appendix, and the schema marks each `x-advanced`.

**Fixed values** (0.8.0): `[health]`, `[cron] tick_interval_ms`, `[queue] dedup_window_ms` and a gateway's `[resilience]` table are constants now (§5.5, §8, §10.1, §15). A file that still writes one loads; each is named in a warning and ignored.

**Unknown keys** are warned about and ignored — in `config.toml` by the merge, in a pack's `config.toml` by its loader (§4.2). A form an older release wrote and 0.8.0 stopped reading is refused instead, naming what replaced it (`docs/DEPLOY.md` § The upgrade window).

**Three model tiers** (0.8.0): `model`, `small_model` and `high_model` in `[llm.defaults]`, and in a pack's `[llm]` to override per agent. An unset tier is `model`; a pack without its own inherits the install's while it runs on the install's `provider`, and otherwise its tiers are its `model`. An agent picks one per piece of work it starts — `tier = "small" | "default" | "high"` on `delegate` and `ask_agent`, `default` when unsaid — and TOOLS names the three, what each is for and how they compare in cost, in words. A helper runs on the asking agent's model of the tier, an asked agent on its own. Each helper key — `[llm.context] summary_model`, `[memory] pass_model`, `[queue] steer_reply_model`, `[media] image_model`, `[skills.learning] model` — also takes a tier's name, resolved for each agent where it is used; helpers still default to each agent's own model, and no helper key was folded into a tier. `pass_model` naming a tier stands without `pass_provider`, which is refused beside one.
`nouride setup` writes the file to `.nouride/config.toml`; relative paths in it resolve against the install, not the working directory.

| Section | What it holds |
|---|---|
| `[daemon]` | name, log level, the install's directories (`data_dir`, `agents_dir`, `workspace_dir`), shutdown timeout, time zone, the orchestrator (who answers when nobody is named, and the front desk of rooms several bots share), pack backups kept |
| `[agents]` | mentions between agents and their hop budget, group behaviour (§4.3, §6.4) |
| `[providers.<name>]` | model provider profiles: wire format, base URL, credential name (§6.1) |
| `[security]`, `[security.access]`, `[security.exec]`, `[security.web]`, `[security.rate_limit]` | tool limits and the approval level, who may talk to the agents, what `exec` may run, the web tools, the per-sender rate limit (§7, §10, §17) |
| `[media]` | images and voice notes |
| `[jobs]` | background jobs |
| `[delegate]` | helpers in the background: how many one agent may run at once (§13.3) |
| `[alerts]` | where operator alerts go |
| `[dashboard]`, `[dashboard.oauth]` | the web dashboard and its sign-in (§11) |
| `[control]` | the control API the CLI and `nouride chat` use |
| `[gateways.<platform>.<name>]` | one connection per bot or number (§5) |
| `[llm.defaults]`, `[llm.limits]`, `[llm.streaming]`, `[llm.context]` | default model and its small and high tiers, budgets, streaming, the context window (§6, §10.2) |
| `[queue]` | the inbound queue, and steering a running turn (§10.1) |
| `[attachments]`, `[retention]` | attachment size; how long conversations, audit, logs, job logs, tool output and scratchpads are kept |
| `[rollover]` | when a conversation's context is cleared on its own |
| `[memory]`, `[memory.semantic]`, `[[people]]`, `[mcp_server]` | the vault and the nightly pass, search by meaning, who is who, memory for other tools (§12) |
| `[nougate]` | the LLM gateway the router editions run in-process |
| `[cron]` | the scheduler (§8) |
| `[skills]`, `[skills.learning]` | skills switched off for every agent; skill learning (§12.4) |
| `[missions]` | long work an agent finishes alone (0.8.0): how many run at once for one agent, with no most (0.8.73), and on the box, at most as many as every agent at its own number, and the hours, turns and tokens one works before it asks to continue (§13.5). Past what the machine has room for (`commons/machine.ts`) a number is taken and warned of, never refused |
| `[[external_clis]]` | coding CLIs added for external agents beside the built-in ones: Claude Code and Codex (0.8.1, §4.4), Antigravity, and Grok Build (Cursor CLI was built in from 0.8.49 to 0.8.51); a row may name where its CLI reads its own skills (`skills_dir`); read at the next start |

---

## 21. Development Roadmap

The phases below are the original plan's scope, each item marked by whether it exists in the code.
What is open now, and what comes next, is planned in private documents the public export leaves out (`docs/README.md`).

**Read the phases as scope, not as sequence.** They were not built in order: the dashboard, MCP and
skills turned out to be what the work needed before WhatsApp and inline approval buttons did.

Legend: `[x]` built · `[~]` partly built, and the gap is named · `[ ]` not built.

### Phase 1 — MVP Core (Weekend Sprint)

- [x] Project scaffolding (Bun, TypeScript, SQLite, Hono)
- [x] Runtime adapters (`packages/runtime`) — Bun-specific isolation per TD-001, enforced by `lint:arch`
- [x] Agent loader (SOUL.md, IDENTITY.md, AGENTS.md, MEMORY.md, config.toml — USER.md retired in 0.7.0)
- [x] System prompt builder (§6.3) — deterministic assembly with priority ordering
- [x] Message router (mention-based + channel binding + orchestrator)
- [x] Message queue & backpressure (§10.1)
- [x] LLM executor (fetch-based, tool call loop with iteration cap)
- [x] Context window management — whole-turn sliding window (§6.4)
- [x] Streaming + typing indicators (§6.5)
- [x] Discord gateway (thread support, typing, chunked send)
- [x] Telegram gateway (typing, reply-to threading, HTML rendering)
- [x] Gateway reconnection & resilience (§5.5)
- [x] Basic hooks (`/new`, `/reset`, `/status`, `/stop`, `/start`)
- [x] Basic tools: read, write, edit, exec, web_search, web_fetch
- [x] Memory read/write tools (§12.1)
- [x] Session persistence — save/restore context across restarts (§14)
- [x] Structured JSON logging (§15.3)
- [x] Health endpoint (§15.1)

### Phase 2 — Security & Stability (Week 1-2)

- [x] Tool execution sandbox — argv without a shell unless the command uses shell syntax, which runs under the system's `bash -lc` and is classified inside (TD-010); hard timeout; output streamed to disk; `prlimit` memory and CPU ceilings wired into `exec`
- [~] Human-in-the-loop approval gate — the gate, the persisted queue, the dashboard view, the chat commands and the approval levels all work. **Inline chat buttons were never built**: approvals are answered by typing `/approve`
- [x] Sender authorization — pairing by default, per-agent and daemon allowlists, gateway-scoped ids
- [x] WhatsApp gateway — Baileys lives only in `packages/wa-bridge`, and the adapter in `@nouride/gateways` is a protocol client that imports none of it. Sessions are AES-256-GCM at rest, pairing is a QR served through the control API and rendered in the dashboard. Group mentions, quoted context, read receipts and typing are implemented. A number WhatsApp restricts from starting chats (error 463) cannot deliver replies, and that is surfaced as an operator alert
- [x] Cron scheduler — §8. Schedules, webhooks, payloads, delivery targets, run history, catch-up after downtime, auto-disable on repeated failure
- [x] Inter-agent messaging — **without a separate bus.** Agent-to-agent mentions use the ordinary message path in a room, with a hop budget that resets when a human speaks; `ask_agent` reaches a peer behind a one-to-one chat (§4.3)
- [x] Audit logging — every tool execution, approval, config change and cron action, with an actor
- [x] Graceful shutdown sequence (§14.1) — ordering is itself tested, because the ordering was the bug
- [x] Startup recovery (§14.2) — durable turns: every step journaled, a turn cut off by a crash closed with what it did, messages received during a restart answered, undelivered replies sent once; orphaned background jobs and interrupted cron runs reconciled
- [x] LLM cost tracking & daily budget (§10.2) — every model call metered through one seam, compaction, reflection, image reading, transcription and embeddings included, with its purpose and billing basis; `max_daily_cost_usd` covers the price book's models (a subscription profile's calls are included, not spent) and `max_daily_tokens` every call, and past either the work nobody waits on is not made. An unpriced model records `NULL` rather than a plausible number (invariant 4), and an estimated count is marked so (`llm_usage.estimated`, 0.7.10)
- [x] Rate limiting — per sender, after routing so unaddressed chatter costs nobody their budget
- [~] Attachment handling — inbound download, per-conversation scoping and retention sweep all work, and an agent can send a file out with `send`. A *tool result* cannot carry a file to the chat on its own; `send` is an explicit act
- [x] Error sanitization — `toUserMessage` for chat, everything in the log (§17.2)

### Phase 3 — Dashboard & Intelligence (Week 3-4)

- [x] Web dashboard — React 19 + Vite + TanStack + daisyUI (TD-009)
- [x] Dashboard: login, user management, RBAC (admin/operator/viewer) — more than one account in the editions that carry multi-user
- [x] Dashboard: agent config viewer/editor, enable/disable — an agent is the module: `/agents/<id>` holds its files, its model, its connections, its access rules, its skills and its external tools as tabbed routes
- [x] Dashboard: conversations — a web chat with any agent, and rooms with several, each with its timeline
- [x] Dashboard: cron job management UI — create, edit, run now, pause, delete, run history; webhooks beside it
- [x] Dashboard: approval queue (approve/deny from web)
- [x] Dashboard: gateway status & health, and gateway creation: Telegram, Discord and WhatsApp are configured from the browser, with credentials going to the secret store and only their names to `config.toml`
- [x] Dashboard: who may talk to an agent — the pairing queue is answerable from the browser
- [x] Dashboard: LLM usage stats — tokens and cost, with unpriced requests counted separately rather than shown as free
- [x] MCP client support (§7.4) — stdio and HTTP transports
- [x] Skills system — one pool every agent draws from, with per-agent exceptions; markdown instructions, optionally with support files; agents propose drafts a person approves (§12.4)
- [ ] Custom hooks with MCP integration — only the built-in slash commands exist (§9.3)
- [x] Config hot-reload (§14.3)
- [x] Subagent spawning (§13) — `delegate`, one level deep by construction
- [x] Heartbeat system (§15.2) — disk on an interval, alerted rather than only logged; gateway liveness and WAL size where they happen
- [x] Comprehensive test suite — `bun run test`

### Phase 4 — Commercial Prep

- [x] Baileys → process isolation or WhatsApp Business API migration — isolated as a module of its own, run in-process or as a separate service (§16.1)
- [x] Memory semantic search (§12.3)
- [x] Summary-based context truncation (§6.4) — `truncation_strategy = "summary"`, and it is the default
- [ ] Multi-tenant support (if SaaS model)
- [ ] Plugin/skill execution model (beyond markdown-only)
- [~] Voice message support (STT/TTS pipeline) — voice notes are heard natively or transcribed; there is no speech out
- [x] Documentation & onboarding guide — `GETTING_STARTED.md`, and `nouride setup` or the dashboard's setup for the rest
- [~] CI/CD pipeline with security scanning — `.github/workflows/ci.yml` runs `lint:check` and the contract tests on every push, and the whole suite once a release, when asked; `release.yml` builds and publishes a tag, and runs the suite first on a commit it never passed on. No security scanning
- [~] License audit & compliance — the one copyleft dependency, `libsignal`, is replaced by a shim, and a contract test fails if it returns; no audit of the rest
- [x] Performance benchmarking — measured figures live in `SYSTEM_REQUIREMENTS.md`

---

## 22. Open Questions

1. ~~**MCP Integration Depth:** Should Nouride be an MCP host (consume MCP servers) or also an MCP server (expose tools to external clients)? Or both?~~ **Resolved:** both. Nouride consumes MCP servers (§7.4), and serves memory and personas to other tools over MCP (`[mcp_server]`, §12.3).
2. ~~**Conversation Storage:** SQLite JSON column vs external store? For MVP, SQLite is fine. At scale, may need to shard or externalize.~~ **Resolved:** SQLite is the database (TD-015); a conversation is a `sessions` row and its `session_messages` — one JSON document per message since 0.7.12, so a turn writes what it added rather than the whole history.
3. **Multi-node Deployment:** Single process is the goal, but if scaling is needed later, what's the coordination strategy? (Probably out of scope for v1.)
4. ~~**Plugin System:** Should skills be executable (run code) or purely instructional (markdown prompts)? Starting with markdown-only is safer.~~ **Resolved:** skills are instructional; a skill may carry scripts, which an agent runs through `exec` under the same gate as any command.
5. **Voice/Audio:** Voice notes are heard (§5.2). Speech out (TTS) is not built, and whether to build it is open.
6. ~~**Embedding Model for Memory Search:** Which lightweight embedding model for §12.3?~~ **Resolved:** any provider profile with an OpenAI-style `/embeddings` endpoint, named in `[memory.semantic]` — a hosted model or a local one such as Ollama's.
7. **Dashboard Real-Time Updates:** WebSocket or SSE for live dashboard updates (agent status changes, new approvals, cron runs)? SSE simpler, WebSocket more flexible. **Partly resolved:** SSE. Since 0.7.4 the conversation view follows the event stream (`/api/control/events/stream`, [EVENTS.md](./EVENTS.md)); the other pages still poll.
