---
name: api-calls
description: "Call a service's HTTP API with a key where no tool of yours does the job: make a picture, a video, a voice or a song, read or write a platform's data (a store, a tracker, a social account), rent what is sold by API (a remote browser). Read it before your first call to such a service, which it keeps as a script and a skill of its own, and before you say you cannot make a picture, a video, a voice or music, or cannot reach a service that has an API; skip it where a tool of your own does it."
requires: python3
needs_tools: exec, read, write, send_file
author: Nouride
---

# Calling a service's API by hand

Some things no tool here does, and a service does them by API:

- **making something**: a picture from words, a video, a voice reading a text, a song;
- **data**: prices, rates, weather, a store's orders, a tracker's tickets, a sheet's rows, read or written;
- **a platform the person uses**: a message posted to their channel, a record added to their CRM, a file put in
  their storage;
- **something rented by the minute**: a remote browser (the `browser-automation` skill's step 9), a transcription, a
  translation, a machine.

Nearly all of them are one HTTPS request with a key. This is how to set one up once, so that the second time it is
one command. Making a picture is the example all the way down; *Other kinds of call* below has what differs for the
rest. For a voice reading a text, read the `voice-over` skill first: it sends here only what needs a key.

**The job is three things**, all in the turn that first makes the call and before you answer:

1. the person has what they asked for: the file sent, the data said;
2. the call is a script kept in your own folder, `<private>/apis/`, and not a command typed once (a `curl`, a
   `python3 - <<EOF`): what is typed is gone with this conversation;
3. a skill of its own carries that script (step 4), which is how your next conversation makes the next one with one
   command, in place of setting all this up again.

**It starts at the service's own docs, opened and read** (step 1): the address, the key's header and the model's name
are taken from that page, not from a line of a search result and not from memory.

## 0. Is there a way already?

Stop at the first that fits:

1. **A tool of your own that makes it.** Some agents have one: a coding CLI that draws pictures itself, a tool the
   person added. Use it, and nothing below is needed.
2. **A skill made for it earlier.** Look in your SKILLS list for one named for the job or the service
   (`image-generation`, `song-maker`), and in `<private>/apis/` for a script kept there. Read it and run its script.
3. **Neither:** set it up, steps 1 to 4. It takes one conversation, once.

## This machine

Light: one HTTPS request, made with standard-library Python. It runs on a 512 MB board. The work is done at
the service. What it costs here is disk: a video is tens of megabytes, so look at `df -h .` before a long one.

## 1. Research first: the service's own docs and its spec

This comes before the key is asked for and before a line of the script. What the docs say decides which key the
person makes, what a call costs, and whether the service does the job at all.

Which service: the one the person names, or the one they already pay for or hold a key for. If they name none, find
two or three with `web_search`, say what each costs from its own pricing page and whether it has a free tier, and
let them pick. The key and the bill are theirs.

Then read what the service itself publishes for this job, on its own site. `web_search` (the service's name with
"API reference") only finds the page: open it with `web_fetch`, or with `curl` where you have no such tool, and read
it before the first request. What a search result shows of a page is a line or two, and as often an older model's.
Read these:

- **the reference page of this one call**, with its example as plain HTTP (the `curl` one): a quickstart shows the
  service's own library, which the script does not use;
- **its spec, where it publishes one**: an OpenAPI file has every address, field and answer exactly. Some docs sites
  also serve a page as plain Markdown, or list their pages in an `llms.txt`: that is the page without its menus;
- **its pages on keys and on pricing.**

Another site's tutorial, or a search result's summary, is not the reference: it may be a year old.

Take these from it, never from memory, and keep them as you read, because step 4 writes them into the skill:

- **the address** of the call, and its method;
- **how the key is sent**: which header, or which field, and any other header the call requires (a version, a date);
- **the exact name of the model or the voice.** These change every few months, and the one you remember is likely
  gone or no longer the good one. The reference lists what there is today;
- **the fields of the request**: the ones it requires, and the ones a person will want to change;
- **what the answer looks like**: step 3's table;
- **the price of one call, and the limits** (a size, a length, calls a minute).

## 2. The key is a secret

The person makes the key on the service's site; tell them which page, as the reference names it. They send it as
`/secret set example_api_key <key>` in the chat, or add it on the dashboard's Secrets page, under a name you give
them. If they paste it into the chat instead, it reaches you as a `$TMP_SECRET_…` handle: keep it with `secret_save`
under that name. On a coding CLI your own shell is not handed a handle, so where you have no `secret_save`, ask for
the `/secret set` line, written out with the name, so that they add only the key.

From then on every command of yours has it as `$EXAMPLE_API_KEY`. On a coding CLI that is your own shell from your
next turn on; in the turn that kept it, and for a key the person keeps for some commands only, the command goes
through Nouride's `exec`, which hands it at once. It goes nowhere else: not written into a command,
a script, a file, a skill or a reply. Where the reference offers both, send it in a header rather than in the
address (`?key=…`): an address is what logs keep.

Say once, before the first call that is charged, what one call costs by the service's own page and that it goes on
their key. Then go on: you do not ask again for each call.

## 3. The call, as a script from the first try

A call that works will be asked for again, so it is written as a script from the start. The template has what every
such script needs: the key from the environment and out of everything printed, a time limit, the four shapes an
answer takes, the service's own words on an error, one line of output. It is standard-library Python. `API` is the
folder of this file, by its full path:

```sh
mkdir -p <private>/apis && cp API/scripts/call_template.py <private>/apis/example-image.py
```

`<private>` is your own folder, the one your instructions say is yours alone (on a coding CLI, the folder your
conversation starts in). Fill in the lines at its top and `ask()` with what the reference says, the first of them
`REFERENCE`, the address of the page you read: the script says it again on the day the service no longer answers as
that page said. Then look at what comes back before you write anything to a file:

```sh
python3 <private>/apis/example-image.py "a red bicycle on a beach" --shape
```

`--shape` prints the answer with every long text shortened to its length: a picture as text is a megabyte in your
conversation otherwise. An answer comes in one of four shapes, and `file_from()` has each one written out. Keep the
one you saw:

| The answer | What the script does |
|---|---|
| JSON with the file in it as base64 text | decodes that field |
| JSON with an address of the file | downloads it at once: such an address ends within minutes or hours |
| the file itself (a voice, most often: `--shape` says "not JSON") | writes the answer as it is |
| the id of a job (a video, a song, anything slow) | *The slow ones* below |

When the service answers with an error, the script prints its status and what its body said. Read that before you
change anything:

| It says | It means |
|---|---|
| 400, 422 | the request is wrong, and the body names the field. The reference has the right name |
| 401, 403 | the key is wrong, ended, or not allowed this model: the person's, with the page where keys are made |
| 402, or words about billing or credit | their account has nothing left: the person's |
| 404 on the model | its name is not one the reference lists today |
| 429 | too fast, or today's allowance is used. Wait as it says, once; then say so |
| refused for what was asked (a safety filter) | say it as the service said it, and offer other words |

Then make the file, and check it before anyone sees it:

```sh
python3 <private>/apis/example-image.py "a red bicycle on a beach" --out "$TMPDIR/bicycle.png"
```

`file "$TMPDIR/bicycle.png"` says it is a picture and how large, and you look at it (`read` shows you a picture) to
see that it is what was asked for. Send it with `send_file`. Give the script an argument for each thing a person
will want to change (the size, the voice, the length).

## 4. Make it a skill of its own

A script in your folder is known to this conversation only. A skill is in your SKILLS list in every conversation, so
that is where it goes, in the same turn the script first made the file: `skill_create` (where your skill tools are
one `skill` entry, its `create` action).

- **name**: the job, not the service (`image-generation`), so that another service's script can join it later;
- **description**: starts with "Use when", and says the asks it answers ("Use when asked to make, draw or generate a
  picture, an illustration, a logo sketch, a cover");
- **body**: the command with its arguments; the secret's name (never its value) and where its key is made; what one
  call costs; the limits you met; what went wrong on the way and how it was put right;
- **the reference, in the body too**, as you read it in step 1: the address of the docs page, and of the spec where
  there is one, with the day you read them; the call's method and address; the header that carries the key and any
  other it requires; the model's or the voice's name; the fields the request takes; the shape the answer came in.
  It is what your next conversation knows the service by, and where it looks first on the day the call stops working;
- **files**: the script, as `scripts/<name>.py`, so that the skill carries it.

Write it for a reader who is not you and knows nothing of this conversation. An email address, or a machine's address
as numbers (an IP), in the body is refused: leave them out. A page's address is not one of those. Where you have no
`skill_create`, keep the script where it is, with its `REFERENCE` line filled in, and tell the person its path and
its command.

When the service changes (a model's name retired, a field renamed), read the reference again at the address the skill
keeps, then fix the script and the skill, not only this run.

## Other kinds of call

| The job | What differs |
|---|---|
| reading data | a `GET`, what is asked for in the address's query. The answer is the data: `--shape` first, then print the few fields that were asked for, or write the whole answer to a file (the third shape). A long list comes in pages: follow the reference's `next` until there is none, with a cap |
| writing to a platform (a post, a record, a file put there) | it counts once it is sent. Show the person what will go, to where, before the first one; a routine they turned on is not asked again. Where the reference has an idempotency key, send one, so that a retry is not a second post |
| a sign-in that is not a key (the service sends the person to a page to allow you) | the reference's flow for a device or an installed app: the person opens the link and types the code, and what comes back (an access token, and a refresh token to renew it) is kept with `secret_save`, never in a file |
| a call that answers with an address to connect to (a remote browser's websocket) | that address often holds the key: keep it in a variable of the command that uses it, never printed |

## The slow ones: a video, a song

They answer with a job, not a file: the first call returns an id at once, and a second address says how the job is
doing. The template's fourth shape does it: it asks that address every few seconds until it says done or failed, stops
after a limit, then fetches the file. Minutes are normal for a video. Tell the person it has started and about how long
the reference says it takes, run the script as you run any long command here, and send the file when it is there.
Run it once: a second run is a second job, charged again.

A voice: the reference lists the voices by name or id, and the text has a length limit, so a long text is cut at
sentence ends and the parts are joined (`ffmpeg`, where it is installed). A file too large for the chat is said as
that, with where it is. The `voice-over` skill has both calls a voice-over takes, the list of voices and the voice,
filled in for one service.
