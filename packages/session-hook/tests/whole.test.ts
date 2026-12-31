/**
 * The script and the program for real, on a made-up computer (`computer.ts`): the line a person copies, run by a shell,
 * and after it the app's own calls, by the settings it left behind.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_COMMAND } from "@nouride/shared";
import { HOOK_APPS, OVER } from "../src/apps.ts";
import { appOf, Computer, StandIn, which } from "./computer.ts";
import { eventually } from "./wait.ts";

// Each starts dozens of programs, one after another, on a machine that may be busy with others.
setDefaultTimeout(30_000);

const KEY = `nmcs_${"k3y".repeat(14)}`;
const TOKEN = `ghp_${"a1B2c3D4e5F6".repeat(3)}`;
const claude = appOf("claude-code");
const codex = appOf("codex");
const node = which("node");
const BUN = { bun: process.execPath };

const open: { gone: () => unknown }[] = [];
afterEach(async () => {
  for (const one of open.splice(0)) await one.gone();
});
async function pair(js: Record<string, string> = BUN): Promise<[Computer, StandIn]> {
  const [computer, nouride] = [new Computer(js), await new StandIn().up()];
  open.push(computer, { gone: () => nouride.down() });
  return [computer, nouride];
}
const mode = (file: string) => (statSync(file).mode & 0o777).toString(8);
const read = (file: string) => readFileSync(file, "utf8");

/**
 * Another program's hooks and settings, written by hand and by nobody's rules: a script of the person's own that is called
 * as ours is, our hook of another computer that has the same settings, and an event with nothing at it.
 */
const THEIRS = `{
    "model" : "opus",  "permissions": {"allow":["Bash(ls:*)"]},
\t"hooks": {
        "Stop": [ { "hooks": [ { "type": "command", "command": "say \\"done\\"" }, {"type":"command","command":"sh ~/projects/nouride/hook.sh lint"} ] } ],
        "PreToolUse": [
            {"matcher":"Bash","hooks":[{"type":"command","command":"~/bin/check.sh"}]}
        ],
        "SessionEnd":[ ],
        "SessionStart": [{"hooks":[{"type":"command","command":"test -f '/home/other/.claude/nouride/hook.sh' && sh '/home/other/.claude/nouride/hook.sh' start; true","timeout":10}]}]
    }
}`;

describe.each([
  ["Node.js", node ? { node } : null],
  ["Bun", BUN],
] as const)("under %s", (_, js) => {
  for (const app of HOOK_APPS) {
    test.skipIf(!js)(`a session of ${app.name} is saved, with no secret in it, and starts with what is remembered`, async () => {
      const [computer, nouride] = await pair(js!);
      const profile = computer.profile(app.folder);
      const put = await computer.run(nouride.command(app, KEY));
      expect([put.code, put.err]).toEqual([0, ""]);
      expect(put.out).toContain(`${app.name} saves its sessions to Nouride from its next one on.`);
      expect(put.out).toContain(profile);
      for (const line of app.then) expect(put.out).toContain(line);
      expect(put.out).not.toContain(KEY);
      expect(read(join(profile, app.file))).not.toContain(KEY);
      expect(readdirSync(computer.env.TMPDIR!)).toEqual([]);

      const said = (event: string, told: object) => computer.calls(app, profile, event, { session_id: "5d1f", ...told });
      const [start] = await said("SessionStart", { source: "startup" });
      expect(JSON.parse(start!.out)).toEqual({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "What is remembered." } });
      for (const [event, told] of [["UserPromptSubmit", { prompt: `Clone it with ${TOKEN}` }], ["Stop", { last_assistant_message: "Cloned.", stop_hook_active: false }], ["SessionEnd", { reason: "other" }]] as const) {
        const [ran] = await said(event, told);
        expect([event, ran!.code, ran!.out, ran!.err]).toEqual([event, 0, "", ""]);
      }
      await eventually(() => nouride.saves.length === 1);
      expect(nouride.saves[0]).toMatchObject({ session: "5d1f", turns: [{ role: "user", text: "Clone it with [redacted:api-key]" }, { role: "assistant", text: "Cloned." }] });
      expect(nouride.asked.map(({ what, key }) => [what, key])).toEqual([["opening", `Bearer ${KEY}`], ["opening", `Bearer ${KEY}`], ["save", `Bearer ${KEY}`]]);

      const ours = join(profile, "nouride");
      expect([mode(ours), mode(join(ours, "sessions")), mode(join(profile, app.file))]).toEqual(["700", "700", "600"]);
      for (const file of ["hook.mjs", "hook.sh", "hook.json", "key", "sessions/5d1f.jsonl"]) expect([file, mode(join(ours, file))]).toEqual([file, "600"]);
      expect(read(join(ours, "sessions", "5d1f.jsonl"))).not.toContain(TOKEN);
      const calledWith = read(join(computer.home, "curl-called-with"));
      expect(calledWith).toContain("?hook=save");
      expect(calledWith).not.toContain(KEY);
    });
  }
});

