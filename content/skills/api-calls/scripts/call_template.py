#!/usr/bin/env python3
"""A call to a service's API, as a script that runs again. Part of the api-calls skill (step 3).

Copy it into your own folder, fill in FILL IN, ask() and file_from(), and run it:
    python3 <private>/apis/<service>-<what>.py "a red bicycle on a beach" --shape          # what comes back, shortened
    python3 <private>/apis/<service>-<what>.py "a red bicycle on a beach" --out bicycle.png
It prints one line: the file it wrote. The key comes from the environment, under the name its secret has, and is in
nothing this prints. An error is the service's own words, exit 2. Standard library only.
"""
import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

# FILL IN, from the service's own API reference, never from memory.
REFERENCE = "https://docs.example.com/api/images"   # the page these lines were read from: where to look when it changes
KEY_ENV = "EXAMPLE_API_KEY"                 # the secret `example_api_key` reaches a command under this name
URL = "https://api.example.com/v1/images"   # the address the reference gives for this job
MODEL = "example-image-1"                   # the model's or the voice's exact name, as the reference lists it today
TIMEOUT = 120                               # seconds one request may take


def headers(key):
    """How the reference says the key is sent. Most services take one of these."""
    return {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    # return {"x-api-key": key, "Content-Type": "application/json"}


def ask(args, key):
    """The request, as the reference writes it."""
    return request("POST", URL, headers(key), {"model": MODEL, "prompt": args.prompt})


def file_from(answer, key):
    """The bytes of the file, out of the answer. Keep the shape `--shape` showed, delete the rest."""
    # 1. The file as base64 text inside JSON.
    return base64.b64decode(at(answer.json(), "data.0.b64_json"))

    # 2. An address of the file inside JSON. Such an address ends soon, so the file is fetched now.
    # return request("GET", at(answer.json(), "data.0.url")).body

    # 3. The file itself (a voice, most often).
    # return answer.body

    # 4. A job to wait for (a video, a song): ask its address until it says it is done.
    # job = at(answer.json(), "id")
    # done = wait(lambda: request("GET", f"{URL}/{job}", headers(key)).json(),
    #             finished=lambda j: j.get("status") in ("succeeded", "failed"), every=5, limit=900)
    # if done.get("status") != "succeeded":
    #     stop(f"the service said the job failed: {json.dumps(done.get('error'))[:300]}")
    # return request("GET", at(done, "output.url")).body


# ── What a call needs whatever the service: leave as it is. ─────────────────────────────────────────────────────────

SECRETS = []


def stop(words, code=2):
    """One line that says what went wrong, with the key taken out of it, and the end."""
    for secret in SECRETS:
        words = words.replace(secret, "<key>")
    print(words)
    sys.exit(code)


class Answer:
    def __init__(self, status, body, kind):
        self.status, self.body, self.kind = status, body, kind

    def json(self):
        try:
            return json.loads(self.body)
        except ValueError:
            stop(f"the service answered HTTP {self.status} with something that is not JSON ({self.kind or 'no type'}): {self.body[:200]!r}")


def request(method, url, head=None, body=None):
    """One request. `body` as a dict is sent as JSON; an error status ends the run with what the service said."""
    data = json.dumps(body).encode() if isinstance(body, (dict, list)) else body
    asked = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": "api-call-script/1", **(head or {})})
    try:
        with urllib.request.urlopen(asked, timeout=TIMEOUT) as got:
            return Answer(got.status, got.read(), got.headers.get("Content-Type", ""))
    except urllib.error.HTTPError as err:
        said = err.read().decode("utf-8", "replace").strip().replace("\n", " ")[:400]
        later = err.headers.get("Retry-After")
        # A request the service no longer takes (a field renamed, a model retired) is answered by its reference.
        where = f". The reference: {REFERENCE}" if err.code in (400, 404, 422) else ""
        stop(f"the service answered HTTP {err.code}{f' (try again in {later} s)' if later else ''}: {said or err.reason}{where}")
    except (urllib.error.URLError, TimeoutError, OSError) as err:
        stop(f"the service was not reached ({getattr(err, 'reason', err)}): nothing was made")


def at(found, path):
    """`data.0.url` out of an answer, or the end, saying which keys the answer does have."""
    here = found
    for step in path.split("."):
        try:
            here = here[int(step)] if isinstance(here, list) else here[step]
        except (KeyError, IndexError, ValueError, TypeError):
            keys = sorted(found) if isinstance(found, dict) else type(found).__name__
            stop(f"the answer has no `{path}`: it holds {keys}. Read the reference again for what this call returns: {REFERENCE}")
    return here


def shape(found):
    """An answer with every long text shortened to its length: what `--shape` prints, in place of a megabyte."""
    if isinstance(found, dict):
        return {key: shape(value) for key, value in found.items()}
    if isinstance(found, list):
        return [shape(found[0]), f"… {len(found)} in all"] if len(found) > 1 else [shape(one) for one in found]
    if isinstance(found, str) and len(found) > 80:
        return f"<text, {len(found):,} characters, starts {found[:24]!r}>"
    return found


def wait(look, finished, every=5, limit=600):
    """Look until `finished` says so, every `every` seconds, for `limit` seconds at most."""
    until = time.monotonic() + limit
    while True:
        seen = look()
        if finished(seen):
            return seen
        if time.monotonic() + every > until:
            stop(f"the job was not done after {limit} s: it may still finish at the service. Nothing was written")
        time.sleep(every)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("prompt", help="what to make")
    parser.add_argument("--out", help="the file to write")
    parser.add_argument("--shape", action="store_true", help="print what the service answers, long texts shortened, and write nothing")
    args = parser.parse_args()
    if not args.out and not args.shape:
        parser.error("give --out FILE, or --shape to look at the answer first")
    key = os.environ.get(KEY_ENV, "").strip()
    if not key:
        name = KEY_ENV.lower()
        stop(f"no key: ${KEY_ENV} is not set. The person keeps it with `/secret set {name} <key>` in the chat, or on the dashboard's Secrets page")
    SECRETS.append(key)
    answer = ask(args, key)
    if args.shape:
        try:
            print(json.dumps(shape(json.loads(answer.body)), indent=1, ensure_ascii=False))
        except ValueError:
            print(f"not JSON: {answer.kind or 'no type'}, {len(answer.body):,} bytes (the file itself, most likely)")
        return
    made = file_from(answer, key)
    if not made:
        stop("the service answered with an empty file: nothing was written")
    with open(args.out, "wb") as out:
        out.write(made)
    print(f"wrote {os.path.abspath(args.out)} ({len(made):,} bytes)")


if __name__ == "__main__":
    main()
