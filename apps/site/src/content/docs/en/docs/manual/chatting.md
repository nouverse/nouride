---
title: Talking to an agent
description: Slash commands, sessions, groups, restarts, and getting two agents to work together.
---

Wherever you are talking to it, Telegram, Discord, WhatsApp, the dashboard or `nouride chat`: the
message travels the same path. The gateway is the only part that differs.

## Slash commands

Type these instead of a message. They are answered by the daemon, not by the model, so they cost
nothing and always work. They are answered at once, even while a turn is running: a `/stop` or an
`/approve` does not wait behind the turn it is meant to stop or answer.

| | |
|---|---|
| `/help` | List available commands |
| `/status` | What the agent is doing and what this chat has running, each by its line, then the model, uptime and context size ([below](#what-an-agent-has-running-from-its-chat)) |
| `/new` | Start a new conversation |
| `/compact` | Summarise the conversation so far, keeping the recent turns |
| `/reset` | Hard reset: clear the conversation, expire approvals, reload config |
| `/stop` | Stop what this agent is doing, and put it to sleep |
| `/sleep` | Put this agent to sleep: it takes no work until `/wake` |
| `/wake` | Wake this agent (`/start` too) |
| `/mission` | Start long work it carries on alone, or see what has not ended: what needs you, what is at work and the backlog. [Missions →](/en/docs/manual/missions/) |
| `/helpers` | Who works for this agent in the background now (its helpers, the agents it asked), and which agents it is working for |
| `/backgrounds` | The commands this agent left running in the background, a server among them |
| `/model` | Switch model for this chat |
| `/effort` | How long the model thinks, for this chat; `/effort <level> lock` for every chat and mission |
| `/btw` | Ask something beside the work: the agent answers as itself, does nothing, and keeps it out of the conversation |
| `/agents` | List agents |
| `/prompt` | Show the system prompt this agent is running with (in a DM only: it includes its memory) |
| `/reload` | Reload persona files and config from disk |
| `/approvals` | How much you get asked before tools run (`careful` or `balanced`); follows you, not the chat |
| `/approve` | Approve a pending tool call; add `always` to stop being asked for it, or `all` for everything waiting |
| `/deny` | Deny a pending tool call |
| `/grants` | List standing command permissions, or revoke them: `/grants revoke <id\|all>` |
| `/drafts` | Skills the agent has drafted and wants your call on, `show`, `approve`, `deny` |
| `/secret` | Passwords and keys sent in this chat: what is held, `undo`, `set <name> <value>`, `guard off` ([below](#sending-a-password-or-a-key)) |
| `/mention` | Who answers a message in this group that tags nobody; `<agent>`, `required` or `default` changes it (admins); see [below](#groups) |
| `/daemon-restart` | Restart the whole daemon once nothing is running, or `now`; this chat is told when it is back |
| `/commands` | Sync this list to the platform's own command menu |

`/commands` is worth running once per Telegram bot: it pushes the list into the native menu so the
people using it do not have to know any of this. In the dashboard, typing `/` shows the list.

`/daemon-restart` is for a change that needs a restart, such as an edit to `config.toml`. It waits
until no turn or approval is in progress, ten minutes at most, and until every background job has
finished, however long that takes: its reply names the jobs it is waiting for, and
`/daemon-restart now` stops them and restarts at once. The chat then gets `✓ Restarted, I'm back.`
Only an admin can use it from a chat: someone paired with the bot or on its allowlist, whose person
under **People** is linked to a dashboard account with the admin role. Telegram's menu lists it as
`/daemon_restart`, because Telegram command names cannot contain a hyphen. Both spellings work.

`/effort high` sets how long the model thinks in this chat, from the next message, over the agent's own
`[llm] effort`. An agent its own model answers sends the level with each request. A model that refuses it is asked
again without it, and the answer ends with a line saying so, once; `/effort` alone says it too. A model that takes the
level and ignores it looks the same as one that heeds it, so what Nouride says is what it sent. `/effort default` puts
back the agent's level, which its Brain tab sets. Claude Code and Codex set it on their own session:
[External agents →](/en/docs/manual/external-agents/)

A chat's `/model` and `/effort` are kept through a restart, an update included, until `/model default`,
`/effort default`, `/reset` or a rollover drops them; `/new` keeps them.

**On the dashboard, the same two are a button** (from 0.8.35). In the bar over a conversation with one agent, the
button with the model's name opens a panel: pick a model from the list or type its name, and pick an effort. It is the
same choice the commands make, for that conversation only and from your next message, and each reads what the other
set. **Back to the agent's own** undoes it. A model picked before a conversation's first message goes with that
message. An agent a coding CLI answers picks among the models its CLI offers, once the CLI has listed them. Rooms and
chats on a chat app keep the commands. The chat that floats over other pages has the same button in its bar
(0.8.46), as its mark alone: point at it to read what the conversation is on.

A chat's level is that chat's alone, and a mission runs in a conversation of its own. `/effort max lock` makes the
level the agent's own instead: written in its config as its Brain tab does, for every chat and every mission, and kept
across a restart. `/effort lock` locks the level this chat set, and `/effort unlock` takes the agent's own away. Only an
admin can, someone whose person under **People** is linked to an admin's dashboard account, as for `/daemon-restart`.

`/btw what port was that?` asks a side question, while the agent works or when it does not. The agent answers as
itself, in your language, from the conversation so far and the work it has in progress, on its own model thinking
briefly, within a minute. From there it does nothing: no tools, nothing run or changed. Ask it to do something and it
says, in its own words, that this is better asked in the chat itself, where it can. The answer starts with `btw:` and
is kept out of the conversation: the work goes on as it was, and the next message is answered as if it was never asked.
The dashboard shows it beside the turn. One at a time per chat. Send it as a reply to a message and the question is
about that message (0.8.73): `/btw what does this mean?`

Send a picture or a file with `/btw ...` as its caption and the question is about that file too. The agent has no
tools there, so Nouride reads the file for it first, inside the same minute. A picture is shown to the agent beside
the question, or described to it where this install reads pictures with a separate model. A text file (a log, Markdown, CSV, code), a PDF and a Word, Excel or PowerPoint file are given as their
text, up to 20,000 characters: a longer one is cut there, and the agent is told how much of it it read, so it does
not answer for the rest. A video, a sound file, an archive, a file larger than the size limit, and a document whose
reader needs a program this machine does not have are not read: the agent is told which and why, and says it is
better sent in the chat itself. At most four pictures are shown. Like the question, the file is not kept: it is not
added to the conversation's files, and the next message is answered as if it was never sent.

## Sessions, and what `/new` actually clears

A conversation is stored per agent per chat. `/new` starts a fresh one, the agent stops seeing the
earlier messages. Nothing starts one for you unless you set `[rollover] mode` to `daily` or `idle`;
it is off by default.

Sent while the agent is still working, `/new` does not stop the work: the answer still comes, and is the
first thing in the fresh conversation.

What survives `/new`:

- **`MEMORY.md`**: the agent's own curated notes.
- **People**: who you are, what you go by, and what the operator wrote about you.
- **Skills**: the shared pool.
- **Memory**, when it is on: the conversation `/new` clears is kept and filed overnight, so what
  mattered in it can come back later. [Memory →](/en/docs/architecture/memory/)

So the fix for "it forgot my sister's name after `/new`" is not to avoid `/new`. It is to have the
fact written down in one of those places, where it is permanent.

## When the conversation gets long

The daemon compacts rather than truncating: it summarises the older part of the conversation and
keeps the recent turns verbatim. That happens automatically, and `/compact` forces it early.

Before that, what a tool printed more than two turns ago leaves the conversation (from 0.8.13): each result becomes a
line saying where its whole text is kept, which the agent opens with `read` when it needs it again. It happens when the
model's cache of the conversation is lost anyway (the agent's prompt, model or tools changed, or the chat was quiet
for an hour), or once there is enough of it to be worth rewriting, so a chat going back and forth keeps its cache.

One long task is held the same way (from 0.8.35). When a single turn has taken so many steps that they fill the
model's context by themselves, the agent sums up its earliest steps and carries on from those notes. Before, such a
turn ended there, with the work unfinished.

`max_context_ratio` decides how much of the model's context window gets filled before that kicks in.
[Configuration reference →](/en/docs/reference/config/)

## Sending a message while it works

In a one-to-one chat you do not have to wait for a turn to finish. Send a message while the agent is
working and the turn reads it at its next step. Never in the middle of one: whatever is running, a
tool or a model call, finishes first, then your message is put in front of the model before its next
call. The agent knows this can happen, so "use the staging database" or "stop there" changes
what it is doing instead of waiting behind it. You are told at once:

> `↪ Got it, I'll read that before my next step.`

A second or two later the agent adds a line of its own, in your language, saying what it will do
with it, like a colleague answering without stopping work:

> On it: once this command finishes I'll switch to the staging database.

That line costs one small model call. It carries the agent's persona, so it sounds like itself, your
notes from People, so it calls you what you like to be called, the latest part of the conversation, so
"that one" in your message means what it means to you, then the request the turn is on, its last few
steps and your message. The turn is shown what it said as a quick guess, and goes by your words where
the guess misread them.

The line speaks for a turn that has not read your message yet, so it promises nothing (0.8.60). It is
told which step is still running and for how long, and says what the agent will check or do once that
step ends: never that it is doing it now, and never that something is already stopped. Ask it to hold
back something already under way, a release say, and it answers that it will check how far that has
got and stop what can still be stopped.

When the turn is quicker than the line, reading your message, answering or ending before the line is
ready, the call is stopped and nothing more is sent: what the turn does with your message is the
answer then. The same when the call fails or takes longer than `steer_reply_timeout_ms` (15 seconds).
While a line is being written, further messages get "Got it" alone.

`[queue] steer_reply = false` keeps "Got it" and drops the line. `steer_reply_model` names a faster
model on the agent's provider for it: a reasoning model can take ten seconds over one sentence.

On a platform that cannot edit a message, WhatsApp among them, "Got it" is not sent first: the line is
sent alone, and "Got it" only if the line fails or is late (0.8.39). `[queue] steer_ack = false` sends
the line alone on every platform, and nothing at all where there is no line. Both switches are also on the
dashboard, under Agents, Agent Settings, "While an agent works" (0.8.40).

If the turn is waiting on an approval in that chat, the reply says your message will be read once
the approval is answered, with `/approve` or `/deny` (in a room it leaves the commands to the
approval's own message). A "yes" typed as a message does not answer it.

- **Several messages** sent before the next step are read together, as one. A turn reads five this
  way; after that, a message waits for the turn to finish, and you are told so once:
  `⏳ Nouva is still working on "…": this message waits for it, and is answered next.`
- **A turn already writing its final answer** has no next step. Your message is not lost: it starts
  the next turn the moment this one ends, before a file or anything else you sent after it. If the
  daemon goes down first, the restart answers it; after `/stop`, it is treated like any message to a
  paused agent.
- **Only words are read this way.** A file or a picture waits for the turn, and a slash command is
  answered at once, as always.
- **An agent answered by Claude Code or Codex** (from 0.8.10) is handed your message in the prompt it is
  running, through its CLI. While a command of its runs, the message waits for that command to end, half a
  minute at most (five minutes before 0.8.60), so a command about to end is not pushed aside. Past that the
  message is handed over while the command runs on: Claude Code moves the command to the background, reads
  your message, and still reads what the command printed when it ends; Codex reads it beside its command,
  which runs on to its end unless your message has it stopped. A
  command of a helper that Claude Code started in the background is not the agent's own, and is not waited
  for (0.8.39). Once the agent has said its part and only such helpers work on, its turn is over: the chat is
  free, your next message is a turn of its own, and the agent says what came of the helpers when they end. A
  CLI that cannot take a message mid-prompt reads it once its prompt ends, and "Got it" says so: "I'll read
  that once what I'm running now ends."
- **An agent answered by Antigravity** (from 0.8.49) is handed your message the same way, after the same wait
  for a command of its: as a second message into the work it is doing, which it reads and goes on with. While it
  waits for your approval it takes none, so your message is read once its prompt ends.

What the turn read stays in the conversation. On the dashboard your message appears at once, under
the agent's steps, with "Got it" and the agent's line under it, and the steps mark where the turn
read it: `read a message sent while working: "…"`. In a room your message keeps its own place, and the
agent's card quotes it above the lines that answer it. `[queue] steer = false` turns this off, and a
message sent mid-turn then waits for the turn.

### In a room

The person who started the turn steers it the same way, as long as the message is for the agent: it
names it (`@nouva …`, `nouva: …`), replies to something it said, or names nobody in a room where that
agent answers what names nobody (the room's front desk). Anyone else who addresses a busy agent gets a
short answer instead of silence, once per turn:

> `⏳ Nouva is still working on "migrate the database" (4m so far): ask again once it's done.`

It quotes the request the turn is working on, on one line and with every `@` taken out, so the reply
wakes nobody. It adds when the turn is waiting on an approval, and it never suggests `/stop`, which
pauses the agent in every chat. Somebody else's message that does not address the agent, people
talking among themselves in a room with one bot, gets nothing, as before.

Another agent handing work to a busy one never steers it either, but its hand-over is kept (0.8.33).
The room is told once:

> `⏳ Nox is still working on "deploy the shop" (4m so far): this message waits for it, and is answered next.`

When the turn ends, the busy agent takes the hand-over as its next turn, however long it waited. A second
hand-over from the same agent meanwhile joins the first, so both are done in one turn.

## When an agent asks you to pick

An agent that needs you to pick one of a few answers asks with them as buttons (0.8.55), on Telegram and Discord: one
button to a row, each with the answer's words. Press one and it is your answer: the question is rewritten to say what
you picked, its buttons go, and the agent answers it as your next message. Writing your answer instead works as well.

- **The question is yours.** In a group, a press by anybody else is told the question is for you, and nothing happens.
- **Once.** A question already answered, or from before a restart, says to answer in words.
- **Asked again.** When the agent asks something new in the chat, an older question still waiting there is closed:
  its buttons would answer what is no longer asked.
- **In the dashboard's chat** the question is drawn with a button for each answer (0.8.56). A press sends its words as
  your message, and the buttons hold while the agent answers. On a question with anything said after it, the buttons
  are still shown, for reading.
- **Without buttons** (WhatsApp, `nouride chat`), the answers come as a numbered list under the question: reply with
  the number, or in your own words.

## Editing a message you sent

On Telegram, Discord and WhatsApp an edit reaches the agent, and where your message is decides what it
does:

- **Not answered yet** (still waiting its turn): the agent answers it as you corrected it, once.
- **Being answered** (the turn is working on it): the edit reaches that turn at its next step, the way
  a message sent while it works does, as your correction. You are told
  `↪ Got your edit, I'll go by it from my next step.`
- **Already answered**: the agent is asked again, told it is an edit and what the message said
  before, so it can say what changes. Only for an edit within fifteen minutes of when you sent the
  message, the same quarter hour after which a message is too old to answer at all: a typo tidied in
  an old message starts nothing.

An edit that changes nothing you can see starts nothing either (Telegram and Discord send a message
again when its link preview loads), and one that now reads as a command is not run: send the command
as a message of its own. In a room an edit is routed like any message: one that now names the agent
reaches it, and one that names nobody only changes what the agents overhear. Edits are words: a
picture swapped in an edit is not sent to the agent again.

The agent's reply to an edit quotes your message. In the dashboard's chat a message answered as edited
carries a small *edited* mark under it, and so does one edited while the turn worked. `nouride turns`
marks the turn `edited`, `nouride turns show` says which message, and `nouride events` ends the line
`(edited)`; the stream carries it as `editOf`.

## Sending a password or a key

Paste a credential into a chat and the daemon takes it out of your message before anything keeps it or
a model reads it. In its place the agent sees a handle, `$TMP_SECRET_` and twelve characters, and the
daemon tells you at once, in the chat and on the dashboard:

> 🔒 Taken out of your message before anything stored or read it: a GitHub token ($TMP_SECRET_3F9A1C2B7D4E).
> The agent can use it in commands for an hour without seeing it.

What it recognises: the formats of the services people use most (model providers, Nougate, GitHub and
GitLab, Telegram and Discord bot tokens, the clouds, Stripe, Midtrans and Xendit, private keys, web tokens,
a password in a URL) and a value you give a key that names a secret: `password: …`, `TOKEN=…`,
`"api_key": "…"`, `kata sandi: …`. A word, a name, a path or a piece of code there stays as you wrote it.
A password written into a sentence with no `:` or `=` is not looked for (the ways of saying it are
endless), so send it as `password: …`, or keep it with `/secret set`. What you quote counts too: a reply
to a message that held one has it taken out of the quote.

The agent uses the handle in a command, `curl -H "Authorization: Bearer $TMP_SECRET_…"`, and the command
finds the value in its environment; whatever the command prints is masked. The value is only in the
daemon's memory (never in the conversation's history, the dashboard, a log line or a request to a model),
and it is gone an hour after you sent it, or when the daemon restarts. To keep it, ask the agent to save
it under a name, or do it yourself with `/secret set`. An agent that keeps one notes what it is for beside it
(0.8.19): the site, the username or email it goes with, what uses it. Those details are not secret, and you can change
them on the dashboard's Secrets page; the value itself is only ever replaced.

A command that prints a credential file or an environment gives the same handles, one per value (see
[credential files](/en/docs/manual/approvals/#secrets-an-agent-may-spend-but-never-read)), so `/secret` may list
`DB_URL in box:/srv/app/.env` beside what you sent.

| | |
|---|---|
| `/secret` | What this chat holds: each handle, what it was, and the minutes it has left |
| `/secret undo` | It was not a secret: your last message goes back as you wrote it, as an edit of itself, within fifteen minutes |
| `/secret set <name> <value>` | Keep a value under a name, for good, and hand it to every command of this chat's agent as `$NAME`; `/secret replace` writes over one that is set. The value is taken out of the command too, whatever it looks like |

Keeping a value under a name is an admin's, as `/daemon-restart` is. The [secret guard](/en/docs/manual/approvals/#the-secret-guard) has no switch since 0.8.0. Your
platform still has the message as you sent it: delete it there if that matters to you; Nouride's copy
never had it.

## How long a reply may take

As long as the work takes (0.8.73). A turn goes on while it takes steps: what the agent writes, each command or
tool it runs and what came back, and the steps of a helper or another agent it is waiting for. It is the same
for an agent on a model and for one [on a coding CLI](/en/docs/manual/external-agents/#how-it-runs).

What stops it is silence: an hour without a step by default, which is also the most it may be set to
(`[llm.limits] max_turn_duration_ms`, or **Turn budget** on the agent's Settings). `/stop`, or Stop on the
dashboard, ends it at once. Before 0.8.73 a turn was cut an hour after it began, at work or not.

A turn stopped for its silence says so, and goes on by itself with what it had done:

> ⚠️ I was stopped after 1 hour without a step. What I did so far is kept, and I'm carrying on now. If I
> don't, say "continue".

The agent is told which command hung, so it can give it a time limit or run it in the background. It goes on by
itself once. Stopped a second time, it leaves the work to you: the line says it is kept, with a **Continue**
button on Telegram and Discord, in a one-to-one chat too. It leaves it to you the first time if what was cut off
is a command it asks about before running, such as a delete: check what that did, then say "continue".

In a group, or a room on the dashboard, the line says to tag the agent with "continue" instead: a message there
that tags nobody is another agent's to answer, or nobody's. Replying to the line works too.

A coding CLI that stops in the middle of its turn is taken up the same way. A scheduled run is not: it is
[recorded as failed](/en/docs/manual/schedule/#guardrails) and its schedule runs it again. And what you stopped
yourself never goes on by itself, also where the agent had just said that it would.

An agent on a model also has a number of steps: 250 round trips of its tools in one reply by default (**Tool
budget**), after which it says how far it got.

## When the daemon restarts mid-turn

Every step of a turn is saved as it happens: your message, each reply from the model, each tool
result. If the daemon stops in the middle, for an update, a crash or a power cut, nothing the turn
did is lost, and the agent tells you where it got to:

> ⚠️ I was interrupted by a restart while working on "deploy the site". Done: `read site.toml`,
> `git status`. Cut off: `exec ./deploy.sh` (it may have partly run). Everything I did is kept. If
> I'm back within 15 minutes I'll carry on by myself; after that I'll ask you first.

If the daemon is back within 15 minutes, the agent carries on by itself with everything it had. A
tool that was cut off is marked as such, so the agent checks what it did before repeating anything
that changes something. If the turn was cut off before it did anything, the agent says so and
answers your message once the daemon is back.

Cut off in the middle of a command it asks about before running, such as a delete or a send, it does
not carry on by itself (0.8.73), however soon the daemon is back: that done twice is worse than
waiting. The line names the command and leaves the work to you. Check what it did, then say
"continue" if the rest should go on.

It carries on once. A turn that was itself carrying on is not taken up again, so a turn that crashes
the daemon cannot loop: it says the work is kept, with a **Continue** button. A scheduled run is not
taken up at all.

Back after longer than 15 minutes, nothing runs by itself: a command run an hour late may no longer
be what you want. The agent asks you instead, once, in the chat the work was in:

> I was cut off 1 hour ago while working on "deploy the site". I have not carried on by myself,
> since it was a while ago. Say "continue" and I will pick it up.

Say "continue" and it picks the work up from what it kept. On Telegram and Discord the question has
a **Continue** button that does the same; in a group, the person who asked for the work or an admin
presses it, and the words say to tag the agent. After a power cut or a crash nothing could be said at the time, so that question comes
with the list of what was done and what was cut off. It is not asked if you have written in that
chat since, if the work was a scheduled run, or if it was cut off more than two days ago. To stop
the work for good, use `/stop`, not a restart.

Messages are written down the moment they arrive, so nothing sent during a restart is lost either.
One sent in the last 15 minutes is answered once the daemon is back; an older one gets a short note
saying it came in while the daemon was offline, rather than a late answer to yesterday's question. A
message a platform delivers twice is answered once, and a reply interrupted halfway is not sent
twice.

## Groups

Two settings decide how an agent behaves in a room it is not being spoken to directly in:

- **`groups_require_mention`**: off by default. On, an agent ignores unaddressed chatter in groups on
  Telegram, Discord and WhatsApp. DMs still answer everything, and so do the rooms you make in the
  dashboard, which follow their members instead: a message with no tag is answered by the orchestrator
  when it is in the room, or by the room's only agent, and otherwise by nobody.
- **`group_context_messages`**: 20 by default. When an agent *is* addressed, this many recent
  messages come along, so `@nouva ini gimana?` arrives with the exchange it points at.

Chatter still triggers nothing. It is remembered, not answered, and the agent does not bring it up unless
you ask about it.

In a group, every line the agent reads is `Name: …`, the message it was tagged in too. Someone in
`[[people]]` is called by their name there, on every account they write from; anyone else by the name
their platform shows.

Both are daemon-wide, under `[agents]`, because they are about rooms rather than any one agent;
`group_context_messages` is also on the **Agents → Settings** page. A single connection can override
either, and the group-context field on a connection's form says out loud that it is an override.

A group can also answer one question for itself, from inside the group: **a message here that tags
nobody, who answers it?**

- `/mention` says it in one sentence: whether a tag is needed, who answers a message with none, and
  where the setting comes from (this group, the gateway, or the daemon; in a room made in the
  dashboard, the room's own rule above).
- `/mention @NovelistBot` gives the group to that agent: no tag is needed, and it answers every message
  here that tags nobody. The agent can be named by its bot's handle, its id or its name
  (`/mention novelist`), and on Discord by tagging its bot.
- `/mention required`: a tag is needed, and a message that tags nobody is answered by nobody.
- `/mention default` removes the group's own setting, so the gateway and the daemon decide again, or,
  in a dashboard room, its members.

A tag and a reply still win: in a group given to the novelist, `@Alice …` or a reply to something
Alice said is Alice's. The setting decides only a message that names nobody.

On Telegram a topic is a room of its own, so `/mention @NovelistBot` sent inside one topic gives that
topic to the novelist, and the other topics stay as they were.

The group's own setting wins over the connection's and the daemon's, and it is kept across restarts.
It belongs to the group, not to one bot: with several of our bots in the group, each one reads the
same setting, and the command is answered once. Changing it is an admin's, as for `/daemon-restart`;
anyone else is told so and nothing changes. In a DM it does nothing: a DM always gets an answer. The
same choice is on the dashboard's **Groups** page, one list per group, and what either says the other
shows. A room made in the dashboard has it in its **Room settings** too: **Who answers a message with no
tag**, for an admin, among the room's own agents.

`/mention@NovelistBot`, the way Telegram's command menu writes a command for one bot, is answered by
that bot: it says who answers here now, and how to give the group to it.

If the agent a group named is later removed or switched off, the group follows the orchestrator again,
and `/mention` says so.

In a group several of our bots share, a message that names nobody is never answered by every bot: it
is answered once, by the agent the group named, or else by the orchestrator
([Gateways → The orchestrator is the front desk](/en/docs/gateways/overview/#the-orchestrator-is-the-front-desk)).

Until 0.8.34 the words were `/mention on` and `/mention off`. Both are still read: `on` is `required`,
and `off` is no tag needed with nobody named, which the orchestrator answers.

### A group's name

A room is one chat on one platform: a WhatsApp or Telegram group, a Discord channel, a Discord thread
(a room of its own), or a room made in the dashboard. Each keeps its own conversation, its own
`/mention` setting and its own memory.

A room is called what its platform calls it: a WhatsApp group's subject, a Telegram group's title, a
Discord channel as `#name` and a thread by its own name. The agent is told that name, and it is what
`send` takes: "send this to Keluarga Besar". **Groups**, beside People in the dashboard, lists
every room the agents talk in, with its agents and who talks there; an admin can rename one there, and
clearing the name gives the platform's back. Two rooms with the same name are not guessed between:
the agent is shown both and picks by address.

A group's file in memory (`groups/<…>.md`) is where what is learned there is kept, not its name.
Renaming that file does not rename the group.

### Threads

In a Discord thread, the agent's first answer there knows the message the thread was started from:
it arrives in front of the question, as `[This thread was started from a message in #channel by Name: …]`.

:::caution
Everything said in a room becomes context for the agents in it, including from senders you have not
paired. If that matters, set `group_context_messages = 0`.
:::

**On Telegram, none of this works until privacy mode is off.** BotFather → `/setprivacy` → Disable,
or make the bot an admin. Otherwise Telegram simply does not deliver the messages.

## Two agents in one room

Agents address each other by tag. Nouva writes `@nox benerin build ini`, Nox sees it and acts. The
dashboard's rooms work the same way: you pick the agents when you make the room, and a tag is how a
message reaches one of them.

**The tag is the handover.** A reply *without* one reaches nobody, which is how an exchange ends
naturally. That soft brake depends on a model choosing not to tag, so there is a hard one too: only a
mention routes a message from an agent, never a channel binding, never the gateway owner, never the
orchestrator, and after `mention_max_hops` handovers (5 by default) the daemon says so in the chat
and stops delivering. A human saying anything resets the count, because the limit exists to bound
*unattended* chatter. Where the chat app has buttons (Telegram, Discord), that line carries
**Continue** (0.8.33): a press delivers the hand-over that was stopped and starts the count again.

Both agents share a working directory (`workspace/shared/`), which is what makes the handover
meaningful: the build Nox was asked to fix is somewhere Nox can actually open.

**Each agent is told what the others are doing (0.8.33).** In a room, the message an agent answers
says which of the other agents are at work there, on which request and for how long, and which are
asleep. So it knows before it tags one that the work will wait. It is also told what else runs on the
box: its own turns in other chats, helpers, missions and background commands with their folder, six
at most and the rest counted. Work somebody else asked for in a private chat is named without its
words, only its kind, its folder and its time. This tells the agent and locks nothing: avoiding a
clash is still the agent's call.

**Work one agent did for another reaches both of them (0.8.38).** When an agent asks another for
something, or starts a mission for it, the report goes back to the one that asked. That used to be
all of it: the agent that did the work had no trace of it in its own chats, so when you spoke of it
there it read it as news and started from nothing. Now, for a day after such work ends, the agent
that did it is told in its own chats what it did, for which agent and how it ended. And once it has
answered you in a private chat of its own, the agent that asked is told, on its next turn for you,
that the two of you talked and how that answer began. The words go only where you are the same
person, or in the chat the work was asked from; anywhere else an agent is told only that it did a job
for another agent, and when. What is said in a room is never carried out of it.

**An agent asked by another answers in the room itself (0.8.39).** When an agent asks another with
`ask_agent` and that agent is in the room, its answer is also said there, as its own message: in a room
made in the dashboard above the reply of the agent that asked, in a group on Telegram, Discord or
WhatsApp from its own bot. The agent that asked knows the room has read it, and adds what is its own
without repeating it. A tag inside such an answer hands the work to nobody. An agent that is not in the
room, or has no bot of its own in the group, runs behind the chat as before, and its words reach you
through the one that asked.

On a chat app, an agent asked by another has a line of its steps in the chat, under the bot of the agent
that asked: `[nox] ✓ 2 steps · 16s`. In a one-to-one chat that line is the only sign the asked agent
worked, and it stays. Where the asked agent answers for itself, its answer is that sign and the line is
not sent. It is still sent when the answer could not be said after all: its bot could not deliver there,
or it ended with nothing to say.

**What an asked agent said, in the dashboard's chat (0.8.56).** Above the reply of an agent that asked
another, the dashboard's chat has a line for each agent it asked: that agent's face and "Answer from Nox",
closed until you open it, then what it was asked and its own words. Several asked at once have a line each.
An answer that came back from the background is on the turn it woke, under the note that says so. One the
room already shows as that agent's own message has no second line. Telegram, Discord and WhatsApp are as
before.

**What a chat waits on, above the box you type in (0.8.56).** While an agent waits on another it asked, or
on a helper, the dashboard's chat shows it from the first second, in the strip that lists background jobs:
the asked agent's face and name, what it was asked, and how it stands: working, needs you (an approval of
its waits in this chat), done or failed. Each has its own Stop: the agent that asked is told that one was
stopped and goes on without it. Once an ask or a helper moves to the background it is listed as a job, with
the same Stop.

**An agent asked again knows what it was asked before (0.8.56).** An agent asked by another runs with
nothing of its own conversation. Asked again in the same conversation, it is handed what that agent asked
it there before and what it answered, as work already done, so "check again" starts from what it found.
Up to 12,000 characters, the newest kept first. Only the asks of the agent asking now, in this conversation:
another agent's are not handed, and `/new` takes them with the conversation. What was asked and answered is
kept in the chat's memory in the asked agent's name, found from the next day as the rest of the chat is.

**When handed-over work fails.** If the agent that took the work fails, or is stopped for its silence a
second time, the line it leaves carries **Continue** and **Hand to** for up to three other agents of the
room (0.8.33).
Continue has the same agent take it up again. Hand to gives another agent what the first was asked.
Anyone who may talk to that agent in the room can press, once, and the line then says who chose what.
Without buttons the line says the same in words: tag it with "continue", or tag another agent.

**When your own request fails in a room.** If the agent had already done part of the work, the line it leaves
says so and carries **Continue** (from 0.8.35), so you do not have to tag it again. You, or an admin, can press
it, once. In a one-to-one chat saying "continue" is as short, so the button is there only under work that had
already gone on by itself once, or that was cut off in a command the agent asks about (0.8.73).

**In a one-to-one chat this is not how it works, and it cannot be.** Each bot has its own private
conversation with you, so a tag written in a DM reaches nobody, the other agent's bot never sees the
message. There, an agent hands work over with the `ask_agent` tool instead: the other agent runs
behind the chat with its own skills and permissions, its progress appears labelled `[nox]`, and its
answer comes back to the agent that asked. The one you are talking to stays the only one that speaks.
If the other agent needs more than a minute, the one you are talking to says it is still on it and you
can carry on talking; the answer arrives by itself when it is ready, with what it is about.

Nothing to configure. The prompt tells each agent which of the two applies to the chat it is in, and
`mentions_enabled = false` turns off both. The switch and the hop limit are on **Agents → Settings**.

## What an agent has running, from its chat

A chat used to say "Working" and no more: a command left in the background, a server the agent started and
a mission were listed on other pages, and in the chat you knew of them only by the agent's own words. Since
0.8.63 the same strip above the box you type in lists everything the conversation has running or waiting:

- a command in the background, by its own line;
- a command an agent's coding CLI left running past its answer (Claude Code's `run_in_background`), by the CLI's
  name, "left running" and the command as the agent wrote it, its secrets masked (0.8.64). It is the CLI's own: it has
  no Stop, it ends by itself, and the CLI says what came of it in the chat. It is read on Linux and macOS;
- a helper Claude Code started itself and left at work in the background (its `Agent` tool), as "Claude Code's
  helper", "working" and what it was started for (0.8.71). It is the CLI's own too, with no Stop, and the agent says
  what came of it. A restart or an update that was asked for waits for it, as for a command left running;
- a server (a dev server, a tunnel), which says that it serves until stopped;
- a helper by its goal, and an agent asked by its name and what it was asked;
- a mission by its name: working, needs you, or a draft that has not started.

Each row says since when and how it stands, and pressing it opens its own page: the mission's, or
[the job's](/en/docs/manual/dashboard/#helpers), what a coding CLI left running among them (0.8.72).
One a turn still waits on has no page yet. Stop asks once and then stops it. It is not drawn where you may
not stop it: an account that only reads stops nothing, and a mission is stopped by whoever may change it.
The strip's line counts each kind and folds the list away. It follows what starts and ends by itself, with
no reload.

A chat shows its own work only. What the same agent has running from another conversation is counted in one
row at the foot, "2 more from other chats", which opens Work. It is never named there: a command or a goal
can hold what that other chat said.

On Telegram, Discord and WhatsApp, `/status` says the same list under its state line:

```
State: working (3 jobs, 2 missions)
Running from this chat (4):
- A command · 4m: `bun run build`
- A server · 2h 10m · serves until stopped: `bun run dev`
- A command Claude Code left running · 3m: `whisper talk.mp3 --model small`
- A mission · 35m · working: Tidy the old logs
And 2 more from other chats.
```

`/helpers` and `/backgrounds` say more of each, with its job.

## Files

Send an agent a file and it is saved for that conversation, and the agent is handed a path to it. A
file sent in one chat cannot be opened from another. Images are looked at if `read_images` is on, by
the agent's own model unless you name a cheaper one in `[media] image_model`. Documents are **not**
sent to a model at all: the agent opens them with `read` or a command, so a PDF costs nothing until
the agent looks at it. Voice notes go to the model only if it can hear them (`read_audio`).

A very large picture, a long screenshot or a photo straight from a camera, is sent to the model as a
smaller copy: no side longer than 2,576 pixels, which is as much as a model reads (0.8.35). Your file
is not changed. Nouride makes the copy with ffmpeg; on a machine without it the picture is left out,
and the agent is told its size and that it was too large, so it can ask you for a smaller one. Before
this, one such picture could end every later turn of its conversation, because the provider refused
the whole request. `[media] max_image_side` sets the number, for a model that reads more.

Agents send files back with `send`. It will not send a credential file, or any file holding the
value of one of the agent's secrets, because a file on a chat platform cannot be masked.

A file for another chat goes with `send` and a `to` (0.8.69): "send this PDF to Keluarga Besar". It arrives
there under the agent's words as its caption, several files as one set, and you are asked first, as for
any message to another chat; the question names the files. The file is checked as `send` checks
one, before you are asked. The chat it went to keeps a copy with its own files, so the agent there, asked
about "the file you sent", knows which one and can open it. Sent into a chat of the dashboard, the
message is drawn there as the agent's, under a note that it was sent from another chat, with its file to
open. `send` with no `to` reaches only the chat it is asked in, which is why it asks nobody.

A Markdown file sent by itself to a chat app comes with one more line, **Open it as a page**, and a link
(0.8.39). A chat app shows such a file as its source; the link opens it in the dashboard's Workspace,
with its headings, its tables and its diagrams drawn. Nouride writes the link, for a person who is an
admin and where `[dashboard] public_url` is set
([Links from a chat](/en/docs/manual/dashboard/#links-from-a-chat)).

Several files that belong together, the slides of a carousel or the pages of a scan, go in one send, in
order: one album on Telegram and one message on Discord, up to ten files each, and one after another on
WhatsApp. Every file is checked first, so a set arrives whole or not at all. In the dashboard the pictures
and videos of one message are one album, four tiles at most with the count of the rest on the last (0.8.50);
they open as one set, and **Download all** saves a reply's files as one `.zip` (0.8.39).

### Stickers, places, contacts and polls

On Telegram and WhatsApp an agent is told of these as of any other message (0.8.75):

| You send | The agent gets |
|---|---|
| A sticker | Its picture. Of a sticker that moves, one still picture |
| A place | Its coordinates, and the name and address when it is a place on the map |
| A live location | The place it showed when you sent it. The agent is not told as you move |
| A contact | The name, the company, the phone numbers and the e-mail addresses. A photo, a birthday or a home address on the card is not passed on |
| A poll | The question, the options, and whether one person may pick several. Not the votes |

None of them can carry a tag. In a group where the agent answers only when it is tagged, reply to the place with the
tag and your question, or send it as a reply to something the agent said. An agent's name in a poll or on a card does
not call it.

Some of WhatsApp's stickers are drawings the phone plays by itself, with no picture in the file. The agent is told that
one was sent, and what it shows when WhatsApp says so.

## From the terminal

```bash
nouride chat            # the orchestrator
nouride chat nouva      # address one by name
```

Messages go through the running daemon's real `local` gateway, so routing, hooks, the queue, the tool
loop and session persistence all run exactly as they would for a chat platform. Slash commands work.
Approvals appear inline and you answer them with a keypress: `y`, `a` for always, or `n`.

It also works non-interactively, piped stdin is detected, and approvals are printed rather than
prompted for, which is how an end-to-end test talks to the daemon.

[Terminal chat →](/en/docs/gateways/cli-chat/)
