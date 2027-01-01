---
title: Missions
description: "Long work an agent finishes on its own: how it starts, how it stays on track, when it is done, and what it asks you."
---

A **mission** is work an agent carries on alone: you give it a goal, walk away, and come back to work that is done, or
to one clear question. It runs turn after turn, through a restart, and is finished only when it has been checked.

## Starting one

Mostly, you do not. When something you ask for is long work, more than about an hour, that goes on with little from you
(long development, a deep analysis, a long scan, research across many sources, a migration, a wait on CI, work that
has to go on while you are away), the agent **drafts** a mission and says what it will do and how it will be judged
done. What takes a few minutes it does in the chat; what takes longer but less than an hour goes to a helper or
another agent in the background, and the chat stays free for you. A reply is not cut at the hour either
([it goes on while it takes steps](/en/docs/manual/chatting/#how-long-a-reply-may-take)), but it holds the chat for as
long as it takes: work of hours is a mission's, whose turns survive a restart and keep going on their own.

A draft runs nothing until you start it. Its notice is a card (0.8.73):

```text
📝 Revise the RFC
Draft, not started

The RFC is brought up to your answers of today, section by section, with a line in each on what changed.

[Start it] [Drop it]
[Open page]
```

What the card says is the agent's own summary of the brief, in your language. **Start it** starts it, **Drop it** throws
it away, and the card then says which, and by whom (0.8.74). **Open page** leads to the mission's page in your browser,
where its goal, its brief, its checks and who signs it off are read, and where it can be started as well. A chat that
draws no buttons (WhatsApp) has the page's address on the card, and says to reply there: "start it" or "drop it" in your
own words, which the agent passes on. In the dashboard's chat the card has **Open** alone: the page opens beside the
conversation, as an artifact does, with **Start it** on it.

A chat app the page cannot be opened from (no public address is set, or you hold no dashboard account:
[Links from a chat](/en/docs/manual/dashboard/#links-from-a-chat)) gets the notice in words, with the commands that
answer it:

```text
📝 Draft msn_3f2a91 · Nix: Revise the RFC

Revise the RFC to the owner's answers of today, section by section, and say what changed in each.

5 checks · signed off by: its checks · brief: BRIEF.md, the file below

Start it: /mission accept msn_3f2a91 · drop it: /mission stop msn_3f2a91
[Start it] [Drop it]
📎 BRIEF.md
```

- **Its name** is the few words after the agent's (0.8.39), and the goal is whole under it. A mission is called by
  its name from then on: in its notices, in the list, on the cards of what waits for you. An agent names every mission
  it drafts or starts. One you start yourself takes the **Name** you give it on the dashboard's form, or is named from
  the first sentence of its goal. The missions made before 0.8.39 were named that way when it was installed.
- **Its brief** is `BRIEF.md` in the mission's folder: what the work is, why, what to read, what done means. Each turn
  of the mission starts from it. You read it on the mission's page. A notice in words has it under it as a file
  (0.8.47), and again when the agent changes it, so you read what will be done where you are asked to start it; a chat
  that cannot take the file is told so. An agent writes the brief with the draft, and no longer ends the goal with the
  path of a file of its own.
- **Files with the brief** (0.8.64): send a screenshot or a document with "make a mission to fix this", and the agent
  gives it to the draft; on the dashboard, **Add files** in the new mission form or the draft's (or drop them there).
  Each is kept in `inputs/` in the mission's own folder, outside its repository, and named in `BRIEF.md`; a picture
  is shown to its first turn as a picture. They are added and taken away until it starts. A file whose name says it
  may hold credentials is refused: keep it in the secret store instead.
- **Change it first** if it is not right: tell the agent ("the checks only grep, add one that runs the tests") and it
  changes the draft, whose notice then says what changed; or change it on the mission's page in the dashboard. Once it
  runs, its goal stays as it is, and its checks unless you agree to
  [a better one](#a-check-that-is-wrong).
- **Start it** with the button under its notice, on its page, with `/mission accept <id>`, or by telling the agent to
  go: it passes your words on, and they are kept with the start. **Drop it** removes it, with its folder, and so does
  **Delete** on its page: a draft goes at once, since nothing of it has run. In a group, the one who asked for it and
  the admins can press them.
- **Who signs it off** is in the draft: its checks, and after them a reviewer, unless the agent left that out because
  you follow the work in the chat. One with no checks always has the reviewer. You can change it in the draft
  ([Done means checked](#done-means-checked)).
- **Its own limits** (0.8.46), when it has any: a line in the draft, `Its own limits before it asks you whether to go
  on: 24h of work (usually 12h) · 400M tokens (usually 250M)`. The agent names them when you ask ("give it two days")
  or when the work is known to need more or less; your start is your yes to them. A draft with no such line follows
  your [limits](#limits). Change them by telling the agent, or in the draft's form on its page.
- A draft nobody starts stays in the board's Backlog until someone starts or drops it, however long that is: a draft
  never expires. It is not counted among what needs you, and you are not reminded of it.
- **A draft's notice is one message.** When the agent changes the draft, that message is rewritten where it stands, its
  buttons kept, in a chat app that can rewrite one (Telegram, Discord); started or dropped anywhere else, it says so
  there too. Elsewhere one line says what changed. It used to be sent whole again at each change.

Said "do it now, I'm off to sleep"? Every mission an agent starts is a draft first (0.8.40): it drafts it and says so,
and you start it, or tell it to go and it starts its draft on your word. What it had written down about the task, and
its plan, go with it; the chat keeps one line, `→ mission msn_3f2a91, running`, which becomes the outcome when it ends.
`/mission <goal>` asks the agent you address for a draft of that goal: it reads what it needs, writes the brief and
checks, or asks you first when the goal is unclear. `/goal` is the same command. A mission you write on the dashboard's
form, and an automation's mission step, still start at once: you wrote the first, and nobody is there to press Start
for the second. An automation's step can be set to leave its mission as a draft instead (0.8.46):
[a mission in the middle](/en/docs/manual/schedule/#a-mission-in-the-middle).

`/mission` with nothing after it lists what has not ended, as the Missions page has it: **Needs you**, **Working** and
**Backlog** (the drafts not started), each with its count. Missions that are done, failed or stopped are not listed;
`/mission show <id>` still shows one. In a group it lists that group's missions. In a direct chat it lists that
agent's missions wherever each was started: the chat's own and the ones you started, and all of them for an admin.
One started somewhere else says so, and is acted on there or on the Missions page.

Your agents know the words too. Ask one what is in its backlog or how a task is going and it looks at its missions
before it answers; ask it to put something in the backlog and it drafts a mission.

To start one yourself:

```
/mission check the 52 linked documents in KK 1.1, mark each, and copy the workbook back
```

or **Missions → New mission** in the dashboard, where **Save to backlog** keeps it as a draft until you start it and
**Start now** starts it at once. The form takes its **Brief** and its own **Hours**, **Turns** and **Tokens** (in
millions) as you make it (0.8.47); a limit left empty is the one every mission starts with, shown in grey. The agent
you address runs it, as you, and it reports to the chat you started it in.

`/goal`, as other tools name it, starts one too. A mission is a goal someone else signs off: it ends when its checks
pass and a reviewer agrees, not when the agent says it is done.

Work nobody asked for (an idea an agent had after a job finished) never starts by itself either. It is a draft, and
waits for your yes.

## What you hear

The chat stays quiet. What a mission says there is a card (0.8.73): its name, how it stands, a few words, and **Open
page** (**Open** in the dashboard's chat), which leads to its page. It says:

- that it **started**, with the model it works on (0.8.62), and what it is about where you read no draft of it;
- that it **needs you** (an approval, a question, a limit reached), with a button for each option of a question, or for
  what you can say to it: Continue, Accept as it is, Stop. A question is sent the moment it is asked (0.8.39), not at the
  end of the turn it was asked in;
- that it **asks, and works on meanwhile** (0.8.39): a question whose answer the rest of the work does not wait for.
  The mission goes on, and your answer is handed to the work in progress. If the turn ends with the question still
  open, you are told once that it has done what it could and waits for the answer now. A mission that finishes
  everything else while its question is still open does not go on to its checks (0.8.41): it tells you once that the
  rest is finished and waits for your answer, since the answer may change the work. With the answer it does what the
  answer changes and says it is done again. Accepting it as it stands still closes it. One question is open at a time;
- that it is **held up** because its model could not answer, and tries again by itself;
- that it is **paused** (0.8.41), by whom, with Resume and Stop;
- that it is **done**, with its result in two or three sentences. Its whole report, its files and its branch are on its
  page;
- or that it **ended**, with why it failed or who stopped it.

Where the page does not open from the chat, the same is said in words, with the commands that answer it, and the
report follows as `report.md`.

### In its agent's own words

The notice is Nouride's, and the result it gives is in English. So when a mission ends, or comes to wait for you, its
agent says it as well (0.8.73): in that chat, in your language and in its own words, what came of it, what is left, and
what it needs from you. That is one more turn of its model each time. A restart in between loses nothing: it is said
once Nouride is back, for up to six hours.

It says nothing of a draft you drop, a pause, a model that could not answer, or a mission made on the Missions page,
which has no chat; and it may stay silent about a run of an automation that came out as it always does.

### Files, and the language

Every file a mission hands back is on its page (0.8.64): a picture its report names drawn there in place, every
other one listed under it, to open or download, those it sent marked so. Its agent decides which reach the chat, from
what you asked: say "send me the screenshots" or "make me a PDF report", and they are sent; what it made only to check
its own work stays on the page. At most ten are sent, pictures together as one album, each with the words the report
gives it; past ten, the rest are named with the page's link. When none is sent, one line says how many are on the
page. A file whose name says it may hold credentials is named on the page and never sent or opened. They go with the
mission's folder, a week after it ends, and the page then says since when.

The brief, the result and the report are in English, whatever language you speak, written formally, as a document
is: the agent refuses to hand back a result or a report in another language. The summary on a draft's card, a question
it asks you while it works and what its agent says of it are in your language. Nothing you wrote is cut on the way: the
goal, what you told it while it worked, what it reports.

A report is not only text (0.8.40). Where the work has a shape, the agent draws it, hands the picture back among its
files, and names it in the report; the mission's page draws it there, in place.
A list of things with their state is a table.

Between those, a progress line written from its checklist ("3 of 8 steps done"), at most every half hour, and only
when a step finished. A wait on you is named again once, after four hours; never a draft, and never a mission
you paused.

## Watching it

**Missions** in the dashboard is a board (0.8.40). Three columns hold what is still open: **Backlog**, the drafts;
**Working**, what is queued, running or being checked; **Needs you**, a question, approvals, a limit or a result to
accept. Under them **Finished** lists what is done, failed or stopped, a row each. Each card has its name, a bar of its
checklist's progress, the line that matters (when a draft is done, the step it is on, what it asks), the agent's cat
and when; a finished row says why it failed or who stopped it. Hover a time, or reach it with the keyboard, for the day
and the minute it was made, started and ended. **Start** on a draft and **Answer** on a question work from the card.

Every column shows its newest five, with **Show more** under them. Finished goes back the last 7, 14, 21 or 30 days (7
unless you choose), with Done, Failed and Stopped to narrow it; what is open is listed however old. With nothing open,
the three columns are one thin line and Finished has the page. A search and a filter by agent narrow every column. On a
phone the board is four tabs with their counts, Finished the fourth, opening on Needs you when anything is there, and
the day stands beside each time.

An agent can be asked the same in its chat: "what is in your backlog?" It answers for its own missions, the ones it
works and the ones it drafted for another agent: every one still open however old, a draft named as a draft that has
not started, and the last twenty that ended.

**A mission's page** (0.8.73) has its agent at the top, by face and name, what you can do with the mission, and three
tabs:

- **Progress**: its steps, turns, hours and tokens against their limits, then what it does now. One that is paused,
  waits or ended short says so in that same place, and the checklist marks the step it was on. Under it are its result,
  the checklist with each step's note, and every turn it took, newest first, each marked by what started it (the next
  step, another agent's answer, a job's end, an approval, a retry) and by how it went, with the wait before it and the
  same failure in a row shown once. A checklist of more than eight steps shows those around the one at work, and the
  turns their newest five, with the rest a press away.
- **Follow-up**: all that is said between the two of you. What waits for you is on top: a question with its options
  and a box for your own words, a call it needs your yes for, a check it wants to replace. Then the box to
  [tell it something](#telling-it-something-while-it-works), and under it the history, newest first: each question with
  your answer, each of your notes with whether its agent has read it, each yes and no.
- **Details**: its brief, its folder and branch, and what decides that it is done.

The page opens on Follow-up when something waits for you. A question that comes while you read another tab leaves you
there: the count on Follow-up goes up, and a line on top of Progress leads to it. Stop, Pause, Continue and **Accept as
it is** stand at the top where they apply. A draft's page has no tabs: it shows its brief, what decides that it is done
and its limits, and **Change the draft**, at the top, changes them before it starts.

**What waits for you says what it waits for** (0.8.39), on Home, on Work and in the list: a question with the question,
a result to accept, a limit reached. A mission that asked and works on meanwhile is among
them, marked **Working · asked a question**, and its page has the question and the box to answer it.

**A mission at work shows it is alive** (0.8.39). A mission a coding CLI works on (Claude Code, Codex) is often one turn
of hours. Its card says when its last step was ("last step 7 min ago"), and what the turn at work has spent so far
is counted in, as an estimate, on its page and in `nouride mission show`. The notice at 80% of a limit comes during
such a turn too.

**A mission waits for a job that ends, never for a server** (0.8.38). A build or a test run it left in the background
wakes it when it ends. A server it started to look at its work (a preview, a static server) runs beside it and holds
nothing: the mission goes on to its next step, and the server is stopped when the mission ends. Where a mission has
waited an hour for a job, it is told which one, once, in case that job is one that never ends.

**A mission is a person's** (0.8.35): whoever started it, from a chat or from this page, and a mission an automation
starts is its automation's owner's. The page shows your own, and only its owner or an admin tells it something, stops
it, continues it, accepts it, answers it or deletes it. One an agent proposed on its own is answered by whoever may open
the chat it was proposed in, and becomes theirs. You also see a mission of someone else's that reports to a chat of
yours: it says whose it is, and you read it without changing it. An operator or a viewer sees no one else's otherwise,
not in the list and not by its link. An admin picks whose in the dropdown beside the search, as on
[Automations](/en/docs/manual/schedule/#whose-an-automation-is): Mine, Everyone set apart by person, one person, or
Nobody's.

**A stopped mission keeps what its last turn spent** (0.8.39): one stopped in the middle of a turn has that turn, its
tokens and its helpers' counted. Its notice names the files in its folder that nobody committed, with the branch
and the day the folder goes.

From 0.8.13, an ended mission can be deleted (**Delete** on its page, or `nouride mission delete <id>`), with its
conversation, its checklist and the folder Nouride made for it; a folder you named and its branch stay. One still open
has to be stopped first: there is no Delete on it until then. Work in its folder nobody committed stops the delete and
is named; deleting anyway loses it.

## Asking its agent about it

**Ask** and the agent's name, at the top of every mission's page (0.8.73), opens the chat that floats over every page, on that
agent, with a message begun in the box. Ask what a draft will do, how far the work is, why it chose something, what is
left for you: with a mission's page open, the agent is told how that mission stands, and answers in the language you ask
in. A question changes nothing in the work.

- **An instruction** ("use the second tab") is passed to the mission as a note from you, and the agent says that it did.
  On a draft it changes the draft. A mission that ended takes none: the agent points you to
  [Reopen or Continue](#going-on-with-one-that-ended).
- **An answer** to what the mission asks reaches it as your answer. Where your words may not be meant as one, the agent
  asks you first.
- **Stopping it, pausing it, starting a draft**: when you plainly say so. A yes to a call, a check to replace and an
  accept are never given for you: they stay on the page's own buttons.

It is your everyday chat with that agent, the one its row on Chats opens. Beside a chat with another agent the page has
no **Ask**: open the mission's own page for it.

## Telling it something while it works

From 0.8.10, `/mission tell <id> <words>` (or **Tell** and the agent's name on its page, or `nouride mission tell`)
gives a running mission something to know: "use the second tab", "the client wants PDF", "stop after step three and report". The agent
follows it: your later word wins over the details of the goal. The goal itself, its checks and its limits stay as they
were: the checks still decide when it is done, and if your words would fail them, or ask for different work
altogether, the agent asks you. To change the goal, stop it and start another. A note is at most 4,000 characters; more
belongs in a file that goes with it.

- **Working:** read before its next step. A mission an agent answered by Claude Code or Codex works on takes it into the
  prompt it is in; while a command of its runs, your words wait for that command to end, half a minute at most.
- **Waiting or queued:** kept for its next turn, and the answer says what moves it: your answer, continue, accept. A tell
  never answers a question and never lets a waiting mission go on by itself.
- **Being checked:** if the checks fail, its next turn reads it. If they pass, it goes one more turn to read it, and is
  checked again.

Each note is kept on the mission with the turn that read it, and is on every page after, so its later turns, and the
reviewer, know what you said.

**With files** (0.8.73). A note, and an answer, can bring what it is about:

- **On its page**: a picture or a file, attached, dropped or pasted in the box, and for an admin a file or a folder on
  Nouride's machine.
- **In a chat app**: send `/mission tell <id> <words>` with the picture or the file, or as a reply to it.
- **A link** is written in the words.

A file is copied into the mission's folder, so it is still there when the chat's copy is gone. A folder is only named:
where the mission's agent may not open it, you are told. Ten go with one note at most.

**An agent can write and send it for you** (0.8.73): "tell the report mission to do it as in this picture". It writes out
what you asked for, so that an agent that never read your chat can follow it, puts the files with it, and says in the
chat what it sent. It is your note, the same as one you typed. It works from an agent of any kind to a mission of any
kind, internal or on a coding CLI. An agent sends one only when you asked for it in that chat, only for a mission you may
act on, and never tells a mission anything of its own.

## The model it works on

A mission works on the agent's stronger model (0.8.62): every turn of its work runs on the agent's `high`
[tier](/en/docs/reference/config/#three-model-tiers), since nobody reads along to catch a wrong step. Where no stronger
model is set, `high` is the agent's own model, and a mission runs as it did before. An agent on a
[coding CLI](/en/docs/manual/external-agents/) has the mission's own session set to the CLI's **Stronger model**, and
its chats stay on **Model**. Where the CLI cannot switch a session (it offers no model to pick, or refuses the name),
the mission works on the agent's own model, and its page says so.

A mission thinks at its stronger model's effort (0.8.64): the agent's own `high_effort`, else the one set for every
agent, else the agent's own effort.

A stronger model costs more, so the start notice and the mission's page name the model, with the effort after it
where one is asked for ("Works on Opus 5.5 at xhigh"). The checks, the reviewer and
the helpers a mission starts keep their own tiers: the reviewer is on `high` by its own rule, and a helper runs on the
tier it was started on.

You can pick another model for one mission (0.8.64), and another effort (0.8.65): **Change** beside the model on its
page, while it is a draft and while it is open. For an agent on a model, a name from its provider's list or one you
type, and any of the five levels; for an agent on a coding CLI, one of the models and one of the levels that CLI
offers. **Back to what it takes by itself** undoes the model, and the effort's first chip, **Its own**, undoes the
effort. The pick is that mission's alone: the agent's chats and its other missions keep theirs. A draft starts on it;
a mission at work takes it from its next turn, and the turn at work ends on what it began with. Its page and its
start notice say "chosen for this mission". A pick goes when what answers the agent is changed, and an ended
mission's model is not changed.

The same two can be picked as the mission is made (0.8.65). **Missions → New mission** has a **Model** field and its
**Effort** chips under the agent, offered from that agent's provider or coding CLI; left alone, the mission takes the
agent's stronger model and that model's effort. An agent that drafts a mission for you can name them too, when you
ask for it ("run it on the big model, thinking hard"), and change them on its draft before you start it.

## How it stays on track

Every turn of a mission starts from its **page** (the goal, how it will be checked, its checklist and notes, its
folder, the last check that failed, the questions it asked and your answers), never from the turns before it. A
mission of fifty turns carries fifty pages, not one conversation that grows until the agent loses its place.

## Done means checked

When the agent says it is done:

1. **Its checks run.** The commands it named when it started (`bun test`, a script that reads the workbook back over
   ssh, `test -s summary.txt`) run in its folder, as the agent's own commands run. One that fails is its next turn,
   with the output. A check runs with nobody to ask and without the credentials bound to its program, so it reads what
   is on disk: a file, a local branch, tests in the worktree. One that would need your approval is refused when the
   mission starts, so the agent writes another then.
2. **A reviewer looks.** A second reader with a fresh context and no part in the work, on the agent's `high` model,
   holding only tools that read, checks the result against the goal. The agent's report is what it is checking, not
   evidence. Its fail is the next turn too. Each look has ten minutes: one that runs out of time has judged nothing,
   so it is never a fail. The next look goes on from its notes, three in all, and then you decide, with what it
   checked. A mission with checks may go without a reviewer, as an agent drafts it when you follow the work in the
   chat. **One with no checks always has it** (0.8.73): where no command can prove the work (research, a summary, a
   document), the reviewer's yes is what makes it done.
3. **It is done** (0.8.73). Nobody has to accept it. Before, one could wait for your yes after its checks had passed;
   one that waited when you updated keeps its **Accept**.

Not what you meant after all? [Open it again](#going-on-with-one-that-ended) with what is missing.

The same failure three times in a row stops the mission and asks you, rather than spending turns on a loop, and so
does the reviewer failing it three times in a row, whatever it found each time.

**You can accept any mission that waits on you as it stands** (a question, a check it cannot pass, a limit):
`/mission accept <id>` closes it as done, and its notice says its checks did not pass. Work that landed another way
closes with a note: `/mission accept <id> --outside "<where>"`.

### A check that is wrong

A check is written before the work it judges, and one can be wrong: it reads the wrong page, or a file the work was never
going to leave. An agent cannot change its own checks, since it could make them pass. From 0.8.73 it proposes another
in the place of the wrong one, and asks you: why, the check there is and the new one, each whole, with **Agree** and
**Refuse**, on its page and under its notice, or `/mission answer <id> agree` (or `refuse`).

Agreed, the new one is the mission's check and has to pass like any other. Refused, the old one stays. The mission's page
says what each check stands in place of and who agreed to it. No agent answers this for you, and in a run of an automation
the change is that run's alone.

## Going on with one that ended

From 0.8.73, **Reopen** on the page of a mission that is done, or **Continue** on one that failed or was stopped, opens it
again with what you say is still missing. So does `/mission continue <id> <what is missing>`. It goes on in its own folder and on its own branch,
takes its place in the queue like any other, is checked again, and its new result and report take the place of the last.
The hours since it ended are not counted, and a limit it had nearly reached is raised.

That is possible for as long as its folder is kept, a week after it ended; past that, start a new one. Only a person opens
one again: words told to a mission that ended do not, and neither does an agent.

## When its model cannot answer

A usage limit, a rate limit, a provider that is down: the mission is **held up** and tries again by itself: after 2, 10
and 30 minutes, then every hour, for about a day. You are told once when it is held up and once when it goes on; the time
it waits is not counted against its hours. **Retry now** tries at once, **Stop** ends it. After a day of it, the mission
asks you.

Nothing is asked of you while it is held up, so it is not under Needs you: on the board it stays in **Working** under
a **Held up** tag, and its card and its page say when the next try is ("It tries again by itself in 43 min"). A mission
that worked on after a try and is then held up again, as one on a plan with a limit every few hours is, tells you
again and starts from the 2 minutes.

## Pausing one

A mission that is running or waiting in the queue can be paused (0.8.41): **Pause** on its page, `/mission pause <id>`
in its chat, or `nouride mission pause <id>`. Its turn at work is cut and its background jobs are ended, as at a limit.
Nothing of it is lost: its checklist, its folder and its work so far are kept, and its agent is free for other work.
A mission paused in a repository keeps that repository, so another mission there waits until it goes on or is stopped.

It stays paused as long as you like. The time it is paused counts against none of its limits and you are not
reminded of it. **Resume** on its page or on its card under Needs you, the **Resume** button under its notice, or
`/mission continue <id>`, lets it go on from its checklist; one paused while it was queued takes its place in the
queue again. **Stop** ends it.

Whoever may stop a mission may pause it. The orchestrator can pause any agent's mission when you ask it to, and can
go on only with one it paused itself: a mission you paused is yours to resume. A mission being checked, one that
already waits for you, and a draft cannot be paused, since nothing of theirs is running.

## One after another

A draft can be told to start after another mission (0.8.64): **Starts after** in its draft's form, a choice among your
missions still open, or an agent's draft that names the one it follows. Once you start it, it is **queued, not
running**: it takes no turn, holds no slot and makes no folder, and its notice, its card and its page say what it waits
for by name ("waits for The gate"). Its page links the one it follows.

When that one ends **done**, it starts by itself, and its start notice says the first is done. When that one **fails
or is stopped**, or is deleted, it does not start: you are asked once, with **Start it anyway** and **Drop it**, since
work that needed the first is likely wrong without it. Started anyway, it follows nothing and starts as any mission
does; `/mission continue <id>` does the same, `/mission stop <id>` drops it.

A mission cannot follow itself, one that follows it, or one that ended failed or stopped; one that follows a mission
already done starts at once. It follows one mission: several pieces of one work stay a parent mission's to hand out,
and a piece handed out from inside a mission follows none.

## Its questions

Stuck on something another of your agents may know, a mission asks that agent first, and you only where that did not
settle it (0.8.74). What is yours to decide comes to you directly: a permission, a cost, people's data, a release.

A mission asks through its own question, never through a message it sends. A question reaches the chat the mission
reports to, with a button for each option, and is answered there in your own words, with a button, with
`/mission answer <id> <answer>`, on the mission's page, or by telling the agent. The agent puts what it needs to know in
the first line and what explains it after (0.8.73). On the page you can pick an option and add words to it, and an answer
to a question that is no longer the open one is refused there, with the reason, rather than given to the next. Answered
away from the chat, the question there says the answer, and its buttons go (0.8.74).

A message a mission sends by itself is a message, and an answer to it does not come back to the mission. So the chat
the mission reports to is the first in the list an agent sends from, and marked as the mission's (0.8.39), and the
conversation a mission keeps for its own work is not a chat anything is sent to.

## Approvals

A mission does not stop at a question. A call that needs your approval is **parked**: the prompt comes to your chat,
the mission goes on with whatever does not depend on it, and your answer (any time within a day) is its next turn.
It waits for you once a turn finishes no step (checking on the approval is not progress), and a mission that ends
withdraws what it parked. It runs at your approval level, as you.

The question about a command has one more button, **Approve similar from this mission**: a yes to this command and to
the ones like it, for this mission only, until it ends. The question says what that covers: `bun test` on any other file,
say, or every command that only reads. From 0.8.74 it holds for a whole line, so `cd site && bun test a.test.ts | tail` is
the same yes as `bun test b.test.ts` there. A command behind an `export` is covered behind that same `export`, not on its
own. In a line with other commands, one that deletes, sends or installs something is covered only as it was written, and a
line with a variable, a loop or a file it writes to is asked about every time. The same yes answers the mission's questions
like this one that wait already, and says how many those were.

## Limits

| | Default | What it bounds |
|---|---|---|
| `per_agent` | 1 | missions working at once for one agent, as many as you set. One being checked does not count, since its reviewer is not the agent. An agent may have a number of its own |
| `max_running` | what the machine has room for, 1 to 4 | missions running at once on the box |
| `limit_hours` | 12 | hours of work; time waiting for you is not counted |
| `limit_turns` | 2,500 | turns (each up to `max_tool_iterations` steps), the reviewer's and failed checks' included |
| `limit_tokens` | 250,000,000 | input and output tokens, the reviewer's included |

They are `[missions]` in `config.toml`, also under **Limits** on the dashboard's Missions page, with no restart. A mission takes them when it is made: a change reaches the
missions started or drafted after it. One waiting for you holds no slot; the next waits in the queue and says what for.
Once you answer it, it goes on at once, even where others have taken every slot since: until one of them ends or waits,
one more is at work than the number says.
The three limits were 8 hours, 100 turns and 100,000,000 tokens before 0.8.46, and the turns 250, at most 1,000,
before 0.8.73. A value you set yourself is kept.

**One mission's own limits** (0.8.46) leave these as they are. An agent names them on its draft (`limit_hours`,
`limit_turns`, `limit_tokens`), each within what the setting itself may be (a quarter of an hour to 168 hours, 1 to
100,000 turns, 100,000 tokens or more), and the draft shows them to you before you start it. You give them to a mission
you make yourself on the New mission form (0.8.47), whether you save it to the backlog or start it at once, and change
them in a draft's form: **Hours**, **Turns** and **Tokens**, in millions. A piece of work a mission hands to another agent, and
an automation's mission step, start with nobody there to say yes, so they keep the settings. A mission an automation
leaves as a draft takes the settings too, and you change them in its form before you start it.

**The limits of a mission under way** (0.8.73) are changed on its page: **Change limits**, at the right of its tabs (on
a phone, the sliders there), while it is queued, running, paused or waiting. The new number holds from the next check of
its limits, and the turn at work is not cut off. A number at or under what the mission has already used is refused, with
the least it can be. A mission that waits at a limit goes on by itself once it is under all of them, so there is nothing
to press after that; **Continue** still adds what the setting gives. A mission done by a coding CLI has no **Turns**
there, since no turn limit holds it. Only you can do this, or an admin: an agent cannot change the limits of a mission
that has started, its own included.

**One agent's own number of missions at once** is on its Settings page, **Missions at once**, or `[missions] per_agent`
in its own `config.toml`: three for an agent that does long work, one for the rest. It is any whole number from 1 up
(at most 4 before 0.8.73). You can also ask the orchestrator for it in a chat (0.8.73): it
[asks you before it is saved](/en/docs/manual/approvals/#when-an-agent-asks-to-change-a-setting). The box's
`max_running` still holds them all. Where that is lower, the page says how many run and links to **Limits**, where
**On this server** raises it. Two missions in one repository take turns, whatever the numbers are: they would write
over each other's files.

`max_running` left unset follows the machine: one for each core but one and one for each GiB of memory the agents'
commands may use, whichever is lower, at least 1 and at most 4, and never more than its agents could run at once. A
4-core 2 GB box runs 1, a 4-core 4 GB box 2, a 6-core 8 GB box 4. Set it yourself to go higher, as far as every agent at once.
A number past what the machine has room for is saved too, with a warning beside it (0.8.73): with that many at work the
machine can get slow or run out of memory. On the Limits form an empty field is its default, shown in grey, and both
numbers can be raised in one save; **Back to defaults** empties them all.

Reaching a limit stops the mission's jobs and asks you: `/mission continue <id>` raises the limit it reached by its
setting, counted from where it stands (`limit_tokens` more tokens after its token limit), and leaves the others as
they were; `/mission stop <id>` ends it. Unanswered for a week, it ends.

## After a restart

A running mission carries on from its page, however long the daemon was down. If a restart cut a call off mid-way,
since 0.8.73 a planned restart as well as a crash, the mission is told which: one that only read runs again if needed;
one that may have changed something is checked before it is redone; one the approvals ask about (a delete, a send) is
not repeated, and the mission waits for you. A mission that keeps dying across restarts with no step finished stops.

## Its folder, its files, its memory

Each mission gets a folder under its agent's private one, removed a week after it ends. Started with a `workdir` (an
existing folder or repository), it works there instead, or in a git repository in a worktree of its own (below), and
the folder it was given is never removed.

**A mission's own folder is a workbench, not a place to keep things (0.8.55).** It goes a week after the mission
ends with whatever is in it, and what was started from it ends with the mission. What is to be kept leaves it before
the end, and the agent is told where each thing goes: code by a commit on the mission's branch, a result as a file
handed over with the mission's end, a file or a tool it will need again in its own folder outside `missions/` or in
the shared one, what is worth remembering in its memory. A program that has to keep running is not a mission's to
leave: it is set up as a service of the machine's own. Where a mission ends with files nobody committed, its notice
names them and the day the folder goes: tell the agent to commit what should be kept before then. Before 0.8.55 such
a folder was kept for good, which is how a few generated files came to hold gigabytes; one kept from then has a
week from the first start on 0.8.55, and its mission's chat is told once which files it holds and the day. With the disk nearly full a
folder goes an hour after its mission ends, and then only where nothing in it is uncommitted. A folder whose mission
is no longer on record goes once it has been a week untouched (0.8.36). When a mission ends, it is filed once in its
agent's memory, from its report.

A mission has a conversation of its own, not yours: `/new`, `/reset` or deleting the chat it started in leaves it
running and reporting there. That conversation is on the mission's page, not in the Chat list. Once it has ended, a
mission is kept as long as conversations are, `[retention] session_days` (30 days), then removed; one still open is
never removed, however long it runs.

Everything a mission tells its chat is sent under its agent's name: that it is queued or started, how far it is,
that it nears a limit, what it needs from you, that it goes on, that it is done, with its result. The agent in that
chat reads the same notices with your next message there (0.8.42), once, as you read them: whatever was said since it
last answered you there. Before, it knew only that it had started a mission, and could answer that a finished one was
still at work. Of a mission's progress lines it reads the newest. After `/new` it starts from nothing, as with
everything else, and can look its missions up.

When a mission ends, what it was running ends with it: its background jobs, and (0.8.42) whatever one of its commands
started and did not wait for, a build's workers left behind, say. Each is asked to end and, after a moment, made to,
and the chat is told what was ended. A program that sets itself apart from one of Nouride's own commands, a daemon
in a session of its own, is not seen there and keeps running. To keep something up past a mission, have it set up as
a service of the machine's own: a container, or a system service.

An agent on a coding CLI runs its commands from the CLI's own shell, where Nouride holds none of them. Since 0.8.43
what such a mission started is still followed: the process that serves the mission's session is kept in a group of
its own, and when the mission ends and its session is closed, whatever a command of it started and did not wait for
is ended with the rest, in the same notice. From 0.8.55 that takes in what set itself apart, a build's own daemon or
a phone's adb server: such a program was left running and named before, and one stood for days in the folder of a
mission long ended. It is left, and named, only where its process group is shared with something outside the
mission. This needs an
install whose service hands its control group over, which a systemd install does; in a container, and anywhere
else, a coding CLI's commands are not followed, and what they leave is left. A CLI that serves all its sessions
from one process is not followed either: nothing there is one mission's.

Inside a mission, an agent can hand a separate piece to another agent as a mission of its own (one level, no deeper)
and is told how it ended. The mission waits while its piece is open, so it does not count against it: the piece
starts beside it, also when it is handed to the same agent with `per_agent` at 1.

## In a repository

A mission whose `workdir` is in a git repository works, on a box with room for it, in a worktree of its own:
`workspace/private/<agent>/missions/<id>/worktree`, on the branch `mission/<id>`, made from the repository's last
commit. Room means 512 MiB for the agents' commands, as an external agent needs, and free disk of twice the size of
the repository's checked-out files. What is not committed is neither taken nor touched, so commit what the mission
should start from. Two missions in one repository then work side by side.

The mission's page names the branch, and so does a notice in words. Merging it, or pushing it,
is the agent's call, through the approval gate like any push. A week after the mission ends, its folder goes with the
worktree in it and whatever was never committed there, which the notice of its end names (0.8.55). The branch stays
in the repository.

Below that room, the mission works in the folder it was given, and one repository is worked on by one mission at a
time: the next waits in the queue and says which mission it waits for. A mission waiting for you still holds its
repository.

In a mission that works in a worktree, `delegate` with `isolated` gives each helper a worktree of the mission's, on a
branch of its own, `mission/<id>-helper-<n>`; the result names the branches, for the mission to merge. Anywhere else,
`isolated` is refused.

## Commands

| In a chat | |
|---|---|
| `/mission <goal>` | the agent you address drafts one from your goal; it runs once you start it |
| `/mission` | what runs and waits here, needs-you first |
| `/mission stop <id>` | end it |
| `/mission pause <id>` | hold it where it is: its turn cut, its jobs ended, its work kept |
| `/mission continue <id> [note]` | go on past a limit, out of being stuck or after a pause; open one again that ended, with what is missing (0.8.73); start one anyway whose first did not end done |
| `/mission accept <id>` | start a draft; on one waiting for anything, accept it as it stands |
| `/mission accept <id> --outside "<where>"` | close it as done another way, its checks not run |
| `/mission answer <id> <answer>` | answer its question; `agree` or `refuse` where it wants to replace a check |
| `/mission tell <id> <words>` | tell it something while it works, with a picture or a file if you like; it is read before its next step and followed, never a new goal |

An id is the short one a notice shows, `msn_3f2a91`. In a group, the person who started a mission or an admin acts on
it. From a shell: `nouride mission [list|show|stop|continue|accept|answer|tell]`.