describe("the other hooks of an app", () => {
  const cases: [string, (computer: Computer, nouride: StandIn, profile: string) => Promise<unknown>][] = [
    ["the line on the page", (computer, nouride) => computer.run(nouride.command(claude, "remove"))],
    ["the line it ended with", (computer, _, profile) => computer.run(`sh ${profile}/nouride/hook.sh remove`)],
    ["the switch, at its next session", async (computer, nouride, profile) => {
      nouride.answer = () => ({ status: 410, body: JSON.stringify({ nouride: OVER }) });
      return (await computer.calls(claude, profile, "SessionStart", { session_id: "a", source: "startup" })).at(-1);
    }],
    ["the switch, as it sends", async (computer, nouride, profile) => {
      for (const [event, told] of [["UserPromptSubmit", { prompt: "a" }], ["Stop", { last_assistant_message: "b" }]] as const) await computer.calls(claude, profile, event, { session_id: "a", ...told });
      nouride.answer = () => ({ status: 410, body: JSON.stringify({ nouride: OVER }) });
      return (await computer.calls(claude, profile, "SessionEnd", { session_id: "a" })).at(-1);
    }],
  ];
  test.each(cases)("are what they were, byte for byte, once ours are taken out by %s", async (_, takesOut) => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    const settings = join(profile, claude.file);
    writeFileSync(settings, THEIRS, { mode: 0o644 });
    writeFileSync(join(profile, "CLAUDE.md"), "mine");
    await computer.run(nouride.command(claude, KEY));
    await computer.run(nouride.command(claude, `${KEY}2`));
    const during = JSON.parse(read(settings)) as { hooks: Record<string, unknown[]>; model: string };
    expect(Object.entries(during.hooks).map(([event, groups]) => [event, groups.length])).toEqual([["Stop", 2], ["PreToolUse", 1], ["SessionEnd", 1], ["SessionStart", 2], ["UserPromptSubmit", 1]]);
    expect(read(settings)).toStartWith(THEIRS.slice(0, THEIRS.indexOf('"Stop"')));
    expect(read(join(profile, "nouride", "key"))).toContain(`${KEY}2`);

    expect(await takesOut(computer, nouride, profile)).toMatchObject({ code: 0, err: "" });
    await eventually(() => !existsSync(join(profile, "nouride")));
    expect(read(settings)).toBe(THEIRS);
    expect(mode(settings)).toBe("644");
    expect(readdirSync(profile).sort()).toEqual(["CLAUDE.md", claude.file]);
  });

  test("go with the file where there was none before ours", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(codex.folder);
    await computer.run(nouride.command(codex, KEY));
    await computer.run(nouride.command(codex, KEY));
    const out = await computer.run(nouride.command(codex, "remove"));
    expect(out.out).toBe(`Taken out of ${profile}. Its sessions are saved no more.\n`);
    expect(readdirSync(profile)).toEqual([]);
    expect((await computer.run(nouride.command(codex, "remove"))).out).toBe(`There is nothing of Nouride in ${profile}.\n`);
  });

  test("have a file of their own, though it says nothing", async () => {
    const [computer, nouride] = await pair();
    const settings = join(computer.profile(claude.folder), claude.file);
    for (const [text, after] of [["{ }", "{}"], ['{"hooks":{ }}'], ['{\n  "hooks": {\n  }\n}\n'], ['{"hooks": {"Stop": [\n]}, "model": "opus"}']] as const) {
      writeFileSync(settings, text);
      await computer.run(nouride.command(claude, KEY));
      await computer.run(nouride.command(claude, `${KEY}2`));
      expect(Object.keys((JSON.parse(read(settings)) as { hooks: object }).hooks)).toHaveLength(4);
      await computer.run(nouride.command(claude, "remove"));
      expect(read(settings)).toBe(after ?? text);
    }
  });

  test("still run where our folder was thrown away by hand", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    rmSync(join(profile, "nouride"), { recursive: true });
    expect(await computer.calls(claude, profile, "Stop", { session_id: "a", last_assistant_message: "b" })).toMatchObject([{ code: 0, out: "", err: "" }]);
    await computer.run(nouride.command(claude, "remove"));
    expect(JSON.parse(read(join(profile, claude.file)))).toEqual({});
  });
});

