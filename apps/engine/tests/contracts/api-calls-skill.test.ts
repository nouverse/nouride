/**
 * What the shipped `api-calls` skill holds an agent to when no tool of its own makes a picture, a video, a voice or a
 * song: a tool it has comes first, the service's own reference before its memory, the key as a secret, the call as a
 * script, and a skill of its own for next time. A skill is read by a model, so these are the words that carry each
 * rule; and its script template is run here as an agent would fill it in, against a service that answers in each shape.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFrontmatter } from "@nouride/persona";

const dir = join(import.meta.dir, "../../../../content/skills/api-calls");
const source = readFileSync(join(dir, "SKILL.md"), "utf8");
// As one line: where Markdown wraps a sentence is not part of what it says.
const skill = source.replace(/\s+/g, " ");
const template = readFileSync(join(dir, "scripts/call_template.py"), "utf8");

/** A script run as an agent runs one: `python3`, the key in the environment under its secret's name, nothing else. */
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
  test("its description brings an agent here before its first call and before it says it cannot make one, and lets one with its own tool pass", () => {
    const description = parseFrontmatter(source).fields.description ?? "";
    // An agent handed a service's reference and its key can make the call without this file, and then keeps nothing.
    expect(description).toContain("Read it before your first call to such a service, which it keeps as a script and a skill of its own");
    expect(description).toContain("and before you say you cannot make a picture, a video, a voice or music");
    expect(description).toContain("or cannot reach a service that has an API");
    expect(description).toContain("skip it where a tool of your own does it");
  });

  test("a tool of its own comes first, then a skill made earlier: the setup is the last of three", () => {
    const own = skill.indexOf("1. **A tool of your own that makes it.**");
    const earlier = skill.indexOf("2. **A skill made for it earlier.**");
    const setup = skill.indexOf("3. **Neither:** set it up");
    expect(own).toBeGreaterThan(-1);
    expect(earlier).toBeGreaterThan(own);
    expect(setup).toBeGreaterThan(earlier);
    expect(skill).toContain("Use it, and nothing below is needed.");
    expect(skill).toContain("Stop at the first that fits:");
    // An agent with no tool that writes a skill finds its earlier script by where it was kept.
    expect(skill).toContain("and in `<private>/apis/` for a script kept there");
  });

  test("the job is three things in the one turn: what was asked for, the call kept as a script, and a skill that carries it", () => {
    expect(skill).toContain("**The job is three things**, all in the turn that first makes the call and before you answer:");
    expect(skill).toContain("2. the call is a script kept in your own folder, `<private>/apis/`, and not a command typed once (a `curl`, a `python3 - <<EOF`): what is typed is gone with this conversation;");
    expect(skill).toContain("3. a skill of its own carries that script (step 4), which is how your next conversation makes the next one with one command");
  });

  test("the service's own docs and spec are read first: before the key is asked for, and before a line of the script", () => {
    const research = source.indexOf("## 1. Research first: the service's own docs and its spec");
    expect(research).toBeGreaterThan(-1);
    expect(source.indexOf("## 2. The key is a secret")).toBeGreaterThan(research);
    // Said with the job at the top as well: what a model does of this file is what its first screen holds.
    expect(skill.indexOf("**It starts at the service's own docs, opened and read** (step 1)")).toBeGreaterThan(skill.indexOf("**The job is three things**"));
    expect(skill.indexOf("**It starts at the service's own docs, opened and read** (step 1)")).toBeLessThan(skill.indexOf("## 0. Is there a way already?"));
    expect(skill).toContain("the address, the key's header and the model's name are taken from that page, not from a line of a search result and not from memory.");
    expect(skill).toContain("This comes before the key is asked for and before a line of the script.");
    expect(skill).toContain("What the docs say decides which key the person makes, what a call costs, and whether the service does the job at all.");
    // A real run searched four times and opened no page: it took an older model's name and put the key in the address.
    expect(skill).toContain('`web_search` (the service\'s name with "API reference") only finds the page: open it with `web_fetch`, or with `curl` where you have no such tool, and read it before the first request.');
    expect(skill).toContain("What a search result shows of a page is a line or two, and as often an older model's.");
    expect(skill).toContain("- **the reference page of this one call**, with its example as plain HTTP (the `curl` one)");
    expect(skill).toContain("- **its spec, where it publishes one**: an OpenAPI file has every address, field and answer exactly.");
    expect(skill).toContain("or list their pages in an `llms.txt`");
    expect(skill).toContain("- **its pages on keys and on pricing.**");
    expect(skill).toContain("Another site's tutorial, or a search result's summary, is not the reference: it may be a year old.");
  });

  test("the address, the key's header and the model's name come from the service's reference, never from memory", () => {
    expect(skill).toContain("Take these from it, never from memory, and keep them as you read, because step 4 writes them into the skill:");
    expect(skill).toContain("and any other header the call requires (a version, a date);");
    expect(skill).toContain("- **the fields of the request**: the ones it requires, and the ones a person will want to change;");
    expect(skill).toContain("**the exact name of the model or the voice.** These change every few months, and the one you remember is likely gone");
    expect(skill).toContain("If they name none, find two or three with `web_search`, say what each costs from its own pricing page");
    expect(skill).toContain("The key and the bill are theirs.");
  });

  test("the key is a secret by name: sent in the chat or the dashboard, and written nowhere else", () => {
    expect(skill).toContain("`/secret set example_api_key <key>` in the chat, or add it on the dashboard's Secrets page");
    expect(skill).toContain("it reaches you as a `$TMP_SECRET_…` handle: keep it with `secret_save` under that name");
    expect(skill).toContain("From then on every command of yours has it as `$EXAMPLE_API_KEY`.");
    // An agent on a coding CLI tried the call in the turn that kept the key, from its own shell, where the variable was
    // empty until its next turn.
    expect(skill).toContain("On a coding CLI that is your own shell from your next turn on; in the turn that kept it, and for a key the person keeps for some commands only, the command goes through Nouride's `exec`, which hands it at once.");
    expect(skill).toContain("It goes nowhere else: not written into a command, a script, a file, a skill or a reply.");
  });

  test("what a call costs is said once, before the first that is charged, and never asked again", () => {
    expect(skill).toContain("Say once, before the first call that is charged, what one call costs by the service's own page and that it goes on their key.");
    expect(skill).toContain("Then go on: you do not ask again for each call.");
  });

  test("the call is a script from the first try, looked at by its shape before a file is written", () => {
    expect(source).toContain("mkdir -p <private>/apis && cp API/scripts/call_template.py <private>/apis/example-image.py");
    expect(source).toContain('python3 <private>/apis/example-image.py "a red bicycle on a beach" --shape');
    expect(skill).toContain("a picture as text is a megabyte in your conversation otherwise");
    expect(skill).toContain("you look at it (`read` shows you a picture) to see that it is what was asked for");
  });

  test("it becomes a skill of its own, which carries the script: that is what the next conversation finds, and no memory line", () => {
    expect(skill).toContain("A skill is in your SKILLS list in every conversation, so that is where it goes, in the same turn the script first made the file: `skill_create`");
    // The skill tools reach a model as one entry: a file that names only the tool reads as one it does not hold.
    expect(skill).toContain("(where your skill tools are one `skill` entry, its `create` action)");
    expect(skill).toContain("**name**: the job, not the service (`image-generation`)");
    expect(skill).toContain('**description**: starts with "Use when"');
    expect(skill).toContain("the secret's name (never its value)");
    expect(skill).toContain("**files**: the script, as `scripts/<name>.py`, so that the skill carries it.");
    // A docs page's address is what the skill is asked to keep: only an account or an IP is refused in a body.
    expect(skill).toContain("An email address, or a machine's address as numbers (an IP), in the body is refused: leave them out. A page's address is not one of those.");
    expect(skill).not.toContain("memory_write");
  });

  test("the skill it writes keeps the reference: the docs' address and the day, the endpoint, the key's header, the model, the fields and the answer's shape", () => {
    expect(skill).toContain("- **the reference, in the body too**, as you read it in step 1:");
    expect(skill).toContain("the address of the docs page, and of the spec where there is one, with the day you read them;");
    expect(skill).toContain("the call's method and address; the header that carries the key and any other it requires; the model's or the voice's name; the fields the request takes; the shape the answer came in.");
    expect(skill).toContain("It is what your next conversation knows the service by, and where it looks first on the day the call stops working;");
    expect(skill).toContain("read the reference again at the address the skill keeps, then fix the script and the skill, not only this run.");
    // An agent with no tool that writes a skill keeps the reference in the script it keeps.
    expect(skill).toContain("the first of them `REFERENCE`, the address of the page you read");
    expect(skill).toContain("keep the script where it is, with its `REFERENCE` line filled in, and tell the person its path and its command.");
  });

  test("it is for any service with an API, not only for making things: data, a person's platforms, what is rented by API", () => {
    expect(skill).toContain("- **data**: prices, rates, weather, a store's orders, a tracker's tickets, a sheet's rows, read or written;");
    expect(skill).toContain("- **a platform the person uses**: a message posted to their channel, a record added to their CRM, a file put in their storage;");
    expect(skill).toContain("a remote browser (the `browser-automation` skill's step 9)");
    expect(skill).toContain("Show the person what will go, to where, before the first one; a routine they turned on is not asked again.");
    expect(skill).toContain("Where the reference has an idempotency key, send one, so that a retry is not a second post");
    expect(skill).toContain("that address often holds the key: keep it in a variable of the command that uses it, never printed");
  });

  test("a slow job is run once: a second run is charged again", () => {
    expect(skill).toContain("Run it once: a second run is a second job, charged again.");
    expect(skill).toContain("Tell the person it has started and about how long the reference says it takes");
  });

  test("it names no service and no model of anybody's", () => {
    // What a generator is called and which is good changes by the month: the skill teaches the way, and the reference
    // of the day names the rest.
    expect(source).not.toMatch(/openai|gemini|google|elevenlabs|suno|stability|midjourney|replicate|anthropic|dall|imagen|veo\b/i);
  });

  test("a voice reading a text is the voice-over skill's first, which sends here only what needs a key", () => {
    const first = skill.indexOf("For a voice reading a text, read the `voice-over` skill first: it sends here only what needs a key.");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(skill.indexOf("**The job is three things**"));
    expect(skill).toContain("The `voice-over` skill has both calls a voice-over takes, the list of voices and the voice, filled in for one service.");
    // The job's own name is that skill's: the one an agent makes for a call is not looked for under it.
    expect(skill).not.toContain("`voice-over`),");
  });
});

