---
name: share-preview
description: Show the person something running on this machine (a web app, a dev server, a static site) the closest of three ways, an ssh tunnel that opens nothing to anyone else, the tailnet, or a public trycloudflare.com link. Use when you built or changed something with a web interface and the person should see it, or when asked for a preview link, a demo URL or to "show me".
when: Show the person something running on this machine (a web app you are building, a dev server, a static site). Use when you built or changed something with a web interface and the person should see it, or when asked for a preview link, a demo URL or to "show me".
needs_tools: exec, read
author: Nouride
---

# Showing work that runs on this machine

There are three ways to put a local port in front of someone, and the one to take is the closest that reaches
whoever looks:

| Who looks, and from where | The way | Who else can open it |
|---|---|---|
| The person, at a computer they ssh into this machine from | an ssh tunnel (step 4) | nobody: nothing is opened on this machine |
| The person, on a device that is on this machine's tailnet, a phone included | the tailnet (step 5) | the devices of that tailnet, and nobody outside it |
| Someone outside: a client, a friend, a device with neither | a quick tunnel (step 6) | **anyone with the link** |

When you know which fits (they said where they are, they asked for a link to send someone, the last preview went
one way), take it. When you do not, ask once, in one line that names the three in plain words: a computer that can
ssh into this machine, a device with Tailscale on it, or a public link. Never open the public one to save the
question. **A quick tunnel is public, and you say so before you open it**: it is opened when a public link is what
was asked for (a link to send someone, a demo URL), or after you said that anyone with the link can open it and they
said yes. Remember what they pick, and the next preview goes the same way unasked.

The app and whatever carries it are started with `service: true`, which keeps them running as jobs and lets your
turn go on, so the person gets the way in with the same reply.
**And you look at the page before you send it**: a server that answers is not a page that works.

## This machine

A tunnel is one small program and runs on a 512 MB board; the app it shows needs whatever it needs. The look in
step 2 is a browser (about 220 MB for a page, measured on a Linux box), which a board that small cannot run:
`browser-automation`'s step 1 decides, and step 2 says what to tell the person when it says no.

## Only ever show what the person should see

Show the port of the thing you were asked to show, nothing else, whichever way it goes. Never this daemon's own
ports, the dashboard (`18254`) and the model gateway (`18256`), nor a database, an admin panel or anything
that answers without a login it should have. If you are not sure what a port serves, `curl` it first.

## 1. The app, as a service

If it is not already running, start it with `service: true`, bound to `127.0.0.1` where it lets you
choose (the way you pick below is the only way in):

- a static site: `python3 -m http.server 8787 --bind 127.0.0.1`, with `cwd` set to the site's folder
- a project's own server: `npm run dev -- --port 8787 --host 127.0.0.1`, and so on

Then check it answers (a link to a server that is not up is an error page):

```sh
for i in $(seq 1 20); do curl -fsS -o /dev/null --max-time 2 http://127.0.0.1:8787/ 2>/dev/null && echo up && break; sleep 1; done
```

## 2. Look at it, as the person will

A blank page, a stack trace, an error overlay or a layout that breaks at a phone's width all answer
`curl` with 200. **Load the `browser-automation` skill**, set it up if this machine has not yet (its
steps 1 and 2), and from its folder open the page at a laptop's width and at a phone's:

```sh
npx playwright-cli open http://127.0.0.1:8787/
npx playwright-cli screenshot --filename="$TMPDIR/preview-wide.png"
npx playwright-cli close
npx playwright-cli open --mobile http://127.0.0.1:8787/
npx playwright-cli screenshot --filename="$TMPDIR/preview-phone.png"
npx playwright-cli console error
npx playwright-cli close
```

`read` both pictures, and the errors. What you were asked to show should be on them, readable, at
both widths. Something wrong is fixed before the way in goes, or said in the message with it, never
found by the person first. Where browser-automation's step 1 says this machine cannot run a browser,
say in the message that you have not seen the page, only that it answers.

## 3. Which way

The table at the top. What tells you: where the person said they are, what they asked for, and what this machine
has.

```sh
hostname; hostname -I 2>/dev/null; command -v tailscale >/dev/null && tailscale status 2>/dev/null | head -20
```

`hostname -I` is Linux's; on macOS the addresses are `ifconfig`'s `inet` lines. An ssh tunnel needs only that the
person already logs in to this machine by ssh. The tailnet needs `tailscale status` to list this machine (its first
line) and their device, not `offline`. A phone cannot easily hold an ssh tunnel: for a phone it is the tailnet, or
the public link.

