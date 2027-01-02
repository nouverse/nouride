---
title: The dashboard
description: A tour of the web interface, what each page is for, and the queues people confuse.
---

The dashboard is a React app the daemon serves from beside itself, on the same port as everything
else:

```
@@DASHBOARD_URL@@
```

It is the operator's interface for anything an **agent** owns. It is not a lesser copy of the CLI:
the setup wizard and `nouride setup` run the same code, and the Skills page writes the same file
`nouride skills on|off` does.

![Home: what needs you, what is moving and Quick chat](/media/dashboard-overview.png)

## The map

The menu is in the order its pages are opened: **Home, Chats, Work and Agents** every day, **Skills**, **Connectors**
and **Memory** now and then, **System** for an admin, and everything you set up once behind **Settings**.

```
Home                what waits for you · what is on the road · the day's automations · your agents · the box · today's AI use
Chats               your agents and rooms in one list, and the groups they are in on chat apps
Work
  Overview          what waits for you, answered there; the missions on the road; the helpers, jobs and
                    services running; the day's automations on one line
  Automations       everything that runs on its own, on a schedule, when a webhook is called or by hand:
                    make one, change its steps, run it now, see how each run went
  Missions          long work agents finish alone: what needs you, what runs, what ended; Limits
  Helpers           what agents handed to each other or left running: what came of each, its steps, Stop
Agents
  Agents            the Office, every agent as a row under it, New Agent (admin), and daemon-wide Settings
    └ <agent>
        Files           IDENTITY.md, SOUL.md, AGENTS.md, MEMORY.md, config.toml
        Model           which provider profile and model this agent runs on
        Brain           an external agent's, in place of Model: its CLI, account, preset and model,
                        and Nouride's own model for it
        Workspace       its own folder, to look through                       (admin)
        Connections     the bots and numbers it answers on, and a bot's name, bio and picture (admin)
        Access          whether it takes new senders, how much it asks before it acts, its senders' count
                        (open to everyone: its conversations and today's people counted, and the way to its list)
        Skills          every skill in the pool, and which of them this agent carries
        Connectors      the install's MCP servers this agent uses
        Settings        its tool and turn budgets, quiet jobs, and which tools it has
        Look            its cat in the Office
  Workspace         where the agents work: each agent's own folder, and the one they share   (admin)

Skills              the Skills Workshop: Live · Off · Built-ins · Pending · Explore
Connectors          the install's MCP servers: Installed · Explore, a switch per agent
Memory
  Knowledge & Memory   Knowledge · Agent notes · People · Timeline · Shared · Proposals · Settings, and a graph
  People            names and notes for the humans they talk to
  Groups            the rooms they talk in: each one's name, its agents, who talks there
System                                                                        (admin)
  System            what this machine is using: RAM, the disk, what takes the room
  Logs              Daemon · Audit · Schedule · Helpers
  Files             what Nouride keeps on this machine: to read, download, clear
  Update            the version running, the newest release, installing it
  License           Nouride Pro: getting it, the license this Nouride has, moving it

Settings
  Models and keys
    Models          Model providers: endpoint, wire format, credential;       (admin)
                    Coding CLIs: each CLI's accounts and their sign-ins;
                    Model tiers (a button): the three tiers, each helper's
                    Open Nougate (a button): the in-process Nougate's page:
                    on or off, accounts, usage
    Secrets         the credentials, what each is for, the backup password,   (admin)
                    and the sites your agents are signed in to
  Reaching out
    Connected apps  other AI apps that use your agents, what each may do      (admin)
    Web Search      where agents search: free sources, Brave, Exa, SearXNG, own (admin)
  People and sign-in
    Access          who may talk to the agents: Pending · Approved · Denied · Blocked · History
    Open agents     the agents anyone may write to, one at a time: who wrote, who was let in, who is blocked
    Users           accounts and roles (Pro)                                  (admin)
    My Account      username, name, password
  This box
    My Box          the appliance itself (a paired Box only)                  (admin)
    Logs            Schedule · Helpers, for anyone who is not an admin
    Update          the same page, for anyone who is not an admin
```

Work, Agents, Memory and System each hold several pages, shown as tabs across the top of each of them. Every tab keeps its own
address, so a link to one still opens it. Work opens on **Overview**, and the count beside Work in the menu, which
that tab carries too, is what waits there.

**Overview** reads top to bottom. A greeting says in one sentence how many things wait for you and what is moving
meanwhile, with a button that opens a chat with the orchestrator to hand it a task. Under it is a card for each thing
that waits, answered on the card: a tool call with **Allow once** and **Deny** (**Allow** where a yes stays, as it
does for a folder or a setting), a step of an automation with **Continue** and **Stop**, a mission's question with
**Answer**. **On the road** draws each mission at work as a road: who is on it, how long so far, the step it is at,
and how far along its checklist it is, with the checklist's steps named under the first one. **Helping out** has a
card for each helper, background job, asked agent and service running, with whose it is and what it is for.
**Automations today** is one line of the day: what ran and how it went (a failure with its first line), now, and what
runs next, in the timezone your automations use. With nothing waiting and nothing moving, the page says so.

**Settings** is a page of cards in four groups, each card with a line on what its page is for, and a search box that
finds one by its name or that line. **Restart**, **Documentation** and **Community** (Nouride's Discord server) sit at its foot. In the sidebar, Settings' own
pages are listed under it only while you are on Settings or one of them.

Admin-only pages are **absent** from the menu and from Settings for anyone who cannot use them, rather than present
and refusing.

At the foot of the sidebar, **Your box** says whether the box is running well and which version it runs, with a note
when a newer version is out. The whole card opens the Update page, a newer version out or not. Under it, beside your
name: the day or night look, **Reload** (0.8.50), and Sign out. Reload loads the dashboard again, as a browser's reload
does, for where there is none: Nouride Home's window, a dashboard installed on a phone. It comes back to the page you
were on.

The browser tab's title counts everything waiting for you, `(2) Nouride`, so a tab left in the background still tells
you.

**On a phone**, a tab bar along the bottom holds Home, Chats, Work and Agents, with Work's count on it, and **More**,
which slides the rest of the menu up as a sheet. The header with Nouride's name goes up with the page as you scroll
down, and a page's own row of tabs and filters stays at the top (0.8.39). A panel that comes up from the foot of the screen (More, the form that adds a step to an
automation, the list a chat is started from) has its name and a close button at its top, and a swipe down on that top
closes it. What you press is at least 32 pixels wide and tall there, on every page of the menu. In a chat, Enter is a
new line on a phone or a tablet and the send button sends (0.8.39); with a keyboard, Enter sends and Shift+Enter is a
new line.

