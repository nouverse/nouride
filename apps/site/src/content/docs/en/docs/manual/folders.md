---
title: Folders an agent works in
description: Give an agent a folder of yours to read and write, or only to read, in one step, and how it asks for one itself.
---

Every agent has a folder of its own, and the shared workspace every agent hands work over in. To work on a
project of yours, it needs that project's folder too. You give it in one step, and an agent that meets a folder it
cannot open asks you for it, once.

## Give an agent a folder

On the dashboard: **Agents → the agent → Workspace → Folders → Add a folder**. Pick the folder in the browser, or
paste its path, choose **Read and write** or **Read only**, and press **Add**. From a tablet's width up it opens as a
dialog in the middle of the page, and on a phone as a sheet from the bottom; the folder list scrolls inside it, so
**Add** stays in view. When it is done, it says so in one line: "Nouva can read and write /home/you/projects."

From a terminal:

```bash
nouride agent folder add nouva /home/you/projects            # read and write
nouride agent folder add nouva /home/you/photos --read-only  # read, never write
nouride agent folder list nouva
nouride agent folder rm nouva /home/you/photos
```

A new agent can be given its project folder when it is made: New Agent asks "A project folder for it? (optional)",
and so does `nouride setup` (or `nouride setup --folder <path>`).

Each folder on the card shows its state: **Ready**, or one sentence saying what stands in the way, with the one way
on. Where the agent is not let in any more, **Fix** lets it in again. **Remove** takes the folder away, and its rights
with it.

## When the agent asks

