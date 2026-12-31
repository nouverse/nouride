---
title: Command reference
description: Every nouride command, grouped the way they are reached for.
---

```bash
nouride help              # the same list, from the binary itself
nouride <command> --help  # only that command's lines
nouride version
```

Two kinds of command, and the split matters:

- **`nouride start`** boots the daemon in this process.
- **Everything else** talks to a *running* daemon over the control API.

A CLI that booted its own daemon to answer `nouride status` would report on a process nobody is
using, and `nouride chat` would talk to a second copy with its own gateway connections, two Telegram
bots polling one token.

A handful of commands need no daemon at all: `help`, `version`, `setup`, `doctor`, `service`,
`policy`, `config`, `stop`, `db`, `users reset`, `pkg`, `tools run`, and `gateway rename`.

## Exit codes, `--json` and flags

| Exit code | |
|---|---|
| 0 | done |
| 1 | it failed: the daemon refused or could not be reached, or `doctor` found a problem |
| 2 | it was asked wrongly: an unknown command or action, a flag or a word the command does not take, a missing or malformed argument |

Any command takes `--json` and prints one object on stdout instead of lines,
`{"ok": …, "data": …, "error": …, "hint": …}`, where `data` is what the command answered with. `chat`,
`start`, `setup` and `logs -f` keep the terminal rather than answering once, and refuse it.

A flag's value goes after it or after `=`: `--limit 5` is `--limit=5`. After a bare `--` nothing is a flag,
so `nouride policy check -- ls --help` asks about `ls --help`. A secret is read from stdin with `--stdin`.

The old spellings 0.7.x still read are refused since 0.8.0, exit 2, naming what to write instead:
`--value-stdin`, `--key-stdin` and `--token-stdin` are `--stdin`; `--isolated` is `--session isolated`;
`approvals approve` is `approvals allow-once`; `people forget` is `people remove`.

A flag a command does not read is refused, exit 2, and since 0.7.11 so is a word it does not read:
`reload` after `nouride agents` used to be dropped, and the agents listed; now it is refused before anything is
asked of the daemon, and pointed at `nouride agent reload`, the command that takes it. A mistyped command or action
is answered with the one most likely meant, still exit 2: *missions* for a command gets *Did you mean
`nouride mission`?*, and *lst* after `nouride jobs` gets *Did you mean `nouride jobs list`?*

:::note[How an agent reaches the CLI]
An agent that holds the `nouride` tool can run these commands through it, and only through it: `exec`
refuses this install's own binary. The tool always runs this install's binary from the install
directory, so the agent never reads the control token, and every call goes through the same gate as
`exec`: approvals, grants and the fixed list still apply. An agent can be given the daemon's
control surface without being given a general shell.
:::

## Where it looks

The CLI finds the install the way the daemon does: `$NOURIDE_CONFIG`, then `$NOURIDE_HOME`, then the
working directory, then the directory the binary is installed in. So an installed `nouride` works
from any directory, and a directory with its own `.nouride/` or `config.toml` wins over it. It reads
`data/.control-token` from that install for auth. Two environment variables point it somewhere else
entirely:

```bash
export NOURIDE_URL=https://nouride.example.com
export NOURIDE_TOKEN=<contents of that box's data/.control-token>
```

---

## Running the daemon

```bash
nouride start                     # run the engine in this process
nouride stop                      # stop this install's daemon (no token needed)
nouride restart                   # restart once nothing is running; --now does not wait
nouride restart --wait            # and return once it is back; exit 1, saying why, if it is not
```

`stop` is the one command that reaches the daemon without the control API: it reads the lock file and
sends a signal, which is the path that still works when the HTTP server is what has wedged.

`restart` waits the way `update --start` does: until no turn is running or queued and no approval is
pending, for ten minutes at most, and until no background job is working, however long that takes.
It names the jobs it is waiting for. `--now` restarts at once and stops them. The dashboard's
**Restart** on Home and `/daemon-restart` in a chat do the same.

An agent must pass `--then "<follow-up>"` (or `--no-then`). The command ends the conversation it was
run from, so the follow-up turn is created *before* the service goes down, and a restart that goes
wrong is still met by whoever asked for it. The follow-up fires `--in` seconds (default 10) after the
restart itself, not after the command. Run by an agent, it comes back to the same conversation; from a
terminal, name it with `--gateway`, `--chat` and `--agent`. A person at a terminal needs neither flag.

With nothing supervising the daemon, `restart` refuses rather than silently stopping you. `--force`
stops it anyway.