**On your phone's home screen**, the dashboard opens like an app: the Nouride cat as its icon, Chats first, in a window
of its own. Open the dashboard at its `https://` address. Chrome or Edge offers **Install** (in the address bar, or in
the browser's menu as **Add to Home screen**). On an iPhone, open it in Safari, press **Share**, then **Add to Home
Screen**. The app keeps its own sign-in, so you sign in once inside it. After the box updates, it opens on the new
version, as the browser does.

**The menu folds to its icons** on any page (0.8.71): press the button at its top, beside Nouride's name. **Expand**,
at the foot of the folded menu, gives the names back. The browser remembers which way you left it, so a reload or a new
tab opens the same way. Folded, the menu holds the same pages in the same order, each with the count of what waits
there, then **Expand** and, under it, **More**, which opens the day or night look, Reload and Sign out. An unfolded
phone or a small tablet always has the folded menu beside the page, with no **Expand**. A phone keeps its tab bar.

**On Chats** the menu folds by itself, so the list of chats and the conversation fit side by side. It folds the same
way while you make or change an automation (0.8.54), so its canvas has the room. Expand works there too, for as long as
you stay: it changes nothing about what the browser remembers, and the next page opens the way you left the menu.

On a window too short for every page, the folded menu keeps **Home**, **Chats**, **Work** and **Agents**, as the
phone's tab bar does, and More holds the rest: Skills, Connectors, Memory, System and Settings, each with its count,
and under a line the look, Reload and Sign out. A dot on More says something waits on one of its pages.

**The look** is a soft cream by day and a violet grey by night. It follows your device until you choose with the sun or
moon button beside your name. The Nouride cat greets you on Home, keeps you company on an empty page, and sits beside the title of pages such as
Automations and Secrets. While a page loads you see its outline, grey shapes where its content will be.

**Update** is a tab of **System** for an admin, and a card on Settings for anyone else. The version under the logo
shows a dot when a newer release exists, and the badge at the top of Home, **Your box** and the button beside System's
version each open the page. Check, download and install are
three steps, because only the last one restarts the daemon, and it waits until nothing is running.
[Updating →](/en/docs/deployment/updating/)

**Restart**, beside the update badge at the top of Home, restarts the daemon for a change that needs one. It asks
first, waits until nothing is running, offers **Restart now** while it waits, and says when the daemon is back. Only an
admin or an operator sees it, there and at the foot of Settings.

## Home

Home opens with a greeting and one line on what is going on: how many agents are awake, how many missions are on the
road, and what waits for you by its kind (*2 answers and 12 facts wait for you*). In the greeting's corner the box says whether everything is working, its version and how
long it has been up, beside the update badge and **Restart**; anything to look at is a card right under it. When a
coding CLI one of your agents works in has an update out, an admin sees a second badge there, such as **Claude Code
update out** (0.8.38), which opens **Models → Coding CLIs**. Then, in this order:

- **Waiting for you.** Who asked (*Claude and Nix each asked you something*) and two counts: the answers, and the
  memory facts the nightly pass wants to keep or change. Home answers none of them. The card opens Work, where a tool
  call an agent waits on, a mission's question and a step of an automation are answered; the facts' count opens
  Memory. A request to talk to the agents, a skill to review or a document an agent saved for a collection is counted
  with the answers and named under them, each a line that opens its page. Facts and documents are shown to whoever
  may decide them: an admin or an operator.
- **On the road.** The first mission at work, drawn as a road: the cat rides as far as its checklist has come, toward
  the flag. Under it, the step it is at and how many helpers run alongside (*at the upgrade run · 3 helpers
  alongside*), and how many more missions are on the road. Its name opens the mission.
- **Automations today.** The last one that ran with how it went, now, and the next one, top to bottom. A name opens
  its automation.
- **Your agents.** The Office, small, and beside it each agent as a chip: its cat, its name, a crown on the
  orchestrator and a dot for what it is doing. A chip opens the agent; the picture opens Agents, where the Office is.
- Then today's AI use, folded to one line, and setup notes when the last start found something.

Each of the three cards keeps its place whatever it holds, and opens Work, whose overview says the same at length.
A card with nothing to say says so. When nothing waits, the cat says *Nothing is waiting for you*: asleep, with a
coffee, or leaning on its scooter, a different picture each time you open Home. A chat starts from **New chat** in the
greeting, or from the chat button that floats over every page.

## A chat on every page

On every page but Chats, a round button with an agent's face stands in the corner of the window; on a phone it stands
above the tab bar. Press it and a small chat opens over the page: a card in the corner on a laptop or a tablet, a
sheet from the foot of the screen on a phone. The page stays where it is, so you can look at it while you ask. Press
the button again, press Escape or use the panel's minimize button to put it away: that ends nothing, and an agent at
work goes on. What you had written and not sent is still in the box when you open it again, and so are the files you
attached ([What you write waits for you](#what-you-write-waits-for-you)).

- **Which agent.** The first time it opens on your orchestrator, and after that on the agent you last used there. On
  an agent's own pages it opens on that agent. Press the agent's name at the top of the panel to pick another.
- **The same conversation as on Chats.** For each agent the panel shows your newest one-to-one conversation with it,
  the one its row on Chats opens, and starts one when there is none. What you send in the panel is on Chats and the
  other way round, with the agent's steps, its files, the approvals it waits on and **Stop**, as on Chats. The arrows
  at the top of the panel open the same conversation on the Chats page. Rooms and groups stay on Chats.
- **Its model and effort.** The sparkle at the top of the panel opens the same panel a conversation on Chats has
  (0.8.46): pick a model and an effort for this conversation only, from your next message. The button is tinted
  while the conversation is on a pick of its own.
- **A new conversation.** The speech bubble with a plus, at the top of the panel, starts a new conversation with the
  agent the panel is on. Your first message begins it, and the panel stays on it. If you close the panel without
  writing anything, it opens on your newest conversation again. With something written, it opens on the new one, until
  you send it or pick the agent's name again.
- **The page follows the agent.** When the agent makes or changes something that has a page of its own, such as an
  automation it proposes or a mission it starts, the page under the chat reads its data again by itself, and once
  more when the agent has finished answering. A button under the answer, **Open in Automations** for an automation,
  takes you to what it made. On the page that makes a new automation, what the agent made for you opens in its
  place, its steps drawn; if you had already written in the form, the page stays and the button is the way.
- **The agent knows which page you have open.** Each message from the panel tells the agent the page it was written
  from: what the page is called, its address, and what it is about where it is about one thing, such as a mission or
  an agent. So "what is this one waiting for?" asked on a mission's page is about that mission. A message written on
  the Chats page names no page.
- **It can change the automation you have open** (0.8.46). On an automation's page the agent is also shown the
  automation as the page holds it, unsaved changes and all, and a change you ask for is drawn over it for you to
  apply or discard. [Automations](/en/docs/manual/schedule/) has how.
- **It can take you to another page.** In a conversation from the panel the agent is also told the dashboard's pages,
  so "take me to the memory graph" is answered with a link. Press it and that page opens under the chat, which stays
  open; on a phone the chat is put away so you see the page. A link to anywhere else opens in a new tab, as before.

The button is there for whoever may chat (an admin or an operator). While the panel is closed it asks the server for
nothing.

## Ask your orchestrator, from any page

Most pages carry a button in their header, **Ask** and your orchestrator's name: *Ask Nouva to create an agent* on
Agents, *to make an automation* on Automations, *to change it* on one automation's page, *to add a model* on Models,
and so on.
It opens the chat over the page you are on, with your orchestrator, and puts a request for that page in the box, with
a gap (…) for what you want. You stay on the page. Finish the request and send it: nothing is sent until you do, and
the agent still asks before anything risky. Whatever was in the box is replaced by the request, an ask from another page
included. The button is there for whoever may chat (an admin or an operator), and only once an orchestrator is set.
On a phone it says **Ask Nouva**.

## Automations

**Work → Automations** is one list of everything that runs on its own: what starts at a time, what starts when a
webhook is called, and what you start by hand. What an automation is, and what each kind of step does, is on
[Automations](/en/docs/manual/schedule/). This is the page itself.

**The list.** Each automation is a card: its name, what starts it in words (*every day at 07:00*), its steps as a row
of small tiles (the first six, then how many more), the agent that runs it, how its last run went, when it runs next,
and a switch to pause it. An automation with one step says that step in a line, so an old reminder reads as what it
does. A search box looks in the names, the agents and what the steps say, and one dropdown, **Starts**, narrows the
list to **Scheduled**, **Webhooks** or **Manual**. An automation an agent proposed carries **Turn on** and
**Discard**. **New automation** opens an empty page to fill in, or ask an agent for one in a chat.

**One automation's page** has its name at the top (press it to rename), **Ask Nouva to change it**, the switch,
**Run now**, and **Delete** in the menu beside them. Under it:

- **Start**: when it runs, said back to you in words as you set it. A webhook shows its address with a button to copy
  it, an example of how to call it, **Send a test**, and **New address** for when the old one got out.
- **Steps**: cards in the order they run, joined by a line. Press a card to change it where it is. Press the plus
  between two cards to add a step there and pick what it does. Drag a card by its handle to move it, or use **Move
  up** and **Move down** in the card's menu, where **Duplicate** and **Delete** are too. A deleted step comes back
  with **Undo** for a few seconds.
- **Where a run goes next**: under each card, small labels say where the run goes once the step is done, if it
  failed, and if it had nothing to say. On a laptop a step that jumps ahead is joined to the step it lands on by a
  curved line, and pointing at the label lights that line up. A run only goes forward, so when moving or deleting a
  step would leave a jump pointing back, the page sets it to the usual way and says so on the card. The last
  step has no such labels and nothing to choose: the run ends after it, and its card says how that end is counted.
- **Who and where**: the agent, the chat that hears how each run went, and what it remembers between runs.

Nothing is saved as you type. Once something changed, a bar at the foot of the page offers **Save** and **Discard
changes**, and says what is still missing. If the server refuses a step, that step's card is marked with the reason
in everyday words.

**Runs.** Switch from **Steps** to **Last run** and the same cards show how the run went: which steps are done and
how long each took, which failed and why, and which the run never reached. A run that is still going is drawn as it
moves. A step that waits for you has **Continue** and **Stop** on its card, for whoever may change automations, and a
step that started a mission links to it. **Recent runs** lists the last twenty, and pressing one draws that run over
the steps.

**A change an agent suggests** waits at the top of the page as **Suggested**, with what it adds, changes and removes,
and **Accept** and **Discard**. **Current** and **Suggested** switch the cards between the two, with the changed
steps marked.

Schedule and Webhooks used to be two pages. They are this one page now, and their old addresses still open it.

## Helpers

**Work → Helpers** lists the work your agents handed to each other or left running, and what came of it: a helper an
agent started, an agent another one asked, a command or a server left running, and what a coding CLI started by itself.
A row says who handed it to whom, what it is called, what came of it or how far it is, and when. Where it is not simply
done it says how it stands: Running, Needs you, Failed, Not finished or Stopped. What runs is first, then the rest by
the day it ended. The name is a few words the agent's small model gives the work as it starts (0.8.72); until they are
there, a row opens with what the work was given.

**Running** and **Needs a look** narrow the list to what works now, and to what waits for a person or did not get to
its end. **Search** looks in all a row says and in what the work was given. With more than one agent you can also pick
one. Press an agent's row on the Agents page and its number of background jobs is a link that opens this list on that
agent, under **Running**.

Press a row to read it, beside the list on a wide window and in its place on a narrower one or a phone. From the top:

- **What came of it**, in the words of whoever did the work, or **So far** while it runs. Where it did not get to its
  end, the heading and the first line say so and why. What you can do about it is here: a question it waits on is
  answered in place; **Answer** opens a chat with its agent over the page, your message begun; **Open the chat** leads
  to where it reported, or to its mission or automation; **Stop it** ends one that runs. Once you have written to the
  agent, from here or in that chat, the row no longer says **Needs you**.
- **What it was given**: a helper's brief, what the other agent was asked, or the command.
- **How it went**, for a helper or an agent that was asked: each step in plain words, such as "Read 6 files", with how
  long it took. What Claude Code says a command is for is the step's own words: "Run the test suite". Open a step for
  its lines in the log and the page it made.
- **Technical details**, folded: its id, the chat it reports to, the folder it worked in, the files it wrote, how a
  command ended, the whole log, and the record of its turn.

What a coding CLI started by itself is listed while it runs. Its page says what is known of it, without a log or
**Stop it**: the CLI holds those. An admin sees every agent's work here, and another account the work of the chats it
may open. What has ended is kept for `[retention] job_log_days`, 3 unless changed, also set under **System → Logs →
Helpers**.

## An agent is the module

This is the one structural decision worth explaining. Everything about one agent, its files, its
model, its bots, who may reach it, what it carries, is under that agent, not spread across four
top-level pages joined by hand.

It also closes off a failure. A connection is created from an agent's own page, so the form has
nothing to ask about ownership and the dashboard cannot make a gateway that belongs to nobody. One
written into `config.toml` by hand without an owner is flagged at the top of the Agents page.

**Agents** opens on [the Office](/en/docs/manual/office/), and under it every agent is a row (0.8.38): its cat, its
name, what answers it, where it is reached and what it is doing. Press a row for the agent's page. The arrow at a
row's end, or a click on its cat in the Office, opens what you do with it without leaving the list: **Details**,
**Open chat**, **Sleep** or **Wake**, **Workspace** for an admin, **Edit look**. A filter over the list narrows it to
the agents that are active, idle, asleep or unavailable.

![The agents as rows under the Office, with Wren's row opened: Details, Open chat, Sleep, Workspace, Edit look](/media/dashboard-agents.png)

### Renaming an agent

An agent's name is changed at the top of its **Settings** tab (0.8.50): what it is called in chats and in the
dashboard, saved on **Save name** and in force from its next message. It is written in its pack and as the `Name:`
line of its IDENTITY.md, so the agent calls itself by it. Its ID does not change, ever: it is its tag in a room
(`@id`), the address of its page and the key of everything kept for it, and both forms that make an agent say so
where the ID is chosen. A bot's name on Telegram or Discord is set there, not here.

### Deleting an agent

An admin deletes an agent at the foot of its **Settings** tab (0.8.41), or with `nouride agent delete <id>`. It is for
good. Everything that makes the agent run goes: its files and private folder with its coding CLI's sign-ins, its
automations, its standing permissions and sign-ins to connectors, the connections only it answers, its seat in rooms,
its background jobs, and its own user on the machine where agents have one. Missions it still has open are stopped
first. An automation of another agent with a step given to it is turned off and says why. A connection's token stays
in Secrets, where you can delete it or use it again.

What happened is kept: its chats, what it remembered, the records of its missions, the audit log and usage. Its chats
are listed at the end of **Chats** under **Deleted agents**, by the agent's id: they can be read, and nothing more can
be written in them. If you later make an agent with the same id, it is joined to those chats and memories, whatever
the new agent is for, and its chats can be written in again.

The question comes in layers, since none of it can be taken back: a list of what goes, with counts and how much its
folders hold; the agent's id, typed; then ten seconds counted down on the button before it can be pressed. The
terminal asks for the id and has no countdown. The orchestrator cannot be deleted: make another agent the
orchestrator first. No agent can delete an agent.

### Brain versus Models

A real distinction, not a naming accident. A **profile** is infrastructure, an endpoint, a wire
format, a credential, defined once under *Models* and shared. A **model** is one agent's choice
within it, under that agent's *Brain* tab. Keeping them apart is what lets one agent move to a
different deployment without touching the others.

Adding a profile, under the key's field, **How to get an API key** folds out a list of the services people most often
mean, each a link to the page its key is made on, with what using it costs: **Pay per use** (OpenAI, Anthropic, Google
Gemini, DeepSeek, Z.ai, OpenCode Zen; a ChatGPT or Claude subscription does not cover the API) or **In your plan**
(OpenCode Go; Command Code, on every plan but Go). **Use it** fills the name, the kind and the base URL; a name you
typed yourself is kept, and a saved profile keeps its name. The first-run setup has the same list.

Under it, **Extra headers** holds what a provider asks for beyond its key, one on each line as `Name: value`. Most ask
for nothing. **Use it** for OpenCode Go fills `x-opencode-session: {session}`, where `{session}` becomes an id of the
conversation on each request, and every line stays yours to change, add or remove. A saved header shows its name only:
leave its line as it is to keep its value.

**Test Connection** asks the service for its model list with what the form holds: the address, the key and the extra
headers, as a request through the profile carries them. On a saved profile it needs nothing typed again: a key field
left empty and a header's line left as it is are tested with what is saved. What is saved is sent only to the address
it was saved for, so to test another address, type the key and each header's value.

### Brain

Every agent has one **Brain** tab (0.8.65), laid out the same whether a model or a coding CLI answers it. Before
that an agent on a model had a *Model* tab and one on a coding CLI a *Brain* tab, each with its own cards and
buttons. In order:

- **Answered by**: what answers the agent, a model or a coding app, with **Change** for an admin.
- **How it runs**: one form, three models side by side, each with its own effort as a row of chips under it.
  **Model** is what the agent answers with. **Lighter model, for small jobs** and **Stronger model, for hard jobs**
  are for the work it hands off, and its missions work on the stronger one. One **Save** writes whatever changed.
- **Fallbacks**: who answers when its model cannot, in order.

**Effort** is how long the model thinks before it answers, asked for in each of its requests in every chat. A chat's
`/effort` sets its own over it, and an admin's `/effort <level> lock` in a chat sets this one. The first chip is the
way back: **Default** under the model follows the effort set for every agent, and **Same as Effort** under the
lighter and the stronger model lets them think as long as the model does (**Default**, with the level, where one is
set for that tier for every agent). A lighter or stronger model left empty follows the one set for every agent on the
Models page, or the agent's own model.

An [external agent](/en/docs/manual/external-agents/)'s Brain tab has the same form, with its coding CLI's models
and the levels that CLI offers, and around it what a coding CLI needs: the CLI and its version, the account it
answers with, **What it may do without asking**, the accounts it
[goes on with when one reaches its limit](/en/docs/manual/external-agents/#when-an-account-reaches-its-limit), and
at the foot, folded, **Nouride's own model** for it. Its accounts are under *Models → Coding CLIs*, where each CLI
is named by its own version, with everything it runs on and whether a newer one is out (0.8.38).

On the Models page, **Model tiers** sets the same three for every agent that names none of its own: the default
model, the lighter and the stronger one, each with its effort, picked with the same chips.

![An agent's Brain tab](/media/dashboard-agent-brain.png)

### Picking an agent, a model or a provider

Wherever one agent is picked (a new mission, who a secret is given to, a list's filter, a chat's start), the list
shows each agent's face and name and has a field to type a name into (0.8.65). Where several are picked (a room's
agents, the memory graph's filter, a connector key, a knowledge collection), the picked ones are chips and the same
list adds the next. A model field suggests its provider's models and takes any name typed, and a provider is picked
from a list you can type into as well.

### Files

The persona pack, edited in the browser. A Markdown file opens in its preview, with **Edit** beside it, and both
are one height that scrolls inside, so switching between them does not move the page.

![An agent's Files tab](/media/dashboard-agent-files.png)

The preview builds React elements and there is no raw HTML rendering anywhere in the app. An agent
can write its own `MEMORY.md` and create its own skills; rendering that as HTML would turn "the model
emitted a script tag" into a script running in an admin's browser, same origin, with a session
cookie. A page of HTML an agent wrote is looked at another way, in a frame held apart from the dashboard: **A page of
HTML**, under [Chat](#chat).

The `config.toml` here is the agent's own. The daemon's is the last card of **Agents → Settings**.

### Workspace

An admin can look through what agents keep while they work (0.8.38), in three places that are one files view, the
same one as **System → Files**:

- An agent's **Workspace** tab, beside Model, shows that agent's own folder, and nothing else: the path at the top
  starts at the folder, so there is no way up or out of it. An agent that has kept nothing yet has an empty one.
- **Agents → Workspace**, beside Agents, opens on the workspace and goes into its two folders: `private`,
  with a folder for each agent, and `shared`, the one every agent reads and writes.
- On **Agents**, an agent's row, opened, has **Workspace**, which opens that agent's tab.

Files open, download and delete there as they do in Files, and what holds a credential is left out the same way.
Anyone who is not an admin has none of the three. Where an install keeps its workspace outside Nouride's own folder,
the pages say it cannot be looked through here.

An admin can also put files there from the device in hand (0.8.64): **Upload** beside the folder's path, which opens
the device's file picker, or a drop onto the listing from a computer. Files go into `shared` and any folder in it, and
into an agent's own folder in `private` and any folder in it; the button is off with the reason anywhere else, the
workspace itself and `private` included. A file in an agent's folder is that agent's own, as if it had written it, so
its commands can change or delete it; one in `shared` can be read and edited by every agent. A name already there is
never replaced without asking: the page asks once for all of them, with **Keep both**, **Replace** or **Skip** for
each, and a replaced file is gone. A file whose name looks like a credential (`.env`, a key) is not put there: keep
it on the **Secrets** page instead. Up to ten files at a time, each up to 100 MB. The agent is not told: tell it, or
ask it to look.

A folder goes in the same two ways (0.8.68): dropped onto the listing, or picked with **Upload folder**, which is
shown where the browser can pick one. It lands whole, each file in the folders it was in, with one row for the folder
and one for each file that did not land. A file in it whose name looks like a credential is refused as one beside it
is, and the rest of the folder still lands. A folder of that name already there is asked about once, before anything
is sent: **Keep both** puts it beside the one there under the next free name, **Merge** puts its files into the one
there and replaces a file of the same name in it, **Skip** sends nothing. A folder goes up with at most 500 files and
500 MB together, each file up to 100 MB, at most 32 folders deep; one over that is said so and none of it is sent. A
folder with no file in it is not made. On a server where each agent runs as its own user, this needs the root helper
of this release: where an update left an older one, the page says to
[run the installer once as root](/en/docs/deployment/updating/#run-the-installer-once-as-root).

### An artifact's page

An artifact is a folder an agent writes in its own folder: `artifacts/<name>/index.html` is its first page, and its
other pages, scripts, libraries (`lib/`), pictures and data files (`data/`) sit beside it. Its page on the dashboard,
`/dashboard/artifacts/<agent>/<path>`, shows it in a sandboxed frame, at a desktop's width or a phone's (390 px) by a
switch. The bar over the page holds, in this order, **Preview** and **Edit**, the width switch, the zoom, **Sources**,
**Share**, its folder (for an admin: the agent's Workspace, opened at the artifact's folder), reload, full screen and
close. Reload loads the page again, its scripts from the start; in Edit it opens the page again as Preview draws it, and
it waits while words of yours are not saved.

**A page may save a file** (0.8.70): a link with `download` to a file of the artifact's folder, wherever it lies in it,
or a file the page's script makes (a table exported as CSV), is saved to your computer, in Preview and on a shared link.
Under Edit nothing is saved. The browser opens nothing it saves, and the page still reads nothing of the dashboard's.

**The zoom** (0.8.69) is for a page wider than the room it is shown in, such as a page made at a fixed width opened
beside the chat: zoom out draws it smaller until it is whole, zoom in draws it larger, from 25% to 200%, and a press on
the level between them goes back to 100%. The page is laid out again for the new size and is not loaded again, in
Preview and in Edit, where a press still lands on what is under the pointer. Your browser keeps the level for each
page. On a phone the zoom is a line in the bar's own **More** (⋯). Only an HTML page has it.

**A page may be other than HTML** (0.8.69). A markdown file, a PDF, a CSV or a TSV lying directly in the artifact's
folder is a page of it too, and so is a picture, a video or a sound where the folder has no HTML page (beside an HTML
page, those are what that page shows). The artifact's first page is `index.html`, else `index.md`, else the first file
written there, and **‹ 1 / n ›** in the bar steps through its pages. The buttons follow the page that is open:

| Page | Drawn as | Its buttons |
|---|---|---|
| HTML | the sandboxed frame | Preview and Edit, the width switch, the zoom, Sources, Share |
| Markdown | a page, as the chat reads markdown | Preview and Edit, Ask, Share |
| PDF | your browser's own reader | Share, Download |
| Picture, video, sound | the picture, or a player | Share, Download |
| CSV, TSV | a table, as Files draws one | Share, Download |

A markdown page's **Edit** is the file's own text in a field, with **Save** and **Discard**; **Ask** there takes the
page as a whole. Where the browser has no PDF reader, on most phones, the page offers **Open it** and **Download**, as
Files does. Word, Excel and PowerPoint files are not drawn: an agent makes the PDF the page.

**Preview** and **Edit** are two modes of the same page, and it opens in Preview. Someone who may only read has no
Edit. Preview runs the page: its scripts run, and its links to other pages of its folder work.

**Edit** shows the same screen Preview was left on, with the page's own scripts off, so nothing moves while you work.
It waits while the agent is still working on the page in its conversation, and the button says so. Point at an element,
or press it on a phone, and a small bar names it and offers two things. It names the element by the label the agent gave
it (`data-label`, which the agent puts on each card, chart, table and part of a chart), else by its tag, and says what
it is in. A press anywhere outside the page puts the bar away.

- **Ask** adds the element to a list over the chat's box, with a note for it ("What should change here?"). Nothing is
  sent yet: the elements stay in the list, numbered like the pins on the page, until you send the message, and then
  they go to the agent together as one message with whatever you typed in the box. The list is kept in this browser for
  that conversation.
- **Edit words** makes the element's text editable in place: type. An SVG chart's label opens a small box over it. Only
  words change: never a tag, a picture, a link or the layout. An element whose words are not the file's (a script writes
  them, or they are kept secret) has no **Edit words**, and says to use **Ask** instead.

**Save** and **Discard** appear once a word is changed, and Preview waits until you press one. **Save** writes the new
words into the file as the agent, keeping the rest of it byte for byte, and adds a line per change to `changes.jsonl`
beside it (who, when, the words before and after), which the agent reads before it changes the page again. If the agent
changed the same words meanwhile, nothing is saved and the page shows what it says now, with your words beside it. A
figure an agent's script computed says so before you change it: the change is to the page's words, not the data.

A page uses the files of its own folder only: its libraries, pictures, fonts, sound and data (a `fetch` of a file beside
it works). Nothing from the internet or a CDN loads, and the daemon's API is out of the page's reach. Two limits to
know:

- The page's policy does not govern a browser's WebRTC. Measured in Chromium, a page could still make a peer connection
  to a server it names. So the fence is strong against honest mistakes and most hostile pages, and it is not a proof
  that no byte can leave.
- Stored secrets are hidden in a page's words, from 0.8.74 also where they are encoded (base64, hex, URL-escaped). That
  is not a boundary: a value split in small pieces or written backwards passes. Do not put secrets into artifacts.

Where the artifact's folder has a `sources.json`, the bar shows **Sources**, with the count of data files. It opens a
panel beside the page (under it on a phone) with two tabs. **Files** lists each data file with its rows, its columns, its
size and its first rows. **Calculations** lists each figure on the page with its result and the calculation behind it (a
query or a formula); choosing one outlines that figure on the page. The numbers are the artifact's own words, written
by the agent: Nouride works none of them out, and says in words what in the list is wrong or not in the folder.

A conversation's artifacts are counted in its header, beside the model: a button with the number, which opens the list,
newest first. With none made there is no button. Each row has the page's picture, its title, when it was made or changed,
and **Open**. The one the conversation points at (the page the agent last wrote there, or linked with `nouride artifact
link`, or the one you opened) is marked "The page it is working on", and has **Let go** for whoever may write in the
chat. The agent is told that page with each message, so "change the headline" needs no file named. Other chat apps have
no header: `/status` names it. A page deleted or moved is dropped from the conversation by itself.

While something is open beside the chat (0.8.69), the agent is told that instead with each message you write there: the
artifact's page, or the file, and for a video or a sound the second it stands at. So "what is this?" or "cut it from
here" needs nothing named. Once you close it, the agent is told the page the conversation points at again.

Anything visual an agent makes for you (a mockup, a design, a diagram, a chart, slides) is such a page, with a card
under its answer in the dashboard's chat. Where the page's skill drew a picture of it, `preview.png` beside the page
(the first screen of a mockup, the first slide, the diagram or the chart), the card shows that picture; pressing it
opens the page, as **Open** does. In Telegram, Discord and WhatsApp, where no card is drawn, the agent sends the
page's pictures, which its skill names (one for a diagram or a chart, a desktop's and a phone's for a mockup, the PDF
for slides), and its link, and Nouride adds **Open page** under an answer whose steps wrote one, whatever the
agent said: a button on Telegram and Discord, a line on WhatsApp. It opens the page full screen, with that chat beside
it. It is there only where `[dashboard] public_url` is set, and in a private chat only for someone who has a dashboard
account, as every dashboard link Nouride gives in a chat.

An admin opens any `.html` in an agent's folder this way. Anyone else signed in opens and edits what is in an agent's
`artifacts` folder, for an agent that is on; a viewer looks without editing.

#### A link for a guest

**Share** gives someone with no account a link to a copy of the page. It opens a panel with four parts:

- **What goes.** A copy of the artifact's folder as it is now: the files its page uses, with each data file named and
  its size, and a warning that anyone who has the link can read the data files. A change made later, by you or the
  agent, is not in the copy. What stays behind is listed with why: a file of a kind a page does not use, a page larger
  than 2 MB, any other file larger than 25 MB, what a check of the page wrote into the folder (its `check.json` and
  pictures), and the picture on the page's card. A file whose name starts with a dot, a link, and what the Files page
  hides do not go.
- **How long.** 1, 7 or 14 days.
- **Password**, optional, 8 to 200 characters. A guest types it before the page opens. Send it apart from the link.
- **Create link.** The press is the yes: the daemon makes the link at once and the panel shows it to copy, with its end
  date.

The link is `[dashboard] public_url` followed by `/s/artifacts/` and a code, and this same server answers it. No tunnel
and no second server is started, and the agent is not asked to do anything. A guest sees the page under a thin band with
its title and the day the link ends, with **Sources** to read where the artifact has them. There is no Edit and no chat
for a guest. The guest's page still runs its scripts, and still loads only its own files. A link with a password first
shows a page asking for it, and a link that has ended or is not right shows a page saying so; neither says anything of
the artifact.

A link ends on its date, or at once on **Revoke**, which asks once. Either way the copy is removed (an ended link's
copy at the next hourly clean-up at the latest). After a wrong password the next try on that link waits longer each
time, up to 4 seconds: slowed, never locked. Create is refused, naming the file, where a file of the folder holds a
stored secret (as it is, or base64, hex or URL-escaped). It is refused too past these limits, each with its own
sentence: a copy of more than 2,000 files or 100 MB, 20 live links for one artifact, 200 live links on the install, or
1 GB in all the live links' copies together. Revoke one first where one of the last three applies.

The check for stored secrets catches a mistake, not somebody hiding one. A secret written another way (split in two,
compressed, in another encoding) is not found. Read what goes before you share.

A secret stored after a link was made is looked for in every live link's copy as it is stored, and once more each time
the daemon starts. In a text file of the copy its value is replaced by `[REDACTED:secret]`, from 0.8.74 also where it is
encoded. That is the mark the dashboard shows you, with the secret's name left out of it, and the link goes on opening.
A link whose copy holds the value where it cannot be replaced, in a file that is not text, is revoked, as that link
could not be made now; the audit log names the artifact. The artifact's own files are not changed.

Where many guests open pages at the same moment, a file or a password may be answered with "try again in a moment": the
server holds only so much for guests at once.

Where the public address is plain `http`, a guest's browser can also open the page inside the band in a tab of its
own. It is sandboxed there as well, but use `https` for an address guests reach.

A member (operator) or an admin makes and revokes links. A viewer sees what goes and the links, and makes none. The
panel also lists the page's live links, each with who made it, when it ends, whether it has a password and how many
times it was opened, with **Copy** and **Revoke**. The bar says **Shared** with the count of live links.

Links need an address a guest can reach. Without `[dashboard] public_url` no link can be made and the panel says so:
whoever runs the server sets it in the daemon's `config.toml`, the last card of **Agents → Settings**
([reference](/en/docs/reference/config/)), and restarts the daemon. The visits in progress end when the daemon
restarts: a guest opens the link again.

Where the agents run as the daemon's own user (an install with no separate users set up), an agent can write in the
daemon's data, so the copy is not out of an agent's reach on such an install. It is out of reach only where each agent
has a user of its own.

### Settings, for every agent

**Agents → Settings** holds what applies to every agent: whether new senders may ask to be let in,
group context, credential paths, mentions between agents, the daily spend cap, tool and turn budgets,
how long conversations are kept, and the daemon's `config.toml` for anything without a form. An
agent's own *Settings* tab holds only what that agent overrides.

![Agents → Settings: who may ask to be let in, and how much of a group an agent follows](/media/dashboard-agents-settings.png)

## What waits on you, and where

Several things wait on a person, and each has its own place. Confusing the first two once cost an
operator an hour, and the wording is chosen so it cannot happen again.

| | Where | What it means |
|---|---|---|
| **Approvals** | Home, Work → *Overview*, and under the conversation in Chats, only when non-empty | An agent has stopped mid-turn wanting to run something |
| **Pairing requests** | **Settings → Access** → *Pending*, with a count beside Settings in the menu | A person is asking to be let in at all |
| **Skill drafts** | Skills Workshop → *Pending*, with a count beside Skills in the menu | An agent has *proposed* a skill, or you fetched one from a hub |
| **Memory proposals** | Home, and Knowledge & Memory → *Proposals*, with a count beside Memory in the menu | The nightly pass wants a change a person should decide on, found two facts that disagree, or an old plan is still there |
| **Documents to add** | Home, and the collection's card under Knowledge & Memory → *Knowledge*, with a count beside Memory | An agent saved a document for a collection, and it waits for you to add or decline it |
| **A step waiting for your yes** | Home, Work → *Overview*, and the automation's own page, with **Continue** and **Stop** | A run of an automation has reached a step that asks a person before it goes on |

An approval is a turn stopped mid-flight with a timer on it. A draft or a proposal is a suggestion
about work that already finished: it blocks nothing and waits for you. Putting them in one queue
would give one of them the wrong lifecycle.

**An approval belongs to the chat it was asked in** (0.8.35). An operator sees and answers the requests asked in a
chat they may open: their own conversations, the groups they spoke in, and what their own automations and missions
ask. Another person's request is not on their pages, and answering it by its address answers nothing: it stays
waiting for whoever it was asked of. An admin sees and answers every one.

**The daemon's log and the audit log are an admin's to read** (0.8.35). They hold every line of everybody's chats,
commands and decisions. On **Logs**, anyone else has the two other tabs: what ran on a schedule, and the commands
still running in the background.

**Export and import** (0.8.41, an admin's) takes everything this Nouride holds to another machine as one file, or
brings such a file in. The page says what the file will hold before it is made, and counts how large when you press
**Count how large it will be** (0.8.46; before, it counted as the page opened, which on a large install slowed every
page until it ended); the secrets go in only locked with a password you type, and the agents' own folders only when
ticked. A file brought in is shown beside what is here
before anything is replaced, asks for the word `replace` and ten seconds, and replaces everything: nothing is merged.
Afterwards the page leads with what came and what did not, and the connections and automations wait for **Go live**.
[Move Nouride to another machine](/en/docs/deployment/move-to-another-machine/) has the steps.

## System

For whoever runs the box, **System** in the menu holds five tabs: System, Files, Update, License and Logs. Only an
admin has it; for anyone else, **Logs** stays under Settings with its two tabs, and **Update** beside it.

**System** says what the machine is using right now, each figure a bar with a sentence beside it:

- **RAM**: how much is in use of what Nouride may use, then who holds it: Nouride itself, and the agents' commands,
  with their ceiling where a service gives them one. On a Mac the figure in use is close to Activity Monitor's
  "Memory Used". In a container, or under a service that sets a limit, the ceiling is that limit and
  the figure in use is the container's own, the one `docker stats` shows, not the machine's around it. The card says
  which it is.
- **Disk**: the disk Nouride's files are on (in a container, its volume), how much is free, and how much Nouride's
  own files take, with the largest folders first. A press on one opens it in Files. A large folder takes a minute or
  so to count, and the page says so while it does.
- **Nouride here**: the version and which edition it is, Community or Pro, how long it has been running, the
  processor cores it may use, and where its files are. When a newer release is out, a button beside the version opens
  the Update page.

From three quarters full a bar turns and says **Getting full**; from nine tenths, **Nearly full**. A figure the
machine does not give is said as not known. It is never drawn as an empty bar.

**License** (0.8.72) is where Community becomes Pro, and where a Pro says what its license is. Community and Pro stand
beside each other (0.8.73), each with what it brings and what it costs, and the one you are on is marked. **Get Pro in the
Vault** buys it, and **I have a license, connect it** uses one you have: both open Nouverse, which asks for a yes and
nothing to type. With a license here, the page says whose it is and which machine it is for, and leads to moving it.
[Nouride Pro](/en/docs/deployment/pro/) has the steps.

Where the license moved to another machine or was refunded, Pro switches off (0.8.73). A line at the top of every page
says so to the admin, and only the first admin can sign in.
[What stays, and how it comes back](/en/docs/deployment/pro/#move-it-to-another-machine).

**Logs** also says why a conversation cost more than the one before it (0.8.36). A provider keeps the front of a
conversation, so the next request pays a fraction for what it has read before; when something in that front changes,
everything after it is paid for in full again. When that happens while the provider would still have had it, a line
says which part changed: the tools, the model, or a section of the prompt by its name, such as the agent's memory
file, with how much conversation is written again. Search the Daemon tab for `cached prefix`.

**Files** shows what Nouride keeps on the machine: its agents, their workspaces, what people sent, its settings. Open
a folder with a press, and go back with the path at the top or your browser's Back. On a wide window the list and an
open file scroll inside the card, so the path and the buttons stay where they are; on a phone the page scrolls. A file
opens as what it is: a page of markdown as a page (**Show its source** for the text itself), code in its colours with
**Copy**, a picture as a picture, a video or a sound in a player. A PDF is drawn in the page by your browser's own
reader (0.8.64; it opened in a tab of its own). Where the browser has no reader, on most phones, **Open it** hands the
PDF to the device. Anything else says what it is, with **Download** in its middle.

**A CSV or a TSV is a table** (0.8.69), here, beside a chat and as a page of an artifact: its first row is a header that
stays in view, each row has its number, and a wide table scrolls sideways, on a phone too. A field filters the rows,
and **Table | Text** shows the file as it is written. The separator is read from the first line: a comma, a semicolon
or a tab. The first 1,000 rows are drawn, with "1,000 of 2,400 rows" and **Download** for the rest. A file that does
not read as a table (a row longer than its first, a quote left open) is shown as text, and says so.

**A file opens on a page of the dashboard, never in a new tab** (0.8.64). A file in a chat (on the Chats page it opens
beside the chat first, and **Open in a tab** there leads here), a picture's **open**, and a page of HTML each open on
one page: **Back**, the file's name, its size and **Download** at the top, and the file under
them as Files shows it. **Back** returns to where you were, or to Home when you opened the address by itself. In
Nouride Home's desktop app, which keeps one window, a file used to take the window with no way back. A link to
anywhere outside Nouride still opens in a new tab.

**Full screen** (0.8.65), beside **Download** on a wide window, gives a PDF or a page of HTML the whole window: the
side menu folds to its icons and the page's margins go, while **Back**, **Download** and **Exit full screen** stay at
the top. **Esc** leaves it too, unless the PDF reader has the keys, and so does the folded menu's **Expand**. Your
browser keeps the choice, so the next PDF opens the way you left the last. A picture, a phone's page and a file with
no reader here have no such button: they are as wide as they can be already.

**Download** keeps a copy of the open file on your own computer, as it is. A long text file is read through first,
which takes a moment for a large log.

**Delete** is for what agents and chats left behind, and nothing else: what is in the agents' workspaces, the files
people sent in a chat, the long output a tool kept, and the logs of background jobs. A row of such a folder has the
button at its end, and so does an open file. The page asks first, naming how many files and how much of the disk
would go, and it cannot be undone. Nouride's own files have no such button: its settings, its database, its agents'
persona and memory files, the folder it keeps for each agent, and in it the folders of the agent's coding CLI and its
accounts (`.cli`), which hold its sign-in and its conversations. From 0.8.55, what sits among the agents' folders and
is no agent's can go as well: a file left there, and the folder of an agent that was deleted. Such a folder with no
file left in it is removed by Nouride itself, at its daily tidy. While a mission or a background job is still working
in a folder, it and what is in it wait until that has ended, and the page says which of the two it is. Each delete is
written to the audit log (**Logs**, **Audit**) with who did it.

**Credentials and secrets are not shown.** What holds one is left out of every list, by its name too: Nouride's own
keys and its secret store, the credentials folder, a chat app's session, `.env` files, SSH and other keys, and the
sign-ins tools keep in the agents' home. Asked for by its address, such a file says it is kept private. Inside an
ordinary file, something that looks like a credential is hidden where it was, and the page says so; a file like that
is read on the page and not downloaded. The database is listed with its size, and neither opens nor downloads.

**A path is a link.** Where an agent writes a path inside Nouride's files (`.nouride/workspace/…/report.md`, or the
whole path on this machine) in a reply, on a mission's page among its result files, or in a command a turn ran, an
admin can press it to open that file in Files.

### What Home says about the others

Approvals are answered on Home, first among what needs you, and on Work's *Overview*, because the agent is
blocked and the answer is the whole point of showing it. A queue nobody can find is a turn that times out.

Pairing requests and skill drafts are only *announced* there, one card each, saying how many are
waiting and opening where they are answered:

> 2 people ask to talk to your agents. **See who is asking →**
> A new skill waits for your review. **Review them →**

Both appear only when the queue is not empty, and neither carries an approve button. Letting a
stranger in, or publishing a skill an agent wrote, is not a decision to make from a page you are
skimming, so the count is here and the request is read where it is decided. A mission waiting for an
answer is a card too, opening the mission. A step of an automation that waits for your yes is answered right there,
with **Continue** and **Stop**, and its card opens the automation. Memory proposals show as a count on the
*Proposals* tab.

![An approval card](/media/dashboard-approvals.png)

## Links from a chat

Asked about a mission, an automation or an approval, an agent gives you the link to its page here, and what a mission
tells its chat is a card with **Open page**, which leads to the mission's page (0.8.73). Links are built from
`[dashboard] public_url`, the address the dashboard is reached at from outside. Without it a chat app gets none, since a
`localhost` address opens nothing on a phone: a mission writes its news out there, with its brief and its report as
files. An artifact's guest links are built from it too.

- **In a direct chat**, a link goes to a person who holds a dashboard account: an id `web:<account>` in their People
  entry. Anyone else gets the same answer, report and files, without the link.
- **In a group**, the link is written whoever is there. Someone without an account who opens it sees the login page and
  nothing more.
- **Opened signed out**, a link goes to the login page, and once you sign in, on to the page it named.
- **No preview card.** A message that holds a link is sent with its preview off, so the chat shows no card of the login
  page.
- **A Markdown file.** One an agent sends to a chat app comes with **Open it as a page** and the link to the Workspace
  page that draws it (0.8.39). The Workspace is an admin's, so the link is written for a person who is one.
- **One automation.** The link for an automation an agent proposed opens that automation's own page,
  `/automations/<id>`. A link from before Automations was one page, `/schedule?job=<id>`, lands on the same page, and
  the old Schedule and Webhooks addresses open the Automations list.

## Skills is top-level *and* a tab

Both are load-bearing. A skill is not owned by an agent, there is one pool and every agent is
offered all of it, so "who has this, and does this box have the `dot` it needs?" has no agent to
live under. That is the Workshop. The agent tab answers the other direction: what does *this* one
carry.

Two views of one switch, which is why the Workshop's rows carry a badge per agent rather than five
links away. *Explore* installs a skill someone else wrote; it lands on *Pending* like any draft.

![The Skills Workshop](/media/dashboard-skills.png)

A row expands to its `SKILL.md` in place, fetched only when opened. Deciding whether an agent should
carry something and reading what it says belong on one screen.

[Skills & learning →](/en/docs/manual/skills/)

## Knowledge & Memory

What the agents know and remember, for operators only. **Knowledge** holds the documents you keep for them, in
collections: who may be answered from each, files dropped on it or written there, what waits for an admin's yes, a
search over them, and each document's related ones ([Knowledge base →](/en/docs/manual/knowledge/)). The other tabs are
memory: each agent's own notes, what is known about each person (with the documents about them), every conversation on a
timeline, what every agent knows, and the changes waiting on you.
**Tidy tags** and the tags card above the tabs keep the tag vocabulary small, and **Graph view**
(`/memories/graph`) shows the same memory as a shape: conversations joined to the people, tags and
agents in them, and with **Documents** switched on, the collections, their documents, the links between them and the
documents close in meaning.

**Groups**, beside Memory and People, lists the rooms your agents talk in. An admin renames a room there, and picks
who answers a message in it that tags nobody: a tag is needed, one of the agents (the orchestrator is marked), or
**Default**, which follows the connection and the server. It is the same setting `/mention` changes from inside the
group, so a change in either place shows in the other ([Talking to an agent → Groups](/en/docs/manual/chatting/#groups)).
A room made in the dashboard has no list: its members answer. A WhatsApp group also has a switch, off until an admin
turns it on, that tells its agent when someone joins or leaves, so it can welcome them
([WhatsApp → Groups](/en/docs/gateways/whatsapp/#groups)).

[Memory →](/en/docs/architecture/memory/)

## Things the UI will always do

Not style preferences, each one is a bug that was written, or one the code's shape now prevents.

**A page scrolls as a page** (0.8.38). Where a page has tabs, a filter or a search of its own, that row stays at the
top of the window while the list scrolls under it, so they are always in reach. A long list with another card under
it is cut short, its last rows fading out, and **Show all** opens it in full. A list scrolls inside its card in three
places only, from a laptop's width up: **Files**, the **Workspace** and **Logs**, where the path or the filters over
the list have to stay; their card runs to the foot of the window, and the chat button floats over its corner. A chat
scrolls its own conversation. Before, most pages held a list in a short card that scrolled inside the page.

**A page opens from its top** (0.8.50). Another page, another tab of a page and another step of the setup are each
shown from the top, wherever the one before was scrolled to. A search, a filter or a row opened on the same tab
leaves the page where you are.

**Destructive actions ask, and say what will happen.** Which item, how many agents it affects, and
that nothing undoes it. The button carries the verb, "Delete", never "OK".

**Credentials are write-only.** A token field on an existing connection is empty, and empty means
*leave it alone*, never *clear it*. Nothing reads a credential back, so the field never holds a stored
value for someone to select and overwrite; its placeholder only says *unchanged*.

**A saved gateway is not a running gateway.** Adapters are built at boot, so a saved connection that
has not started yet says a restart is required and offers the button.

**It says which state is which.** A connection that exists but never started shows as "not started",
not "disconnected", labelling it as disconnected sends somebody to debug a network problem that does
not exist.

**Nobody can lock the instance out.** Nobody can delete their own account, and the last admin cannot
be demoted, so there is always someone left to manage accounts.

**Every account is someone in People.** Making an account asks **Who is this?**: someone already in People who has no
account yet, or someone new, named after the account. Accounts made before this are each given a person of their own
when Nouride starts; none is matched to a person by name, so link it to the right one on Users if it is someone you
already had.

## Chat

**Chats** is one list beside the conversation you have open. On a phone the list comes first, and a conversation
opens over the whole screen with an arrow back to the list.

In the head of a conversation with one agent, its cat and its name lead to that agent on the **Agents** page
(0.8.50): opened there as one picked in the Office is, its card under the Office and its cat marked. An agent the
Office has no seat for is opened all the same. The address names it (`/agents?agent=<id>`), so the link can be kept.

**Who an agent is, from the chat** (0.8.71). In a conversation, press an agent's cat, its name over a message, or its
tag in someone's words (`@nox`): its card opens there, under what you pressed, and on a phone as a sheet from the foot
of the screen. It shows the agent's cat and name, **Orchestrator** where it is the one, its tag, what it is for, and
what it is doing now: the same pill as on the Agents page, with where it works and for how long ("In Telegram, 2
min"), what waits on you, why it cannot work, or when it last worked. It is read again every few seconds while it is
open. One button leads to the agent's page. Escape or a press outside the card closes it.

The list has two halves, switched at its top:

- **Chats** is everything you can talk to from the dashboard. Your orchestrator is always first, then the agents you
  [pinned](/en/docs/manual/office/#pin-agents-and-put-them-in-order), in the order you put them in: each keeps its
  place whatever was said last, and one you have not talked to yet is there too (0.8.72). Under a thin line come the
  other agents and the rooms you talked to, the latest first. A row has the agent's cat, the last thing said and when.
  **Working** shows while an agent works, with how many helpers it has at work, and a dot marks a reply you have not
  read yet. The other agents you have not talked to yet wait at the end, under **Not talked to yet**.
- **Groups** is the groups your agents are in on Telegram, Discord and WhatsApp, one line per group even when several of
  your agents' bots sit in it, each with its app's name in that app's colour (WhatsApp green, Telegram blue, Discord
  indigo), and the rooms you made in the dashboard. A chip per app narrows the list to it, **Dashboard** to your rooms,
  and anything quiet for two weeks or more is folded into one line at the end. A dot on **Groups** says a group heard
  something since you last looked.

The **+** at the top starts a chat with an agent or makes a room, and the search finds a chat by its name or its last
message.

### What you write waits for you

A message you have not sent stays in its chat's box, with the files you attached (0.8.72) and the message it answers.
Open another page or another chat, close the tab, come back later: it is there. Every chat keeps its own, a new chat with each agent and a room
included, and the small chat over a page shows the same box as Chats does for the same conversation. It goes once you
send it or empty the box, and with the conversation when you delete that.

- **It is kept in this browser, for your account.** Another browser does not have it, and somebody else who signs in at
  this one does not see it.
- **A file waits seven days.** After that the message is not sent without it: Nouride names the file, and you attach it
  again. After a reload a file is attached still, but no longer opens from the box.
- **A message that could not be sent comes back to its box,** files and all, with the reason over it: its agent is asleep,
  or the connection dropped. If you are on another page by then, a notice says which chat it is in.

### A chat you have read opens at once

Your browser keeps the chats you opened last (0.8.75). Open one again, or reload the page, and its messages are there
before Nouride has answered, also far from home or on a slow connection. A line at the top says how old they are, **As of
14:05 · updating**, and goes as the answer comes. On a good connection you will hardly see it. With no connection it says
**no connection**, and what was kept stays there to read.

- **What is kept:** the newest messages of the 50 chats you opened last, your list of chats, and the names and counts
  around it. Older messages and an agent's steps are read from Nouride as you ask for them.
- **Until you sign out.** Signing out removes all of it from the browser. So does a sign-in that ran out, a week in which
  you do not open the dashboard there, another account signing in, and Nouride's next version. A new password signs your
  other devices out, and each of them removes its chats once it reaches Nouride, not before. A conversation you delete
  goes at once; one deleted elsewhere goes as this browser hears of it.
- **To keep none of it,** open **Settings → My Account** and turn off **Keep chats on this device**. What was kept is
  removed, and chats open from Nouride alone, as they did before. Do this on a computer you share. The choice is that
  browser's: each device has its own.
- **It is a copy.** Your conversations are on the machine Nouride runs on, and what it answers takes the copy's place.

Pictures and files are not part of it. The browser itself keeps the ones it has shown for up to a week, as it does on any
site, and shows them again only to the sign-in that opened them. Clearing the browser's data removes those too.

In **Nouride Home** it works the same way, and closing the app or updating it removes nothing.

**Code in a reply.** A block of code is coloured by its language, in the theme's own colours, and has **Copy** at its
top: the code goes to your clipboard as it was written. A block that names no language, or one Nouride does not colour,
stays plain.

**An agent's text is read as Markdown** (0.8.39), the way GitHub and the chat apps you know read it. Beyond headings,
bold, links and code:

- **Lists inside lists**, bullets and numbers, and **tasks** (`- [x]`) with their box ticked or not.
- **Quotes inside quotes**, and GitHub's notes (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) as
  a box that says which.
- **A table's columns** set to the left, the middle or the right as its second line says (`:--`, `:-:`, `--:`), and
  a bar inside a cell written `\|`.
- **Words**: bold inside italic, `~~struck out~~`, `==marked==`, `_underscores_` as stars, a character escaped with a
  backslash, a line's end as a line's end. A name with underscores in it stays as it is.
- **Links** of every kind: in angle brackets, by reference (`[text][ref]`), a mail's address, an address with a
  bracket in it.
- **A footnote** (`[^1]`) is its number where it is said, and its words at the end of the text.
- **What folds**: `<details>` with its `<summary>` is drawn as something you press to open, its inside read as
  Markdown. A few tags that only say how words look are drawn too (`<kbd>`, `<sub>`, `<sup>`, `<mark>`, `<u>`,
  `<br>`), with nothing else they carried. Any other tag in a sentence is shown as it was written, and a comment is
  not shown.
- **A term with its definition** under it (a line that starts with `: `), a heading underlined with `===` or `---`,
  code written four spaces in, an emoji by the name GitHub gives it (`:rocket:`).
- **A picture** (`![what it shows](address)`). One whose address is the picture itself (`data:`) is shown at once. One
  on the web is shown once you press **Show picture**, with where it is from beside it: an agent writes that
  address, and a page or a mail it read could have it write one that carries what it knows away, the moment the
  picture is asked for.

A line written right under a list, at the margin, is the next thing said, not more of the last bullet.

**What an agent wrote is drawn** (0.8.39). Some blocks are shown as what they are. The block's head switches between
the drawing and **Code**, and **Copy** copies what the agent wrote, whichever shows.

- **A formula** is typeset: `$..$` or `\(..\)` inside a line, `$$..$$` or `\[..\]` on lines of their own, or a block
  named `math` or `latex`. A price stays text: "$5 and $10" is not a formula.
- **A picture**: a block named `svg` is its picture, on a white card in both looks. An `<svg>` written straight into
  the text, with no block around it, is drawn the same way.
- A picture opens large on a press, and is saved from there.
- **A wide table** scrolls sideways inside its box, each column keeping a readable width, and its edge is shaded on
  the side where it goes on.
- What cannot be drawn (a picture with a mistake in it) stays code, with no error.

It is the same wherever an agent's text is read: a mission's result, a job's report, notes, a file in Files and the
Workspace, a memory document. **Save as PDF** on a Markdown file carries the pictures and the formulas. An `svg` block
is shown as an image, so a script written inside it does nothing.

**A page of HTML** (0.8.39). An `html` block of a reply is drawn in the chat as the page it is, once the reply is
over: in the reply itself, as tall as the page up to a limit, with a switch between **Preview** and **Code** on its head
and a link that opens it on a page of its own in the dashboard. HTML an agent wrote straight into its reply, with no code block around
it, is such a block too. An `.html` file in Files and the Workspace has **Preview**, which opens the page over the
dashboard when you press it. The page is an agent's, so it is held apart from Nouride. Its own scripts run. It cannot
read your sign-in or the dashboard around it, cannot reach Nouride or the internet, and cannot open a window or send
a form. A page that loads its pictures, fonts or scripts from the web is shown without them: what is shown is what
is written in the page. A page larger than 2 MB is not drawn, and a mission's report keeps the block as code.

**A file opens beside the chat** (0.8.69). On the Chats page, every file of a conversation that the dashboard can draw
(a picture, a video, a sound, a PDF, a markdown or a text file, a CSV or a TSV), sent by the agent or attached by you,
has **Open**. It opens in a panel beside the conversation, where an artifact's page opens too: the line between the two
sets how wide the chat stands. The panel's bar says the file's name, what it is, its size, who sent it and when, and
holds **‹ 1 / n ›** through the files of that message, **Download**, **Open in a tab** (the dashboard's own page of
the file) and close. A file the dashboard cannot draw stays a row that downloads it. When the agent sends a file of the
same name again while it is open, the panel shows the new one and says "Changed by <agent> just now". The address names
what is open (`?pane=file:…` or `?pane=artifact:…`), so a reload brings it back. On a phone the panel is the whole
screen, with an arrow back to the chat in its bar and the chat's field at its foot; its bar has no **Open in a tab**
there, since the file has the screen already. The chat that floats over other pages and a room have no panel: what
they open opens on a page of its own, as before.

**A mission opens there too** (0.8.73). **Open** on a mission's card brings the mission's page into the same panel, and
its tabs, its buttons and its answers work there as they do on the page itself. The panel's bar says whose mission it is
and holds the way to the mission's own page. Delete the mission there and the panel closes. The address says it as
`?pane=mission:…`.

**A file you picked opens before you send it.** On the Chats page at a laptop's width, a file attached to the message
you are writing opens in the same panel when you press it, read from your browser, under a bar that says "Not sent
yet": a picture, a video, a sound, a PDF, markdown, text or a table. A new chat opens it too, before its first message
is sent. On a phone the file stays a row, since the panel would cover the message you are writing.

**A file sent from the reply's own artifact is shown once.** An agent that makes a document and sends its PDF has put
the same file in the reply twice: as a sent file, and as a page of the artifact its card opens. On the Chats page the
file has no row of its own then. The card names it under its title, with how many pages the artifact holds
("2 pages · report.pdf"), and its name opens the panel at that page. A file sent from anywhere else keeps its row, and
so does one whose artifact has no card in that reply. In a chat app nothing changes: the file is an attachment there.

**The files of one reply are one set** (0.8.39). On the Chats page they are the pages of the panel beside the chat.
Where there is no panel, pictures sent in one reply open together: the arrow keys, a button on each side and a swipe go
to the next, and "4 / 8" says where you are. Under a reply with two files or more, **Download all** saves them as one
`.zip`.

**Two or more pictures and videos in one message are an album** (0.8.50): a grid of square tiles, four at most, the
last one saying how many more there are ("+4"). A tile opens the set where it is, and a video plays there. One
picture or one video alone is drawn as before, a video with its player in place.

**Pictures come as you reach them** (0.8.75), two at a time and the nearest first, with a quiet shape in each one's place
until then. A dozen photos no longer hold up the message you are sending. A video is fetched once you play it: in an
album its tile says its name. A voice note says how long it is before you play it, a recording over 1 MB once you do.

**Your chats are yours.** Each account sees its own: its conversations with each agent here, its private chats with the
agents on Telegram, Discord and WhatsApp (by the person it is under People), the groups that person spoke in, and the
rooms it made or spoke in. Two accounts talking to the same agent each have their own conversation. A viewer reads its
chats and starts none: it has no box to write in, no **New chat** and no new room. An operator or a
viewer never sees anyone else's: not in the list, not by its link. An admin picks whose chats in the dropdown beside the
search, in the list and in History: **Mine** (where it starts), **Everyone**, which lists every conversation set apart by
person, then what scheduled jobs said on their own, then the private chats of people not yet under People, one person
(type part of their name to find them), or **Not known**. Your own name is not in the list: **Mine** is
yours already (0.8.33). An automation's own conversation and a mission's follow the automation and the mission
(0.8.35): whoever sees one reads its conversation, and nobody else does.

**A conversation opens on its newest message** and stays there as an answer is written. Scroll up to read and it
stays where you put it; a small arrow at the foot of the conversation takes you back to the newest message. Sending a
message takes you there too, wherever you were reading. The chat that floats over other pages does the same, without
the arrow.

It opens with its newest part, and the older messages come as you scroll up, without moving what you are reading
(0.8.75). An agent's steps stay folded with their count (**12 steps**) and are read when you open them.

**An agent's chat** opens its latest conversation, to carry on where you left off. **History**, in its header, lists
only that agent's conversations: the ones in the dashboard, and its private chats on chat apps, each saying where it is
from. **New chat** starts a fresh one. On a phone, and where the chat stands beside something open, both are in the
header's own menu (**…**), which leaves the agent's name its room.

Each conversation has a name in History: a few words its agent gave it after the first answer. To give it yours, press
**Rename** in the menu (**…**) on its row, or in the chat's own menu while it is open (0.8.72). Your name stays until
you change it, also when the conversation starts again with `/new`; leave it empty and the automatic one is back. A
private chat on a chat app can be renamed here too, and nothing changes in the app. **Delete conversation** is in the
same two menus; you are asked first, and nothing undoes it.

**Pin** in the menu on a row in History keeps that conversation at the top, under **Pinned**, however old it is (0.8.73).
**Unpin** puts it back under its day. You can pin up to 10 conversations with each agent. Pins are your own: nobody else
sees them in their History.

A pinned conversation is also kept. The others are deleted once nobody has written in them for as long as conversations
are kept, 30 days unless an admin changed it (**Agents**, **Settings**, **Conversation history**); a pinned one stays
whole, with what the agent did and the files sent in it, for as long as anybody has it pinned. After the last of you
unpins it, it is deleted by its age like the rest. **Delete conversation** deletes a pinned one too.

**A room** is one conversation with several agents. Pick the agents when you make it, then tag the one you mean
(`@nox`): a tag is how a message reaches a particular agent. While an agent works on what you asked, tag it again to
[add to that](/en/docs/manual/chatting/#sending-a-message-while-it-works): it reads your message at its next step. One
at work for somebody else, or a message with a file, has to wait until it is done, and the list of names says so. A
message with no tag goes to the orchestrator when it is in the room, or to the room's only agent; the line under the box
says who will answer it, or that nobody does. When one agent of the room asks another that is in it, the answer is that
agent's own message, above the reply of the one that asked (0.8.39).

**Room settings** is the button at the end of the room's header, and the room's name opens it too (0.8.73). Everything
about the room is in it, and each change is saved as you make it:

- **Name.** Leave it empty and the room goes by its agents' names.
- **Who answers a message with no tag.** An admin picks it: **Default**, **A tag is needed**, or one agent of the room.
  `/mention` typed in the room does the same. The setting that makes chat-app groups wait for a tag does not apply here.
- **Agents in this room.** Add one from the list, or take one out with its ✕. What it said stays in the room.
- **Delete room.** You are asked first, as you are before an agent is taken out.

A topic has the same under **Topic settings**, with **Mark as done** as well. After **Delete topic** you are back in the
room it was made in. An account that only looks can read all of it and change nothing.

**What you can do with a message** is under it (0.8.73): **Reply**, **Copy** and, in a room, **…** with **Start topic**
and **Pin**. The buttons are icons, and pointing at one says its name. On a computer they show when you point at the message, and always under the newest one. On a phone
they stand under an agent's message, and holding a finger on any message, your own too, brings up all of them. A right
click is your browser's own menu.

**Reply** answers one message among many (0.8.73). The message goes over the box, with who said it, and what you send
next answers it: the agent reads the two together. **✕** takes it off again. In a room, the agent whose message you
answer is the one that answers you, with no tag. Tag another agent in it, and both answer. What you sent then has that
message in a line over its words: press the line to go to it. A chat on a chat app is answered in that app, so its
messages have no **Reply** here.

**Pins, Topics and Scheduled** stand over a room's chat, so a long room can be read by what matters in it.

- **A topic** is one subject with its own history: its agents read that topic, not the whole room. Give it a name, a tag
  if you like, and the room's agents that should be in it. Started from a message, that message waits in the topic's box
  for you to send. **Mark as done**, in **Topic settings**, moves it under the open ones. In Chats a topic is in its room's
  row, and the search finds it by name. Delete the room and its topics stay, each a room of its own.
- **A pin** keeps a message at the top for everyone in the room, with its words, even after the message itself is gone.
  In the chat the message says **Pinned**, beside its agent's name or over your own words.
- **Scheduled** lists the automations that report to this room, and **New schedule** starts one that does.

**Anything from a chat app is read-only here.** A group, or a private chat with an agent on Telegram, Discord or
WhatsApp, says its app's name and **Read-only**, and where you would type there is a note: it is answered on its own
app. The people there are on the left, each under their name (the one under People, else the name their app shows), and
a group shows what people said even when no agent answered. **Pin to Chats** keeps a group you read often in Chats, in
this browser.

![Chats: the list beside a conversation, an answer with its steps open](/media/dashboard-chat.png)

While an agent works, its steps fold into one line: what it is doing now, how many steps it has taken and for how long.
Press the line to open the newest steps, with how long each took and the model's reasoning; the earlier ones are one
more press away. Press the line again to fold them. Once the turn is done the steps stay readable under the answer. It
is the fastest way to see *why* an answer took the shape it did.

The turn lives on Nouride, not in the browser, so a reload or a second tab picks up a turn still running. Approvals wait
under the conversation, what the conversation has running shows while it runs (a command in the background, a server,
a helper, a mission, each with its own page and its Stop), and typing `/` lists the slash commands. `/stop` and
`/approve` act at once rather than waiting behind the turn they are meant to stop or answer. In a one-to-one chat,
**Send** stays next to **Stop** while the agent works: what you send then is read by the running turn at its next step.
A message with a file waits for a turn of its own, as does one sent while the answer is already being written. It
stays in the conversation as you sent it until then, in a second tab and after a reload too, and what waits is answered
in the order you sent it.

Above the box you type in, the agent's plan for the conversation shows while it works: how many steps
are done and the one in hand, with the whole list a press away. The agent keeps the plan; the line only
reads it, and goes once the plan is finished. Missions started from the conversation are rows of what it
has running, over the plan, each saying whether it works or needs you.
[Talking to an agent →](/en/docs/manual/chatting/)
