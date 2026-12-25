/**
 * What the built-in tool schemas cost, held where it is.
 *
 * Every definition an agent holds is re-sent on every request of every tool iteration. Cached on
 * Anthropic, implicitly prefix-matched on OpenAI, and on both it spends the window at full size. The
 * descriptions are not padding — most sentences in them are there because of something that went
 * wrong live — so this does not ask for them to shrink. It asks that growth be a decision: a tool
 * past its ceiling, or the set past its total, fails here and has to be argued for.
 *
 * Measured, not estimated: characters of the JSON the provider receives. Raise a number in the same
 * change that needs it, with the reason in the commit.
 */

import { describe, expect, test } from "bun:test";
import type { ToolDefinition } from "@nouride/shared";
import { foldDefinitions } from "@/modules/tools/fold.ts";
import { filesystemServer } from "../tools/mcp-folded-fixture.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createScheduleTool } from "@/modules/tools/builtins/schedule.ts";
import { createWorkTool } from "@/modules/tools/builtins/work.ts";
import { createPersonaTool } from "@/modules/tools/builtins/persona.ts";
import { createSkillRootTool } from "@/modules/tools/builtins/skill-root.ts";

/** Every optional dependency present, so every conditional tool is built. Their values are never called. */
const stub = new Proxy({}, { get: () => () => ({}) });

const tools = createBuiltinTools({
  security: DEFAULT_CONFIG.security,
  startJob: (() => ({})) as never,
  memory: stub as never,
  sendFile: stub as never,
  sendMessage: stub as never,
  askChoice: stub as never,
  attachmentRead: stub as never,
  nourideCli: { binary: "/bin/nouride", installDir: "/srv/nouride" } as never,
  people: stub as never,
  runSubagent: stub as never,
  askAgent: stub as never,
  harness: stub as never,
  reflection: stub as never,
  skillHub: stub as never,
  heldSecrets: stub as never,
  secretKeeping: stub as never,
  notes: stub as never,
});

// `mission` is resolved by the daemon, not the registry, and its chat shape rides on every chat turn's request (0.8.0).
tools.set("mission", createMissionTools(stub as never).chat);
// `work` the same way (0.8.7): every agent that holds a tool carries it.
tools.set("work", createWorkTool(stub as never));
// `schedule` the same way (0.8.0).
tools.set("schedule", createScheduleTool({ chats: () => ({ chats: [], othersGateways: [] }), store: stub as never, timezone: () => "UTC", agentExists: () => true, post: async () => true }));
// `persona` the same way (0.8.8).
tools.set("persona", createPersonaTool({ files: stub as never }));
// `skill_root` the same way: every agent may ask for a project's skills.
tools.set("skill_root", createSkillRootTool({ roots: stub as never }));

const size = (name: string) => JSON.stringify(tools.get(name)!.definition).length;

