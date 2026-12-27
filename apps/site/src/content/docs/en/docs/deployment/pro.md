---
title: Nouride Pro
description: What Pro adds to Community, how a Community install becomes Pro, and how its license moves to another machine.
---

Nouride Pro is for a family or a team that shares one Nouride. It comes with a license, sold in the Nouverse Vault, and
a Community install becomes Pro from its own dashboard, on **System**, then **License**. Everything on it stays.

## What Pro adds

| | Community | Pro |
|---|---|---|
| Accounts on the dashboard | One | One for each person, with a name and a password of their own |
| What an account sees | Everything | Its own chats, automations and missions. An admin can look at everyone's |
| Roles | None | Admin, operator or viewer, for each account |
| [Sign in with Nouverse](/en/docs/deployment/sign-in/) | No | Yes, on an install that is registered with Nouverse |

Everything else is in both: the agents, every chat app, memory, automations, missions and the
[Nougate gateway](/en/docs/providers/nougate/). Nouride Cloud and a Nouride Box run Pro already, so their License page
sells nothing.

## Get Pro

Sign in to the dashboard as an admin and open **System**, then **License**. Community and Pro stand beside each other
there, each with what it brings and what it costs.

1. Press **Get Pro in the Vault**. Nouride Pro opens in the Nouverse Vault, in a new tab. Buy it with your Nouverse
   account.
2. Nouverse asks whether to put it on this Nouride. It names the machine and shows a code, and the License page shows
   the same code. Compare the two, and press yes.

There is nothing to type and nothing to copy. The License page goes on by itself.

Community then changes to Pro. It downloads Pro, checks that Nouverse signed it, puts it in place, and restarts once,
when nothing is running. Your agents, chats, files and settings stay as they are, and you sign in as you did before. If
Pro does not start, Community comes back by itself and the License page says so.

