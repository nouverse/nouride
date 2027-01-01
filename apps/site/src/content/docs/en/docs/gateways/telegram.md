---
title: Telegram
description: Creating a bot, group privacy mode, and answering approvals from the chat.
---

Telegram connects over the Bot API with long polling. Webhook mode is not implemented.

## Setting it up

1. Talk to [`@BotFather`](https://t.me/BotFather), send `/newbot`, and copy the token.
2. Store it, the config file holds only the *name* of a secret:

   ```bash
   printf '%s' '123456:ABC-DEF...' | nouride secret set telegram-nouva --stdin
   ```

3. Add the connection:

   ```toml
   [gateways.telegram.nouva]
   enabled = true
   token = "telegram-nouva"
   agent = "nouva"
   ```

4. Restart the daemon, then message the bot.

Or do all of it from the dashboard: **Agents → your agent → Connections**.

![Adding a Telegram connection in the dashboard](/media/gateway-telegram.png)

## The bot's name, bio and picture

A new bot has the name you gave `@BotFather` and no picture. **Profile**, on the connection's card under **Agents → your
agent → Connections**, gives it the agent's own (0.8.73): open it, see what will be sent, and press **Update Telegram**.
Only an admin sees it, and only while the connection is up.

| On Telegram | Starts from | Telegram takes |
|---|---|---|
| Name | the agent's name | 1 to 64 characters |
| Bio, on the bot's profile | the agent's headline | up to 120 characters |
| Picture | the agent's cat | |

Change the name or the bio there for Telegram alone. A text that is too long says by how much, and the button is off
until it fits. Untick the cat to keep the picture the bot has. The next time, the card opens with what you last set, and
**Use Nouride's** brings back the agent's own name or headline.

It goes one way, to this bot, when you press the button. The agent's name and headline in Nouride stay as they are, and
so do its bots on other apps. Nothing is sent by itself: after you change the agent's headline, or what its cat wears,
open the card and update again.

What an update never changes: the bot's `@username`, the longer description an empty chat with it shows (`@BotFather`
changes both), and a name or a bio set for one language through the Bot API, which people who use Telegram in that
language go on seeing.

Telegram limits how often a bot may change these. Past that, the card says when to try again. An update can also go
through in part, the name and not the picture, say: the card names which, and pressing the button again sends what is
left.

Some browsers keep back what a page has drawn, as a guard against tracking. The cat cannot be sent from one of those, and
the card says so. The name and the bio can.

## Groups: privacy mode

By default, **Telegram delivers almost nothing from a group to your bot.** Not the daemon, Telegram.
With privacy mode on, a bot that is not an admin receives only commands and replies to its own
messages, **not** a message that tags its `@username`. From the chat that looks exactly like the bot
being down. Two ways to change that:

- BotFather → `/setprivacy` → **Disable**, then remove the bot from each group and add it again, or
- make the bot a group admin.

The daemon logs a warning at connect when privacy mode is on. Until one of those is true, the agent
answers only replies and commands in that group, and `group_context_messages` has nothing to work
with.

Telegram also never delivers one bot's messages to another bot, privacy mode or not. Two agents in the
same group see each other's replies because the daemon passes them along itself.

## A group that becomes a supergroup

Telegram turns a group into a supergroup when it gets topics, a public link or more than 200 members, and gives it
another id as it does. There is nothing to set up again (0.8.75). The agent goes on in the same group with the same
conversation, memory, schedules and settings.

When you reply to a message from before the change, the agent gets your reply without the message it answers. Say in it
what you mean.

Wherever its id is written, on the dashboard, in `config.toml` or in an agent's own config, it is the old one until the
next restart, and the new one from then on.

## Approvals

When an agent stops to ask permission, the request arrives in the chat as a message: what it wants to
run, and why it is asking. Answer it from the keyboard:

```
/approve
/approve always
/deny
```

`/approve always` is offered only when the request can become a standing grant. `/approve all`
answers everything waiting in the chat.

[Approvals →](/en/docs/manual/approvals/)

## The command menu

The daemon pushes its slash-command list into Telegram's native menu for each bot every time the
connection comes up, so the people using it do not have to know any of them.

```
/commands
```

Does the same by hand, if the menu ever looks out of date.

The list is generated from the same registry that answers the commands, because a list typed out a
second time is a list that goes stale.

## Reconnection

A dropped connection is tried again ten times, the wait doubling from one second to a minute, and
checked every thirty seconds while it is up. That pacing is the adapter's own; a `[resilience]` table
under the gateway set it until 0.8.0, and one still in `config.toml` is named in a warning and ignored.

A connection that exhausts its attempts is not given up on (0.8.46): it tries again by itself every
ten minutes, its row says when, and it comes back when the network or the platform does. It raises
an alert when that begins and another when it is back, if you configured somewhere for alerts to go.
Otherwise it is a line in the log, and you find out when you notice the agent has gone quiet.
`nouride gateway restart <id>` tries at once. A connection whose token is refused is marked dead and
stays so until it has one that works.

What was sent while the bot was offline is not thrown away: Telegram holds it, and the daemon answers
what is recent once it reconnects. [When the daemon restarts →](/en/docs/gateways/overview/#when-the-daemon-restarts)

```bash
nouride gateway                        # status of every connection
nouride gateway restart telegram:nouva
```

## Several Telegram bots

One connection per agent, each with its own token and its own `@username`:

```toml
[gateways.telegram.nouva]
enabled = true
token = "telegram-nouva"
agent = "nouva"

[gateways.telegram.nox]
enabled = true
token = "telegram-nox"
agent = "nox"
```

In a group holding both, addressing becomes required, a message naming nobody is answered by
nobody, rather than by both. [Why, and what counts as addressing →](/en/docs/gateways/overview/#several-bots-in-one-channel)

## Restricting who can use it

Access is handled by the daemon, not by Telegram. By default a stranger gets a pairing code and waits.

```bash
nouride access
nouride access approve <code>
```

[Who may talk to it →](/en/docs/manual/access/)