/** The largest any one tool may be. The biggest today is `exec`, at about 2.8k. */
// 2,900 since exec's `keep_working`: a background job ended the turn even when the agent had other work
// that did not need its result, and the parameter has to say when to leave it off. 3,000 since `mission` (0.8.11, ~2,980):
// when work is a mission's, who signs a draft off, and where a worktree comes from — code in a repository only. Asked to
// audit a spreadsheet, Nouva ran `git init` in its folder because the checks said "a commit is on a local branch".
// 3,100 for `mission`'s `no_review` and `accept` (0.8.11, ~120, at ~3,100): who signs a draft off is chosen with them,
// and `no_review` said only "the checks are the whole answer" — which no check of a translation is — so Nouva drafted
// with the reviewer for a person following the work in the chat. They say the rule now.
// 3,400 for `mission`'s rule (0.8.17, ~270, at ~3,370): what a mission is for, the owner's bar of more than about an
// hour with his examples (long development, a deep analysis, a long scan, research, a migration) and what it gives (it
// keeps going on its own and proves itself done), and shorter work sent to a helper or another agent in the
// background. "Many steps or items" had drafted missions for work of ten minutes, which a background helper does.
// 3,550 for `mission`'s `title` (~170, at 3,544): a mission's name for its person, apart from its goal. The goal, an
// instruction to the agent, was also what a person read as the name on every card and notice; the field has to say that
// a title is what the work is called and not what to do, with one example, or a model writes the instruction again.
// 4,800 for `schedule`'s script and a watch's end (~1,420, at 4,799): a program an agent writes and the job
// keeps (`script`, what runs it, the line a person reads of it, its secrets), and how long a job lasts (`for`). The
// words are the rule: what is the same every run is a script and a prompt is for judgement, a loop or a retry is one
// script and not more steps, a script is tried before it is proposed, and telling once on a schedule has an end.
// Unsaid, an agent asked to check a page every hour proposed an hourly turn of a model, and a watch whose moment never
// came checked for good. `schedule` is the largest tool now: it writes six kinds of work, and each needs its sentence.
// 4,840 for a watch's script that ends well until its moment comes (~40, at 4,839): `test -f done && cat done` ends in
// an error while the file is not there, and a watch written that way told its chat it had failed once a minute where
// it should have said nothing (seen on the box's sandbox, in a release's live run).
// 5,020 for a mission a job drafts (~175, at 5,013): `schedule`'s `draft`, for a job and for a step. A job could
// only start its mission, so long work an automation prepared ran with nobody having read what it was about to do;
// the field says what a draft does to the run (nothing starts, the run goes on), which is what a model must know to
// put a step after it.
// 5,040 for a step's `id` (~16, at 5,036): an agent that changes the automation a person has open writes it back whole,
// and a step it keeps is written with the id it was shown under. Without the field a model that follows the schema
// leaves it off, and the daemon cannot tell the step it changed from a new one: what the tool has no word for (a
// turn's own model, where a command runs) was then dropped from every step. 5,090 for `schedule` saying it proposes an
// automation, never a mission (5,090): asked for a small mission, a coding CLI agent proposed one of these and called it
// a mission draft. 5,250 for `schedule` saying an agent's own promise to come back later is kept by an automation
// (measured at 5,244): the nightly pass no longer files it as the person's follow-up, which reminded nobody.
// 5,560 for `mission`'s `tell` and `answer` in a person's name (measured at 5,551): what a note says and leaves out,
// whose answer it is, and the question it is for. "Word for word" sent a mission "gas, put it in the mission" and
// nothing about what; and an answer named no question, and was kept as the agent's whoever had given it. 5,720 with the
// files and folders that go with either (measured at 5,718): a note about a picture reached the mission without it, and
// a file is copied where a folder is only named, which the agent has to know to say what it sent.
const PER_TOOL = 5_720;
/** All of them together, which no single agent holds but the default-rich ones come close to. */
// 32,500 since exec's `service`: a server started as an ordinary job ended the turn and never woke it,
// and the parameter that fixes it has to say when to use it instead of `background`. 32,800 since
// exec's `keep_working`, for the reason above. 33,900 since `person_notes`: what does not change about the
// person speaking had nowhere to go but memory, and the tool has to say whose notes it changes — theirs
// only, at their word — and what goes to memory instead. 34,500 since `delegate`'s brief and `background`
// (0.7.15): a brief with an empty context is refused, so the schema names its four parts and what each is
// for, and `background` is the parameter that keeps an agent free for the person — it has to say the turn
// ends and the result comes back as a message, or the model waits for one. 34,750 since `ask_agent`'s
// `background` (0.7.19): an ask that runs long moves to the background by itself after a minute, and the
// parameter is for work the model knows is long from the start — it has to say the answer comes back as a
// message, and what happens without it, or the model waits for an answer that is not coming in this turn.
// 35,100 since `mcp_search` (0.7.19), 317 characters, built here only once this test gave the registry its catalog:
// "*" never offered it, and nothing compared the two until then. 35,400 since `write`'s `append` (0.7.25): a whole
// document in one call's arguments ran into the reply's output limit and arrived cut three times running, and the
// parameter that writes it in parts has to say what it is for, or the model sends the giant call again. 35,650 since
// `ask_agent`'s task says how far a brief reaches (0.7.25): a brief that deleted three datasets also asked for a root
// cause, with no stop, and ran fourteen minutes on a production machine. `delegate` says it in the harness's delegation
// lines instead, which it already has. 36,950 since work notes (0.7.26): `notes`, 560 characters, and `plan`'s `task`
// and `skipped` — a four-hour audit lost which documents were done and the person's rules to compaction (2026-10-20),
// and the place a model is told how to keep them is the tool it keeps them with. 37,000 since `nouride`'s stdin says a
// handle there is replaced by its value (0.7.26): the model that saved two bots' tokens as `$TMP_SECRET_…` said in its
// reasoning it could not tell whether stdin would expand one. 37,150 since `notes` says a task's progress goes in its own
// section (0.7.26): one audit became six tasks, a new one per status update, until a write was refused at the cap.
// 37,200 since `skill_write` is checked like a draft and on for its author (0.7.27): an agent asked to save one task's
// steps wrote a skill named after the task, with the host's address in it, on for six agents — the tool has to say what
// it refuses and who has the result. 37,470 since `tier` on `delegate` and `ask_agent` (0.8.0): which of three models the
// work it starts runs on — the enum and one line each; what each tier is for and costs is said once, in TOOLS. 38,790
// since missions (0.8.0): `mission`, counted here from now on at ~1,210 — when work is long enough to run on its own,
// in the words a model decides by — and `plan`'s `note`, since a mission's next turn starts from its checklist and not
// its history, so what a finished step left is said there or nowhere. 40,290 since `schedule` (0.8.0), ~1,490: work that
// runs later is proposed for a person to turn on — one tool instead of `nouride cron add`, whose raw command line a person
// approved — with its trigger in one field and each kind of work in a word. 41,800 since `agent_create`'s look words
// and its two models (0.8.1): on the live box the loader refused a guessed look word one part a try, and the CLI's model
// went into Nouride's own `[llm]` — the look's words are its enum now, and `model` and `external.model` say which is which.
// 41,850 since `mission` says when in minutes (0.8.5): the line drawn past about ten, so long work in a chat — a
// refactor across many files — is handed over too, not only work left running while the person sleeps. 42,100 since
// 0.8.7: a mission's `goal` and `review` say "in English" (an agent's goal in another language is refused at start, and
// the field it writes is where it learns that before the refusal does), and `mission` takes a `branch` and says where
// its checks run (a repository with `feat/` names had its missions' work pushed from `mission/<id>` by hand, and a
// check run in the worktree is what proves the mission's own branch). 43,400 since 0.8.7's mission stability, ~1,220:
// `work`, ~1,030 — an agent read config.toml for the control token to see its own mission, and the tool that answers
// from the daemon instead has to name its ten actions — and `mission`'s start saying related work has one parent and
// a check proves an artifact, not an open PR (two missions each merged half of one job, and a check on a PR's state
// failed for reasons that were not the work's). 43,600 for `agent_configure`'s `effort` (0.8.7, ~190): asked to think
// harder, an agent — a coding CLI's above all — had no way to, the setting being a line in a file only an admin edits.
// 44,460 for 0.8.8 (~860): `persona`, ~650, counted here since every agent that holds a tool carries it — the file tools
// refuse an agent its own SOUL.md, IDENTITY.md and AGENTS.md, and this is the one way it says what should change in them,
// for an admin to decide; and a brief's words where it is written — a mission's goal is whole, each turn starting from it
// and not the conversation, and a long one points at a brief file; a proposed job's `prompt` is English and whole, its run
// starting with none of the conversation (both refused unless English, and the field is where the model learns it first).
// 44,600 for `agent_configure` on a coding CLI (0.8.8, ~140): its `model` is the CLI's, one it offers on the account, and
// the chat is told — refused outright before, an agent asked to use a larger model could not, and [llm] is not the one.
// 44,900 for `work`'s `tell` (0.8.10, ~280): what a person said in the chat for a running mission reached it only if the
// agent stopped and restarted it — the action passes their words on, and has to say they are the person's, word for
// word, and never change its goal, or an agent tells a mission its own idea of the work as theirs.
// 44,960 for `mission`'s "What other harnesses call `/goal` is a mission here." (0.8.10, ~55): a person asking for "goal
// mode", as Codex CLI and the others name it, got a long chat turn, and `/goal` was "Unknown command" — the sentence is
// the rule's own (`WHEN_TO_START`), so it is said where the rule is, the tool's description among them.
// 45,940 for drafts (0.8.11, ~980): `mission` in a chat drafts and edits — `brief`, `now` with the person's `said`, `edit`'s
// `id`, and who signs it off by who is there, in place of the minutes line — and `work` starts a draft on the person's
// word. A mission an agent started ran with a reviewer judging documents for a person who was there to read them.
// 46,080 for that `mission` change (0.8.11, ~140): `workdir` says a person's documents are worked on where they are
// and never in a repository made for the mission; `checks` prove the file, a commit only in a repository.
// 46,200 for `mission`'s `no_review` and `accept` saying who signs a draft off (0.8.11, ~120), for the reason above.
// 46,500 for `mission`'s rule (0.8.17, ~270), for the reason given at PER_TOOL.
// 47,100 for the knowledge base (0.8.20, ~570): `memory_search` finds documents kept for reference, in the language they
// are written in, and narrows to them with `kind`; `memory_read` opens one with `document`. Without the words an agent
// searched documents in English keywords, the way memory is searched, and missed an SOP written in Indonesian.
// 47,850 for `memory_write` keeping a document (0.8.20, ~730): `about` "knowledge" with its `collection`, `title`, `file`
// and `source` — a document, a file or a link a person hands over goes to the knowledge base, never into a profile or
// MEMORY.md, and the field is where the model learns which.
// 48,000 for `memory_write` saying a PDF or an Office file is read for its text (0.8.22, ~135): Nestor, asked to keep the
// owner's legal PDFs, did not know a PDF's text was read and planned to take the text out first, as "a file to keep as it
// is" said no more; and a scan, with no text, is kept but not searched, which the agent can say before it starts.
// 48,150 for a kept document's English title (0.8.23, ~135): `memory_write`'s `title` says what the document is, in
// English with its own terms, the words search finds it by in any language; on a box searching by words alone, English
// found nothing in Indonesian documents. `memory_search`'s words about documents got shorter.
// 48,200 for the mascot's look (~33): the harness tool's look takes tuxedo, helmet and photochromic, the words the Look
// tab takes, so an agent can make another dressed as the mascot; an enum the tab has and the tool lacks is refused.
// 48,360 for `delegate`'s wait (~155): its description and `background` say the foreground is for quick questions,
// waited for up to a short while, after which a helper still working moves to the background. Told only "you wait", an
// agent sent three tasks of five to ten minutes each to the foreground and held the person's chat for eight. 48,370:
// the wait is now said as 45 seconds, which an external agent's MCP client gives a call room to come back inside.
// 48,680 for `ask_agent`'s `asks` (~310): several agents asked in one call, at work at the same time, every answer in
// one result under its agent. Asking three was three calls, and a model that made them a reply apart waited for each in
// turn. The parameter says it stands in place of `agent` and `task`, how many it takes and where the answers come back:
// unsaid, a model sends both shapes, or waits for three results where one comes.
// 49,540 for `schedule`'s steps (~860): a list in a fixed order with where each step sends the run (`then`,
// `if_failed`, `if_empty`), a step that waits for a mission or for a person's yes, and a start by hand. Unsaid, a model
// writes a list the daemon refuses, or leaves the branch to a prompt, which is what a list of steps is there to replace.
// 50,020 for a job that watches (~480): `schedule`'s `only_changed` and `once`, with when to reach for each. Unsaid, a
// model asked "tell me when the disk is full" proposes a check that tells every fifteen minutes, for ever.
// 50,260 for where a job's results go (~240): `schedule`'s `to`, and that a run needs no `send` for its own
// result. Unsaid, a model asked for a digest "on my WhatsApp" proposed a job that reported where it was made and told
// its run to send the digest itself: the chat looked up and a message sent on every run, and the report made twice.
// 50,570 for several files in one send (~310): `send`'s `paths`, and that files which belong together go in ONE
// call. Unsaid, the slides of a carousel are a call each: eight steps, eight messages, and no album where a chat has one.
// 50,730 for steps at the same time (~160): `schedule`'s `together`, a step of 2 to 5 prompts or commands begun at once
// with their words joined. Unsaid, a model asked to have three agents each look at something writes three steps in a
// row, each waiting for the one before, or a prompt that asks one agent to ask the others.
// 50,900 for `mission`'s `title` (~170, measured at 50,899): the reason is at `PER_TOOL`.
// 51,130 for the words a person has for a mission (~220, measured at 51,121): `work` says a person's "backlog" is the
// drafts not started and a "task" is often a mission, so it looks before it answers, and `mission` says a draft waits
// in the Backlog. Asked what was in its backlog, an agent answered from its notes and never looked at its missions;
// asked to put something in the backlog, it wrote a note. Not in the harness: the words are read where the tool is.
// 52,550 for `schedule`'s script and a watch's end (~1,420, measured at 52,543): the reason is at `PER_TOOL`.
// 52,590 for a watch's script that ends well until its moment comes (~40, measured at 52,583): at `PER_TOOL` too.
// 53,300 for a draft's own limits (~710, measured at 53,296): `mission`'s `limit_hours`, `limit_turns` and
// `limit_tokens`, and one sentence of when to name them. The settings bounded every mission the same, so work known to
// need more had its person raise them for all. The sentence says left out is usual: a model that fills every field it
// is offered would give each draft numbers of its own. Tokens say "written whole", where 250 would be read as millions.
// 53,480 for a mission a job drafts (~175, measured at 53,470): the reason is at `PER_TOOL`.
// 53,500 for a step's `id` (~16, measured at 53,493): the reason is at `PER_TOOL`.
// 53,810 for a fact kept to direct chats (~310, measured at 53,805): `memory_write`'s `only_direct`, and that what a
// person asks for each time is a fact of theirs. A person's own facts are read wherever they speak, a group included,
// so the one way to hold a fact back is said where the fact is written; unsaid, a standing request went into MEMORY.md,
// which is read on everyone's turn.
// 53,975 for a file whose words are not read (~165, measured at 53,971): `memory_write` says a picture, a video or a
// scan is kept as it is with `content` saying what it shows, which search finds it by, and that a link is its words and
// its `source`. It said such a file "is kept but not searched", so an agent handed a photo to keep put it in a folder of
// its own, where no other chat found it.
// 54,070 for a mission's brief in one place (~95, measured at 54,067): a mission's own `start` takes a `brief` as a
// chat's does, both say the person is sent it as a file, and the goal's field sends its detail there. It said "a long
// one points at a brief file by its absolute path", and agents ended every goal with a path nobody could open in a chat.
// 54,140 for another chat's talk not filed yet (~66, measured at 54,136): `memory_search` says it finds the last day's
// talk in the other chats this one may see. Asked in a direct chat about a group an hour before, an agent searched
// nothing, said it could not see the group, and the talk waited for the nightly pass to become memory.
// 54,220 for the list of that talk (~79, measured at 54,215): `memory_search`'s `query` says that left empty it lists
// the last day's talk in other chats, then the newest conversations. A prompt names the newest four of them; unsaid, a
// model could ask what else was said today only by guessing a word of it.
// 54,460 for a kept file's line written later (~236, measured at 54,451): `memory_write` takes `document`, the id of a
// file already kept, with `content` saying what it is. A picture put in the folder by hand or added on the dashboard
// had no line to be found by and one kept with a wrong line was found by the wrong words, with nothing an agent could
// do; and the tool's own advice for it ("kept with the same `file`") kept the file a second time.
// 54,980 for a question with its choices as buttons (~516, measured at 54,976): `ask_choice`, its question and two to
// five choices. An agent that had to ask "which of these?" wrote a numbered list and waited for a typed number, where
// an approval has buttons. Its words were cut to what a model needs: when to use it, and to end its turn after.
// 55,150 with a long conversation read a page at a time, and a search's lines where its words were found (measured at
// 55,140): an agent passed over the talk it was asked for, shown by its first line. 55,170 with what `session`'s
// `command` holds said (measured at 55,166): a coding CLI's vendor refused a turn over the array left open.
// From here the number goes down, a cut at a time. 55,100 with `memory_write` no longer offering `full_replace`, a
// mode it always refused, or naming MEMORY.md for work in progress (measured at 55,095). 55,130 with `grep`'s `path`
// saying it takes one file too (measured at 55,118): given a file it searched nothing and said "No matches". 54,280
// with `mission`'s description saying what the tool is and no longer when work is a mission's and who signs it off,
// which the harness and a coding CLI's instructions say where that is decided (measured at 54,279). 54,430 with
// `mission`'s `after` (measured at 54,420): a draft that waits for another mission to end done, where two missions on
// one repository were started an hour apart by hand and the second was held back by its brief alone. 54,610 with
// `mission`'s `attachments` (measured at 54,607): a screenshot sent with "make a mission to fix this" stayed in the
// chat and the mission never saw it; the field says where the refs come from and what becomes of the files. 54,670
// with `schedule` an automation, never a mission (measured at 54,661). 54,810 with `ask_agent`'s task asking for no
// other language than English (measured at 54,804): asked "in Indonesian" by the agent that asked, an agent answered so.
// 54,840 with `exec`'s `timeout_ms` saying that more than its most is a background job (measured at 54,838): under it a
// timeout is a kill limit, where a one-second render given 120000 to be safe became a job that ended its turn.
// 55,200 with `mission`'s `model` and `effort` (measured at 55,191): a mission could be given a model only from its
// page after it was drafted, and an effort nowhere, so "run it on the big model, thinking hard" had no field to go in.
// Each says it is for when the person asks and what holds when it is left out, since a model that fills every field it
// is offered would move each draft off its agent's stronger model.
// 51,510 with the tools that said one thing twice made one (measured at 51,507, where this same set, every conditional
// tool built, measured 58,863 before; the numbers above were taken on a set that built fewer of them): `multi_edit`
// into `edit`, the three memory readers into `memory`, the two person tools into `person`, the two senders into `send`,
// `plan` into `notes`, the two skill writers into `skill_write`, `session_status` into `work` with a mission's own
// actions moved to `mission`, and `update`, `mcp_search` and `skill_toggle` done through `nouride`.
// 51,620 with two sentences that left the harness for the tool they are about (measured at 51,615): `web_fetch` says
// when a page is fetched as HTML (a scraper needs the class and id attributes the Markdown drops), and `skill_write`
// that a skill is never for one task. Each was a line every request carried; here it is read with its tool.
// 51,660 with `edit` saying it is for every change to a file instead of `sed` or a script (measured at 51,651): Sonnet
// wrote a Python script for a one-line change in 4 of 5 bench runs without it, and in 2 of 8 with it and the harness's line.
// 52,210 with `agent_search` (measured at 52,204): an agent's prompt names the agents of its chat and no longer every
// agent of the daemon, and this is the tool that finds the ones it was not told of.
// 52,370 with `schedule`'s line that an agent's own promise is kept by an automation (measured at 52,367). 52,380 with
// a mission's brief written formally, as its report is (measured at 52,377). 52,830 with a note and an answer sent to a
// mission in the person's name (measured at 52,829), and 53,000 with their files (measured at 52,996): at `PER_TOOL`.
const TOTAL = 53_000;

