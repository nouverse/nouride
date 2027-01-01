---
title: External agents
description: An agent answered by a coding CLI (Claude Code, Codex, Antigravity, Grok Build or one you add), with a channel, missions and approvals from Nouride, and Nouride's agents in your editor.
---

An **external agent** is a Nouride agent whose turns a coding CLI answers. You talk to it like any agent (in its
Telegram or Discord bot, in a room, on the dashboard, in a mission), and the CLI does the work, on its own model and
its own sign-in. Nouride gives it a channel, approvals, missions, memory and its tools; the CLI keeps what makes it
good at code: its own context, its own prompt, its own tools for files and the shell.

Two are built in: Anthropic's **Claude Code** and OpenAI's **Codex**. Nouride reaches each over the
[Agent Client Protocol](https://agentclientprotocol.com) (ACP), through the adapter the
[ACP registry](https://agentclientprotocol.com/registry) lists for it, the same adapters Zed and JetBrains' editors
use:

- [`claude-agent-acp`](https://github.com/agentclientprotocol/claude-agent-acp), whose authors in the registry are
  Anthropic, Zed Industries and JetBrains;
- [`codex-acp`](https://github.com/agentclientprotocol/codex-acp), by OpenAI, JetBrains and Zed Industries.

Each adapter carries the real CLI, signed in with that CLI's own sign-in, so your Claude or ChatGPT subscription is used
the way its maker supports, not through a workaround: Nouride does not turn it into an API, imitate the CLI, or hand
the sign-in to another program. The one thing Nouride asks with it is how much of the account is used, the question the
CLI's own usage page asks its maker. What a subscription allows is still for its maker's terms to say.

Two more are built in, each speaking ACP itself, with no adapter: Google's **Antigravity** (`agy`) and xAI's
**Grok Build** (`grok`). Both have answered on real accounts. Grok Build has no mode Nouride can set to ask before a
command: whether it asks is its own settings' choice, and the dashboard says so where it is picked. Any agent can be on
it, the orchestrator too.

Cursor CLI was built in from 0.8.49 to 0.8.51 and is not any more. An agent whose pack still names it does not load:
pick another coding app on its **Brain** tab before you upgrade, or add Cursor CLI yourself as a row of your own
([A CLI of your own](#a-cli-of-your-own)).

## On a model, or on a coding app

What an agent can do is close to the same either way. What differs, in one place; each row is said in full further
down this page.

| | An agent on a model | An agent on a coding app |
|---|---|---|
| What answers | The model you picked, through a provider and its key | The app, on its own model, signed in with your subscription |
| Nouride's tools: memory, plans, notes, schedules, missions, messages, skills, connectors | Those its switches give it | The same, lent while a turn runs, on Claude Code, Codex and Antigravity; on Grok Build where it takes them |
| Files, the shell, the web | Nouride's tools, each call through the agent's approval level | The app's own tools. One of three settings says how much it asks: Free in its folder, Ask when risky, Ask for everything. Nouride's own are lent beside them where the agent's Tools turn them on, for what the app's cannot do: a command that needs a secret kept for it |
| Helpers, the nightly memory pass, learning skills | On its model, or on the tier you set for lighter work | Through the app where it is the agent's only model, on the model you picked for it, or on a lighter or a stronger one you name beside it |
| When it cannot answer | Its fallback models, in order | Its Nouride model, where a provider is set. On a subscription alone nothing answers until the app can |
| What it costs | Priced by the token, inside your daily caps | Paid from the plan. A chat's tokens are outside the daily caps and no price is shown; what the nightly work takes is counted |
| A mission | Held to its hours, turns and tokens | Held to its hours and tokens |
| Restarting or updating Nouride | The `nouride` tool and the command line, where switched on | The command line, where switched on, and a restart waits for its turn to end |
| Memory search | By keywords, and by meaning where an embedding model is set | The same. A coding app serves no embedding model, so by meaning needs a provider for one |
| On the server | Nouride alone | The app's own memory on top: idle, about 330 MB for Claude Code and 190 MB for Codex |

## Installing a CLI

Nouride ships no CLI. Each installs with npm, as its adapter, which carries the CLI itself:

| CLI | Package | The command Nouride starts | Needs |
|---|---|---|---|
| Claude Code | `@agentclientprotocol/claude-agent-acp` | `claude-agent-acp` | Node 22 or later |
| Codex | `@agentclientprotocol/codex-acp` | `codex-acp` | npm |

Antigravity and Grok Build install with their makers' own scripts. An admin installs any of the four from
the dashboard (0.8.50): **Install** on the CLI's row of **Models → Coding CLIs**, or on the **Brain** tab of an agent
that works in it, and the server runs it and says how it went. By hand it is one command, run as root runs
`nouride tools run`:

| CLI | Install | The command Nouride starts |
|---|---|---|
| Antigravity | `sudo nouride agents install antigravity` | `agy acp` |
| Grok Build | `sudo nouride agents install grok` | `grok --no-auto-update agent stdio` |

It runs the maker's installer as the daemon's user, then copies what it installed into `.nouride/opt` and links it into
`.nouride/bin`, where every agent's user runs it: the installers put the CLI in the home folder of the user that ran
them, which the agents' users cannot read. Their own updaters are kept off: Antigravity's by a setting, Grok's by a
switch on every command Nouride starts it with. Nouride does not check their versions against the npm registry, since
neither ships there.

- **Linux**, installed with `install.sh`: `sudo nouride tools run -- npm i -g @agentclientprotocol/claude-agent-acp`
  (or `@agentclientprotocol/codex-acp`). `nouride tools run` runs the installer as the daemon's user, puts the program
  in `.nouride/bin` and makes it every agent's to run; the `nouride` on `PATH` runs as the service account when root
  runs it. Node and npm come from the system: check `node --version`, as a distribution's own package can be older
  than 22.
- **macOS**: `npm i -g @agentclientprotocol/claude-agent-acp` as yourself, with Node from Homebrew
  (`brew install node`). The daemon runs as you, with Homebrew first on its `PATH`. **Install** on the dashboard finds
  Node from Homebrew, proto, Volta, mise or asdf. Node from nvm or fnm is found by your own terminal only.
- **Docker**: Node.js and npm are in the image (0.8.46; Node 24, from the image's Alpine packages). Install the
  adapter into the volume, where it outlives a recreate:
  `docker exec -u bun -e NPM_CONFIG_PREFIX=/app/.nouride nouride npm i -g @agentclientprotocol/claude-agent-acp`.
  An image from before 0.8.46 has no Node: there, `docker exec nouride nouride pkg install nodejs npm` first (kept
  across a recreate).

Or ask the orchestrator in chat: it installs any of them for every agent, on an admin's yes (only an admin answers it,
in a one-to-one chat too: the install runs as the daemon's user). A CLI you added yourself has no **Install**: where a
package manager installs it, its row has **Ask Nouva to set it up** (your orchestrator's name), which opens the chat
over the page with the request written out, for you to read and send.

`nouride agents scan` lists the CLIs the box has, each with the command Nouride starts and everything it runs on
(0.8.38): Node, the adapter, the CLI the adapter carries, and the adapter's other packages, each with its version. The
CLI's own version is not the adapter's: `claude-agent-acp 0.107.0` carries Claude Code 2.1.323, and it is the CLI's
version that decides which models it has. So the **Models** page and an agent's **Brain** tab name the CLI by its own
version, with the rest under Details, and `/status` in a chat says it too. The agent is told what runs it as well, read
from the files installed, so asked "which Claude Code are you on?" it does not guess from another copy on the box.

Each built-in CLI also says where its version stands against the newest out, which Nouride asks the npm registry once
a day, and against the oldest this Nouride supports: up to date, a newer version out, or older than it supports. A
newer version is offered as soon as it is out, and it is yours to take or leave. Since 0.8.50 nothing is said of
whether a version was tested with this Nouride: the newest one read **newer than tested**, in yellow, on an install
that had just taken it. Where a newer CLI is out that no adapter carries yet, the badge reads **newest you can get**,
with nothing to press. **Home** tells an admin when a CLI an agent works in has an update out. Each week Nouride's own
CI installs each CLI's newest version and checks its handshake with no sign-in.

**Update to** the version, in the same two places, has the server update it for an admin (0.8.50), after one question:
that CLI's agents stop for a minute or two. From a terminal it is `nouride agents update <cli>`. It waits until no turn
runs in that CLI, ten minutes at most, and starts none in it meanwhile; installs the version on offer, the newest out,
as `nouride tools run` installs; then starts the CLI again and checks its handshake for what Nouride uses: steering, and
the modes its presets set. No prompt is sent for the check. A version that fails it stops only that CLI's agents, saying
why, and the version before is offered back: **Go back to** that version, where Update was, or
`nouride agents update <cli> <version>`. After an update the models each agent offers are read again from the new
version, at its next session. The CLIs' own updaters stay off. An agent on a coding CLI starts the update itself where
it holds the `nouride` tool (the orchestrator since 0.8.50, any agent with the tool switched on since 0.8.54): the
update stops its own CLI, so it waits for the agent's turn to end, and the agent is told how it went. One without the
tool asks the orchestrator, or tells you to.

What the installer printed is under the row's **Details**, with the version numbers, while it runs and for ten minutes
after. It opens by itself when an install or an update did not finish.

### Taking one off

**Uninstall** on a CLI's row of **Models → Coding CLIs** takes the program off the server, for an admin (0.8.50); from a
terminal, `nouride agents uninstall <cli>`. **Its accounts stay signed in.** A sign-in is kept by Nouride apart from the
program (a token in its secret store, or the account's own folder), so installing the CLI again finds every account as
it was. A maker may end a sign-in that goes unused for long; then it is **Sign in again**. To take a sign-in away,
remove the account with its own bin, once no agent uses it.

The agents that work in that CLI cannot answer until it is installed again, and the question before the uninstall
names them. One in the middle of something finishes first, as before an update. A CLI that is on the server some other
way (installed by whoever runs the server, or built into its image) has no **Uninstall**: Nouride removes only what it
put there.

## Making one

**Agents → New Agent** makes one like any agent (its name, headline and persona), and under **Answered by** offers
the CLIs the box has, then the **account** it answers with. Making an agent is an admin's to do; an operator sees
New Agent disabled. From a terminal, `nouride agent external <id> <cli>` turns an agent that exists into an external
one, and `nouride agent internal <id>` gives it back to its model.

In the dashboard, **Answered by** at the top of an agent's **Brain** tab says what answers it, and
**Change** moves it, for an admin (0.8.50): from a model to a coding app, from one coding app to another, or back to a
model. It is three steps. Which kind; then which one, where a coding app is installed and signed in on the spot as in
the setup, or a provider and a model are picked; then what will change, before **Switch**. Its chats, memory, files
and skills stay. What the coding app itself remembered of its sessions is not carried over. An agent made on a coding
app alone has no model of its own, so moving it to a model asks for one, and where the install has no provider with a
key it says so and links to **Models**. Its model and effort are changed on the tab itself, as before.

Or ask the orchestrator in chat. It asks what the agent is for and who it is, installs the CLI if the box lacks it (on
your yes), makes the agent, and sends you the link to its Brain tab: the sign-in is yours, there, never in the chat.
Nouride's own model for the agent is the install's default, or the orchestrator's where the install has none.

A small box may not have the room. Measured with a session open and idle, before any work, Claude Code holds about
330 MB and Codex about 190 MB, and working holds more. With less than 512 MiB for the agents' commands, the list says
so and offers none; `nouride agents scan` says the same.

## Signing in

An account is one sign-in of a CLI. **Models → Coding CLIs** lists the CLIs, each a row that opens, one at a time
(0.8.50): closed, a row says the CLI's version or that it is not set up, whether its accounts are signed in, and an
update that is out; open, it has the CLI's accounts, the agents on each, and whether they can answer. A link from an
agent's Brain tab or from Home opens the CLI it is about. **Ask Nouva about coding CLIs**, above the list, writes a
general question to your orchestrator for you to send: what one is, and what an agent in one is for. Every account is
signed in there, once: **Add an account**, or **Sign in** on one already
there, runs the CLI's own sign-in on the box, and the page shows what it prints. An agent is then put on the account,
on its **Brain** tab or when you make it, and answers with that sign-in. Agents on one account share its limits, a
five-hour window included. Signing in, and saving an agent's Brain tab, are an admin's to do.

Whether an agent can answer is asked of its CLI, which takes a second or more each. The list does not wait for that:
it draws at once with what each CLI last said, and a CLI whose answer is more than ten minutes old is asked again
behind it. An agent whose CLI is being asked says **checking…** beside its name until the answer lands, with no
reload; one never asked yet shows a spinner in place of an answer. Point at an agent to read when it was last checked.
What was found is kept across a restart, so the first look after an update is not a wait. **Check again** asks every
CLI now, and an agent's **Brain** tab lists its own accounts the same way.

- **Claude Code** runs its own `setup-token`. Open the link it prints, sign in with your Claude subscription, and paste
  back the code the page then shows you. Nouride keeps the long-lived token it prints in its secret store, never on
  the page, and hands it to each agent's Claude Code on the account as it starts.
- **Codex** prints a link and a one-time code: open the link, sign in to ChatGPT and type the code into OpenAI's page,
  and the sign-in ends by itself. Device-code sign-in has to be switched on first, in your ChatGPT account's security
  settings.
- **Antigravity** signs in with a Google account on a Google AI Pro or Ultra plan: it prints a link,
  and you paste back the code Google's page shows.
- **Grok Build** signs in with a Grok account on a SuperGrok or X Premium+ plan: it prints a link and a code to type
  into xAI's page. The account must be in xAI's **Privacy Mode**: one left in *Legacy (no storage)* is signed in, and
  refuses every message with "Switch to Privacy Mode to use Grok Build".

A sign-in can be good and the account still refuse every message, as that one does. The chat then says why, in the
CLI's own words, and the agent's own model answers where it has one. The agent's **Brain** tab and its account's card
on the Models page say it too, until a message goes through.

Every CLI but Claude Code keeps its sign-in in files rather than printing a token. Those files are kept in a folder of
the account's, in Nouride's data folder where no agent reads, and written into an agent's own folder as its CLI
starts. A CLI renews its sign-in now and then; after each of its turns, what it renewed is copied back to the account,
so the next agent to start on it takes the newest. Two agents on one account working at the same moment can renew it
under each other. The one left with the older sign-in, refused as signed out, is started again on the account's newer
one and its message sent again, once (0.8.50); it was asked to sign in again before. An agent that signed in by itself
before (`nouride agents login <id>` in a terminal still does) keeps that sign-in until its account is signed in on the
page.

A CLI you add signs in with its own `login` words. If its browser sign-in ends on a page on the box that does not load
from your machine, paste that page's address back, and Nouride opens it on the box.

### When an account reaches its limit

An agent can have more than one account to answer with (0.8.38). On its **Brain** tab, **When its account reaches its
limit** lists the accounts it goes on with, in order, picked from the ones signed in on **Models → Coding CLIs**. When
the account it is on reaches a usage limit, Nouride starts its CLI on the next one and sends the message again, once.
The conversation goes on: the CLI's session is kept in the agent's folder, and only the sign-in it starts with changes.
The chat gets one line saying which account reached its limit, until when, and which one the agent goes on with.

Every built-in CLI's agents move (0.8.50); Claude Code's alone did before. A limit is told in one of two ways:

- **By the refused message.** Claude Code and Codex mark a message refused for the account's limit as that.
- **By the account's use, asked at that moment.** Where a message is refused and nothing marks why, or the refusal
  does not say until when, Nouride asks the account's maker once how much of the account is used. A limit used up for
  the model the message ran on was the reason, whatever the refusal said. This is how Antigravity and Grok Build move,
  and Codex too where its refusal says nothing. Where the maker says nothing is left beyond that limit, the account is
  passed over until the limit starts again; where it does not say, for an hour, as a plan may go on past its limit on
  credits.

A move was seen on a real account at its limit for Claude Code. For the others it is held by tests on what each CLI
really says; Grok Build has answered on an account here, and has not yet been seen at a limit.

- A limit is often one model's alone, so it is kept per account and model: an account at its limit for one model still
  answers on another. Where a helper that Claude Code started itself, on another model, reaches that model's limit, the
  agent stays on its account and is told by Claude Code that the helper stopped.
- An account at its limit is passed over until the limit ends, where the CLI said when. Where it did not, it can be
  tried again after an hour. This is kept across a restart.
- An agent that moved stays on the account it moved to, for as long as that one is not at a limit itself. After a
  restart of Nouride it starts from the top of its list again, on the first account that is not at a limit.
- Each agent moves by its own list. Agents that share an account all see that it is at its limit, and each goes to its
  own next one; nothing is switched for every agent at once, and one agent's sign-in never becomes another's.
- When every account in the list is at its limit, nothing is sent. Where each limit said when it ends, the message is
  held until the first of them ends, as below. Where one did not, the agent's own model answers that message and says
  which accounts are spent, and until when.

**While it works on something else.** A limit cuts off nothing else the agent is doing (0.8.72), neither its other
conversations nor a command it left running:

- **Claude Code** goes on with the next account at once, in a second Claude Code beside the first. What is at work in
  the first goes on there until it ends, or until the limit refuses it too and it moves as well; then the first one is
  closed. A conversation that left a command running goes on with the next account too, and is told once that command
  has ended. Claude Code then works on by itself, on what came of the command: refused at the limit there, it goes on
  with the next account as well.
- **The other CLIs** read their sign-in from the agent's folder, so each runs on one account at a time. The message
  waits until the agent's other work is done, and the chat says what it waits for. Another agent that asks this one
  meanwhile is told so at once.

**Before the limit.** An agent can also move on before a message is refused. On its Brain tab, under the accounts,
switch on **Move on before the limit** and set the share of a limit at which it goes on, 90% to begin with. Claude Code
says how much of an account's limits is used while it works (its five-hour and its weekly limit, each with when it
starts again). Once the fullest of them is at or past the agent's share, the agent finishes the message it is
answering, and its next message starts on the next account, with one line in the chat saying so. Nothing is cut off or
sent twice. It is off unless you switch it on, and offered only where the CLI says an account's use.

- The account is passed over, by agents that asked for this, until that limit starts again.
- Each agent goes by its own share: one that did not ask stays on the account, and one with a higher share stays until
  its own.
- Where every other account is near a limit too, or at one, the agent stays where it is until the limit itself.

### How much of an account is used

**Models → Coding CLIs** shows, under each account, how much of its plan is used: each limit with the share of it
used, a bar, and when it starts again. Nouride asks the account's maker for it at most every five minutes, the same
question the CLI's own usage page asks, with the account's own sign-in, and between those reads takes what the CLI says
while it works, where it says it, and says so. Where nothing says it, the account reads **How much of its plan is used
is not known**. An account signed in on this page is read once, with its own sign-in, for every agent on it
(0.8.50). An agent that signed in by itself, in a terminal, has its own use shown under its name.

**In the chat** (0.8.65), a ring beside the model in the header of a chat with an agent on a coding CLI shows a
limit of the account it answers with now: its shortest that holds for the agent's model (the five-hour one where
there is one, else the weekly), or a longer one once that is used up. A limit only one model has, such as Claude's
weekly Fable limit, counts while the agent runs on that model. The share is written inside the ring, on a phone as on
a wide window. Lavender, amber from 80%, and red once it is full, when a wide window writes beside it the time it starts
again ("until 21:00").
Press it for that account's limits, each with its bar, and, where the agent has more than one account, the ones it
goes on with in their order, each ready with its share or full until a time. The accounts are changed on its
**Brain** tab, linked there. An agent on a model has no ring, and neither has a member who may not see the accounts.
It reads what this page reads, so it asks a maker no more often.

| CLI | What is shown |
|---|---|
| Claude Code | Its five-hour and weekly limits, and a model's own weekly limit where it has one |
| Codex | Its short and weekly limits, and whether credits are left beyond them |
| Grok Build | The plan's credits used this period, read from Grok Build while an agent on the account runs |
| Antigravity | Each group of models' limits, weekly and five-hour where the group has one, as Antigravity's own usage command prints them; no model is called for it (0.8.50) |

An account signed in once for its agents is passed over until a limit starts again, before a message is sent there to be
refused, where its maker says that limit is used up and that no credits are left beyond it (Codex's credits, Claude's
extra usage). A model's own limit passes it over for that model alone. Antigravity does not say whether Google's AI
credits are left beyond a limit, so its account is passed over only once a message was refused there, an hour at a
time. Where the maker says credits are left, or says
nothing of them, the account is not passed over: it answered before, and still does. A later read that shows room again
(credits bought, extra usage turned on, a limit that started again early) lets it answer at once.

A message refused for an account's limit that said when it ends, where the agent has no other account to go on with,
is held: the chat is told the agent goes on by itself once that limit ends, and at that time it does, as if you had
said "continue". This is so whether or not the CLI had begun to answer. It is kept across a restart. It is not held
where you said something in that chat since (someone else in a room, or a scheduled job, does not count), or where the
limit ends more than eight days on; then say "continue" yourself. A CLI that is signed out is not held: it is said at
once, with its card to sign it in.

**Models → Coding CLIs** also says, under an account, each limit it is at or near, and beside an agent that moved off
it, where that agent is now. `/status` in a chat names the account the agent is on. In the pack it is the one field, as a
list, and the share beside it:

```toml
[external]
cli = "claude-code"
profile = ["work", "second"]
move_at = 90                        # optional: move on once 90% of a limit is used
```

A CLI you added yourself says nothing of a limit, so the list is not offered for it.

Which accounts go in a list is yours to decide. A subscription is one person's, and its maker's terms say what it may
be used for: moving between several people's accounts to get past their limits may break those terms.

## How it runs

One CLI process per agent, started at its first turn and stopped after five quiet minutes; the next message starts it
again. For a while there are two, where an agent on Claude Code
[moves to its next account](#when-an-account-reaches-its-limit) with something at work on the one it leaves. A CLI still
running a command it left in the background is not stopped, and an update or a restart waits for that command as for a
background job. Each conversation keeps its own CLI session, reopened after a restart where the CLI can. Where each agent is
[its own user](/en/docs/architecture/overview/#each-agent-its-own-user), the CLI runs as that user, with the agent's
folder as its HOME.

A turn goes on for as long as its CLI takes steps, as [any agent's does](/en/docs/manual/chatting/#how-long-a-reply-may-take):
hours, where the work is hours long. An hour of silence stops it, or you, at once, with `/stop` or Stop.

Stopped for its silence, or because the CLI itself stopped in the middle of the turn, it goes on by itself, once
(0.8.73): the chat is told, what it had written so far is sent, and the CLI, started again where it has to be, is
told what happened and where it was. A second time the line says how to go on, with **Continue** under it.

A session that begins new in a conversation that already has turns is told what was said (0.8.55): the session could
not be reopened, the agent's persona changed, the agent moved to another CLI or from a model to one. Its first message
opens with the newest turns, what came in and what the agent answered, about ten of them, said as earlier talk and not
as messages to answer; what did not fit is counted, and the agent can search it with `memory`. Nothing is asked
of a model to pick them. A conversation started over with `/new` begins with nothing, as before.

From 0.8.70 it is also told where its work is: the folder it worked in, and its steps in that conversation that wrote a
file, as the turn records name them (the newest twenty), so it looks at what is there before it does a step again. And
an update of Nouride that changes only Nouride's own lines in the instruction file starts no new session: the session
is kept, and its next message says the lines changed and where to read them. A change to the agent's own persona files
still opens a new one, as does `nouride agent reload`.

A restart that stops a CLI in the middle of a command is said to it as well (0.8.70). The CLI ends the command in its
own words, and Claude Code's read as a person's refusal, so the session's next message opens with a note from Nouride:
the daemon restarted, which step was cut off, and that nobody refused it.

What the CLI says by itself between turns reaches the chat. Claude Code goes on with no message when a command it
left running in the background ends: it reads the output and says what came of it. That arrives as the agent's own
message, as a background job's result does. While such a command runs, the chat lists it above the box you type in,
by the CLI's name, "left running" and its line (0.8.64; see [what an agent has running](/en/docs/manual/chatting/#what-an-agent-has-running-from-its-chat)). The same holds for a helper that Claude Code starts in the background
(0.8.39): the agent's turn in a chat ends once it has said its part, the chat is free while the helper works, and
what came of it arrives as the agent's own message. While it works the chat lists it too, as "Claude Code's helper" with what it was started for, and a restart that was asked for waits for it (0.8.71). A mission's turn waits for such helpers instead. If you write first, it comes before the answer to your message. If
Nouride is stopped at once or crashes while such a command runs, the agent says so after the restart.

An external agent's **Brain** tab holds its CLI, the account it answers with (**In use**;
another is picked with **Use for …**), and what is set in `[external]` in its `config.toml`:

- **Model**: as the CLI names it; the field lists the models the CLI offered once a session has opened. Empty is the
  CLI's default.
- **Lighter model** and **Stronger model** (0.8.52): two more models of the same CLI, for work on a
  [tier](/en/docs/reference/config/#three-model-tiers). Another agent that asks this one with `ask_agent` and
  `tier = "small"` or `"high"` is answered on that model, and where the CLI is the agent's only model, so is a helper
  it starts with `delegate` on that tier. A [mission](/en/docs/manual/missions/#the-model-it-works-on) of this agent
  works on the **Stronger model** (0.8.62), in a session of its own. Empty, that tier runs on **Model**, as everything
  did before. Where the CLI is its only model, the agent is told its three in its instruction file once one is named,
  in the words an agent on a model reads; a conversation already going keeps its session and reads them when its next
  one opens.
- **Effort**, under each of the three (0.8.65): how long that model thinks, picked from the levels the CLI offers for
  the model it is on. Under **Model** it is the agent's one effort (`[llm] effort`), and its first chip, **Default**,
  follows the one set for every agent. Under the lighter and the stronger model it is that tier's own
  (`[llm] small_effort`, `high_effort`), and its first chip, **Same as Effort**, follows the agent's. A level the CLI
  does not offer is dimmed, and saving one for a tier is refused with the ones it does offer.
- **What it may do without asking**: one of three presets, each the CLI's own mode:

| Preset | `permissions` | Claude Code's mode | Codex's mode | Antigravity's mode |
|---|---|---|---|---|
| Free in its folder | `folder` | `bypassPermissions` | `agent-full-access` | `auto` |
| Ask when risky | `risky` | `acceptEdits` | `workspace-write` | `accept-edits` |
| Ask for everything | `all` | `default` | `read-only` | `default` |

Grok Build has no modes Nouride sets yet: it starts in its own. On *Free in its folder*, whatever a
CLI still asks before it acts, Nouride allows without asking you (Antigravity's `auto` still asks before what it cannot
undo); on the other two presets it goes through Nouride's approvals.

*Free in its folder* asks nothing, not before a push, a POST or `ssh` either. Where each agent is its own user, a Linux
service with the `nouride-run` helper, the operating system keeps the CLI out of everything that is not its agent's,
and that is what "its folder" means. On Docker, on macOS or without the helper, the CLI is the daemon's user, which
reads the database and the secret store: nothing holds it to a folder there. Picked there, *Free in its folder* is
free all the same since 0.8.50 (it asked as *Ask when risky* did before, whatever was picked), and the Brain tab says
what that means on such a server: it can do anything Nouride can. Where what it sends out matters, or where people you
do not know can reach the agent, pick *Ask when risky*. A pack that names no preset gets *Free in its folder* where
each agent is its own user, and *Ask when risky* elsewhere. A changed preset or model reaches a conversation already
going at its next message.

Below them, folded, is Nouride's own model for the agent, with its fallbacks: the one that answers a message the CLI
cannot, and runs a mission's review and the helpers the agent starts. Nouride's side jobs for the agent are not on
it: the nightly memory pass, the learning of skills, reading an image, the quick reply to a message sent while it
works, `/btw` and a conversation's name run on the install's default model and its lighter and stronger ones, set on
**Models**, and through the CLI where the install names none. Before 0.8.70 they ran on this folded model, which
could still be the one that answered the agent before it moved to a coding CLI: one its provider had stopped serving
failed every one of them, and nothing on the page said so.

When one of those side jobs cannot be answered for a reason that will not pass by itself (a credential refused, a
model its provider no longer serves, credit gone), the top of the agent's **Brain** tab says so (0.8.70), for an
agent on a model too: once for the job, with how often in the last 24 hours, when last and on which model, however
many messages met it, and `nouride doctor` lists the same with the provider's words. It clears when the job is next
answered, at the latest 24 hours after its last failure. A timeout or a busy provider is not listed. The nightly
memory pass is said where it was before: under **Memory**, **Settings**, and by `nouride doctor`.

```toml
[external]
cli = "claude-code"
profile = "work"
permissions = "risky"
model = "sonnet"
small_model = "haiku"               # optional: for work on the small tier
high_model = "opus"                 # optional: for work on the high tier
```

### Its persona, its sign-ins, its skills

Who it is comes from its persona files, on the Files tab like any agent's: `IDENTITY.md`, `SOUL.md`, `AGENTS.md`,
`MEMORY.md` in its pack. When a session opens, Nouride writes them into the CLI's own instruction file, between markers
it keeps: `workspace/private/<id>/CLAUDE.md` for Claude Code, and for Codex the `AGENTS.md` in its profile folder
(below), which Codex reads whatever folder it works in, a mission in your repository too (from 0.8.4; before, a mission
there answered without the agent's persona). Your own lines in either file, above or below the markers, stay as they
are; the `AGENTS.md` there is the CLI's, not the pack's.

A CLI may keep a memory of its own; Claude Code's own prompt tells it to. Nouride and the other agents do not read it,
so the block tells the CLI that what should last goes in `MEMORY.md` with `memory_write`, and what it learns about a
person in that person's facts (from 0.8.10). Each turn's first message also tells it the time in `[daemon] timezone`
and, once a conversation and again when it changes (a scheduled job's too), how to write where its words go: on
Telegram, no tables.

Each account's sign-in and settings are a profile folder, `workspace/private/<id>/.cli/<cli>/<profile>`
(`.cli/codex/default`), which the CLI is pointed at with `CLAUDE_CONFIG_DIR`, `CODEX_HOME` or `GROK_HOME`. A Claude
Code account signed in on the Models page is a token in the secret store instead. Antigravity has no such folder: it
keeps its own under its home folder, `.gemini`.

Its skills (the ones switched on on its Skills tab) are copied to where the CLI reads its own, whatever folder it
works in, a mission's repository too: when one is switched on or off, and before each message. That is the `skills`
folder of its profile for Claude Code, Codex and Grok Build, and `.gemini/config/skills` in the agent's own folder for
Antigravity. A skill you put in that folder yourself stays, and one that needs a Nouride tool the CLI has no way to
call is left out.

Antigravity reads its skills from its home folder, so they reach it where that is the agent's own folder: on an
install where each agent runs as its own user, and anywhere once Antigravity is signed in as an account on the Models
page. Signed in from the agent's own tab where the agents share one user (Docker, a Mac), its home is one every agent
shares, on a Mac your own, and Nouride puts no agent's skills there. A CLI you add gets them where its row names the
folder it reads its own skills from (`skills_dir`, [below](#a-cli-of-your-own)), by the same rule: in its profile
folder, or in its home folder where that is the agent's own. A row that names no folder gets none. Where skills do not
reach an agent, its Skills tab says so.

The CLI lists its skills as a conversation starts and keeps that list, so a change reaches a conversation as it starts:
in a chat already going, send `/new` or `/reset`. Either starts the CLI's side over too (a new session, with nothing of
the one before), as a rollover and a delete from the dashboard do.

### Nouride's tools, lent

While a turn runs, and only then, the CLI is lent Nouride's tools over MCP: `ask_agent`, `agent_search`, `delegate`, `memory`,
`memory_analyze`, `memory_write`, `person`, `notes`, `schedule`,
`mission`, `work`, `send`, `ask_choice`, `folder`, `agent_configure`, `persona`, `skill_root`, `agent_create`, the skill tools
(`skill_write`, `skill_search`, `skill_install`), `secret_save` and
`attachment_read`, and the agent's own MCP servers from the library, their credentials staying in Nouride. It gets
only those its agent's tool switches give it, and one more: `secret_save`, which an agent on a coding CLI holds
whatever its switches say (0.8.63), since a credential sent in chat reaches its own shell only once it is kept. Each
call meets the same gate, approval level and audit as a model's.
A call that arrives between turns is refused. Claude Code, Codex and Antigravity are lent them (Antigravity since
0.8.50: it takes them without saying so when it starts, and an agent on it had none before); Grok Build where it
says, when it starts, that it takes them. A coding app that asks before it calls a tool (its mode on
**Ask when risky**) is answered by Nouride for these tools (0.8.50), since each call is decided by Nouride's own gate
when it arrives; asked of you as well, it was one call asked about twice. On **Ask for everything** the app's
question is still yours. Claude Code's claude.ai connectors, the Gmail, Drive and Docs tools a
claude.ai sign-in brings, are switched off: they reached outside the gate.

Since 0.8.61 Nouride's own shell, file and web tools are lent the same way, beside the ones the CLI has itself:
`exec`, `session`, `read`, `write`, `edit`, `glob`, `grep`, `web_fetch` and `web_search`, each where the
agent's Tools tab (or `[tools] enabled`) turns it on. Before, they were held back because the CLI has its own, and an
agent moved from a model to a coding CLI lost what only Nouride's do. The CLI's own stay the ones for everyday work,
and the agent is told so. Nouride's are for the rest:

- `exec` runs a command that needs a secret [kept for that command](#secrets-on-a-coding-cli) or sent in chat, and
  starts a job or a service that outlives the turn and tells the agent when it ends.
- `session` holds a program that asks something back.
- `web_search` asks the search service this install is set up with.

A coding CLI gives one call to a lent tool about a minute. So a command run with Nouride's `exec` is waited on for 45
seconds at most: one given longer, by what the call asks or by what the command is (a push), is started as a job and
its end wakes the agent. A `session` wait comes back at 45 seconds saying the program still runs. The time a call
waits for your answer to a question counts too: the whole call answers within 55 seconds, so after a slow answer a
command is waited on for what is left, or started as a job. Each schema a CLI is lent is part of what it reads when a
conversation starts: all nine together are about 12,000 characters. Switch off on the Tools tab what an agent does not
need.

Each conversation's session reaches these tools with a key of its own, which stays the same when Nouride restarts. A
coding app that picks a conversation up again after a restart keeps its tools under the names it used before
(Antigravity names them by that key: before 0.8.56 such a conversation called the old names, was told there was no
such tool, and said Nouride's tools were gone until it was started over with `/new`).

What each of those does for a CLI that it could not do itself:

- **A skill it makes** goes into the household's pool as any agent's does: checked as a draft is, on for itself, on the
  Skills tab for the other agents to switch on, and copied to its CLI's skills folder. One written straight into that
  folder stays its own, in no other agent's pool.
- **A file sent earlier in the conversation** (before a `/new`, or to another agent in the room) comes back from
  `attachment_read` as a path in its own folder, which its file tools open, a picture as a picture.
- **A credential sent in chat** never reaches the CLI's shell: its process keeps the environment it started with, so the
  handle is empty there, and it is told so. With Nouride's `exec` switched on, the handle is the credential in a command
  run with that tool, in the same turn (0.8.61). Asked to keep one, it saves it with `secret_save`, and the CLI is started
  again with it at the agent's next turn, once nothing else of the agent is at work, so no other conversation is cut
  off. It holds `secret_save` whatever its Tools tab (or `[tools] enabled`) names (0.8.63). Before, an agent whose
  switches named neither tool was told to ask you for a `/secret set <name> <value>` line, so a password you had
  pasted had to be sent a second time. Its conversations carry on where the CLI keeps them. A turn that comes while
  another one still works (a
  mission the agent started in the turn that kept the key) waits for that one, up to two minutes, so that it starts
  with the key; past that, or where a command the CLI left running keeps it going, it is told which variables its shell
  does not have yet, rather than asking the person for them again.
- **In a room**, it is told each agent there with the exact text that tags it (on Discord, the bot's id), what each is
  for, and how many hand-offs a chain may run: a tag hands the work over where everyone sees it. In a DM it is told that
  `ask_agent` reaches them and a tag does not, and of twelve at most, the agents
  [the person pinned](/en/docs/manual/office/#pin-agents-and-put-them-in-order) among them: with more agents than that, a
  line says how many are named and that `agent_search` finds the others. Said once a conversation, and again when the
  room's agents change or a pin changes who is named.

A helper started with `delegate` runs on the agent's own model, or, for an agent on a
[subscription alone](#on-a-subscription-alone), through its coding CLI (0.8.50), on the CLI's lighter or stronger model
where the helper was started on that tier and the Brain tab names one (0.8.52). Of `work`, the action `status` is a Nouride model's alone: it reports that model's session, none of which is the CLI's, so a lent call is refused with that said. `nouride`, Nouride's own command line, is lent like any other tool: to an agent that has it switched on
on its Tools tab (0.8.54). From 0.8.50 it was lent to the orchestrator alone, and switched on for any other
agent on a coding CLI it did nothing. A restart or an update of Nouride such an agent asks for waits for its turn to
end, as for any agent; asked to do either at once it is refused, since that would stop its own CLI in the middle of
the turn. Installing a program for every agent stays the orchestrator's, as it is among agents on a Nouride model.

### Secrets on a coding CLI

A secret an agent's pack keeps for every command (`["*"]`) is in the CLI's own shell, as an environment variable, from
the moment the CLI starts. So is one kept for the program the CLI itself is started as. A secret kept for
[some commands only](/en/docs/manual/approvals/#secrets-an-agent-may-spend-but-never-read) (`["curl", "wrangler"]`) is
not: the CLI's shell is not one of those commands, and `$CLOUDFLARE_API_KEY` is empty there. Nouride's `exec` hands it
to a command that matches, as it does for an agent on a model: asked first on the levels that ask, the value never
shown, its output masked.

Since 0.8.61 the agent is told which is which at the start of a conversation, and again when its secrets change: the
variables its own shell has, and the ones only Nouride's `exec` hands, each with its commands. Before, it met an empty
variable, tried other ways to the same service, and asked for a key that was already kept.

Where `exec` is off for such an agent, nothing hands it that secret. Nouride says so in three places: at a start (and
so in `nouride doctor` and under **Setup notes** on the dashboard's Home), as a note on the secret's row on the
**Secrets** page, and in `nouride secret list`. The agent says what stops it instead of asking for the key again. Turn
on `exec` on its Tools tab, or keep the secret for every command.

What the CLI says is masked of every kept secret before Nouride keeps any of it (0.8.61): its steps, its plan and its
reply, in the turn's record, the event stream and the conversation. A command in the CLI's own shell that prints a
secret is the CLI's to read, and it stays in the CLI's own session.

## What Nouride decides, and what the CLI decides

The CLI's own tools (its files, its shell, its web) are the CLI's. The agent's approval level, the fixed list and
its `[tools]` do not reach them; the preset does, as the CLI's own mode. Nouride's own shell, file and web tools,
lent beside them, are held by all three as they are for an agent on a model: a pattern under `[tools] blocked` stops
a command run with Nouride's `exec`, and never one the CLI runs in its own shell. What the CLI asks under its preset comes to
you as a Nouride approval, in your chat or on the dashboard, and in a mission it is parked like any other. No approval
level answers it for you. **Always** is offered only where the CLI offers an always of its own, and the CLI keeps that
rule, not Nouride.

One thing the CLI does with its own tools counts for Nouride's gate (0.8.63): a page it fetched, or a web search it
ran, with its own web tool is outside content for that turn, as a page read with Nouride's `web_fetch` is. Nouride
does not read the page. It sees the step the CLI reports: one the CLI calls a fetch, Claude Code's `WebFetch` and
`WebSearch` by name, Codex's own web search, or Antigravity's `search_web`. From that step to the end of the turn, a command run with Nouride's `exec` that uses a credential
sent in chat asks first (the [secret guard](/en/docs/manual/approvals/#the-secret-guard)), and a `memory_write`, or a
change to a person's record or notes, waits for a person. Before, the approval level alone held such a command. Not
counted: a page the CLI got with its own shell (`curl`), as for an agent on a model, and a fetch by a helper the CLI
started itself where the CLI says whose step it is (Claude Code does).

`/model <name>` in a chat puts the CLI on that model for that chat; the agent's own, for every chat, is set on the Brain
tab. A name is checked against the models the CLI offers (0.8.38), and the reply says what it stands for: `fable` is
whichever Fable the installed version has. A name the CLI does not have is refused with the list of the ones it has,
instead of the next message failing. `/model` alone says the model now and the ones offered, and `/model default` goes
back to the agent's own. While the CLI has not said its list yet (before its first session, or after an update), a name
is taken as written and the reply says it is not checked. The dashboard's model picker and a mission's model ask the CLI
first, which opens a session and calls no model, so they list what it offers.

`/effort high` sets how long the CLI thinks in that chat, from the next message, over the agent's own effort; the
session is set to it as it runs, so the CLI keeps the conversation. Only a level the CLI offers for the model it is on
is taken, by whatever name the CLI gives it: Codex offers `ultra` for one of its models, and `/effort ultra` sets it.
`/effort` alone says the level now and the ones offered. `/effort default` puts back the agent's effort,
or the CLI's own where the agent sets none. The agent's own is set on its CLI tab, for every chat, or from a chat with
`/effort <level> lock` by an admin.

`/status` says which CLI answers and its model, and that the CLI keeps the conversation's context itself, with its size
as the CLI last reported it. Its tokens are the ones the CLI reported at the end of each prompt, cache included. They
are recorded on the CLI's own account, outside `max_daily_cost_usd` and `max_daily_tokens`: the CLI runs on its own
subscription.

## When it cannot answer

When its CLI cannot answer a message (not signed in, not installed, or it failed), the agent's own model answers that
one, starting with a line that says so, and the CLI answers the next once it can. A message the CLI had begun, by a word
or by a step of its work, is not given to the other model, which would do that work a second time (0.8.73), nor is one
you stopped. The line tells a CLI that did not start from one that started and then
refused the message (an account's limit, say), and where the chat is on a model picked with `/model`, it says so and
how to go back.

Its status says why: the CLI is not installed (and how to install it), not signed in, or failed to start. A CLI
updates often, and a new version can change what Nouride uses: the first time a version starts, however it was
installed, Nouride checks its handshake (steering, the presets' modes; since 0.8.24, in place of a one-line question that
spent a prompt). One that fails stops its agent, saying the version did not pass Nouride's check and which version to go
back to, until you go back or update Nouride. The other agents go on.

An external agent can be the orchestrator (0.8.50), on any CLI. **Make orchestrator** on its page does it. The orchestrator is the agent anyone in a room
reaches, and Nouride's approval level and fixed list do not read a coding CLI's own commands, so what its CLI asks
only an admin can answer, in a one-to-one chat too. Each admin gets the question in their own chat. How much it asks
is its own setting on its **Brain** tab, **Free in its folder** by default as for any agent on a coding CLI: on that
setting it asks nothing, so pick **Ask when risky** for an orchestrator that people you do not know can reach. A CLI
Nouride cannot set to ask (Grok Build, one you added that names no modes) asks as its own settings say; the
dashboard says so where it is picked, and what it does ask an admin answers, as above.

## On a subscription alone

Nouride runs with no model provider at all (0.8.50): every agent on a coding CLI, signed in with a subscription you
already pay for, and no API key. The [first-run setup](/en/docs/start/first-run/) offers it under the key form, as
**Use a subscription you already have**, and `nouride setup --cli <id>` does the same from a terminal. The first agent
is made on the CLI you pick, and it is the orchestrator.

What your agents can do stays the same, and so does what Nouride does around them: with no provider, the model is
the one the agent's coding CLI runs, the one you picked for it.

- **The nightly memory pass, the learning of skills and the weekly review of the skill library** each ask the agent's
  coding CLI, one prompt a question, in a session of its own, with none of Nouride's tools and every question of the
  CLI's answered no.
- **A helper started with `delegate`** runs through the same CLI as a turn of its own, in a session beside the chat's,
  with the tools Nouride lends a helper and the same approvals.
- **All of that runs on the model you picked for the agent**, where it ran on the CLI's own default before 0.8.52
  whatever its Brain tab said. Name a **Lighter model** and a **Stronger model** there and work on a tier runs on
  them: a helper started on `small` or `high`, and a side job whose own setting names the tier, such as
  `[memory] pass_model = "small"` for the nightly pass. With neither named, a helper and the nightly pass cost what
  the agent's own turns cost.
- **Memory is searched by keywords.** Search by meaning needs an embedding model, and a coding CLI serves none. Add a
  provider for one (a small model on your own machine will do) and
  [switch it on](/en/docs/architecture/memory/): the agents stay on their coding CLIs.
- **All of it is paid from the account's plan.** What the CLI says a prompt took is counted, toward the memory pass's
  nightly limit and your daily caps; where a CLI says no number, Nouride's own estimate is, marked as one.
- **Nothing answers while the CLI cannot.** Signed out, or at its plan's limit, the agent says what its CLI said and
  answers again once the CLI can: the CLI is its only model. [Several accounts](#when-an-account-reaches-its-limit)
  keep it answering past one plan's limit.

**Models** says this where its list of providers is empty. A provider added there later takes the side jobs (the
memory pass, learning, the weekly review) once one of its models is the install's default on **Models**. Given to an
agent under **Nouride's own model** on its **Brain** tab, it answers when the CLI cannot and runs the helpers the
agent starts.

**One subscription answers everyone.** The orchestrator takes every message that names no agent, a group's and a
room's among them, so whoever you let reach it is answered from the plan of the one account its CLI is signed in with,
and counts against its limits. What a subscription may be used for is its maker's to say: their terms are worth
reading before you pair a second person or add the bot to a group.

**Codex, set to ask, keeps a command from the network and from other folders until it asks.** On *Ask when risky* and
*Ask for everything* Codex runs each command in its own sandbox, which has no network. On *Ask when risky* a command
writes only in the folder it works in and in `/tmp`: not in the shared folder or a project's, though they are the
agent's own. On *Ask for everything* it writes nowhere, so an edit is asked for too. A command that needs more, a
skill's helper that reads a page, an install, a file for the shared folder, fails there the first time; Codex then asks
for that one command, the question comes to the chat like any other, and the command runs on your yes. On your no Codex
stops there with nothing more said: write what it should do instead. Nouride tells an agent on Codex to ask as a
conversation starts, for the network and, from 0.8.73, for other folders: left to itself, Codex more often said the page
could not be reached than asked, and gave up a mission whose file belonged in the shared folder. On *Free in its folder*
there is no sandbox, and nothing is asked.

Before 0.8.73, *Ask when risky* on Codex was its *Auto review* (`agent`). There a model of Codex's own answers what
Codex asks, in your place: a command that deleted a folder outside the agent's own ran with nobody asked. An agent on
that level asks you more often from 0.8.73 on, in its missions too.

**Codex, where its own sandbox cannot start.** Set to ask, Codex runs its commands in its own sandbox. On one virtual
machine that sandbox did not start (`bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted`), and every command
failed before Codex asked anything: an orchestrator on Codex set to ask had no working shell there. A container may
behave the same. Claude Code as the orchestrator, set to ask, ran its commands on a Mac, each asked first.

The sandbox needs a user namespace made by an ordinary user, and Ubuntu 24.04 refuses one by default
(`kernel.apparmor_restrict_unprivileged_userns = 1`). Nouride tries to make one when it looks for the coding CLIs, and
where the host refuses, has Codex run a command that does nothing in its sandbox. Where that fails too, Codex's card on
the **Models** page and `nouride doctor` say so, and which settings it fails on. Set those agents to *Free in its
folder*, which runs Codex without its sandbox, or have whoever runs the server allow it
(`sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`, and the same line in a file under `/etc/sysctl.d/` to keep
it after a restart).

A narrower way lets only the `bwrap` Codex ships make one, and leaves every other program refused: an AppArmor profile
in `/etc/apparmor.d/codex-bwrap`, loaded with `sudo apparmor_parser -r /etc/apparmor.d/codex-bwrap`. Codex's sandbox
starts then, and Nouride says nothing.

```
abi <abi/4.0>,
include <tunables/global>

profile codex-bwrap /**/codex-resources/bwrap flags=(unconfined) {
  userns,
  include if exists <local/codex-bwrap>
}
```

Antigravity has a terminal sandbox of its own too, which its *auto* mode, the one *Free in its folder* uses, runs every
command in. It needs a user namespace of any kind. Where Ubuntu 24.04's AppArmor restricts them, Antigravity finds no
sandbox itself and offers no *auto* mode. Two other things refuse one: a container without nesting, and Nouride's own
service, which restricts namespaces (`RestrictNamespaces=true` in `nouride.service`). There each command would fail
once with `fork/exec …/agy: operation not permitted` before Antigravity ran it again outside the sandbox. Nouride checks
for that, and where it is refused an agent on *Free in its folder* runs in Antigravity's *accept-edits* mode instead,
without that sandbox; the setting still decides each command. Antigravity's card and `nouride doctor` say which of the
two refuses it. Nothing needs changing. To have Antigravity's sandbox in a container without nesting, turn nesting on
(Proxmox and LXD both have it); under Nouride's own service it stays off.

## In a mission

A mission keeps one CLI session from start to end and works in the mission's folder; its checklist is the CLI's plan.
In a git repository, on a box with room, a mission works in a worktree of its own on the branch `mission/<id>`, so two
missions in one repository do not wait for each other, and it ends with that branch. Merging it is the agent's
call, through the approval gate like a push. Helpers it hands work to with `delegate` and `isolated` each get a
worktree of that one, on a branch of their own, for the mission to merge.
[Missions in a repository →](/en/docs/manual/missions/#in-a-repository)

A CLI's mission is held to its hours and tokens, not its turns: it works in one or two long turns of many steps, so its
page and the dashboard count its turns and steps with no limit beside them. Its hours and its tokens stop a turn while
it runs: the CLI is asked to cancel, and the mission waits for you. A CLI says what a prompt spent only when the prompt
ends, so while it runs its tokens are estimated from the size of its context, which the CLI reports after each step;
the count the CLI gives at the end replaces the estimate. A CLI that reports none shows them as unknown. In the `folder` preset
nothing asks before a delete it runs, inside the mission's folder or outside it. Its Linux user's rights are the only
limit, and the mission's page tells it so.

## A CLI of your own

Any CLI that speaks the Agent Client Protocol can be added in the daemon's `config.toml`:

```toml
[[external_clis]]
id = "opencode"
name = "OpenCode"
command = "opencode"
args = ["acp"]
install = "npm i -g opencode-ai"
login = ["auth", "login"]
status = ["auth", "status"]       # exits 0 when signed in; absent: a session it opens says
profile_env = "OPENCODE_HOME"   # absent: its profile is its HOME
skills_dir = "skills"           # where it reads its own skills, inside its profile folder; absent: it gets none
modes = { folder = "build", all = "plan" }
```

A secret it needs is bound to its command in `[security.exec_secrets]`; there is no `env` in the row. An `id` a
built-in CLI has (`claude-code`, `codex`) is refused at load. One of the two built in since (`antigravity`, `grok`)
is yours: your row is kept in its place, and the start says so once, as `nouride config check` does. A CLI you add runs as the agent's own user only where
each agent has one and, with a `login`, is signed in on the account like the others. It is given the agent's skills
where its row names `skills_dir`, the folder that CLI reads its own skills from: a path inside its profile folder, or
with no `profile_env` inside its home folder, where that is the agent's own. A path that leaves the folder is refused
at load.
[Every key →](/en/docs/reference/config/#external_clis)

## Nouride in your editor

The other way round: an agent of yours is the agent in Zed, in OpenBot, or in any other app that speaks ACP. The app
runs `nouride acp` and shows what the agent thinks, each tool call and the answer as they happen. The agent works where
it always does, with its own tools, approvals and memory.

**On the machine Nouride runs on**, this in Zed's `settings.json` is all it takes:

```json
{
  "agent_servers": {
    "Nouride": { "type": "custom", "command": "nouride", "args": ["acp", "--agent", "nouva"] }
  }
}
```

Without `--agent`, the orchestrator answers. Whoever runs the editor has to be able to read this install's control
token: on a Linux install, be in the `nouride` group. In these chats they are an admin.

Open the editor in any folder. The agent works in its own ones and is told which one you have open. Where it needs that
one and may not use it yet, it asks for it, and you say yes on the dashboard.

**On another computer** (0.8.74) the app needs two things:

- the `nouride` program, unpacked from a [download](/en/docs/deployment/binaries/#direct-binary-downloads) for that
  computer. There is nothing to set up, and no Nouride starts there;
- a key. Under **Settings → Connected apps** connect **Another app**, and copy the address and the key:
  [Connected apps](/en/docs/manual/connected-apps/).

```json
{
  "agent_servers": {
    "Nouride": {
      "type": "custom",
      "command": "/path/to/nouride",
      "args": ["acp", "--agent", "nouva", "--url", "https://nouride.example.com"],
      "env": { "NOURIDE_TOKEN": "nmcp_..." }
    }
  }
}
```

A chat there is held to what that connection may do. The agent never sees your computer: a file goes along where you
attach it to a message or name it there with `@`, and one the agent sends comes back as a link that opens for an hour.

**In OpenBot** the same goes under **Settings → Local server settings → Providers → Custom agents → Add agent**: the
command, its arguments, and `NOURIDE_TOKEN` as a variable. Keep the address in the arguments: OpenBot blanks out the
value of every variable wherever an agent writes it, and with the address every link to a file.

- **A call that needs your yes** is asked in the app: once, always where that can be kept, or no. With a key the app asks
  only where it may **Answer approvals**, and never for "always". Where it does not ask, the answer says that Nouride
  waits for your yes, and you give it in your chat or on **Work**. So it is with what only an admin answers and what
  [asks at every level](/en/docs/manual/approvals/#the-fixed-list), wherever the app runs.
- **OpenBot's own permissions decide first.** At "Full access" it says yes by itself to every question it is given. Set
  it to "Ask first" to be asked.
- **Each entry has one agent.** Add an entry for another one. A thread goes on with the agent it began with.
- **OpenBot asks the agent things of its own.** After a message it may ask up to three more, such as whether the work is
  done and what is left to follow up. Each is a conversation of its own in **History** and uses the agent's model.
