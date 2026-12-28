---
title: Connected apps
description: Use your agents, and what they remember, from ChatGPT, Claude, Zed, OpenBot and other AI apps. How to connect one, what it may do there, and how to take it back.
---

An AI app you already use can give your agents work, read what they answer and look up what they remember. You connect
it on the dashboard and decide there what it may do. The agents work where they always do, with their own tools,
approvals and memory.

There are two ways to have them in an app:

- **As something the app can use.** You talk to the app, and it asks one of your agents when you want one. The app has
  to take MCP servers. This page is about that.
- **As the agent you talk to.** Your agent answers in the app's own chat. The app has to speak ACP, as Zed and OpenBot
  do: [Nouride in your editor](/en/docs/manual/external-agents/#nouride-in-your-editor).

![Connected apps: the apps that are let in, and what one of them may do](/media/dashboard-connected-apps.png)

## Connect one

You have to be an admin. Open **Settings → Connected apps** and press **Connect an app**.

1. **Which app it is.** Pick it, or **Another app** for any other that takes an MCP server over HTTP.
2. **What it may do.** A new app may ask one agent, and nothing else. Turn on what more you want it to have
   ([what each switch gives](#what-it-may-do)). Under the switches you say whom it **acts for** (you, or somebody else
   with an account here), with which agents, and how long its **access lasts**: 90 days unless you pick another.
3. **Set it up.** Paste what the page gives you into the app. Then paste the second text, a few lines that tell the app
   when to use Nouride, into the app's own instructions. Without them an app can be connected and never think of asking.
   The page waits for the app's first call, offers a question to try, and says when the app is connected.

The key in the first text is shown one time. If you lose it, **Set it up again** makes a new one.

The address in it is the one your browser has the dashboard open at. For an app on another device, open the dashboard by
an address that device can reach, such as `http://192.168.0.7:@@PORT@@`, and not by `localhost`.

## Where it goes in each app

| App | Connect it | Tell it when to use Nouride |
|---|---|---|
| **ChatGPT** | On chatgpt.com: **Plugins**, the plus, **Add custom MCP server**. The address is its **Server URL**. Pick **OAuth** | **Settings → Personalization → Custom instructions** |
| **Claude** | **Customize → Connectors → Add → Add custom connector**, and the address | **Settings → Your Claude → Instructions** |
| **Zed** | The text goes into `settings.json` | `.rules` in your project |
| **T3 Code** | **Settings → Tools → Add server**: the name `nouride`, **URL**, the address, the header and its value | `AGENTS.md` in your project |
| **Orca** | **Settings → MCP servers → Add a server → Custom server**, and the text | `AGENTS.md` in your project |
| **OpenBot** | **Marketplace → Apps → Add custom → Streamable HTTP**: the name `nouride`, the address, the header and its value | **Agent settings → Instructions** |
| **Hermes** | The command, in a terminal where Hermes is installed. It asks for the key | `SOUL.md` in Hermes' own folder |
| **OpenClaw** | The command, in a terminal where OpenClaw is installed | `AGENTS.md` in OpenClaw's workspace folder |
| **Another app** | An MCP server over HTTP (some say "Streamable HTTP"), with the address, and the key as its bearer token | The app's own instructions or rules |

ChatGPT and Claude come in from the internet and sign in, with no key to paste. Your Nouride needs a public address for
them: [An app outside your network](#an-app-outside-your-network). On a company's plan, whoever runs that workspace may
have to add Nouride there, or allow it.

**Claude Code** is **Another app**. In a terminal, with the address and the key from the page:

```bash
claude mcp add --scope user --transport http nouride http://192.168.0.7:@@PORT@@/mcp \
  --header "Authorization: Bearer nmcp_..."
```

The lines for its instructions go into `CLAUDE.md`. Where your Nouride has a public address, Claude Code can sign in
instead: use that address, leave `--header` out, and run `claude mcp login nouride`. Your browser opens on the
dashboard, and you say yes there.

## What it may do

| Switch | What it gives the app |
|---|---|
| **Ask your agents** | Gives an agent work, with files, follows it, writes again, stops it, and reads the answer and the files that come with it. The one that is on at first |
| **Read memory** | Searches past conversations and what is known about the person it acts for, and reads who each agent is |
| **Save conversations** | Keeps the points of a session for your agents, filed that night |
| **Missions and automations** | Sees them, and drafts a mission, which waits for you to start it |

**More access** holds what to turn on only for an app you trust with your whole Nouride:

| Switch | What it gives the app |
|---|---|
| **Start missions** | Starts a draft without waiting for you |
| **Answer approvals** | Says yes or no in your place, one question at a time |
| **Run commands** | Runs commands on Nouride's machine, as the agent it names and under that agent's approval level |
| **Change settings** | Changes agents, connections, people, access, skills and settings |
| **Use saved secrets** | Uses a saved secret by its name, and saves more. What is in one is blanked out of what it reads |

The last two can be given only to an app that acts for an admin. So can **Run commands** where your agents have no
[user of their own](/en/docs/architecture/overview/#each-agent-its-own-user), as in Docker or on a Mac: a command there
can reach what Nouride keeps for itself. Whoever gets hold of the app, or of its key, can do all that the app may.

What an app reads here goes to that app and to the model behind it. With **Read memory** on, that can be anything your
agents know about you.

## What holds for every app

- **It acts for one person.** It sees the missions, the automations and the approvals of that person, with the agents
  you picked, and of nobody else. Where that person may only look around on the dashboard, their app only reads. When
  their account is removed the app is disconnected, and while they cannot sign in here it is **Stopped**: it reads
  nothing and does nothing. Press it on the list to see why.
- **It has conversations of its own.** It reads the ones it began and no other. You find them in the agent's
  **History**, under the app's name.
- **What needs your yes asks you,** in your chat and on **Work**, with the app's name on it, and the app is told that it
  waits. An app with **Answer approvals** can answer most of these. What only an admin answers, what
  [asks at every level](/en/docs/manual/approvals/#the-fixed-list) and what the app's own commands ask stays yours.
- **What it writes is not taken as your word.** Nothing in it is a command such as `/approve`. What your agents would
  remember because of it waits for your yes, in your chat or under
  [Proposals](/en/docs/architecture/memory/#the-knowledge--memory-page) on **Memory**, and a conversation read back
  later says that it came through an app. An agent you set to `trusted` still writes its notes without asking.
- **What is in a secret is blanked out.** Where it stands in an answer, whole, encoded or a good part of it, the app
  reads its name instead. That catches a slip, and it is no wall: a command that is handed a secret can be made to print
  it backwards. Turn on **Run commands** and **Use saved secrets** together only for an app you would hand the secrets.
- **It is on record.** Each call is a line in the [audit log](/en/docs/manual/approvals/#the-audit-log), with the app
  and the tool it used.

## Change it, or take it back

Press an app on the list for what it may do, and these three:

- **Change access** changes what it may do, for whom, with which agents and for how long. The app keeps its key, and its
  next call is held to the change.
- **Set it up again** makes a new key, good for as long as the first one was. The old one works until the app uses the
  new one.
- **Disconnect** ends its access at once. What it saved stays in your memory.

**Let connected apps in**, above the list, pauses all of them when you turn it off. Nothing is deleted, and they get in
again when you turn it on.

## An app outside your network

At home an app reaches Nouride by its address there. An app somewhere else needs one that is open to the internet and
begins with `https://`. Set it as `[dashboard] public_url`, through a tunnel or a reverse proxy:
[how to get one](/en/docs/manual/schedule/#reaching-a-webhook-from-the-internet).

ChatGPT and Claude always come in this way, on a phone and on your own computer too, since the call is made by their
servers. They sign in: the app sends your browser to a page of your dashboard, **Let ChatGPT in?**, which says where your
answer goes and what the app would get. Press **Let it in** only if you started it yourself. The app renews that sign-in
by itself until its access ends or you disconnect it.

The rest of the dashboard can stay closed to the internet. These are the addresses an app needs, and no others:

```text
/mcp
/.well-known/oauth-protected-resource
/.well-known/oauth-protected-resource/mcp
/.well-known/oauth-authorization-server
/oauth/register
/oauth/authorize
/oauth/token
/oauth/revoke
```

Let through exactly these, each one whole. A rule for everything that begins with `/mcp` also lets through
`/mcp/../dashboard`, and that is your dashboard. For Cloudflare Tunnel, this in its `config.yml` does it:

```yaml
ingress:
  - hostname: nouride.example.com
    path: '^/(mcp|\.well-known/oauth-(protected-resource(/mcp)?|authorization-server)|oauth/(register|authorize|token|revoke))$'
    service: http://localhost:@@PORT@@
  - service: http_status:404
```

The page where you say yes opens at `public_url`, so that has to be an address your own browser reaches. It may be your
address at home: then connect the app from home, and type the public address, with `/mcp` at its end, into the app
yourself.

Name the proxy or the tunnel in `[dashboard] trusted_proxies`, since how often an app may try to sign in is counted by
address: [Exposing the dashboard](/en/docs/deployment/production/#exposing-the-dashboard).

Without `https://` only an app on Nouride's own machine can sign in. Any other is given a key.

## In a terminal

`nouride mcp-server` lists the apps, lets them all in or none, and makes and revokes their keys:
[the commands](/en/docs/cli/reference/#mcp).

## When it does not work

| What happens | Why, and what helps |
|---|---|
| The app says it is not connected any more, or `401` | It was disconnected, its time is over, or the key was not copied whole. Press **Set it up again** |
| The app finds nothing at the address, or `404` | All apps are paused, or the address is wrong: it ends in `/mcp`. Turn on **Let connected apps in** |
| It is connected, and answers without asking your agents | Paste the lines of the second text into its instructions, or name the agent: "Ask Nouva in Nouride what it is working on" |
| It says that Nouride waits for your yes | The question is in your chat and on **Work** |
| ChatGPT or Claude cannot use the address | It has to begin with `https://` and be open to the internet. A name that only your router or Tailscale knows does not do |
