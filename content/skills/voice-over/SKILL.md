---
name: voice-over
description: "Read before making a voice from a text: a voice-over or narration for a video, an article or a script read aloud, a spoken reply as an audio file. It picks the way by what is there: the person's own voice service with their key (through the api-calls skill), free online voices with no key, or a small voice that runs on this machine where the machine can carry it, and says which voice was used. Use when asked for a voice-over, a narration, text to speech, or to read something aloud."
when: "Read before making a voice from a text (a voice-over or narration for a video, a text read aloud, a spoken reply as an audio file), with the person's voice service, free online voices or a small voice on this machine. Use when asked for a voice-over, a narration, text to speech, or to read something aloud."
requires: python3
needs_tools: exec, read, write, send_file
author: Nouride
---

# A voice reading a text

A voice-over is a text turned into an audio file by a voice that is not a person's. There are three ways to make one,
and they differ in how it sounds, what it costs and where the text goes:

| The way | How it sounds | It needs | The text goes |
|---|---|---|---|
| **The person's voice service**, with their key | the best there is, with a choice of many voices | a key, and it is charged by the character | to that service |
| **Free online voices**, no key | natural, a few voices a language | the internet | to the company that runs them |
| **A small voice on this machine** | plainly a machine's, one or a few voices a language | memory and disk here (step 3) | nowhere |

**The job**: the person has the audio file, and you say in one line which voice read it and by which way, so that
a free voice is never taken for the best one they could have. `VOICE` below is `scripts/voice_over.py` beside this
file, by its full path, and `<private>` is your own folder.

## 0. Which way

Stop at the first that fits:

1. **A tool of your own that speaks**, or **a skill made earlier for a voice service** (look in your SKILLS list for
   one named for a voice, and in `<private>/apis/` for a script): use it.
2. **The person has a voice service, or names one**: step 1. So too when they ask for a voice of their own, a
   particular voice, or the best quality.
3. **The text must not leave this machine**, or there is no internet: step 3, where the machine can carry it.
4. **Otherwise the free online voices**: step 2. Then say once that a voice service with their key sounds better and
   has more voices, and that you can set one up.

Nobody to ask, as in a scheduled job: the way that is already set up (`python3 VOICE check` says which), in this order.

## This machine

The first two ways are light: the voice is made at the service, and they run on a 512 MB board. The small voice on
this machine is the heavy one, and it is checked before it is set up or run: `python3 VOICE check` reads the memory
available (the kernel's figure, as `free -m` shows it) and the disk.
Under 500 MB of memory available the local voice is not for here: use the online voices, or make it on
another of the person's machines (the `network-reach` skill) and bring the file back. A medium voice peaked at
281 MB for one paragraph, measured on a Linux box.

## 1. The person's voice service

This is a call to a service's API with a key, and the `api-calls` skill is how: the service's own pages read first,
the key kept as a secret, the call as a script in `<private>/apis/`, and a skill of its own for next time. Follow it.

`references/elevenlabs.md` beside this file works both calls of a voice-over through on one service, the list of
voices and the voice, as that service's pages read on the day written there. It is an example of the way and
recommends no service: on another service, or a later day, the service's own pages are what is read.

A service with a free allowance is this step too. It still needs an account and a key, which are the person's to make.

## 2. The free online voices

They are the read-aloud voices of Microsoft's Edge browser, reached with the `edge-tts` program. No key and no
account. Say these two things the first time you use them for a person: the text is sent to Microsoft, and the
voices are offered without a contract, so they can stop answering one day.

```sh
python3 VOICE --home <private>/voice-over setup online                # once
python3 VOICE --home <private>/voice-over voices online --lang id     # the voices of a language, with their gender
python3 VOICE --home <private>/voice-over say online --voice id-ID-GadisNeural --text-file script.txt --out "$TMPDIR/voice.mp3"
```

The voice is the person's pick. Where they have not said, take one of the text's language from `voices`, a man's or a
woman's as they asked. For Indonesian there are two: `id-ID-ArdiNeural` (a man) and `id-ID-GadisNeural` (a woman).
The file is an MP3 at 48 kbps, 24 kHz, one channel. A paragraph of 240 characters took 20 to 30 seconds to come back.

## 3. A small voice on this machine

Piper, a voice engine that runs on the processor with no internet. Check first, every time on a machine you have not
used it on:

```sh
python3 VOICE --home <private>/voice-over check
```

It says whether the local voice can run here and why not. Where it can:

```sh
python3 VOICE --home <private>/voice-over setup local --voice id_ID-news_tts-medium    # once: the engine and one voice
python3 VOICE --home <private>/voice-over say local --voice id_ID-news_tts-medium --text-file script.txt --out "$TMPDIR/voice.mp3"
```

Both refuse with the numbers where the memory or the disk is short. A voice is named by its language, its name and
its size (`id_ID-news_tts-medium`); the engine's own list of voices is `https://huggingface.co/rhasspy/piper-voices`,
where each has a sample to listen to. Indonesian has that one voice. The engine with one voice takes about 200 MB of
disk. With `ffmpeg` the file is written in the format its name ends in; without it, as `.wav`.

It sounds like a machine reading. It fits a draft, a track to time a video against, a spoken notice. Say so before
it goes into something the person will publish.

## 4. The text, before it is read

- **Write it for the ear.** Short sentences. A number, a price, a date and an abbreviation are read as the voice
  guesses: write them out as they are said where it matters ("lima belas ribu rupiah").
- **One language a file.** A voice reads another language's words in its own accent.
- **Listen to it yourself where you can** (a tool of your own that hears audio). Where you cannot, say that you have
  not heard it.

## 5. Check it and send it

```sh
file "$TMPDIR/voice.mp3" && ffprobe -v error -show_entries format=duration -of csv=p=0 "$TMPDIR/voice.mp3"
```

`file` says it is audio, and `ffprobe` (where `ffmpeg` is installed) how many seconds it runs. Send it with
`send_file`, and say which voice read it and by which way. A voice-over for a video goes on to the `motion-graphics`
skill as one of the video's assets, with its length in seconds: the scenes have that long to fill.