/**
 * What a provider is sent for the same set: the skill tools as the one entry that stands for them (`tools/fold.ts`).
 * Each tool keeps its whole definition, read when its action is opened, so `TOTAL` still holds each to its ceiling.
 * 45,740: measured at 45,734 against 50,565 for the tools themselves, the three skill tools of this set (5,525) sent
 * as an entry of about 690. On a month of a live install they were called once in 13,823 tool calls. 45,900 with
 * `schedule`'s `together` (measured at 45,896 against 50,727). 46,070 with `mission`'s `title` (measured at 46,068
 * against 50,899). 46,300 with the words a person has for a mission (measured at 46,290 against 51,121). 47,720 with
 * `schedule`'s script and a watch's end (measured at 47,712 against 52,543). 47,760 with a watch's script that ends
 * well until its moment comes (measured at 47,752 against 52,583). 48,470 with a draft's own limits (measured at 48,465
 * against 53,296). 48,640 with a mission a job drafts (measured at 48,639 against 53,470). 48,670 with a step's `id`
 * (measured at 48,662 against 53,493). 48,980 with a fact kept to direct chats (measured at 48,974 against 53,805). 49,145 with a file whose words are not read
 * (measured at 49,140 against 53,971). 49,240 with a mission's brief in one place (measured at 49,236 against 54,067).
 * 49,310 with another chat's talk not filed yet (measured at 49,305 against 54,136). 49,390 with the list of that talk
 * (measured at 49,384 against 54,215). 49,630 with a kept file's line written later (measured at 49,620 against
 * 54,451). 50,150 with a question's choices as buttons (measured at 50,145 against 54,976). 50,320 with a conversation read
 * in pages and a search's matched lines (measured at 50,309 against 55,140). 50,340 with what `session`'s `command`
 * holds (measured at 50,335 against 55,166). 50,270 with `memory_write`'s refused mode and its words on work in
 * progress out (measured at 50,264 against 55,095). 38,370 with the nine tools an agent needs least sent as one entry
 * too, `use_tool` (measured at 38,363 against 55,095): `schedule`, `agent_create`, `agent_configure`, `session`,
 * `memory_analyze`, `persona`, `secret_save`, `mcp_search` and `update`, together 49 of 20,820 tool calls on a month of
 * a live install, and about a quarter of what every request carried. 38,390 with `grep`'s `path` taking one file
 * (measured at 38,386 against 55,118). 37,550 with `mission`'s description saying what the tool is (measured at
 * 37,547 against 54,279). 39,070 with `session` sent by its own name again (measured at 39,068 against 54,279): a
 * program that asks is run with it at once, where one more round trip to open it is a command left waiting at its
 * prompt. 39,210 with `mission`'s `after` (measured at 39,209 against 54,420). 39,400 with its `attachments` (measured
 * at 39,396 against 54,607). 39,430 with `schedule`'s first sentence, its folded entry, an automation, never a
 * mission (measured at 39,428). 39,580 with `ask_agent`'s task asking for English back (measured at 39,571 against
 * 54,804). 39,610 with `exec`'s `timeout_ms` saying what makes it a background job (measured at 39,605 against 54,838).
 * 39,960 with `mission`'s `model` and `effort` (measured at 39,958 against 55,191). 34,200 with the tools that said
 * one thing twice made one, and `delegate`, `attachment_read` and `ask_choice` behind `use_tool` with the other tools an
 * agent needs least (measured at 34,196 against 51,507; this same set, every conditional tool built, measured 41,359
 * against 58,863 before, which the numbers above understate as their set built fewer of them). 34,310 with the two
 * sentences the harness handed to `web_fetch` and `skill_write` (measured at 34,304 against 51,615): 108 characters
 * here for about 3,000 fewer in the harness. 34,350 with `edit` for every change to a file (measured at 34,340): the
 * reason is at `TOTAL`. 34,450 with `agent_search` behind `use_tool` (measured at 34,445 against 52,204): its line in
 * that entry, where the tool itself is 553. 34,460 with a mission's brief written formally (measured at 34,455). 34,910
 * with a note and an answer sent to a mission in the person's name (measured at 34,907), and 35,080 with their files
 * (measured at 35,074): at `PER_TOOL`.
 */
