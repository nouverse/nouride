#!/usr/bin/env python3
"""A voice reading a text, made without a paid key. Part of the voice-over skill (steps 2 and 3).

    python3 voice_over.py check                                   # what this machine can run, and what is set up
    python3 voice_over.py setup online                            # once: the online voices' program, in its own folder
    python3 voice_over.py setup local --voice id_ID-news_tts-medium   # once: the local engine and one voice
    python3 voice_over.py voices online --lang id                 # the online voices of a language
    python3 voice_over.py say online --voice id-ID-GadisNeural --text-file script.txt --out voice.mp3
    python3 voice_over.py say local --voice id_ID-news_tts-medium --text-file script.txt --out voice.mp3

Everything it installs goes in one folder (`--home`, by default `voice-over` under the folder it is run from), with
pip into a venv there: nothing system-wide, nothing as root. It prints one line for what it made. Standard library only.
"""
import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

# What each way installs, by the name pip knows it under.
PACKAGES = {"online": "edge-tts", "local": "piper-tts"}
# Megabytes of available memory under which the local engine is not started. A medium voice peaked at 281 MB for a
# paragraph on a Linux box, and the rest of the machine needs room beside it.
LOCAL_NEEDS_MB = 500
# Megabytes of free disk the local engine and one voice take, rounded up: the packages and a 63 MB voice.
LOCAL_DISK_MB = 400


def stop(words, code=2):
    print(words)
    sys.exit(code)


def available_mb(meminfo="/proc/meminfo"):
    """Memory a new program can have, from the kernel's own figure; None where it cannot be read (not Linux)."""
    try:
        for line in Path(meminfo).read_text().splitlines():
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) // 1024
    except (OSError, ValueError, IndexError):
        pass
    return None


def local_verdict(memory, disk):
    """Whether the local engine may run here, and the sentence that says why not."""
    if memory is not None and memory < LOCAL_NEEDS_MB:
        return False, f"not here: {memory} MB of memory available, and the local voice needs {LOCAL_NEEDS_MB}. Use the online voices, or another machine"
    if disk < LOCAL_DISK_MB:
        return False, f"not here: {disk} MB of disk free, and the local engine with one voice takes about {LOCAL_DISK_MB}"
    return True, "can run here" if memory is not None else "memory could not be read on this system: try it with a short text first"


class Home:
    """The one folder everything of this skill lives in."""

    def __init__(self, path):
        self.path = Path(path).resolve()
        self.bin = self.path / "venv" / "bin"
        self.voices = self.path / "voices"

    def has(self, way):
        return (self.bin / ("edge-tts" if way == "online" else "piper")).exists()

    def need(self, way):
        if not self.has(way):
            stop(f"the {way} voices are not set up in {self.path}: run `setup {way}` first")


def run(command, what, quiet=True):
    """One program, to its end. Its own last words are what is printed when it fails."""
    try:
        done = subprocess.run(command, capture_output=quiet, text=True)
    except OSError as err:
        stop(f"{what} could not start: {err}")
    if done.returncode != 0:
        said = ((done.stderr or "") + (done.stdout or "")).strip().splitlines()[-3:] if quiet else []
        stop(f"{what} failed (exit {done.returncode}): {' | '.join(said) or 'see above'}")
    return done.stdout if quiet else ""


def check(home, args):
    memory = available_mb(args.meminfo)
    disk = shutil.disk_usage(home.path if home.path.exists() else home.path.parent).free // (1024 * 1024)
    fits, why = local_verdict(memory, disk)
    print(f"memory available: {memory if memory is not None else 'unknown'} MB, disk free: {disk} MB, processors: {os.cpu_count()}")
    print(f"ffmpeg: {'yes' if shutil.which('ffmpeg') else 'no (a local voice is written as .wav, and parts are not joined)'}")
    print(f"online voices: {'set up' if home.has('online') else 'not set up'} (they need the internet, and the text is sent to the service)")
    print(f"local voice: {'set up' if home.has('local') else 'not set up'}, {why}")
    held = sorted(one.stem for one in home.voices.glob("*.onnx")) if home.voices.is_dir() else []
    if held:
        print(f"local voices here: {', '.join(held)}")


