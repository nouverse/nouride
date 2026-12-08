/**
 * What the shipped `voice-over` skill holds an agent to: the way is picked by what is there (the person's voice
 * service through `api-calls`, free online voices, a small voice on the machine where it fits), the person is told
 * which voice read the text, and the local voice is checked against the machine first. Its helper is run here against
 * stand-ins of the two programs it drives, and its reference's scripts against a stand-in of the service.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrontmatter } from "@nouride/persona";

const skills = join(import.meta.dir, "../../../../content/skills");
const dir = join(skills, "voice-over");
const source = readFileSync(join(dir, "SKILL.md"), "utf8");
// As one line: where Markdown wraps a sentence is not part of what it says.
const skill = source.replace(/\s+/g, " ");
const helper = join(dir, "scripts/voice_over.py");
const template = readFileSync(join(skills, "api-calls/scripts/call_template.py"), "utf8");
const voiceOver = readFileSync(join(dir, "references/elevenlabs.md"), "utf8");

/** A script run as an agent runs one: `python3`, what it needs in the environment, nothing else. */
function runScript(file: string, args: string[], env: Record<string, string>) {
  return new Promise<{ code: number | null; out: string }>((resolve) => {
    const child = spawn("python3", [file, ...args], { env: { PATH: process.env.PATH ?? "", ...env } });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => resolve({ code, out }));
  });
}