const SENT = 35_080;
/**
 * Every built-in tool and one MCP server of 18 tools of about 1,100 characters each (`tests/tools/mcp-folded-fixture.ts`,
 * the reference filesystem server's size), as a provider is sent them. 54,383 with the 18 whole, which is what an MCP
 * server's tools were sent as before they went behind `use_tool`; 34,356 behind it, 52 more than the agent without the
 * server (34,304): a line in the entry's words, a `tool` that is no longer an enum, and the 18 gone from the list.
 * 34,400 with `edit` for every change to a file (measured at 34,392), as `TOTAL` says. 34,490 with `agent_search`'s
 * line behind `use_tool` (measured at 34,482). 34,500 with a mission's brief written formally (measured at 34,492).
 * 34,950 with a note and an answer sent to a mission (measured at 34,944) and 35,120 with their files (measured at
 * 35,111), as `SENT` says.
 */
const SENT_WITH_MCP = 35_120;

describe("tool schema budget", () => {
  test("every conditional tool was built, so the total means what it says", () => {
    expect(tools.size).toBeGreaterThanOrEqual(31);
    // The ones built only where a dependency is handed in. Without the skill hub's two, `skill_write` is the only skill
    // tool held, no entry stands for it, and the number sent is not what an agent on a real install is sent.
    for (const name of ["skill_write", "skill_search", "skill_install", "skill_root", "secret_save", "nouride", "delegate", "ask_agent"]) expect(tools.has(name)).toBe(true);
  });

  test(`no tool is over ${PER_TOOL} characters`, () => {
    const over = [...tools.keys()].filter((name) => size(name) > PER_TOOL).map((name) => `${name}: ${size(name)}`);
    expect(over).toEqual([]);
  });

  test(`all of them together stay under ${TOTAL} characters`, () => {
    const total = [...tools.keys()].reduce((sum, name) => sum + size(name), 0);
    expect(total).toBeLessThanOrEqual(TOTAL);
  });

  test(`what a provider is sent stays under ${SENT} characters: the skill tools go as one entry, and the tools needed least as another`, () => {
    const sent = foldDefinitions([...tools.values()].map((tool) => tool.definition));
    expect(sent.map((definition) => definition.name).filter((name) => name.startsWith("skill_"))).toEqual([]);
    expect(sent.map((definition) => definition.name).filter((name) => ["skill", "use_tool"].includes(name))).toEqual(["skill", "use_tool"]);
    expect(sent.map((definition) => definition.name).filter((name) => ["schedule", "agent_create", "agent_configure", "memory_analyze", "persona", "secret_save"].includes(name))).toEqual([]);
    // `session` is sent by its own name: a program that asks cannot wait for a tool to be opened first.
    expect(sent.map((definition) => definition.name)).toContain("session");
    const total = sent.reduce((sum, definition) => sum + JSON.stringify(definition).length, 0);
    expect(total).toBeLessThanOrEqual(SENT);
  });
});