describe("the profile", () => {
  test("is the one the command is run for, wherever that is, and no other", async () => {
    const [computer, nouride] = await pair();
    const [own, client] = [computer.profile(".claude"), computer.profile("it's \"the\" client's $HOME `x`")];
    const env = { [claude.variable]: client };
    expect((await computer.run(nouride.command(claude, KEY), { env })).code).toBe(0);
    expect(readdirSync(own)).toEqual([]);
    const [start] = await computer.calls(claude, client, "SessionStart", { session_id: "a", source: "startup" });
    expect(start!.out).toContain("What is remembered.");
    expect((await computer.run(nouride.command(claude, "remove"), { env })).code).toBe(0);
    expect(readdirSync(client)).toEqual([]);
  });

  test("keeps its settings where they are a link to somewhere else", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    const real = join(computer.profile("dotfiles"), "claude.json");
    writeFileSync(real, THEIRS);
    symlinkSync(real, join(profile, claude.file));
    await computer.run(nouride.command(claude, KEY));
    expect(lstatSync(join(profile, claude.file)).isSymbolicLink()).toBe(true);
    expect(read(real)).toContain("nouride/hook.sh");
    await computer.run(nouride.command(claude, "remove"));
    expect(read(real)).toBe(THEIRS);
  });

  test("is the same by a link to it, and ours are found there with our folder gone too", async () => {
    const [computer, nouride] = await pair();
    const real = computer.profile("work/claude");
    const link = join(computer.home, claude.folder);
    symlinkSync(real, link);
    for (const thrownAway of [false, true]) {
      expect((await computer.run(nouride.command(claude, KEY))).code).toBe(0);
      if (thrownAway) rmSync(join(real, "nouride"), { recursive: true });
      const out = await computer.run(nouride.command(claude, "remove"), { env: { [claude.variable]: real } });
      expect(out.out).toBe(`Taken out of ${real}. Its sessions are saved no more.\n`);
      // With our folder went the word that the file was ours: it stays, with nothing in it.
      expect(readdirSync(real).map((name) => read(join(real, name)))).toEqual(thrownAway ? ["{}\n"] : []);
    }
  });

  test.skipIf(!which("git"))("kept in Git keeps no key there", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    const git = (...words: string[]) => spawnSync(which("git")!, ["-C", profile, ...words], { env: { ...computer.env, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" });
    expect(git("init").status).toBe(0);
    await computer.run(nouride.command(claude, KEY));
    await computer.calls(claude, profile, "UserPromptSubmit", { session_id: "a", prompt: "b" });
    expect(git("status", "--porcelain", "--untracked-files=all").stdout).toBe(`?? ${claude.file}\n`);
  });

  test("with an agent of a Nouride's own in it saves nothing: that one is kept already", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    const before = nouride.asked.length;
    const env = { [AGENT_COMMAND]: "1" };
    for (const [event, told] of [["SessionStart", { source: "startup" }], ["UserPromptSubmit", { prompt: "a" }], ["Stop", { last_assistant_message: "b" }], ["SessionEnd", {}]] as const) expect(await computer.calls(claude, profile, event, { session_id: "a", ...told }, env)).toMatchObject([{ code: 0, out: "", err: "" }]);
    expect(existsSync(join(profile, "nouride", "sessions"))).toBe(false);
    expect(nouride.asked).toHaveLength(before);
    expect((await computer.run(`sh ${profile}/nouride/hook.sh remove`, { env })).code).toBe(0);
    expect(readdirSync(profile)).toEqual([]);
  });
});