describe("call_template.py, filled in as an agent fills it in", () => {
  const KEY = "sk-test-0123456789abcdefghij";
  // 48 bytes: a multiple of three, so its base64 has no padding and four of them in a row decode as four.
  const PICTURE = Buffer.from("not a real picture: forty-eight bytes of a file.");
  let server: Server;
  let base = "";
  let work = "";
  /** What the stand-in service was sent, newest last. */
  const asked: { method: string; path: string; authorization: string; body: string }[] = [];
  let jobAsks = 0;

  const body = (req: IncomingMessage) =>
    new Promise<string>((resolve) => {
      let text = "";
      req.on("data", (chunk) => (text += chunk));
      req.on("end", () => resolve(text));
    });

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "api-calls-"));
    server = createServer(async (req, res) => {
      const path = req.url ?? "";
      asked.push({ method: req.method ?? "", path, authorization: String(req.headers.authorization ?? ""), body: await body(req) });
      const json = (status: number, value: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(value));
      };
      if (path === "/base64") return json(200, { created: 1, data: [{ b64_json: PICTURE.toString("base64").repeat(4) }] });
      if (path === "/address") return json(200, { data: [{ url: `${base}/file.png` }] });
      if (path === "/file.png" || path === "/bytes") {
        res.writeHead(200, { "Content-Type": "audio/mpeg" });
        return res.end(PICTURE);
      }
      if (path === "/job") return json(200, { id: "job_1", status: "queued" });
      if (path === "/job/job_1") return json(200, ++jobAsks < 3 ? { status: "running" } : { status: "succeeded", output: { url: `${base}/file.png` } });
      if (path === "/never") return json(200, { id: "job_2" });
      if (path === "/never/job_2") return json(200, { status: "running" });
      if (path === "/refused") return json(401, { error: { message: `Incorrect API key provided: ${req.headers.authorization}` } });
      if (path === "/slow-down") return json(429, { error: "rate limit" }, { "Retry-After": "7" });
      if (path === "/other") return json(200, { result: { images: ["x"] } });
      return json(404, { error: "no such address" });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });

  afterAll(() => {
    server.close();
    rmSync(work, { recursive: true, force: true });
  });

  /** The template with its address filled in and, for a shape other than the first, that shape's lines kept. */
  function filled(name: string, path: string, keep = 1): string {
    let text = template.replace('URL = "https://api.example.com/v1/images"', `URL = "${base}${path}"`);
    expect(text).not.toBe(template);
    if (keep !== 1) {
      const from = text.indexOf("    # 1. The file as base64 text inside JSON.");
      const to = text.indexOf("# ── What a call needs");
      const shapes = text.slice(from, to).split(/\n\s*\n/).filter((block) => block.trim().startsWith("#"));
      const kept = (shapes.find((block) => block.trim().startsWith(`# ${keep}.`)) ?? "").split("\n").slice(1).map((line) => line.replace(/^ {4}# /, "    "));
      expect(kept.length).toBeGreaterThan(0);
      text = `${text.slice(0, from)}${kept.join("\n")}\n\n\n${text.slice(to)}`.replace("every=5, limit=900", "every=0.05, limit=0.3");
    }
    // Never the bare name: a `base64.py` beside the script is the module Python imports in the standard one's place.
    const file = join(work, `call-${name}.py`);
    writeFileSync(file, text);
    return file;
  }

  const run = (file: string, args: string[], key: string | null = KEY) => runScript(file, args, key ? { EXAMPLE_API_KEY: key } : {});

  test("--shape shows what came back with the long text shortened, and writes nothing", async () => {
    const got = await run(filled("shape", "/base64"), ["a red bicycle", "--shape"]);
    expect(got.code).toBe(0);
    expect(got.out).toContain('"b64_json": "<text, ');
    expect(got.out).toContain('"created": 1');
    expect(got.out.length).toBeLessThan(400);
  });

  test("the file in the answer as base64 is written, with the key in a header and in nothing printed", async () => {
    const out = join(work, "one.png");
    const got = await run(filled("base64", "/base64"), ["a red bicycle", "--out", out]);
    expect(got).toEqual({ code: 0, out: `wrote ${out} (${(PICTURE.length * 4).toLocaleString("en-US")} bytes)\n` });
    expect(readFileSync(out).subarray(0, PICTURE.length).equals(PICTURE)).toBe(true);
    const sent = asked.findLast((one) => one.path === "/base64");
    expect(sent?.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(sent?.body ?? "{}")).toEqual({ model: "example-image-1", prompt: "a red bicycle" });
  });

  test("an address in the answer is fetched at once, and an answer that is the file is written as it is", async () => {
    const byAddress = join(work, "two.png");
    expect((await run(filled("address", "/address", 2), ["x", "--out", byAddress])).code).toBe(0);
    expect(readFileSync(byAddress).equals(PICTURE)).toBe(true);
    const asIs = join(work, "three.mp3");
    expect((await run(filled("bytes", "/bytes", 3), ["x", "--out", asIs])).code).toBe(0);
    expect(readFileSync(asIs).equals(PICTURE)).toBe(true);
    expect((await run(filled("bytes-shape", "/bytes", 3), ["x", "--shape"])).out).toContain("not JSON: audio/mpeg");
  });

  test("a job is asked after until it is done, then its file fetched; one that never ends stops at its limit", async () => {
    const out = join(work, "four.mp4");
    const got = await run(filled("job", "/job", 4), ["x", "--out", out]);
    expect(got.code).toBe(0);
    expect(jobAsks).toBe(3);
    expect(readFileSync(out).equals(PICTURE)).toBe(true);
    const never = await run(filled("never", "/never", 4), ["x", "--out", join(work, "five.mp4")]);
    expect(never.code).toBe(2);
    expect(never.out).toContain("the job was not done after 0.3 s: it may still finish at the service. Nothing was written");
  });

  test("an error is the service's own words with the key taken out; a wait is said as the service gave it", async () => {
    const refused = await run(filled("refused", "/refused"), ["x", "--out", join(work, "no.png")]);
    expect(refused.code).toBe(2);
    expect(refused.out).toContain("the service answered HTTP 401");
    expect(refused.out).toContain("Incorrect API key provided: Bearer <key>");
    expect(refused.out).not.toContain(KEY);
    const slow = await run(filled("slow", "/slow-down"), ["x", "--out", join(work, "no.png")]);
    expect(slow.out).toContain("the service answered HTTP 429 (try again in 7 s)");
  });

  test("with no key it says which secret to send and how, and asks the service nothing", async () => {
    const before = asked.length;
    const got = await run(filled("no-key", "/base64"), ["x", "--out", join(work, "no.png")], null);
    expect(got.code).toBe(2);
    expect(got.out).toContain("no key: $EXAMPLE_API_KEY is not set. The person keeps it with `/secret set example_api_key <key>` in the chat, or on the dashboard's Secrets page");
    expect(asked.length).toBe(before);
  });

  test("an answer shaped another way names the keys it does hold, so the next look is at the reference", async () => {
    const got = await run(filled("other", "/other"), ["x", "--out", join(work, "no.png")]);
    expect(got.code).toBe(2);
    expect(got.out).toContain("the answer has no `data.0.b64_json`: it holds ['result']. Read the reference again for what this call returns: https://docs.example.com/api/images\n");
  });

  test("a request the service no longer takes is answered with the reference's address; a refused key is not", async () => {
    const gone = await run(filled("gone", "/retired"), ["x", "--out", join(work, "no.png")]);
    expect(gone.code).toBe(2);
    expect(gone.out).toBe('the service answered HTTP 404: {"error":"no such address"}. The reference: https://docs.example.com/api/images\n');
    const refused = await run(filled("refused-again", "/refused"), ["x", "--out", join(work, "no.png")]);
    expect(refused.out).not.toContain("The reference:");
  });
});
