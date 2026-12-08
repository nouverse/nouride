# A voice service, worked through: ElevenLabs

Step 1 of SKILL.md sends a voice service to the `api-calls` skill. This is that skill's four steps for a voice reading
a text, on ElevenLabs, from its own pages as they read on 8 December 2026. Its steps are the ones meant below, and
`API` is that skill's folder. It shows the way on one service and recommends none: the service is the one the
person names or already pays for (step 1), and on another one the same places hold other answers. Every address, name
and number below is that day's, so read the pages again before the first call.

## 1. What its pages said

| For | The page |
|---|---|
| the call | `https://elevenlabs.io/docs/api-reference/text-to-speech/convert` |
| the voices | `https://elevenlabs.io/docs/api-reference/voices/search` |
| the models and their limits | `https://elevenlabs.io/docs/api-reference/models/list`, `https://elevenlabs.io/docs/overview/models` |
| the key | `https://elevenlabs.io/docs/api-reference/authentication` |
| the price | `https://elevenlabs.io/pricing/api` |

Each docs page comes as plain Markdown with `.md` added to its address, `https://elevenlabs.io/docs/llms.txt` lists
them, and the spec is `https://elevenlabs.io/docs/openapi.json`.

What step 1 takes from them:

- **the address**: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}`. The voice is part of the address;
- **the key**: in the header `xi-api-key`. It is not `Authorization: Bearer`;
- **the model**: `model_id` in the body. `eleven_multilingual_v2` is what the call uses where none is sent, and
  Indonesian is among its languages. The models page lists the others (`eleven_v4` and `eleven_flash_v2_5` among
  them);
- **the fields**: `text` (required), `model_id`, `voice_settings` (`stability`, `similarity_boost`, `style`, `speed`),
  and in the address's query `output_format`, which is `mp3_44100_128` where none is given;
- **the answer**: the audio file itself, the third shape of `api-calls`' step 3;
- **the limit**: characters of text in one request, by model. See *A long text* below;
- **the price**: by the character of the text sent. $0.08 for 1,000 characters on `eleven_multilingual_v2`, $0.04 on
  the Flash models. The free plan includes 10,000 characters on that model, and voices from the Voice Library cannot
  be used through the API on it.

## 2. The key

The person makes it on the service's API keys page and sends it as `/secret set elevenlabs_api_key <key>`. A command
has it as `$ELEVENLABS_API_KEY`. The authentication page says a key can be held to the endpoints it needs and to a
number of credits. Tell them so when you ask for it: this job needs text to speech and reading the voices.

The same page offers a coding agent a command that signs in or makes an account, and makes the key. Do not run it. The
account and the key are the person's to make.

## 3. The two scripts

A voice-over needs a voice's id first, so there are two calls and each is a script from the template.

**The voices** (`cp API/scripts/call_template.py <private>/apis/elevenlabs-voices.py`). The lines from `# FILL IN`
down to the end of `file_from()` become:

```python
import urllib.parse

# FILL IN, from the service's own API reference, never from memory.
REFERENCE = "https://elevenlabs.io/docs/api-reference/voices/search"
KEY_ENV = "ELEVENLABS_API_KEY"
URL = "https://api.elevenlabs.io/v2/voices"
TIMEOUT = 60


def headers(key):
    """How the reference says the key is sent."""
    return {"xi-api-key": key, "Content-Type": "application/json"}


def ask(args, key):
    """The voices this key may use whose name, description or labels hold the word asked for."""
    return request("GET", f"{URL}?page_size=100&search={urllib.parse.quote(args.prompt)}", headers(key))


def file_from(answer, key):
    """A line a voice: its id, its name, what kind it is, its labels (language, accent, age)."""
    voices = at(answer.json(), "voices")
    return "\n".join(f"{one['voice_id']}  {one.get('name')}  {one.get('category')}  {one.get('labels')}" for one in voices).encode()
```

```sh
python3 <private>/apis/elevenlabs-voices.py "indonesian" --out "$TMPDIR/voices.txt"
```

An empty word (`""`) lists them all, a hundred at most in one answer. Read the file, and let the person pick where they
have not named a voice: a voice in the answer may carry a `preview_url`, a sample to listen to.

**The voice** (`cp API/scripts/call_template.py <private>/apis/elevenlabs-voice.py`). The same lines become:

```python
# FILL IN, from the service's own API reference, never from memory.
REFERENCE = "https://elevenlabs.io/docs/api-reference/text-to-speech/convert"
KEY_ENV = "ELEVENLABS_API_KEY"
URL = "https://api.elevenlabs.io/v1/text-to-speech"
MODEL = "eleven_multilingual_v2"
FORMAT = "mp3_44100_128"
TIMEOUT = 300


def headers(key):
    """How the reference says the key is sent."""
    return {"xi-api-key": key, "Content-Type": "application/json"}


def ask(args, key):
    """The text read by the voice whose id is in the address."""
    return request("POST", f"{URL}/{args.voice}?output_format={FORMAT}", headers(key), {"text": args.prompt, "model_id": args.model})


def file_from(answer, key):
    """The answer is the audio file itself."""
    return answer.body
```

and `main()` gets two arguments, under the line of `--shape`:

```python
    parser.add_argument("--voice", required=True, help="the voice's id, from the list of voices")
    parser.add_argument("--model", default=MODEL, help="the model's id, as the list of models names it today")
```

```sh
python3 <private>/apis/elevenlabs-voice.py "Halo, ini percobaan." --voice <id> --shape
python3 <private>/apis/elevenlabs-voice.py "$(cat script.txt)" --voice <id> --out "$TMPDIR/voice-over.mp3"
```

`--shape` answers `not JSON: audio/mpeg`, with the size. It is a call like the other and is charged for its characters,
so give it a few words. `file` says whether what was written is audio, and `ffprobe` (where `ffmpeg` is installed) how
long it runs. Send it with `send_file`.

Without a key the service answers 401, and the script prints it as it came:
`{"detail":{"type":"authentication_error","code":"unauthorized","message":"…"}}`. A request it cannot read is a 422
whose `detail` names the field.

## 4. The skill it becomes

Step 4 as written, named for the service since the job's own name is this skill's: `voice-elevenlabs`, "Use when asked
for a voice-over, a narration or a text read aloud, with the person's ElevenLabs key". Its body keeps both commands, the voice the person picked by name and id, the model, the
secret's name, the price on the day, and the five addresses above with the day they were read. Both scripts go in its
`files`.

## A long text

The limit is characters in one request, and it differs by model. On the day the service's own pages disagreed on it:
the models page gave `eleven_v4` 100,000 characters and the pricing page 10,000. So ask the service.
`GET https://api.elevenlabs.io/v1/models` with the key answers each model's `maximum_text_length_per_request`. The
models page gave `eleven_multilingual_v2` 10,000 characters, about ten minutes of audio.

A text past the limit is cut at sentence ends and sent a part at a time, in order. The call takes `previous_text` and
`next_text`, the words before and after a part, which its page says keep the voice continuous from one part to the
next. The parts are then joined with `ffmpeg`.