Where Pro cannot run on a machine, the page says why in place of the button:
[Where the page cannot do it](#where-the-page-cannot-do-it).

### What it costs, and what NOU is

You pay once, for one machine. The page gives the price in NOU, then in US dollars and in Indonesian rupiah, for example
`500 NOU · $50 or Rp500.000`. Press **NOU** beside it to read what it is:

- **NOU is Nouverse's credit.** You top it up at Nouverse, then pay with it for anything there.
- **10 NOU costs $1, or Rp10.000.** These are regional prices: the rupiah price is set for Indonesia and does not follow
  the exchange rate.
- **Credits you buy do not expire** while your account is active. A payment fee may be added at checkout.

[Nouverse's page about NOU](https://www.nouverse.com/credits) has more.

## Use a license you have

Press **I have a license, connect it**. Nouverse opens in a new tab and asks about this machine. Sign in with the account
your license is on, compare the machine's name and the code with the License page, and press yes.

- **It takes a license that is on no machine.** You can have several, one for each machine.
- **With none free, you choose**: buy one more, or move one here from another machine.
  [What a move does there](#move-it-to-another-machine).
- **On your phone, or another computer**: open `app.nouverse.tech/connect` there and type the code. The License page
  shows both.

The code works for half an hour. Once you have opened Nouverse's page and signed in, you have a day, so a payment may
take its time.

**Press yes only for a page you opened yourself.** Nouverse never sends you a link to one. A yes on a link from somebody
else would put your license on their machine.

**Use a license code instead**, at the foot of the page, is for a device that cannot open Nouverse. In your Library, press
**Get a code** on the license, then type the code on the License page. It works once, for seven days.

A Pro that has no license takes one in the same ways. Nothing on it changes and nothing restarts: a license is what brings
it Pro updates.

**On a machine with no Nouride yet**, buy it in the [Nouverse Vault](https://app.nouverse.tech/vault) and use the command
your Library shows beside the code. Run it on the machine, Linux or a Mac, and it installs Pro with the license in place.

## Move it to another machine

A license is for one machine at a time. There are two ways to use it on another:

- **On the other machine**, open its License page and press **I have a license, connect it**. With no license free,
  Nouverse asks which machine to move one from, and says what that does there.
- **In your Library**, press **Move to another machine** on the license. It gives you a code for the other machine.

You can move a license up to 3 times in 3 months. Before each move Nouverse says how many are left, and once there are
none, the day the next one is possible. If a machine broke and you cannot wait, write to `contact@nouverse.tech`.

**The machine it leaves goes back to one account.** Pro switches off there by itself, within about an hour (0.8.73):

- Only the first admin can sign in. Anybody else reads on the sign-in page that Pro is off and to ask that admin.
- The other accounts, their chats and their automations are kept. Everybody signs in again once that Nouride has a
  license.
- The agents, the chat apps and the automations keep running, and nothing is deleted. It takes no more Pro updates.

Only the license moves. To take your agents and chats along, see
[Move Nouride to another machine](/en/docs/deployment/move-to-another-machine/).

A code that a machine has already taken is refused on any other, and the page says to move the license first.

## Updates

A licensed Pro installs a new version by itself, between 2 and 5 at night by the machine's clock, while nobody is using
it. **Install updates automatically** on the License page turns that off, and **System**, then **Update** installs one
when you say so ([Updating](/en/docs/deployment/updating/)). A version that Nouverse marks as critical goes in at any hour,
as soon as nothing is running, and with the switch off too.

## When a license is over

- **It was refunded.** Pro switches off, as it does [after a move](#move-it-to-another-machine): only the first admin can
  sign in, and nothing is deleted.
- **Nouverse ended or suspended it.** Nothing stops. Nouride keeps running as the Pro it is, with everybody's accounts,
  and takes no more Pro updates.

The License page says what happened and what you can do: get another license, or write to `contact@nouverse.tech` where it
was suspended or should not have ended.

A machine that cannot reach Nouverse loses nothing by it. Pro switches off only when Nouverse says that the license moved
or was refunded.

## Where the page cannot do it

- **In a container.** Pro has no image you can pull. [Moving to Pro](/en/docs/deployment/docker/#moving-to-pro) takes
  what your container holds to an install on the same machine.
- **In Nouride Home**, on a Mac or an Android device. The app brings its own Nouride, and Pro is not part of it yet.
- **On an install that cannot [update itself](/en/docs/deployment/updating/#installs-that-cannot-update-themselves).**
  Run the command from your Library once instead. Everything on the install stays.
- **On a machine there is no Pro for.** It is made for Linux and macOS, on x64 and ARM64.
- **On a Nouride newer than the newest Pro.** A new version comes out for Community first, and Pro follows. An older Pro
  could not open everything a newer version wrote, so the button waits for the new one.
- **Without the internet.** A license and the Pro it brings both come from `service.nouverse.tech`. The page still shows
  what each edition has, as the Vault last gave it, with the day its price was read. Where this Nouride never reached the
  Vault, it shows what came with its version and a link to the price. Press **Try again** once the machine is online
  (0.8.73).

## Back to Community

Two things put Community back in Pro's place, and both keep what is on the install:

- `nouride update --rollback --apply`, with Nouride stopped, goes back to the build that ran before Pro
  ([If the new version is wrong](/en/docs/deployment/updating/#if-the-new-version-is-wrong)).
- The public installer, run again, installs the newest Community.

The accounts you made go on signing in, and no new one can be added. The license stays on this machine, and the License
page then has **Change to Pro**.

A Community from before 0.8.72 does not start beside a license. A rollback to one puts the license aside by itself, and
the next version that can hold it takes it back. The installer does not, so do not put one that old over a licensed
Nouride with `--version`.

## What Nouverse is told

While an admin has the License page open, Nouride asks Nouverse what each edition brings and costs, with its picture. It
says which version it is and what kind of machine it runs on, which is how the page knows whether there is a Pro for it.
The last answer is kept on this machine, for when Nouverse cannot be reached. Community asks Nouverse nothing else about
Pro.

Getting Pro there, or connecting a license, also sends the machine's name and a secret the machine made for itself, by
which Nouverse knows it from then on. The page that asks for your yes shows the name, and the address the request came
from.

A licensed Pro asks Nouverse for its updates every twenty minutes and about its license every hour. It sends the
license's number and that secret, its version, the machine's name and kind, a fingerprint that tells this machine from
another, its address on your own network, and how its last update went. Nothing about your agents, chats, files or
settings is sent.