An agent that needs a folder outside its own asks for it instead of writing you instructions. Its file tools ask by
themselves when they are refused at a folder; a command it ran asks through the `folder` tool. You get one question,
for the folder (the repository's root when the path is inside one), never one per file:

> Nouva asks to read and write /home/you/projects.

**Allow** (**Approve** in a chat) gives the folders the question names and nothing else, and the agent goes on with
what it was doing. It is for good: the folder is on the card from then on, and **Remove** takes it back. **Deny** is
remembered for the conversation: it is not asked again there. The question comes wherever approvals reach you: the
buttons in the chat, the dashboard's approvals, a mission's page. It is asked at every approval level, `trusted` too,
and only an admin answers it, because an agent asking for a folder widens its own reach. An admin adding one from the
card or the CLI is not asked again.

## What a folder given changes

On a Linux install from the installer, each agent runs its commands as its own user, `nr-<agent>`, under a number
of its own that is never given to anything again: from 65536 to 99999, or, in a container given only 65536 ids (an
unprivileged LXC), from 60706 to 61183, which is 478 agents made in all over the machine's life. Past that, a new
agent's command is refused with "no number is left in 60706..=61183 for another agent's user". Adding a folder lets
that user in, and nothing else changes:

- the agent's user gets read and write (or read) on the folder and what you own in it, and the same for what is
  made in it later;
- a folder above it that keeps others out (a home that is `0750`, as on Ubuntu) lets the agent pass through: it
  cannot list that folder, and opens a file there only by its name and only where the file's own rights let anybody
  read it, as anyone could in a home that is `0755`;
- what the agent makes there stays yours to edit;
- Nouride's own user may read there too, as its file tools do: what they write is written as the agent;
- no file of yours changes owner, group, or the rights you, your group and others have. `ls -l` shows the ACL's mask
  in the group column, as it does for any file with an ACL;
- what is made in the folder later is no more open to your group and others than the system's umask
  (`/etc/login.defs`) leaves it: a stricter umask of your own shell's is not what a default ACL reads.

It is done with ACLs, by Nouride's root helper (`nouride-run`), which decides what it gives on its own: the path is
resolved first, so a link cannot point it somewhere else, and it refuses, in one sentence each:

- `/`, the system's folders (`/etc`, `/usr`, `/root`, `/tmp`…), and `/home`, `/srv`, `/mnt`, `/opt`, `/var` themselves;
- a whole home, `/home/you`: name the folder in it the agent needs;
- a folder that is not a person's: root's, a system account's, Nouride's own user's or another agent's;
- a folder of keys (`.ssh`, `.gnupg`, `.aws`, `.kube`, `.docker`, `.config/gh`, a password store);
- a hidden folder at the top of a home (`~/.config`, `~/.local`, `~/.cargo`…) and `~/bin`, with what is in them:
  they hold what runs as that person, their settings, hooks and what is on their `PATH`. A project kept there is
  refused too: dotfiles in `~/.dotfiles`, an editor's setup in `~/.vim` or `~/.emacs.d`, scripts in `~/bin`. For an
  agent to work on one, give it a clone elsewhere (`git clone ~/.dotfiles ~/projects/dotfiles`) and bring its changes
  back yourself, reading them first: what is in those folders runs as you;
- Nouride's own `.nouride`, and a folder that holds it. That is another agent's private folder too: what agents work on
  together goes in the shared workspace, and a file or a sign-in of another agent's is
  [asked for as a copy](/en/docs/manual/sign-ins/);
- a folder inside one the agent has already, and one around a folder it may write when you give only reading;
- a filesystem that keeps no ACLs (some USB drives and network shares): Nouride never changes who owns your files to
  get around it.

A file inside the folder that belongs to someone else, a folder of keys inside it, and a mount inside it are left as
they are. Removing a folder, or deleting the agent, takes back exactly what was given.

**A folder moved or renamed.** The helper knows a folder it gave by what it is (its drive, its inode and when it was
made), not only by its path, so the agent's rights do not stay behind on a folder you moved. Its row says "/home/you/projects
is not where Nouva was let into it: moved, renamed or deleted. Remove looks for where it went." **Remove** looks for
it on the same drive, in your home (or from the top of the drive it is on), for a few seconds, and takes it back where
it is. Not found, nothing changes, and the row asks where it is now, or whether it was deleted. From a terminal:

```bash
nouride agent folder rm nouva /home/you/projects --now-at /home/you/archive/projects
nouride agent folder rm nouva /home/you/projects --gone    # it was deleted
```

It is taken back only where that very folder is: another folder named there is refused. An agent with a folder moved
and not taken back is not deleted until Remove has taken it back.

**A folder on a drive that is not connected** (a NAS or a USB disk unplugged) is not said to be moved: its row says it
"is on a drive that is not connected now", and **Remove** and `nouride agent folder rm` say to connect the drive and
press Remove again. A disk plugged in again at another port, or a share mounted again, is still that drive: the helper
knows a disk by its UUID and a share by where it is mounted from. It cannot be said to be deleted while the drive is
away, and the agent is not deleted until it is taken back: back, the drive would bring the agent's rights back with it.

A drive that will never come back (it died, or was wiped) can be said to be gone for good: after Remove has said it is
not connected, the row offers **The drive is gone for good**, and from a terminal:

```bash
nouride agent folder rm nouva /mnt/usb/photos --drive-gone
```

Its row goes, and the agent can be deleted. Say it only of a drive that is really gone: one that comes back after
all still carries the agent's rights on that folder, and the row shows again, to be removed then. It is refused while
the drive is connected.

The helper answers Nouride's own user and root only, and it cannot see who answered an approval: the question is
asked by the daemon. So a daemon that someone had taken over could let an agent into any folder of a person's this
page does not refuse, though never into root's or the system's.

**A folder outside `/home` and Nouride's own.** The service writes only in `/home` and its own install; for a folder
elsewhere, `/srv/data` say, the helper opens it for the service, and Nouride restarts once, when nothing is running,
to see it. You are told before it happens: "Nouride restarts once to open /srv/data, when nothing is running (about
10 s)." Reading needs no restart.

## On a Mac

Agents run as your own user, so a folder is ready as soon as it is added. macOS keeps a background process out of
Documents, Desktop, Downloads and iCloud Drive whatever their rights say. For a folder there the card says:

> macOS keeps Documents from apps in the background. System Settings → Privacy & Security → Full Disk Access → turn on Nouride, then press Check.

## In Docker

Inside its container Nouride sees only what you mounted. For a folder of the machine that is not mounted, the card
says the one line that mounts it:

> This folder is not inside Nouride's container. Start it with `-v /srv/data:/srv/data`, then add it here.

## In the agent's config

The card and the commands write the agent's `config.toml`:

```toml
[workspace]
roots = ["/home/you/projects"]          # read and write
read_only_roots = ["/home/you/photos"]  # read only
```

A line written there by hand is shown on the card with its state; where the agent's user is not let in, **Fix** does
it. After an update from the dashboard, the root helper and the service's unit are still the previous release's until
the installer runs again: the card says so where that is what stands in the way.
