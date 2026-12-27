---
title: Office
description: Your agents' statuses as a small office of cats (who is working, who waits for you, who is idle or asleep), and a look of its own for each.
---

**Agents** opens on the Office (0.8.38; it was a tab of its own): what your agents are doing as a small pixel-art
office, a workroom, the lobby and a bedroom, side by side over a hall. Each agent is a Nouride cat with its own desk, its own seat on a sofa and its own
bed (the orchestrator's desk alone at the front of the workroom, a crown by its name).
Home shows the same office, small and still, under **Your agents**, with each agent beside it as a chip.

![Agents, opening on the Office: Nouva, the orchestrator, and Ember at work, Kira, Pip and Wren on the sofa, Moss asleep, and Codey in bed because it cannot work; under it the filter and the first of the agents' rows](/media/dashboard-office.png)

## Where a cat is

Each cat is where its agent's status puts it. When more than one is true, the first in this table wins (0.8.73; Waiting
for you came first before, and hid the work beside it).

| Status | Where | Over it | When |
|---|---|---|---|
| Working | At its desk, behind its laptop | `…` | It has something running: a turn in a chat, a background job, a command its coding CLI (Claude Code, Codex) left running in the background, or a mission at work, between that mission's turns too, and while it tries its model again by itself. Work that is stopped until you answer an approval is not running. |
| Asleep | In its bed | `z` | You put it to sleep. An agent that cannot work lies there too, with a red `!` over it in place of the `z` (below). |
| Waiting for you | At its desk, a hand up | `?` | Nothing else goes on, and an approval, or a question from its turn, waits on a person; or one of its missions needs you: a question to answer, a result to accept, stuck, or at a limit. |
| Idle | On its seat, in the lobby | nothing | Awake, nothing running. |

**An agent at work that also has something for you** shows both (0.8.73). Its pill stays **Working**, and beside it stands
**1 needs you**, in amber: press it to go to what waits. Its cat stays at its desk, with the `?` over it. An agent that is
asleep or cannot work has the same mark. On Home it is a second dot on the agent's chip.

**A mission you paused** changes nothing here: the agent is at work or idle as it would be without it. *2 missions paused*
is said under its row, on its card and over its chat.

**An agent that cannot work** has a red **`!`** over it, wherever it is (0.8.71): a pack that does not load or is
switched off, a model with no credential, a coding CLI that is not installed or not signed in. With nothing running it
lies in its bed until it can, and the `!` tells it from an agent you put to sleep. Its label and its card say why, as
in "Codey, unavailable: Codex is not signed in". If it is still working or waiting for you when it stops being able to
work (a key removed mid-task, a CLI signed out), it stays at its desk with the `!` over it, and goes to bed once that
is over. Home's line over the office counts it as unavailable, apart from the agents asleep.

When a status changes, the cat walks to its new place through the
doors and along the hall, its name with it. On a phone the rooms stand one above another, the hall down their left.
The windows show the sky as it is where you are, day or night.

An office holds twelve agents: the orchestrator always, then the agents you pinned, in their order, then the others
A to Z until it is full. With more, the rest are in another office (a door at the end of the hall says how many), and
the line over the office counts them all, and says how many of those elsewhere are waiting for you.

The tabs over the list are the office's legend. After **All** come the five states an agent can be in, and beside each
state's word is a small picture of how the office draws it: **Working** is a cat at its desk with three dots over it,
**Waiting for you** one with a hand up and a question mark, **Idle** one on the sofa, **Asleep** one in bed with a
`z`, and **Unavailable** one in bed with a red exclamation mark, which is an agent that could not work if you asked
it, whatever else it is doing. Each tab counts its agents and narrows the list to them. An agent with something for you
beside its work is in both tabs. The same pill says an agent's state everywhere: on its row, on its page and over a chat with it.

Under that, every agent is a row: its cat, its name, what answers it, where it is reached and what it is doing.

## Pin agents and put them in order

The rows are two lists. **Pinned** starts with the orchestrator, which is always first, and holds the agents you
pinned, in the order you put them in. **Others** holds the rest, A to Z: the first twenty, and **Show 15 more** under
them when there are more. With more than five agents, **Find an agent** at the top searches every one of them by name,
id, what it is for or its model; a search or a tab shows everything it finds, with no button in the way. A word finds
other forms of itself: type "finance" and a Financial Strategist is there. Every list you pick an agent from searches
the same way, by name, id and what the agent is for.

- Press the pin at the end of a row to pin that agent; press it again to unpin it.
- Drag a pinned row by the grip at its start, with a mouse or a finger, to move it. With a keyboard, the up and down
  arrows on the grip move it one place.
- Up to eleven agents can be pinned, as many as the office seats beside the orchestrator. With eleven pinned, unpin
  one to pin another.

Your pins are your own (0.8.72). Each dashboard account pins for itself, whatever its role, and nobody else's lists
move. Every list of agents you look at follows them: the office's seats, [Chats](/en/docs/manual/dashboard/#chat), where
the pinned agents stay on top, the menu that opens when you type @ in a group, and the lists you pick an agent from (a
mission's, an automation's, **Every agent** over a list). A search keeps the same order. While a tab or a search
narrows the rows, the grips rest: show every agent to move one.

Before 0.8.72 there was one order for the whole box, which an admin set. Every account that was there at the update
starts from it, and changes it for itself from then on. An account made later starts with nothing pinned.

Your pins also decide which other agents the one you talk to is told of. In a one-to-one chat that is twelve at most:
the orchestrator, the agents pinned by the person the chat is with and, while there is room, the first of the rest from
A to Z. In a chat app your pins count too, where your person under **People** is linked to your dashboard account. In a
chat with somebody who has no account, nobody's pins are used. In a group an agent is told of every agent of that
group, pinned or not. Any other agent it looks up when it needs one, by name or by what the agent is for, and asks it as
it asks the rest, so an agent you did not pin can still be asked for. With more than twelve agents, pin the ones yours
should think of first.

Click a cat and that agent's card opens right under the office, above the list: what the agent is doing and where,
with a link to each chat and mission, and **Details** for its page, **Open chat** for its latest chat (as its line in
Chats does), **Sleep** or **Wake**, and **Edit look**. An admin also has **Workspace** there, which opens
[the agent's own folder](/en/docs/manual/dashboard/#workspace). The card closes with its **×**, with a second click on
the cat, or when you pick another cat. A press anywhere on an agent's row in the list opens the same under that row. A
press opens and goes nowhere: the agent's page is **Details**. The page never moves under your hand.

The page asks for the agents' statuses every five seconds while it is open and in view, and nothing while it is not.
It moves nothing if your system asks for reduced motion, and on a phone it shrinks to fit.

## A look for each agent

An agent's page has a **Look** tab with its cat drawn as it will be. Pick any part; a part you leave is the one its id
gives, so an agent nobody styled keeps the look it always had, and no two agents in one office are twins.
The office, this tab and an empty chat show the whole cat. Everywhere else on the dashboard an agent is its
face, the head and shoulders of the same cat (0.8.73).

| Part | Key | Words |
|---|---|---|
| Fur | `fur` | ginger, grey, black, white, brown, cream |
| Pattern | `pattern` | plain, tabby, tuxedo |
| Outfit | `outfit` | none, hoodie, tee, jacket |
| Outfit colour | `outfit_color` | blue, lime, peach, charcoal, sage, lilac, white. A hat (but the helmet) and a scarf wear it too; white only when picked |
| Hat | `hat` | none, beanie, cap, beret, headband, headphones, helmet |
| Accessory | `accessory` | none, glasses, sunglasses, scarf, photochromic |
| Eyes | `eyes` | round, sleepy, sparkly |

Tuxedo, the helmet (always dark grey) and the photochromic glasses are the mascot's: a tuxedo cat in all three and a
lilac hoodie is dressed as it, and a new **Nourider** starts that way, its coat grey. An agent made before keeps its look until you
pick these on its Look tab.

The look is kept under `[look]` in the agent's `config.toml`, so it travels with the pack:

```toml
[look]
fur = "black"
outfit = "hoodie"
outfit_color = "lime"
hat = "beanie"
```

A word that is not one of its part's stops that agent from loading, and the error names the words the part takes; the
other agents load. Rolled back to 0.8.0, which has no Office, an agent's `[look]` is ignored with a warning about an
unknown key, and read again once 0.8.1 is back.