`--wait` follows the restart through `/health`: still finishing what runs, stopped, starting and on which step,
back. It gives up after twelve minutes, and says so differently when the old process is still finishing a
background job, which has no time limit, than when the new one did not come back.

## Setting up

```bash
nouride setup                     # interactive
nouride setup --yes --provider anthropic --api-key-from-env ANTHROPIC_API_KEY --agent nouva
```

Flags: `--provider`, `--base-url`, `--api-key-from-env`, `--agent`, `--name`, `--model`, `--prompt`,
`--headline`, `--config`, `--yes`. There is deliberately no `--api-key`.

Run again, it goes on from where it stopped, as the dashboard's wizard does (0.8.38): with a provider set up and no
agent yet, it keeps the provider and goes on at the agent; with both, it says the install is set up and changes
nothing. An agent id that cannot be used (`nouride` is reserved, say) is refused before anything is written, and asked
again when you are typing. Its last lines say how to start what it set up, `docker compose up -d` in a container.
[First run →](/en/docs/start/first-run/#doing-it-over-ssh-instead)

## Looking at it

```bash
nouride status                    # one screen: agents, gateways, queue
nouride doctor [--fix]            # diagnose a setup that is not working; --fix narrows a secret's file mode
nouride doctor --heap [--snapshot] # what the daemon's memory holds by kind of object (admin); --snapshot also writes a private heap file
nouride logs [-n N] [-f] [--level <level>] [--component <name>]   # the daemon's own log: works with no journal, and remotely
nouride audit [limit]             # recent audited actions
nouride sessions [limit]          # stored conversations
nouride turns [--agent <id>] [--limit N]   # the newest turns, with what each cost
nouride turns show <id>           # one turn whole: every model call (tokens, cost, latency, retries), steps, tool calls
nouride events [--turn <id>] [-f] # what turns do as it is written: steps, the answer, tool calls, model calls
nouride jobs                      # what runs, and the last five ended
nouride jobs --all                # every job kept
nouride jobs log <id>
nouride jobs kill <id>
nouride mission                   # missions: needs you first, then what runs, drafts, and the last five ended
nouride mission show <id>         # one in full: goal, checks, checklist, limits, report
nouride mission stop <id>
nouride mission continue <id> [text]  # on past a limit or a pause; an ended one opened again, with what to do now (0.8.73)
nouride mission accept <id>       # starts a draft; done, where one waits for your yes
nouride mission pause <id>        # hold a running or queued one where it is, its work kept; continue goes on
nouride mission answer <id> <answer>
nouride mission tell <id> <words> # words for it while it works: read before its next step
nouride mission delete <id>       # an ended one gone: its conversation, checklist and own folder (--force: work nobody committed too)
```

## Talking to it

```bash
nouride chat [agent]              # interactive chat, no bot token needed
```

## Agents

```bash
nouride agents                    # list: working, asleep, waiting for you or idle, and what waits beside the work
nouride agents scan               # the coding CLIs this box has for external agents, and what each runs on
nouride agents login <id>         # sign an external agent's CLI in: run on the box, answered here
nouride agents install <cli>      # a built-in coding CLI, by npm or its maker's own installer, for every agent
nouride agents update <cli> [<version>]   # to the newest version out, or to <version>
nouride agents uninstall <cli>    # the program taken off; its accounts stay signed in
nouride agent sleep <id>          # takes no work until wake, through a restart too (pause works too)
nouride agent wake  <id>          # (resume works too)
nouride agent reload <id>
nouride agent enable  <id>        # written to config.toml, so it survives a restart
nouride agent disable <id>
nouride agent external <id> <cli> [--profile <name>]   # a coding CLI answers it instead of its model
nouride agent internal <id>       # its model answers it again
nouride agent delete <id>         # for good, after its id is typed: what makes it run goes, its chats and memories stay
nouride agent skill-root add <id> <path>   # it takes the skills in that project's .agents/skills as its own
nouride agent skill-root rm  <id> <path>
nouride agent machine-group add <id> <group>   # one of this machine's groups for its user, such as docker
nouride agent machine-group rm  <id> <group>   # taken away; a group you gave by hand is not Nouride's to take
nouride agent machine-group list <id>          # the groups Nouride gave it
nouride agent folder add <id> <path> [--read-only]   # a folder it works in beside its own, let in where it is its own user
nouride agent folder rm  <id> <path>                 # taken away, its rights with it, wherever the folder was moved
nouride agent folder rm  <id> <path> --now-at <path> # moved and not found: where it is now
nouride agent folder rm  <id> <path> --gone          # moved and not found: it was deleted
nouride agent folder rm  <id> <path> --drive-gone    # on a drive not connected that is gone for good
nouride agent folder list <id>                       # its folders, and whether each reaches
nouride acp [--agent <id>] [--url <address>]   # an agent in Zed, OpenBot or another app that speaks ACP; the app runs this
```

`agents scan` looks again each time, and prints each CLI by its own version (Claude Code 2.1.323) with the command
Nouride starts and, under it, everything it runs on: Node, the ACP adapter, the CLI the adapter carries, and the
adapter's other packages (0.8.38). Under each built-in CLI it says where its version stands against the newest out,
which it asks the npm registry at most once a day, and the oldest this Nouride supports; a newer version is offered
as soon as it is out. `nouride doctor` says the same. `agents update` with no version
installs the one on offer. `agents install`, `agents update` and `agents uninstall` are run by the server, as the
buttons on **Models → Coding CLIs** have them run (0.8.50), and the command prints how it goes. `agents uninstall`
removes a CLI Nouride installed, never one that is on the server some other way, and ends by naming the agents that
cannot answer until it is installed again. `agents login` runs the CLI's sign-in on the box, in
that agent's own profile, and shows here what it prints; a line you type is its next input, and Ctrl-D stops it.
`agent external` and `agent internal` are an admin's, as signing in is. `acp` is started by an app, not typed: it
speaks the Agent Client Protocol on stdin and stdout. Without `--agent` the orchestrator answers, and with `--url` and
the key of a connected app in `NOURIDE_TOKEN` it reaches a Nouride on another machine:
[Nouride in your editor →](/en/docs/manual/external-agents/#nouride-in-your-editor)

## Gateways

```bash
nouride gateway [list]
nouride gateway restart <id> --then "<follow-up>"   # or --no-then, watching it yourself
nouride gateway add --platform <p> --name <n> --agent <id> --stdin
nouride gateway rm <id>
nouride gateway rename <old> <new> [--apply]     # daemon must be STOPPED
```

`gateway restart` follows the same rule as `nouride restart`: restarting the gateway a conversation
arrived on ends it, so the follow-up is created first. `gateway add` with no flags prints the rest
(`--token-secret`, `--session-dir`, `--disabled`); the new gateway connects on the next restart.
A WhatsApp number takes no token (`--platform whatsapp --name shop --agent nora`): its code to scan is
on the agent's Connections page once it has started, and a second number is added the same way, for another agent.
An agent has one connection on each chat app: `gateway add` refuses a second on an app it has, naming the one it has.

`rename` rewrites both the config and the database the daemon has open, which is why it refuses to
run while the daemon is up, and why it is the one gateway command that does not go through the
control API. Without `--apply` it only reports what it would change.

## Database snapshots

```bash
nouride db backup                # take one now, verified before it is kept
nouride db list                  # newest first
nouride db verify [file]         # check a snapshot, or the live database
nouride db restore <file>        # daemon must be STOPPED
nouride db adopt                 # accept this build's schema for this database; daemon STOPPED
```

A bare `nouride db` prints these lines and exits 0, as a bare `nouride config` does (since 0.7.11).

The daemon takes one weekly, and at boot unless the newest is under a week old, keeping
`backup_keep` of them under `data/backups/db/`, or under `[daemon] backup_dir`, which `list` and
`restore` read as well.
These are local rather than API calls, and grouped on purpose: `restore` replaces the file a running
daemon holds open, so it cannot go through the control API, and splitting the group would mean the
one command that matters at three in the morning behaved unlike the ones beside it.

A snapshot is a single ordinary SQLite file, so recovery does not need this command at all. What
`restore` adds is refusing to run while the daemon is up, and moving the database it replaces to
`nouride.db.replaced-<timestamp>` so the wrong choice is undoable. A snapshot from an older version
belongs to that version: install it before starting, or this build upgrades the database again.
One from before 0.8.0 is refused, with nothing changed (since 0.8.1): this version does not start on it.
0.8.0's `restore` puts it back, and starting 0.8.0 once brings it forward.

`adopt` answers one boot refusal: the migrations applied to the database are not the ones in this
build. Run it only when this build is the right one, after a squash for example; the refusal names
the other ways out.

## A lost first password

```bash
nouride users reset              # every dashboard account removed; daemon must be STOPPED
```

Since 0.7.11. It snapshots the database, empties the account table and records the reset in the audit
log, then names the snapshot (`nouride db restore` puts it back) and each account it removed. The next
start creates the first admin again and prints its password, or takes `INITIAL_ADMIN_USERNAME` and
`INITIAL_ADMIN_PASSWORD` from the install's `.env` when both are set. Like `db restore`, it refuses while
a daemon runs on this data directory.
[FAQ: I missed the first-run password →](/en/docs/reference/faq/)

## Moving to another machine

```bash
nouride export --out <file>              # this install as one file; asks for a passphrase for the secrets
nouride export --out <file> --folders    # with the agents' own folders
nouride export --out <file> --no-secrets # a file that holds no secret
nouride import <file>                    # replaces everything here; daemon must be STOPPED
```

Since 0.8.41. `export` says what the file will hold, then writes a `.tar.gz` with the database (a verified
snapshot), the config and people, the agents' packs and skills, the memory, the documents, files sent in chats,
and the secrets sealed to the passphrase. It works whether the daemon runs or not, and never over a file that is
there. From an agent it asks an admin first, and only with `--no-secrets` (0.8.73). `import` opens and checks the file first (not an export, damaged, from a newer Nouride, a passphrase that
does not open it: refused with nothing changed), says what it holds beside what it replaces, and asks for the word
`replace`. What the install held is kept in `before-import-<date>` beside its data, and a failed import moves it
all back. `--stdin` reads the passphrase from stdin for `export`, and the passphrase then the word, a line each,
for `import`. After an import every session and device token is ended, and connections and automations wait for
**Go live** on the dashboard.
[Move Nouride to another machine →](/en/docs/deployment/move-to-another-machine/)

## A Home app that stays signed in

```bash
nouride auth device --name "Nouride Home"   # a device token, printed once
```

Since 0.8.40. For Nouride Home on the machine the daemon runs on: the daemon makes the token only for
the CLI, whose control token is in the data folder, and binds it to the first admin account. The token
does not expire; the app trades it for an ordinary dashboard session (`POST /api/control/auth/device`)
whenever it is signed out, and a failed trade counts against the same sign-in limit as a wrong
password. An admin sees each one on the dashboard's Users page and takes it off there, which also ends
the session the app is using. `nouride users reset` removes them with the accounts; changing a password
leaves them. Whoever holds the token is signed in as that admin, so it is made in a terminal: an agent is
refused the command (0.8.73).

## Artifacts

```bash
nouride artifact link <path>     # an agent's page in its own folder: its dashboard page's link
nouride artifact check <path>    # the engine's check of it: what the page loads is in its own folder
```

An artifact is a static HTML page an agent writes in its own folder, `artifacts/<name>/index.html` by the skills'
convention (0.8.64). A page of it may also be a markdown file, a PDF, a picture, a video, a sound, a CSV or a TSV
(0.8.69): `link` and `check` answer for such a page too, and write nothing in it. `link` prints its page's link on the
dashboard, where a person sees it at a desktop's and a phone's width and changes its words; it gives an HTML page's
words their ids first, so the first open writes nothing, and says what the check found. Without `[dashboard] public_url` there is no link to send: it says so and prints the page's
path. `check` says what does not work on an artifact's page (a script that fetches, content from another host, a
`<canvas>`, an element left for a script to fill, a `data-computed` script that is not there): findings, never a
refusal. Run by an agent through its `nouride` tool, the agent is the one the tool names and the path is in its own
folder; there is no flag for another agent. From a terminal, give the page's whole path. `artifacts` is the same
command.

## Providers and secrets

```bash
nouride provider [list]
nouride provider add <name> --kind openai|anthropic --url <base> --stdin
nouride provider rm <name>

nouride secret [list]             # names and what each is for: values are never printed
nouride secret set <name> --stdin [--field name=text]
nouride secret field <name> name=text [--remove name]
nouride secret import <file> [--prefix p_] [--replace] [--yes]   # a .env or a key file: names shown, stored with --yes
nouride secret rm <name>
nouride secret seal --stdin       # the backup passphrase: config snapshots hold the secrets, sealed to it
nouride secret seal --off         # keep the secrets out of the snapshots
nouride secret unseal <file> --stdin --out <path>
nouride secret restore [<file>] --stdin    # the secrets back from a sealed copy: a lost key, a moved install
nouride secret decrypt --out <path>        # the store as a version before 0.8.19 reads it, for the way back
```

`provider add` checks the key against the endpoint before saving; `--no-probe` skips that. With no key
it uses one already stored as `<name>_api_key`. `secret rm` deletes a secret everywhere: it goes from
every agent's `exec_secrets` too, unless the environment still sets it.

`--value <v>` exists, and so do `--key` and `--token`, and the CLI says what they cost: the value ends
up in your shell history and in the audit log.

`secret import <file>` (0.8.64) takes a file of credentials whole: a `.env` becomes one secret a key (a quoted value
over several lines, a PEM key, is one secret with its line breaks), a key file (`id_rsa`, a `.pem`, `.npmrc`) one secret
holding the whole file. Names are made lowercase (`CLOUDFLARE_API_KEY` is
`cloudflare_api_key`, which a command still gets as `$CLOUDFLARE_API_KEY`), `--prefix` puts the same start on each.
It first lists the names it would make, each with its line, and what it refused and why (never a value); `--yes`
stores them. A name the store has is kept unless `--replace` is given. Each imported secret says where it came from
(`source`, `imported`). `--stdin --as env|file` reads the file from stdin. The Secrets page has the same as
**Import**, and Files offers it for a file refused as a credential. Only a person imports: an agent is refused, since
it could move another agent's or a project's credentials into the store. Nothing imported reaches a command until a
pack's `exec_secrets` or a grant names it.

`--field` and `secret field` (0.8.19) say what a secret is for: its site, the username or email it goes with, what
uses it, under names of your own. `--field` repeats, one per field; `secret field` sets several at once and `--remove`
takes one off, the value left as it is. What they say is not secret: `nouride secret`, the dashboard and the agents
show it beside the name, and a text shaped like a key or a password is refused.

`secret seal` (0.8.18) reads a passphrase of twelve characters or more on stdin and keeps only what seals to it, then
takes a config snapshot at once so you can check that it opens; the dashboard's Secrets page sets the same backup
password. Keep the passphrase somewhere other than the box: nothing on it can open the snapshots. An agent cannot set
it for you (0.8.73). `secret unseal` opens a snapshot's `secrets.sealed` into a file at 0600. It needs no daemon, never prints a value, and never writes over a
file that is there.

`secret restore` (0.8.19) puts the secrets back from a copy sealed to that passphrase, `data/secrets.sealed` unless you
name a snapshot's, encrypted under this install's key: for a lost key, or an install moved without it. Run it with
Nouride stopped; a store it could not open is kept aside, never written over. `secret decrypt` (0.8.19) writes the
store as a version before 0.8.19 reads it, for the way back to one. Both run on the machine with no daemon. On Linux
run them as root (`sudo nouride …`): the store's key is root's file, and the launcher hands it to the CLI. `secret decrypt`
and `secret unseal` write every secret in the clear, so an agent is refused both (0.8.73).
[Backup →](/en/docs/manual/maintenance/#backup)

## Approvals, grants and policy

```bash
nouride approvals                              # what is waiting
nouride approvals allow-once   [id]
nouride approvals allow-always [id]
nouride approvals deny         [id]

nouride grants [--all]                         # standing command permissions; --all adds revoked ones
nouride grants revoke <id|--all> [--agent <id>]

nouride policy                                 # what always asks, and what never does
nouride policy check <command…>                # would this be gated? Answers without running it
```

`policy check` works while the daemon is down, which is exactly when somebody is debugging a
refusal. It says which of three a command is: on the fixed list, asked every time; an everyday program, run at every
level without asking; or anything else, asked once under `careful`.

## Access and people

```bash
nouride access [pending|approved|denied|blocked]  # who may talk to the agents
nouride access approve <code> [--me | --as <key> | --new "<name>"]
nouride access allow <gateway:sender> [--name "<name>"]  # in before they ask, under Approved
nouride access allow --from <file|-> --gateway <connection> [--dry-run]   # a whole list, one a line
nouride access approved --find <id or name>      # one among many: the list holds the newest 500
nouride access deny|block <gateway:sender>       # no for a day · no until unblocked
nouride access revoke|reset|unblock <gateway:sender>
nouride access mode [allowlist|pair]           # show or switch, no restart

nouride people
nouride people set <key|platform:account> --name <name> [--note <note>]   # --note "" takes it away
nouride people remove <key|platform:account>
```

`approve` can also say who the sender is, so every agent knows them by name: you (`--me`), somebody
already known (`--as <person key>`), or someone new (`--new "<name>"`).

`deny` ignores them for a day (`[security.access] deny_cooldown_ms`), then a message from them is a
new request; `reset` ends that wait now. `block` lasts until `unblock`. Each answers only its own
state (`deny` a pending request, `revoke` an approval, `reset` a denial, `unblock` a block), so
`revoke` or `deny` on a blocked sender is refused rather than lifting or softening the block.

## Scheduling

```bash
nouride cron [--all]
nouride cron add --name <n> (--manual | --at 2h | --every 15m | --cron "0 9 * * *") \
  --gateway <id> --chat <id> --agent <id> [--message <prompt> | --text <msg> | --command <sh> | --mission <goal> | --steps <file.json>] \
  [--then agent] [--session fresh|isolated|chat] [--tz <zone>] [--quiet] [--keep]
nouride cron update <id> [--name …] [--at|--every|--cron …] [--tz <zone>] [--text|--message|--steps …] [--agent <id>]
nouride cron run|runs|enable|disable|rm <id>
nouride cron continue|stop <run id>

nouride webhook
nouride webhook add --name <n> --agent <id> --gateway <id> --chat <id> --message <prompt>
nouride webhook rotate <id>                    # new URL; the old one stops working
nouride webhook test <id>                      # whether a call from the internet arrives
```

Webhooks are the same jobs, use `nouride cron` for `rm`, `enable`, `disable`, `run` and `runs`.
[Cron & webhooks →](/en/docs/cli/cron/)

## Skills

```bash
nouride skills [agent] [-v]       # what an agent is offered, and when each was last read
nouride skills --all              # the whole pool: who has it on, and missing software
nouride skills on|off <skill> <agent>
nouride skills search <query>     # Nouverse's catalog of public skills; --source skills.sh,clawhub asks those lists
nouride skills install <source>   # owner/repo, a URL, clawhub:slug… - arrives as a draft
nouride skills drafts             # what the agents have proposed
nouride skills draft <id>         # one draft in full, with the turn it came from
nouride skills approve|deny <id>
```

## Memory

```bash
nouride memory                                 # the nightly pass, facts, search: current settings
nouride memory set <key> <value>               # pass | pass_at | pass_per_night | pass_model | facts | …
nouride memory episodes [words] [--agent <id>] [--person <key>] [--tag <tag>] \
  [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--status raw|summarized|compacted] [--limit N]
nouride memory show <episode>                  # one conversation, whole
nouride memory pass                            # run the nightly pass now
nouride memory proposals                       # what waits for you: proposed changes, facts that disagree, old plans
nouride memory approve|deny <id>               # of an old plan, approve removes it and deny keeps it
nouride memory keep <id> 1|2|both              # of two facts that disagree, the true one (0.8.74)
nouride memory changes [--person <key>]        # what memory changed, and why
nouride memory failed                          # conversations the pass could not file
nouride memory retry [<episode>]               # try those again on the next pass
nouride memory undo <person|shared>            # put a profile back one version
nouride memory forget <person> [--anonymize]   # remove a person for good, or only hide their name
nouride memory tags                            # tags by use, and how many are on one conversation only
nouride memory tags tidy [--apply] [--only merge,trim,cap,R5]   # preview the tidy; --apply does it (R5 only when named)
nouride memory tags suggest                    # the model's view of tags that mean one subject, not applied
nouride memory tags merge <tag…> --into <tag>  # a hand merge, recorded like a tidy
nouride memory tags undo                       # put the newest tidy back
nouride memory reindex                         # rebuild the index from the vault
nouride memory embed                           # vectors for semantic search
```

`pass_model` takes `<provider>/<model>`, and `-` puts it back on each agent's own. It also summarizes long
conversations unless `[llm.context] summary_model` is set; `nouride doctor` says when it failed.

`semantic` (0.8.46) takes `<provider>/<embedding model>` and switches search by meaning on with it, once the
model has answered one embedding; `off` and `on` turn the switch alone. `semantic_dimensions` is for a model
that can shorten its vectors.
[Memory →](/en/docs/architecture/memory/)

## Budgets

```bash
nouride tool-budget                            # tool round-trips one reply may spend
nouride tool-budget <n>                        # the daemon default
nouride tool-budget --agent <id> <n|follow>
nouride turn-budget                            # seconds a reply may go without a step
nouride turn-budget <seconds>
nouride turn-budget --agent <id> <seconds|follow>
```

From an agent, a change here is refused and goes by the setting's key instead, where
[a person is asked first](/en/docs/manual/approvals/#when-an-agent-asks-to-change-a-setting) (0.8.73). So do
`update --track` and most of `memory set`.

## MCP

```bash
nouride mcp                                    # the library, the agents each server is on for, their tools
nouride mcp add --name <name> (--command <exe> | --url <url>) [--stdin] [--agent <id> …]
nouride mcp enable|disable <name> --agent <id> # one agent's switch; --env-secret, --stdin or --own-login give it its own credential
nouride mcp tools <name> --agent <id> [--only <tool,…> | --all]   # which of its tools that agent gets
nouride mcp header add <server> <name>=<value|secret:<name>> [--agent <id>]   # one header set, nothing else changed
nouride mcp header rm <server> <name> [--agent <id>]
nouride mcp rm <name> [--agent <id>]           # out of the library, or with --agent only off for that agent
nouride mcp login|logout --server <name> [--agent <id>]
```

A server is added once, to the install's library, and switched on per agent (since 0.7.19); each change reloads the
agents it reaches, so nothing restarts. `mcp add` with no flags prints the rest: `--arg` (once per argument), `--cwd`,
`--sse`, `--header` (`name=value` once per header of an http server, `name=secret:<secret>` for one the store
holds; a bare name is where `--token` goes), `--env-secret`, `--per-agent` and `--from`.

`nouride mcp` shows **needs login** only for a server that asked for an OAuth login (a 401 with a Bearer challenge);
for any other failure it prints, under the agent, what the server answered, its own code with it, or what is missing.
A server's `[servers.identity]` header is sent on `tools/call` only, never on `initialize` or `tools/list`, so a server
resolves the sender where the tool acts, not in middleware that checks every request; in `{accounts}` the platform's
own id comes first (on WhatsApp the hidden id, then the phone number), so match against every comma-separated entry.
The page on [agents](/en/docs/architecture/agents/) has the rest.

The other way round, Nouride is an MCP server for other AI apps. This is the dashboard's
[Connected apps](/en/docs/manual/connected-apps/) page in a terminal:

```bash
nouride mcp-server                             # on/off, and the apps connected
nouride mcp-server on|off
nouride mcp-server token create --person <key> --agents <id,id> --label <client> \
  [--scopes <scope,scope>] [--ttl <days>]
nouride mcp-server token list|revoke <id>
```

A token stops working after `--ttl` days, 90 unless you say otherwise; `--ttl 0` never expires. One made
before 0.7.10 has no end: give it one on the page, under **Change access**.

Without `--scopes` an app may ask those agents and nothing else. Until 0.8.74 such a token read memory and
personas instead; one made then keeps what it had.

| Scope | The switch on the page |
|---|---|
| `agents` | Ask your agents |
| `memory`, `personas` | Read memory |
| `memory:write` | Save conversations |
| `sessions` | Save sessions automatically, for Claude Code and Codex; the app's page gives the command that sets it up |
| `missions`, `schedules` | Missions and automations |
| `missions:start` | Start missions |
| `approvals` | Answer approvals |
| `exec` | Run commands, for an admin's app alone where agents have no user of their own |
| `admin` | Change settings, for an admin's app alone |
| `secrets` | Use saved secrets, for an admin's app alone |

## Configuration

```bash
nouride config check [file]       # would this configuration start? Nothing is launched
nouride config schema [section]   # every valid key, as JSON Schema
nouride config explain <path>     # e.g. nouride config explain security.web.search_endpoint
nouride config get <key> [--agent <id>]           # its value now, its default and what it does (0.8.73)
nouride config set <key> <value> [--agent <id>]   # change it (0.8.73)
nouride config reset <key> [--agent <id>]         # back to its default (0.8.73)
```

`get`, `set` and `reset` ask the running daemon; the other three work without one. With `--agent` they are about that
agent's own setting, and `get` says which setting of the install it follows when it has none. A table's name,
`nouride config get missions`, lists every setting in it. A credential is never shown, only the name it is saved under.

`set` takes one setting at a time, checks the value before saving it, and says what it was. A list is JSON,
`'["one", "two"]'`, and a setting that holds a credential takes the name it is saved under. `reset` takes the line out
of the file, so an agent goes by the install's again. Most changes apply at once; one that waits for a restart says so.
Where fewer missions will run than the number you set, or the machine has room for fewer, a line under the answer says
that, and the number is saved.
A setting with a command of its own, a connection or an agent's folders, is refused with that command's name. An
agent's `set` or `reset` [asks a person first](/en/docs/manual/approvals/#when-an-agent-asks-to-change-a-setting),
every time.

`check` exits 1 when an enabled agent pack will not load (since 0.7.11): the daemon would start, but
without that agent, so each one is named with why. A disabled pack that would not load is said and
fails nothing. It also exits 1 when `agents/mcp.toml` does not load, read with the loader the agents use: every agent
would start without its MCP servers.

## Updating

```bash
nouride update [--check]                       # this version and edition, and whether a newer one exists
nouride update --track latest|lts              # which releases this install is offered, then a check
nouride update --start                         # download, verify, swap, restart
nouride update --start --now                   # the same, restarting at once
nouride update --start --then "<what to check after>"   # the same, from an agent
nouride update --start --wait                  # and return once the new version answers
nouride update --rollback [--apply]            # the version before this one, back (daemon stopped)
nouride update --retry [--apply]               # the build an update's guard put aside, back in (daemon stopped)
```

Reporting is the default and touches nothing. `--start` restarts once nothing is running, waiting
the way `restart` does: ten minutes at most for a turn or an approval, a background job until it
finishes. `--now` does not wait. From an agent, `--start` always asks first and needs `--then`.

`--rollback` says which build it would put back and whether the database goes back with it, to the
snapshot the update took before migrating, and what that loses. `--apply` does it, and is refused
while the daemon runs. [Updating](/en/docs/deployment/updating/#if-the-new-version-is-wrong) has the rest.

## System packages

```bash
nouride pkg                                    # on or off, and which package manager
nouride pkg check <install|remove|upgrade> <name…>   # what it would change, changing nothing
nouride pkg install|remove <name…>             # from this host's repositories
nouride pkg upgrade [name…]                    # no names: everything with an update
nouride pkg refresh                            # the package lists
```

Through the root service `nouride-pkg`: on a host set up with `install.sh --allow-packages` and off otherwise, in
Nouride's Docker image on unless `NOURIDE_SYSTEM_PACKAGES=off`. It refuses anything outside its rules. For an agent,
`install`, `remove` and `upgrade` ask every time, unless its approval level is `trusted`. See [System packages](/en/docs/deployment/system-packages/).

## Programs every agent runs

```bash
nouride tools run -- <installer…>              # e.g. sudo nouride tools run -- npm i -g @agentclientprotocol/codex-acp
```

Runs an installer as the daemon's user, with no daemon needed, pointed at `.nouride/bin`, `lib` and `opt`, then makes
what it installed every agent's to run. It runs an installer and nothing else (`npm` or `bun` with `-g`, `pipx`,
`uv tool`, `pip`, `cargo`, `go install`, `rustup`, `claude update`) and refuses a flag that would put the program
somewhere else, or a path in any word. Where [each agent is its own user](/en/docs/architecture/overview/#each-agent-its-own-user),
this is the one way the shared programs change: what an agent installs itself lands in its own HOME. An agent reaches
it only as the orchestrator, through the `nouride` tool, and it asks a person every time, at every approval level.

## The service unit

```bash
nouride service status                         # which supervisor this process runs under
nouride service install --user <u> [--dir <path>] [--kind systemd|launchd|procd] [--exec <path>] [--privileged] [--agent-users]
nouride service uninstall [--kind systemd|launchd|procd]   # prints the commands that remove every part an install made
nouride service diff                           # the installed unit against the one this version writes
```

`install` **writes** the unit file next to your install and prints the commands to activate it. It
does not install or enable anything itself: enabling a system service is a privileged, host-changing
action, and a CLI you cannot safely run to see what it would do is a CLI you end up not running.
`install.sh` writes its unit with this same command. `--kind procd` is OpenWrt's: it writes
`nouride.init` for `/etc/init.d/nouride`, needs `--privileged` because procd runs it as root, and is
picked by itself where `/sbin/procd` exists.

`diff` compares the installed systemd unit with the one this version would write, directive by
directive. An update replaces the binary, never the unit: re-run `install.sh` to rewrite it, and
`nouride doctor` says when that is due.

On OpenWrt, where the daemon is root, it rewrites `/etc/init.d/nouride` itself once an update has
confirmed, and keeps the script it replaced as `nouride.init.previous` in the install directory.
procd reads the new script at the next boot or at `/etc/init.d/nouride restart`; until then it
brings the daemon back as it was registered. `nouride doctor` says a script that is behind.

It refuses to generate a unit that runs as **root**, unless you pass `--privileged`: that drops the
systemd sandbox so the agent can manage this host, and is meant for a machine dedicated to it.
`--agent-users` is what `install.sh` passes once the root helper runs each agent as its own user: the unit
then writes to `/home`, where people keep the folders they give an agent, and keeps the service user's own
home read-only. Without it `/home` is read-only to the service.