describe("what the skill tells an agent", () => {
  test("its description names the asks it answers and the three ways, so it is opened before a key is asked for", () => {
    const fields = parseFrontmatter(source).fields;
    for (const line of [fields.description ?? "", fields.when ?? ""]) {
      expect(line).toContain("Read before making a voice from a text");
      expect(line).toContain("Use when asked for a voice-over, a narration, text to speech, or to read something aloud.");
      expect(line).toMatch(/the person's (?:own )?voice service/);
      expect(line).toContain("free online voices");
      expect(line).toMatch(/a small voice (?:that runs )?on this machine/);
    }
  });

  test("the way is picked in order: what is there, the person's service, the text that must stay, then the free voices", () => {
    const order = ["1. **A tool of your own that speaks**", "2. **The person has a voice service, or names one**", "3. **The text must not leave this machine**", "4. **Otherwise the free online voices**"].map((words) => skill.indexOf(words));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(skill).toContain("Stop at the first that fits:");
    expect(skill).toContain("So too when they ask for a voice of their own, a particular voice, or the best quality.");
  });

  test("the person is told which voice read it, and a free voice is never taken for the best they could have", () => {
    expect(skill).toContain("you say in one line which voice read it and by which way, so that a free voice is never taken for the best one they could have");
    expect(skill).toContain("Then say once that a voice service with their key sounds better and has more voices, and that you can set one up.");
    expect(skill).toContain("It sounds like a machine reading.");
    expect(skill).toContain("Say so before it goes into something the person will publish.");
  });

  test("a voice service is the api-calls skill's to call, with one worked through beside this file that recommends none", () => {
    expect(skill).toContain("This is a call to a service's API with a key, and the `api-calls` skill is how");
    expect(skill).toContain("`references/elevenlabs.md` beside this file works both calls of a voice-over through on one service");
    expect(skill).toContain("It is an example of the way and recommends no service");
    expect(skill).toContain("A service with a free allowance is this step too. It still needs an account and a key, which are the person's to make.");
  });

  test("the free online voices are said for what they are: the text is sent away, and nothing promises they stay", () => {
    expect(skill).toContain("They are the read-aloud voices of Microsoft's Edge browser, reached with the `edge-tts` program.");
    expect(skill).toContain("the text is sent to Microsoft, and the voices are offered without a contract, so they can stop answering one day");
    expect(skill).toContain("For Indonesian there are two: `id-ID-ArdiNeural` (a man) and `id-ID-GadisNeural` (a woman).");
  });

  test("the local voice is checked against the machine before it is set up or run", () => {
    expect(skill).toContain("Check first, every time on a machine you have not used it on:");
    expect(skill).toContain("Under 500 MB of memory available the local voice is not for here");
    expect(skill).toContain("Both refuse with the numbers where the memory or the disk is short.");
    expect(readFileSync(helper, "utf8")).toContain("LOCAL_NEEDS_MB = 500");
  });

  test("the skills that need a voice send an agent here", () => {
    const motion = readFileSync(join(skills, "motion-graphics/SKILL.md"), "utf8").replace(/\s+/g, " ");
    expect(motion).toContain("a voice-over made for it (the `voice-over` skill)");
    expect(readFileSync(join(skills, "motion-graphics/references/assets.md"), "utf8")).toContain("| A voice-over made for this | The `voice-over` skill:");
    expect(skill).toContain("A voice-over for a video goes on to the `motion-graphics` skill as one of the video's assets, with its length in seconds");
  });
});

describe("voice_over.py, with stand-ins of the two programs it drives", () => {
  let work = "";
  let home = "";
  const plenty = () => join(work, "meminfo-plenty");
  const short = () => join(work, "meminfo-short");

  beforeAll(() => {
    work = mkdtempSync(join(tmpdir(), "voice-over-"));
    home = join(work, "home");
    mkdirSync(join(home, "venv/bin"), { recursive: true });
    mkdirSync(join(home, "voices"), { recursive: true });
    writeFileSync(plenty(), "MemTotal: 8000000 kB\nMemAvailable: 4096000 kB\n");
    writeFileSync(short(), "MemTotal: 500000 kB\nMemAvailable: 204800 kB\n");
    // The online program: lists two voices of one language and one of another, and writes what it was asked to read.
    const online = join(home, "venv/bin/edge-tts");
    writeFileSync(online, [
      "#!/usr/bin/env python3",
      "import sys",
      "a = sys.argv[1:]",
      "if '--list-voices' in a:",
      "    print('Name  Gender\\nid-ID-ArdiNeural  Male\\nid-ID-GadisNeural  Female\\nen-US-AvaNeural  Female')",
      "    sys.exit(0)",
      "if a[a.index('--voice') + 1] == 'xx-none':",
      "    print('No audio was received', file=sys.stderr); sys.exit(1)",
      "open(a[a.index('--write-media') + 1], 'w').write('mp3 by ' + a[a.index('--voice') + 1] + ': ' + open(a[a.index('--file') + 1]).read())",
    ].join("\n"));
    chmodSync(online, 0o755);
    // The local engine: `python -m piper -m MODEL -i TEXT -f OUT.wav`, as its own help writes it.
    const python = join(home, "venv/bin/python");
    writeFileSync(python, [
      "#!/usr/bin/env python3",
      "import sys",
      "a = sys.argv[1:]",
      "assert a[:2] == ['-m', 'piper'], a",
      "open(a[a.index('-f') + 1], 'w').write('wav by ' + a[a.index('-m', 2) + 1].split('/')[-1])",
    ].join("\n"));
    chmodSync(python, 0o755);
    writeFileSync(join(home, "venv/bin/piper"), "");
    writeFileSync(join(home, "voices/id_ID-news_tts-medium.onnx"), "a voice");
    writeFileSync(join(work, "script.txt"), "Halo, ini percobaan.");
    // A PATH that holds Python and nothing else, so that the machine in the test has no ffmpeg.
    mkdirSync(join(work, "bin"));
    const real = (process.env.PATH ?? "").split(":").map((folder) => join(folder, "python3")).find((file) => existsSync(file));
    symlinkSync(real ?? "/usr/bin/python3", join(work, "bin/python3"));
  });

  afterAll(() => rmSync(work, { recursive: true, force: true }));

  // No ffmpeg on the PATH given: what the local voice writes is then the .wav, and said so by its name.
  const run = (args: string[], meminfo = plenty()) => runScript(helper, ["--home", home, "--meminfo", meminfo, ...args], { PATH: join(work, "bin") });

  test("check says what is set up and whether the local voice can run, with the numbers", async () => {
    const roomy = await run(["check"]);
    expect(roomy.out).toContain("memory available: 4000 MB");
    expect(roomy.out).toContain("online voices: set up (they need the internet, and the text is sent to the service)");
    expect(roomy.out).toContain("local voice: set up, can run here");
    expect(roomy.out).toContain("local voices here: id_ID-news_tts-medium");
    const small = await run(["check"], short());
    expect(small.out).toContain("local voice: set up, not here: 200 MB of memory available, and the local voice needs 500. Use the online voices, or another machine");
  });

  test("the online voices of a language are listed, and an online voice writes the file and names itself", async () => {
    const listed = await run(["voices", "online", "--lang", "id"]);
    expect(listed.out).toBe("id-ID-ArdiNeural  Male\nid-ID-GadisNeural  Female\n");
    expect((await run(["voices", "online", "--lang", "zz"])).out).toContain("no online voice for the language `zz`");
    const out = join(work, "out/gadis.mp3");
    const got = await run(["say", "online", "--voice", "id-ID-GadisNeural", "--text-file", join(work, "script.txt"), "--out", out]);
    expect(got.out).toBe(`wrote ${out} (46 bytes), online voice id-ID-GadisNeural\n`);
    expect(readFileSync(out, "utf8")).toBe("mp3 by id-ID-GadisNeural: Halo, ini percobaan.");
    // A small machine still makes an online voice: nothing of it runs here.
    expect((await run(["say", "online", "--voice", "id-ID-ArdiNeural", "--text-file", join(work, "script.txt"), "--out", join(work, "out/ardi.mp3")], short())).code).toBe(0);
  });

  test("the local voice is refused on a machine too small for it, before anything is started", async () => {
    const out = join(work, "out/small.mp3");
    const got = await run(["say", "local", "--voice", "id_ID-news_tts-medium", "--text-file", join(work, "script.txt"), "--out", out], short());
    expect(got).toEqual({ code: 2, out: "the local voice is not here: 200 MB of memory available, and the local voice needs 500. Use the online voices, or another machine\n" });
    expect(existsSync(out)).toBe(false);
    const setup = await run(["setup", "local", "--voice", "id_ID-news_tts-medium"], short());
    expect(setup.code).toBe(2);
    expect(setup.out).toContain("the local voice is not here: 200 MB of memory available");
  });

  test("the local voice writes the file where the machine has room, as .wav where there is no ffmpeg", async () => {
    const got = await run(["say", "local", "--voice", "id_ID-news_tts-medium", "--text-file", join(work, "script.txt"), "--out", join(work, "out/local.mp3")]);
    const wav = join(work, "out/local.wav");
    expect(got.out).toBe(`wrote ${wav} (33 bytes), local voice id_ID-news_tts-medium\n`);
    expect(readFileSync(wav, "utf8")).toBe("wav by id_ID-news_tts-medium.onnx");
    const missing = await run(["say", "local", "--voice", "en_US-none-low", "--text-file", join(work, "script.txt"), "--out", join(work, "out/none.wav")]);
    expect(missing.out).toContain("the voice en_US-none-low is not in");
  });

  test("a way not set up, an empty text and a program that fails are each said in one line", async () => {
    const empty = join(work, "empty-home");
    const unset = await runScript(helper, ["--home", empty, "say", "online", "--voice", "x", "--text-file", join(work, "script.txt"), "--out", join(work, "out/x.mp3")], { PATH: join(work, "bin") });
    expect(unset).toEqual({ code: 2, out: `the online voices are not set up in ${empty}: run \`setup online\` first\n` });
    writeFileSync(join(work, "blank.txt"), "  \n");
    expect((await run(["say", "online", "--voice", "id-ID-ArdiNeural", "--text-file", join(work, "blank.txt"), "--out", join(work, "out/b.mp3")])).out).toContain("no text to read in");
    const failed = await run(["say", "online", "--voice", "xx-none", "--text-file", join(work, "script.txt"), "--out", join(work, "out/f.mp3")]);
    expect(failed).toEqual({ code: 2, out: "the online voice failed (exit 1): No audio was received\n" });
  });
});

describe("references/elevenlabs.md, the two scripts as an agent builds them from it", () => {
  const words = voiceOver.replace(/\s+/g, " ");
  const KEY = "sk_test_0123456789abcdefghij";
  const AUDIO = Buffer.from("not a real voice: forty-seven bytes of a file...");
  /** What the service answered on the day to a request with no key. */
  const REFUSED = { detail: { type: "authentication_error", code: "unauthorized", message: "Neither authorization header nor xi-api-key received, please provide one.", status: "needs_authorization" } };
  let server: Server;
  let base = "";
  let work = "";
  const asked: { method: string; path: string; key: string; authorization: string; body: string }[] = [];

  /** The reference's Python, in the order it is written: the voices' lines, the voice's lines, the voice's arguments. */
  const blocks = [...voiceOver.matchAll(/```python\n([\s\S]*?)```/g)].map((found) => found[1] ?? "");

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "api-calls-voice-"));
    server = createServer((req, res) => {
      let sent = "";
      req.on("data", (chunk) => (sent += chunk));
      req.on("end", () => {
        const path = req.url ?? "";
        const key = String(req.headers["xi-api-key"] ?? "");
        asked.push({ method: req.method ?? "", path, key, authorization: String(req.headers.authorization ?? ""), body: sent });
        const json = (status: number, value: unknown) => {
          res.writeHead(status, { "Content-Type": "application/json" });
          res.end(JSON.stringify(value));
        };
        // The key is read from the one header the service reads it from.
        if (key !== KEY) return json(401, REFUSED);
        if (req.method === "GET" && path.startsWith("/v2/voices?")) {
          return json(200, {
            voices: [
              { voice_id: "voice_a1", name: "Sari", category: "premade", labels: { language: "id" }, preview_url: `${base}/sari.mp3` },
              { voice_id: "voice_b2", name: "Budi", category: "cloned", labels: {} },
            ],
            has_more: false,
            total_count: 2,
            next_page_token: null,
          });
        }
        if (req.method === "POST" && path.startsWith("/v1/text-to-speech/voice_a1")) {
          res.writeHead(200, { "Content-Type": "audio/mpeg" });
          return res.end(AUDIO);
        }
        return json(404, { detail: { status: "voice_not_found" } });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });

  afterAll(() => {
    server.close();
    rmSync(work, { recursive: true, force: true });
  });

  /**
   * The template with the reference's lines in place of its own, as the reference says where: from `# FILL IN` down to
   * the end of `file_from()`, and the arguments under the line of `--shape`. Only the service's host is the stand-in's.
   */
  function built(name: string, lines: string, args = ""): string {
    const from = template.indexOf("# FILL IN");
    const to = template.indexOf("# ── What a call needs");
    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    let text = `${template.slice(0, from)}${lines}\n\n${template.slice(to)}`;
    const real = 'URL = "https://api.elevenlabs.io/';
    expect(text).toContain(real);
    text = text.replace(real, `URL = "${base}/`);
    if (args) {
      const shape = text.split("\n").find((line) => line.includes('parser.add_argument("--shape"')) ?? "";
      expect(shape).not.toBe("");
      text = text.replace(shape, `${shape}\n${args.trimEnd()}`);
    }
    const file = join(work, `voice-${name}.py`);
    writeFileSync(file, text);
    return file;
  }

  const run = (file: string, args: string[], key = KEY) => runScript(file, args, { ELEVENLABS_API_KEY: key });

  test("it is one service on one day, and says so: the service is the person's, and the pages are read again", () => {
    expect(words).toContain("on ElevenLabs, from its own pages as they read on 8 December 2026.");
    expect(words).toContain("It shows the way on one service and recommends none: the service is the one the person names or already pays for (step 1)");
    expect(words).toContain("Every address, name and number below is that day's, so read the pages again before the first call.");
    // Two of the service's own pages gave one model two limits that day: the number is asked of the service.
    expect(words).toContain("So ask the service. `GET https://api.elevenlabs.io/v1/models` with the key answers each model's `maximum_text_length_per_request`.");
    expect(blocks.length).toBe(3);
    // Each script's REFERENCE is a page the table at the top names.
    for (const lines of blocks.slice(0, 2)) {
      const page = /REFERENCE = "([^"]+)"/.exec(lines)?.[1] ?? "";
      expect(page).not.toBe("");
      expect(voiceOver.slice(0, voiceOver.indexOf("## 2. The key"))).toContain(`\`${page}\``);
    }
  });

  test("the key is the person's to make, held to what the job needs, and no command makes an account for them", () => {
    expect(words).toContain("sends it as `/secret set elevenlabs_api_key <key>`. A command has it as `$ELEVENLABS_API_KEY`.");
    expect(words).toContain("a key can be held to the endpoints it needs and to a number of credits. Tell them so when you ask for it");
    expect(words).toContain("Do not run it. The account and the key are the person's to make.");
  });

  test("the voices are listed to a file, a line each with its id, by the word asked for", async () => {
    const out = join(work, "voices.txt");
    const got = await run(built("voices", blocks[0] ?? ""), ["anak muda", "--out", out]);
    expect(got.code).toBe(0);
    expect(readFileSync(out, "utf8")).toBe("voice_a1  Sari  premade  {'language': 'id'}\nvoice_b2  Budi  cloned  {}");
    const sent = asked.findLast((one) => one.path.startsWith("/v2/voices"));
    expect(sent).toMatchObject({ method: "GET", path: "/v2/voices?page_size=100&search=anak%20muda", key: KEY, authorization: "" });
  });

  test("the voice is made by the voice's id in the address, the key in the service's own header, and written as it came", async () => {
    const out = join(work, "voice-over.mp3");
    const file = built("voice", blocks[1] ?? "", blocks[2] ?? "");
    const got = await run(file, ["Halo, ini percobaan.", "--voice", "voice_a1", "--out", out]);
    expect(got).toEqual({ code: 0, out: `wrote ${out} (${AUDIO.length} bytes)\n` });
    expect(readFileSync(out).equals(AUDIO)).toBe(true);
    const sent = asked.findLast((one) => one.method === "POST");
    expect(sent).toMatchObject({ path: "/v1/text-to-speech/voice_a1?output_format=mp3_44100_128", key: KEY, authorization: "" });
    expect(JSON.parse(sent?.body ?? "{}")).toEqual({ text: "Halo, ini percobaan.", model_id: "eleven_multilingual_v2" });

    // The model is an argument, and `--shape` is a call that says the answer is the file.
    const shape = await run(file, ["Halo.", "--voice", "voice_a1", "--model", "eleven_flash_v2_5", "--shape"]);
    expect(shape.out).toBe(`not JSON: audio/mpeg, ${AUDIO.length} bytes (the file itself, most likely)\n`);
    expect(JSON.parse(asked.findLast((one) => one.method === "POST")?.body ?? "{}").model_id).toBe("eleven_flash_v2_5");
    expect(words).toContain("It is a call like the other and is charged for its characters, so give it a few words.");
  });

  test("a key the service does not know is its own refusal, printed as it came and with no key in it", async () => {
    const got = await run(built("refused", blocks[1] ?? "", blocks[2] ?? ""), ["Halo.", "--voice", "voice_a1", "--out", join(work, "no.mp3")], "sk_wrong_0123456789abcdefghij");
    expect(got.code).toBe(2);
    expect(got.out).toBe(`the service answered HTTP 401: ${JSON.stringify(REFUSED)}\n`);
    expect(words).toContain('`{"detail":{"type":"authentication_error","code":"unauthorized","message":"…"}}`');
  });
});