describe("put in again with another key", () => {
  const says = async (computer: Computer, prompt: string) => {
    for (const [event, told] of [["UserPromptSubmit", { prompt }], ["Stop", { last_assistant_message: "Yes." }]] as const) await computer.calls(claude, computer.profile(claude.folder), event, { session_id: "a", ...told });
  };

  test("it sends nothing that was said before that", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    await says(computer, "before");
    await computer.run(nouride.command(claude, `${KEY}2`));
    await says(computer, "after");
    await computer.calls(claude, profile, "SessionEnd", { session_id: "a" });
    await eventually(() => nouride.saves.length === 1);
    expect(nouride.saves[0]!.turns.map(({ text }) => text)).toEqual(["after", "Yes."]);
  });

  test("the one before is ended where it opened something, and with no other word a key is", async () => {
    const [computer, nouride] = await pair();
    const [profile, other] = [computer.profile(claude.folder), await new StandIn().up()];
    open.push({ gone: () => other.down() });
    const ended = () => nouride.asked.filter(({ what }) => what === "end").map(({ key }) => key);
    for (const word of [KEY, KEY, "remove", KEY]) await computer.run(nouride.command(claude, word));
    expect(ended()).toEqual([]);
    await computer.run(nouride.command(claude, `${KEY}2`));
    expect(ended()).toEqual([`Bearer ${KEY}`]);
    // Another Nouride hears of its own key alone, and the one before is told by its own address.
    expect((await computer.run(other.command(claude, `${KEY}3`))).code).toBe(0);
    expect(ended()).toEqual([`Bearer ${KEY}`, `Bearer ${KEY}2`]);
    expect(other.asked.map(({ what, key }) => [what, key])).toEqual([["opening", `Bearer ${KEY}3`]]);
    expect(readdirSync(join(profile, "nouride")).sort()).toEqual([".gitignore", "hook.json", "hook.mjs", "hook.sh", "key"]);
    // One that is not to be reached is no reason to stay with the old one.
    await other.down();
    expect((await computer.run(nouride.command(claude, KEY))).code).toBe(0);
    expect(read(join(profile, "nouride", "key"))).toContain(`${KEY}"`);
  });

  test("what was on its way with the one before, and is told that it is over, does not take the new one out", async () => {
    const [computer, nouride] = await pair({});
    // It says when it is done, for nothing waits for the process that sends.
    computer.program("bun", `${process.execPath} "$@"; came=$?; echo "$2" >> "$HOME/done"; exit $came`);
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    await says(computer, "before");
    const ended = Promise.withResolvers<void>();
    nouride.answer = async (what, key) => (what === "save" && key === `Bearer ${KEY}` ? (await ended.promise, { status: 410, body: JSON.stringify({ nouride: OVER }) }) : null);
    await computer.calls(claude, profile, "SessionEnd", { session_id: "a" });
    await eventually(() => nouride.asked.some(({ what }) => what === "save"), 20_000);
    await computer.run(nouride.command(claude, `${KEY}2`));
    ended.resolve();
    await eventually(() => read(join(computer.home, "done")).split("\n").includes("send"), 20_000);
    expect(read(join(profile, "nouride", "key"))).toContain(`${KEY}2`);
    expect((await computer.calls(claude, profile, "SessionStart", { session_id: "b", source: "startup" })).map(({ out }) => out)).toEqual([expect.stringContaining("What is remembered.")]);
  });
});