## 4. An ssh tunnel (`ssh -L`)

Nothing starts on this machine. The person runs one line on their own computer, and leaves it running while they
look:

```sh
ssh -N -L 8787:127.0.0.1:8787 <their user>@<this machine>
```

Then they open `http://localhost:8787/` in their own browser. `<their user>@<this machine>` is whatever they
already type to ssh in here (a name from their own ssh config does as well); the machine's name and address are
step 3's first two lines, their login is theirs to know. **The port stays on `127.0.0.1` here: the tunnel opens
nothing to anyone else**, and it is gone when they stop the command (Ctrl+C). If `8787` is taken on their computer,
the first number is theirs to change: `-L 9000:127.0.0.1:8787`, and the page is `http://localhost:9000/`.

Send the line written out with this machine's name in it, and what to open after.

## 5. The tailnet

**Only where this machine and the device they look from are both on the same tailnet** (step 3's list). Tailscale
missing here, or their device not in the list: another way. Putting a machine on a tailnet is `network-reach`'s
step 5 and the person's call, not something to do for one preview.

The app stays on `127.0.0.1` and `tailscale serve` puts it on the tailnet, and nowhere else. Start it with
`service: true`:

```sh
tailscale serve --http=8787 8787
```

It prints the link, `http://<machine>.<tailnet>.ts.net:8787/`: send that one, since the machine's bare address
answers 404 through `serve`. It is served while the job runs and gone when the job is stopped. This is the form of
Tailscale 1.92; on another version read `tailscale serve --help` first.

`Access denied: serve config denied` means `serve` is root's here, or the one user the person names with
`sudo tailscale set --operator=<user>`: their call. Without it, bind the app itself to this machine's tailnet
address in place of `127.0.0.1`, and steps 1 and 2 use that address too:

```sh
python3 -m http.server 8787 --bind "$(tailscale ip -4)"
```

The link is then `http://<this machine's tailnet name or address>:8787/`. Either way it answers the tailnet's
devices and is refused from outside it: say so with the link. Without `--http`, `serve` is HTTPS with a certificate,
which the person has to switch on for the tailnet first, and which publishes the machine's name in a public record of
certificates: for a page that will not work without https, offer it and let them decide.

## 6. A quick tunnel

A quick tunnel gives a local port a public `https://<words>.trycloudflare.com` address for as long as it runs. No
account, no DNS, no router change. **Anyone with the link can open it**, which is what it is for, and what you said
before opening it (the top of this file).

It needs `cloudflared`:

```sh
command -v cloudflared
```

If it is missing, install it the way your instructions say to install software, into the bin
directory they name, which is on `$PATH` and survives restarts. From inside that directory, so the
`chmod` is on a relative name:

```sh
a=$(uname -m); case "$a" in x86_64) a=amd64;; aarch64|arm64) a=arm64;; armv7l) a=arm;; esac
cd <bin directory> && curl -fsSL --max-time 120 -o cloudflared \
  "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$a" \
  && chmod +x cloudflared && ./cloudflared --version
```

On macOS use `brew install cloudflared` if Homebrew is there.

Start the tunnel with `service: true`:

```sh
cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8787
```

The result names its live log. The link
appears there a few seconds later:

```sh
for i in $(seq 1 30); do u=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' <live log> | head -1); [ -n "$u" ] && echo "$u" && break; sleep 1; done
```

Then check the link itself answers. A new address takes a few seconds to resolve, and until it does
the person gets an error page:

```sh
for i in $(seq 1 30); do curl -fsS -o /dev/null --max-time 5 "$u" 2>/dev/null && echo live && break; sleep 2; done
```

## 7. Send it

Send the way in with one line on who can open it: only them through the ssh tunnel, the tailnet's devices, or, for
a quick tunnel, that the link is public and temporary. Add a word about what to look at, and that you can take it
down. Say what you saw at both widths in a few words, and anything still wrong.

## 8. Close it

When the person is done, or you stop working on it, stop the jobs (the app, and the tunnel or `tailscale serve`
where one runs) with the `nouride` tool: `["jobs", "kill", "<id>"]` for each, and `["jobs"]` lists them. They are
in the dashboard too, so the person can stop them there. An ssh tunnel is the person's to stop, and with the app
stopped it leads nowhere.

A quick tunnel also ends when this daemon restarts; start a new one then, and the address will be
different. It is for previews, not for hosting: a lasting address needs a named Cloudflare tunnel on
the person's own account.