describe("what an MCP server's tools add to what is sent", () => {
  const builtIn = [...tools.values()].map((tool) => tool.definition);
  const characters = (definitions: ToolDefinition[]) => definitions.reduce((sum, definition) => sum + JSON.stringify(definition).length, 0);

  test(`every built-in tool and the 18 tools of one MCP server are sent in under ${SENT_WITH_MCP} characters`, () => {
    const alone = characters(foldDefinitions(builtIn));
    const whole = characters(foldDefinitions([...builtIn, ...filesystemServer(true)]));
    const behind = characters(foldDefinitions([...builtIn, ...filesystemServer()]));
    // Sent whole, as a server marked core is: the 18 add about 20,000 characters to the agent's own.
    expect(whole - alone).toBeGreaterThan(19_000);
    expect(behind).toBeLessThanOrEqual(SENT_WITH_MCP);
    // Behind `use_tool` they add a line to its entry and nothing else.
    expect(behind - alone).toBeLessThan(150);
  });
});

/** Every array a schema declares, at any depth, that does not say what it holds: by its path from the tool's name. */
function arraysLeftOpen(schema: unknown, path: string): string[] {
  if (!schema || typeof schema !== "object") return [];
  const node = schema as { type?: unknown; items?: unknown; properties?: Record<string, unknown>; anyOf?: unknown[]; oneOf?: unknown[] };
  return [
    ...(node.type === "array" && (node.items === undefined || node.items === null) ? [path] : []),
    ...Object.entries(node.properties ?? {}).flatMap(([key, value]) => arraysLeftOpen(value, `${path}.${key}`)),
    ...arraysLeftOpen(node.items, `${path}[]`),
    ...[...(node.anyOf ?? []), ...(node.oneOf ?? [])].flatMap((part) => arraysLeftOpen(part, path)),
  ];
}