describe("nothing is changed", () => {
  const refused: [string, { key?: string; settings?: string; answer?: { status: number; body: string }; profile?: false }, string][] = [
    ["a key that opens nothing any more", { answer: { status: 410, body: JSON.stringify({ nouride: OVER }) } }, "This key opens nothing any more."],
    ["a Nouride that lets no app in", { answer: { status: 404, body: "{}" } }, "Nouride lets no connected app in now."],
    ["a server that does not know the key", { answer: { status: 401, body: "{}" } }, "Nouride did not take this key (401)."],
    ["a page in front of it that asks for a sign-in", { answer: { status: 302, body: "<html>" } }, "Nouride did not take this key (302)."],
    ["a key that was not copied whole", { key: "'nmcs_\"\\n url = x'" }, "This is not a whole key."],
    ["no key", { key: "" }, "The key is missing."],
    ["settings with a comment in them", { settings: '{\n  // mine\n  "model": "opus"\n}' }, "cannot be read as Claude Code's settings"],
    ["settings whose hooks are no list", { settings: '{"hooks":{"Stop":{"command":"x"}}}' }, "cannot be read as Claude Code's settings"],
    ["an app that has no profile there", { profile: false }, "Claude Code has no profile at"],
  ];
  test.each(refused)("for %s, and the person is told why", async (_, { key = KEY, settings, answer, profile: has }, why) => {
    const [computer, nouride] = await pair();
    const profile = has === false ? join(computer.home, claude.folder) : computer.profile(claude.folder);
    if (settings) writeFileSync(join(profile, claude.file), settings);
    if (answer) nouride.answer = () => answer;
    const ran = await computer.run(nouride.command(claude, key));
    expect([ran.code, ran.out]).toEqual([1, ""]);
    expect(ran.err).toContain(why);
    expect(ran.err).not.toContain(KEY);
    expect(existsSync(profile) ? readdirSync(profile) : null).toEqual(has === false ? null : settings ? [claude.file] : []);
    if (settings) expect(read(join(profile, claude.file))).toBe(settings);
  });

  test("by a script that came down only in part", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    const script = (await computer.run(`curl -fsSL '${nouride.address}?hook=claude-code'`)).out;
    const asked = nouride.asked.length;
    for (const share of [0.01, 0.02, 0.3, 0.6, 0.97, 0.99]) await computer.run(`sh -s -- ${KEY}`, { given: script.slice(0, Math.floor(script.length * share)) });
    await computer.run(`sh -s -- ${KEY}`, { given: script.slice(0, script.lastIndexOf("\nnouride ")) });
    expect([readdirSync(profile), nouride.asked.length]).toEqual([[], asked]);
    expect((await computer.run(`sh -s -- ${KEY}`, { given: script })).code).toBe(0);
  });

  test("on Windows itself, where nobody has tried it", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    rmSync(join(computer.bin, "uname"));
    for (const system of ["MINGW64_NT-10.0-26100", "MSYS_NT-10.0-26100", "CYGWIN_NT-10.0"]) {
      computer.program("uname", `echo ${system}`);
      const ran = await computer.run(nouride.command(claude, KEY));
      expect([ran.code, ran.out, ran.err]).toEqual([1, "", "This runs on macOS, Linux and WSL, and not on Windows itself yet.\n"]);
    }
    expect(readdirSync(profile)).toEqual([]);
    computer.program("uname", "echo Darwin");
    expect((await computer.run(nouride.command(claude, KEY))).code).toBe(0);
  });

  test("where neither Node.js nor Bun is there", async () => {
    const [computer, nouride] = await pair({});
    const profile = computer.profile(claude.folder);
    const script = (await computer.run(`curl -fsSL '${nouride.address}?hook=claude-code'`)).out.replaceAll(/\/(?:opt\/homebrew|usr\/local)\/bin\/node/g, "/none");
    const ran = await computer.run(`sh -s -- ${KEY}`, { given: script });
    expect([ran.code, ran.err]).toEqual([1, "This needs Node.js 18 or later, or Bun, on this computer. Install one of them, then run it again.\n"]);
    expect(readdirSync(profile)).toEqual([]);
  });
});