def setup(home, args):
    if args.way == "local":
        fits, why = local_verdict(available_mb(args.meminfo), shutil.disk_usage(home.path.parent).free // (1024 * 1024))
        if not fits:
            stop(f"the local voice is {why}")
        if not args.voice:
            stop("name the voice to fetch with --voice, as the engine's list of voices names it (step 3)")
    home.path.mkdir(parents=True, exist_ok=True)
    if not (home.bin / "python").exists():
        run([sys.executable, "-m", "venv", str(home.path / "venv")], "making the folder's own Python")
    run([str(home.bin / "python"), "-m", "pip", "install", "--quiet", "--disable-pip-version-check", PACKAGES[args.way]], f"installing {PACKAGES[args.way]}")
    if args.way == "local":
        home.voices.mkdir(exist_ok=True)
        run([str(home.bin / "python"), "-m", "piper.download_voices", "--data-dir", str(home.voices), args.voice], f"fetching the voice {args.voice}")
    print(f"set up: {PACKAGES[args.way]} in {home.path}" + (f", voice {args.voice}" if args.way == "local" else ""))


def voices(home, args):
    if args.way != "online":
        stop("the local engine's voices are listed on its own page: step 3 says where")
    home.need("online")
    listed = run([str(home.bin / "edge-tts"), "--list-voices"], "listing the voices")
    wanted = [line for line in listed.splitlines() if line.lower().startswith(f"{args.lang.lower()}-")]
    if not wanted:
        stop(f"no online voice for the language `{args.lang}`: give its two-letter code, as in `id` or `en`")
    print("\n".join(wanted))


def say(home, args):
    home.need(args.way)
    text = Path(args.text_file)
    if not text.is_file() or not text.read_text().strip():
        stop(f"no text to read in {text}")
    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    if args.way == "online":
        run([str(home.bin / "edge-tts"), "--voice", args.voice, "--file", str(text), "--write-media", str(out)], "the online voice")
    else:
        fits, why = local_verdict(available_mb(args.meminfo), LOCAL_DISK_MB)
        if not fits:
            stop(f"the local voice is {why}")
        model = home.voices / f"{args.voice}.onnx"
        if not model.exists():
            stop(f"the voice {args.voice} is not in {home.voices}: `setup local --voice {args.voice}` fetches it")
        wav = out.with_suffix(".wav")
        run([str(home.bin / "python"), "-m", "piper", "-m", str(model), "-i", str(text), "-f", str(wav)], "the local voice")
        if out.suffix.lower() != ".wav":
            if shutil.which("ffmpeg"):
                run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), str(out)], "ffmpeg")
                wav.unlink()
            else:
                out = wav
    if not out.exists() or out.stat().st_size == 0:
        stop("nothing was written: the voice's program ended without a file")
    print(f"wrote {out} ({out.stat().st_size:,} bytes), {args.way} voice {args.voice}")


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--home", default="voice-over", help="the folder everything is kept in")
    parser.add_argument("--meminfo", default="/proc/meminfo", help=argparse.SUPPRESS)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("check")
    for name in ("setup", "voices", "say"):
        action = actions.add_parser(name)
        action.add_argument("way", choices=["online", "local"])
        if name == "setup":
            action.add_argument("--voice", help="the local voice to fetch")
        if name == "voices":
            action.add_argument("--lang", required=True, help="a language's two-letter code")
        if name == "say":
            action.add_argument("--voice", required=True)
            action.add_argument("--text-file", required=True, help="the text to read, as a file")
            action.add_argument("--out", required=True, help="the audio file to write")
    args = parser.parse_args()
    {"check": check, "setup": setup, "voices": voices, "say": say}[args.action](Home(args.home), args)


if __name__ == "__main__":
    main()