describe("what every tool's schema says", () => {
  test("what an array holds: a coding CLI hands a lent schema to its vendor as it is, and one refuses a turn over an array left open", () => {
    // `session`'s `command` was `{ type: "array" }` alone. A model's provider client took it; lent to a coding CLI it
    // went to the CLI's vendor untouched, which answered every turn of that agent with "items: missing field".
    expect([...tools.values()].flatMap((tool) => arraysLeftOpen(tool.definition.parameters, tool.definition.name))).toEqual([]);
    // The walk finds one where there is one, at any depth.
    expect(arraysLeftOpen({ type: "object", properties: { rows: { type: "array", items: { type: "object", properties: { tags: { type: "array" } } } } } }, "t")).toEqual(["t.rows[].tags"]);
    expect(arraysLeftOpen({ type: "object", properties: { command: { type: "array" } } }, "session")).toEqual(["session.command"]);
  });
});

describe("what no tool takes", () => {
  test("who an agent's connections let in, or what strangers may cost it: opening an agent is not a tool's to ask", () => {
    // An agent is opened to everyone by an admin, signed in, with its two limits (`setup/open-agent.ts`). A chat's
    // sender is not a signed-in person, so a tool that grew one of these fields would be a way round that.
    const fields = /"(access|open|max_daily_tokens|max_daily_messages_per_person|maxDailyTokens|maxDailyMessagesPerPerson)":/;
    const taking = [...tools.values()].filter((tool) => fields.test(JSON.stringify(tool.definition.parameters))).map((tool) => tool.definition.name);
    expect(taking).toEqual([]);
    // The pattern finds a field where there is one.
    expect(fields.test(JSON.stringify({ type: "object", properties: { access: { type: "string" } } }))).toBe(true);
  });
});