describe("a session is never held up", () => {
  test("by a Nouride that is not there, and what was said in it goes when there is one again", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    await nouride.down();
    for (const [event, told] of [["SessionStart", { source: "startup" }], ["UserPromptSubmit", { prompt: "a" }], ["Stop", { last_assistant_message: "b" }], ["SessionEnd", {}]] as const) {
      const [ran] = await computer.calls(claude, profile, event, { session_id: "lost", ...told });
      expect([ran!.code, ran!.out, ran!.err]).toEqual([0, "", ""]);
      expect(ran!.ms).toBeLessThan(4_000);
    }
    const ago = (Date.now() - 11 * 60_000) / 1000;
    utimesSync(join(profile, "nouride", "sessions", "lost.jsonl"), ago, ago);
    writeFileSync(join(profile, "nouride", "away"), String(ago * 1000));
    await nouride.up();
    const [start] = await computer.calls(claude, profile, "SessionStart", { session_id: "next", source: "startup" });
    expect(start!.out).toContain("What is remembered.");
    await eventually(() => nouride.saves.length === 1);
    expect(nouride.saves[0]!.session).toBe("lost");
  });

  test("by what a person has their own curl do every time", async () => {
    const [computer, nouride] = await pair();
    const [profile, rules] = [computer.profile(claude.folder), join(computer.home, ".curlrc")];
    const starts = async () => (await computer.calls(claude, profile, "SessionStart", { session_id: "a", source: "startup" }))[0]!.out;
    for (const theirs of ["include", "fail", "fail-with-body", "remote-name-all"]) {
      await computer.run(nouride.command(claude, KEY));
      writeFileSync(rules, `${theirs}\n`);
      expect([theirs, await starts()]).toEqual([theirs, expect.stringContaining("What is remembered.")]);
      nouride.answer = () => ({ status: 410, body: JSON.stringify({ nouride: OVER }) });
      expect([theirs, await starts(), readdirSync(profile)]).toEqual([theirs, "", []]);
      nouride.answer = undefined;
      rmSync(rules);
    }
  });

  test("by what stands in Nouride's place, and nothing is taken out for it", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    for (const answer of [{ status: 200, body: "<html>Sign in to the hotel</html>" }, { status: 410, body: "<h1>Gone</h1>" }, { status: 500, body: "" }, { status: 200, body: "null" }]) {
      nouride.answer = () => answer;
      const [start] = await computer.calls(claude, profile, "SessionStart", { session_id: "a", source: "startup" });
      expect([start!.code, start!.out, start!.err]).toEqual([0, "", ""]);
    }
    expect(existsSync(join(profile, "nouride", "hook.mjs"))).toBe(true);
  });

  test("by anything that is wrong with the hook, or with what it is told", async () => {
    const [computer, nouride] = await pair();
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    const starter = `sh ${profile}/nouride/hook.sh`;
    for (const given of ["", "{", "null", "[]", "7", '{"session_id":"a","prompt":{"deep":1}}']) {
      for (const moment of ["start", "prompt", "reply", "end", "send", "what", ""]) expect(await computer.run(`${starter} ${moment}`, { given })).toMatchObject({ code: 0, out: "", err: "" });
    }
    for (const broken of ["hook.json", "key", "hook.mjs"]) {
      writeFileSync(join(profile, "nouride", broken), "{");
      for (const ran of await computer.calls(claude, profile, "SessionStart", { session_id: "a", source: "startup" })) expect([broken, ran.code, ran.out]).toEqual([broken, 0, ""]);
    }
    expect((await computer.run(nouride.command(claude, "remove"))).code).toBe(0);
    // That the file was ours stood in what was broken: an empty one stays, which says nothing.
    expect([readdirSync(profile), read(join(profile, claude.file))]).toEqual([[claude.file], "{}\n"]);
  });

  test("by a Node.js too old for it that is found first", async () => {
    const [computer, nouride] = await pair();
    // Asked how old it is, it says so; asked for anything else, it does not know the words.
    computer.program("node", `[ "$1" = -e ] && exec bun -e "((process) => { $2 })({ versions: { node: '16.20.2' }, exit: process.exit })"; echo "too old for this" >&2; exit 1`);
    const profile = computer.profile(claude.folder);
    expect(await computer.run(nouride.command(claude, KEY))).toMatchObject({ code: 0, err: "" });
    const [start] = await computer.calls(claude, profile, "SessionStart", { session_id: "a", source: "startup" });
    expect([start!.err, start!.out.includes("What is remembered.")]).toEqual(["", true]);
  });

  test("by the runtime it was put in with being gone", async () => {
    const [computer, nouride] = await pair({ node: node ?? process.execPath, bun: process.execPath });
    const profile = computer.profile(claude.folder);
    await computer.run(nouride.command(claude, KEY));
    rmSync(join(computer.bin, "node"));
    const [start] = await computer.calls(claude, profile, "SessionStart", { session_id: "a", source: "startup" });
    expect(start!.out).toContain("What is remembered.");
  });
});
