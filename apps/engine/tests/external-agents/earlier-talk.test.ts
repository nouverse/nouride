/**
 * What a coding CLI's new session is told of the conversation it begins in. A CLI keeps its own context, by session; a
 * session that began new in a conversation with turns (the kept one could not be reopened, the agent's instructions
 * changed, the CLI reopens none, the agent moved from a model to a CLI) knew nothing of what was said. Its first prompt
 * now opens with the newest turns, said as what was said before and not as messages to answer.
 *
 * The picking is a function of its own, with no model asked; then each way a session begins new, against the fake CLI
 * started as a real process, which says its prompt back.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import type { ChatMessage, LoadedAgent } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { externalInstructionsState, externalSessionsState } from "@/commons/daemon-state.ts";
import type { StateRows } from "@/commons/daemon-state.store.ts";
import { EARLIER_CHARS, earlierTalk, newSessionOpens } from "@/modules/external-agents/earlier-talk.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { stateRows } from "../helpers.ts";

const OPENS = "[What was said in this conversation before your session began, oldest first. You were in it and answered already: it is here for you to know, not to answer again.";
const ENDS = "[End of what was said before. The message to answer now follows.]";
const user = (content: ChatMessage["content"]): ChatMessage => ({ role: "user", content });
const reply = (content: string): ChatMessage => ({ role: "assistant", content });
/** `n` turns, each asked and answered in words that say which it is. */
const talk = (n: number, size = 0): ChatMessage[] => Array.from({ length: n }, (_, at) => [user(`question ${at + 1}${"q".repeat(size)}`), reply(`answer ${at + 1}${"a".repeat(size)}`)]).flat();

describe("the newest turns, picked with no model asked", () => {
  test("nothing said before: nothing is told", () => {
    expect(earlierTalk([], true)).toBeNull();
    // A turn of tool calls alone holds no words anybody said.
    expect(earlierTalk([{ role: "assistant", content: "", toolCalls: [{ id: "c1", name: "exec", arguments: {} }] } as ChatMessage, { role: "tool", content: "ok", toolCallId: "c1" }], true)).toBeNull();
  });

  test("said oldest first, as what came in and what the agent said, between two lines that say it is not to be answered again", () => {
    const told = earlierTalk(talk(2), true)!;
    expect(told.text).toBe(`${OPENS}]\n\nTo you: question 1\nYou said: answer 1\n\nTo you: question 2\nYou said: answer 2\n\n${ENDS}\n\n`);
    expect([told.shown, told.of]).toEqual([2, 2]);
  });

  test("a tool's call and its result are not said again; a message's pictures are not, its words are", () => {
    const history: ChatMessage[] = [
      user([{ type: "text", text: "what is in this photo" }, { type: "image", data: "AAAA", mimeType: "image/png" }] as never),
      { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "read", arguments: { path: "a.png" } }] } as ChatMessage,
      { role: "tool", content: "a very long listing of bytes", toolCallId: "c1" },
      reply("A cat on a scooter."),
      user([{ type: "image", data: "BBBB", mimeType: "image/png" }] as never),
      reply("Another cat."),
    ];
    const told = earlierTalk(history, false)!;
    expect(told.text).toBe(`${OPENS}]\n\nTo you: what is in this photo\nYou said: A cat on a scooter.\n\nYou said: Another cat.\n\n${ENDS}\n\n`);
    expect(told.text).not.toContain("listing of bytes");
  });

  test("a conversation summarized before is said as a summary, not as something the person said, and goes first when there is no room", () => {
    const history = [user("[earlier conversation, summarized]\nThey asked for the router's backup; it is in /srv/backup."), user("and the restore?"), reply("Run restore.sh.")];
    const told = earlierTalk(history, true)!;
    expect(told.text).toContain(`${OPENS}]\n\nBefore that, in short: They asked for the router's backup; it is in /srv/backup.\n\nTo you: and the restore?\nYou said: Run restore.sh.\n\n`);
    expect(told.text).not.toContain("To you: [earlier conversation");
    expect(earlierTalk(history, true, 50)!.text).not.toContain("router's backup");
  });

  test("whole turns, the newest first, while they fit; what did not fit is counted, with the tool that finds it where the turn has one", () => {
    // Each turn 2 x (10 + 990) characters and its labels: twelve fit in 24,000, the rest are counted.
    const history = talk(30, 990);
    const told = earlierTalk(history, true)!;
    expect(told.of).toBe(30);
    expect(told.shown).toBeGreaterThan(8);
    expect(told.shown).toBeLessThan(13);
    const left = 30 - told.shown;
    expect(told.text.startsWith(`${OPENS} The ${left} turns before these are not shown: \`memory_search\` finds what was said in them.]\n\nTo you: question ${left + 1}q`)).toBe(true);
    expect(told.text).toContain("You said: answer 30a");
    expect(told.text).not.toContain(`question ${left}q`);
    // The turns said are within the budget; the two lines around them are not counted in it.
    expect(told.text.length).toBeLessThan(EARLIER_CHARS + 600);
    expect(told.text.length).toBeGreaterThan(EARLIER_CHARS - 2_100);
    // Without the tool nothing is named; one turn left is said as one.
    expect(earlierTalk(history, false)!.text).toContain(`The ${left} turns before these are not shown.]`);
    // Each of these turns is 37 characters: 80 holds two of three, and the one left is said as one.
    expect(earlierTalk(talk(3), true, 80)!.text).toContain("The turn before these is not shown: `memory_search` finds what was said in them.]");
    expect(earlierTalk(talk(3), true, 80)!.shown).toBe(2);
    expect(earlierTalk(talk(3), true, 73)!.shown).toBe(1);
    expect(earlierTalk(talk(3), true, 74)!.shown).toBe(2);
  });

  test("the newest turn is said however long, and a message past its share keeps its head and its end with what is between counted", () => {
    const long = `START${"x".repeat(9_000)}END`;
    const told = earlierTalk([user("short one"), reply("ok"), user("write it all out"), reply(long)], true, 500)!;
    expect([told.shown, told.of]).toEqual([1, 2]);
    expect(told.text).toContain("To you: write it all out\nYou said: START");
    expect(told.text).toContain(`\n[… ${long.length - 4_000} characters here are not shown …]\n`);
    expect(told.text).toContain("xEND\n\n[End of what was said before.");
    // 4,000 characters of it are said: its first two thirds and its last third.
    const kept = told.text.split("You said: ")[1]!.split("\n\n[End")[0]!;
    expect(kept.replace(/\n\[… \d+ characters here are not shown …\]\n/, "").length).toBe(4_000);
    expect(kept.split("\n[…")[0]!.length).toBe(2_666);
  });
});

describe("a session's first prompt", () => {
  const cli = (began: boolean) => {
    const state = { began, told: 0 };
    return { state, beganNew: () => state.began, toldEarlier: () => void ((state.began = false), (state.told += 1)) };
  };

  test("one that held its conversation already opens with nothing; one that began new, with what was said, and is marked told once answered", () => {
    expect(newSessionOpens(cli(false), "s1", talk(3), true)).toBeNull();
    const fresh = cli(true);
    const opens = newSessionOpens(fresh, "s1", talk(3), true)!;
    expect(opens.text).toContain("To you: question 3\nYou said: answer 3");
    // Not yet answered: until the CLI answers, the session is still one that began new.
    expect(fresh.state).toEqual({ began: true, told: 0 });
    const notes: string[] = [];
    opens.answered("coder", (line) => notes.push(line));
    expect(fresh.state).toEqual({ began: false, told: 1 });
    expect(notes).toEqual(["its session began new here, so it was told what was said before: the newest 3 of 3 turns"]);
  });

  test("a new session in a conversation with nothing said opens with nothing, says nothing, and is marked all the same", () => {
    const fresh = cli(true);
    const opens = newSessionOpens(fresh, "s1", [], true)!;
    expect(opens.text).toBe("");
    const notes: string[] = [];
    opens.answered("coder", (line) => notes.push(line));
    expect(notes).toEqual([]);
    expect(fresh.state).toEqual({ began: false, told: 1 });
  });
});

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A CLI that says its prompt back; `env` another of the fake's ways. */
const row = (env: Record<string, string> = {}): CliRow => ({
  id: "fake",
  name: "Fake CLI",
  command: process.execPath,
  args: [FAKE],
  install: "it is a test",
  versionArgs: ["--version"],
  profileEnv: "FAKE_HOME",
  env: { FAKE_MODE: "script", FAKE_SCRIPT: JSON.stringify([{ echo: true }]), ...env },
  modes: { folder: "yolo", risky: "default", all: "default" },
  instructionFile: "AGENTS.md",
});

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "external-earlier-"));
  dirs.push(dir);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  return dir;
}

const states = new Map<string, StateRows>();
const stateOf = (dir: string): StateRows => states.get(dir) ?? states.set(dir, stateRows()).get(dir)!;

/** The service as boot makes it, its sessions kept in the database: a second one over the same folder is a restart. */
function start(dir: string, env: Record<string, string> = {}) {
  const service = new ExternalAgents({ rows: () => [row(env)], workspaceDir: () => dir, secretsFor: () => ({}), sessions: externalSessionsState(stateOf(dir)), instructions: externalInstructionsState(stateOf(dir)) });
  services.push(service);
  return service;
}

const agent = (dir: string, persona: Record<string, string> = {}) =>
  ({ config: { id: "coder", displayName: "Coder", external: { cli: "fake" } }, persona: { identity: "# IDENTITY\nCoder", soul: "Be brief.", ...persona }, dir }) as unknown as LoadedAgent;

/** One turn in chat 555, with the conversation as Nouride kept it so far; what the CLI was prompted with, and the turn's notes. */
async function turn(service: ExternalAgents, pack: LoadedAgent, text: string, history: ChatMessage[], over: Record<string, unknown> = {}) {
  const notes: string[] = [];
  const req = {
    agent: pack,
    toolset: { definitions: [{ name: "memory_search" }], get: () => undefined },
    history,
    userMessage: { role: "user", content: text },
    gateway: "telegram",
    gatewayId: "telegram:coder",
    chatId: "555",
    senderId: "555",
    senderName: "Mira",
    ...over,
  } as unknown as TurnRequest;
  const deps = { onActivity: (kind: string, said: string) => void (kind === "note" && notes.push(said)) } as unknown as ExecutorDeps;
  const result = await service.runnerFor(pack, deps)!.run(req);
  return { prompt: result.text, notes: notes.filter((note) => note.includes("began new")), kept: result.messages };
}

const HISTORY = talk(2);
const TOLD = `${OPENS}]\n\nTo you: question 1\nYou said: answer 1\n\nTo you: question 2\nYou said: answer 2\n\n${ENDS}\n\n`;
const NOTE = "its session began new here, so it was told what was said before: the newest 2 of 2 turns";

describe("each way a session begins new in a conversation that has turns", () => {
  test("the agent came to a coding CLI from a model: its first prompt opens with what was said, before who is here and the message; told once", async () => {
    const dir = workspace();
    const service = start(dir);
    const first = await turn(service, agent(dir), "and the third?", HISTORY);
    expect(first.prompt.startsWith(TOLD)).toBe(true);
    // Then who is here, as a new session is told, then the message itself.
    expect(first.prompt.slice(TOLD.length).startsWith("[Nouride: who is here")).toBe(true);
    expect(first.prompt).toContain("] Mira: and the third?");
    expect(first.notes).toEqual([NOTE]);
    // What Nouride keeps of the person's message is the message as it came: what was said before is not kept a second
    // time. (The reply holds it here only because this CLI says its prompt back.)
    const asked = first.kept.filter((message) => message.role === "user").at(-1);
    expect(String(asked?.content)).toStartWith("and the third?");
    expect(String(asked?.content)).not.toContain("What was said in this conversation");
    // The session holds it now: its next prompt is the message alone.
    const next = await turn(service, agent(dir), "and the fourth?", [...HISTORY, user("and the third?"), reply("answer 3")]);
    expect(next.prompt).not.toContain("What was said in this conversation");
    expect(next.prompt).toContain("] Mira: and the fourth?");
    expect(next.notes).toEqual([]);
  });

  test("the agent's instructions changed: the session let go for them is followed by one that is told", async () => {
    const dir = workspace();
    const service = start(dir);
    expect((await turn(service, agent(dir), "question 1", [])).prompt).not.toContain("What was said");
    const changed = await turn(service, agent(dir, { soul: "Be thorough." }), "and the third?", HISTORY);
    expect((await service.connection(agent(dir))).sessionOf("telegram:coder|555")).toBe("s2");
    expect(changed.prompt.startsWith(TOLD)).toBe(true);
    expect(changed.notes).toEqual([NOTE]);
  });

  test("after a restart the kept session is gone from the CLI: the new one is told", async () => {
    const dir = workspace();
    const before = start(dir);
    await turn(before, agent(dir), "question 1", []);
    await before.stopAll();
    const after = start(dir, { FAKE_LOAD: "gone" });
    const told = await turn(after, agent(dir), "and the third?", HISTORY);
    expect(told.prompt.startsWith(TOLD)).toBe(true);
    expect(told.notes).toEqual([NOTE]);
  });

  test("a conversation longer than what is told: the rest is counted, and named with the tool that finds it only where the turn holds that tool", async () => {
    const dir = workspace();
    const service = start(dir);
    const long = talk(40, 990);
    const opening = (prompt: string) => prompt.split("\n\n")[0]!;
    const withSearch = await turn(service, agent(dir), "and next?", long);
    expect(opening(withSearch.prompt)).toMatch(/ The \d+ turns before these are not shown: `memory_search` finds what was said in them\.\]$/);
    const without = await turn(service, agent(dir), "and next?", long, { chatId: "556", toolset: { definitions: [], get: () => undefined } });
    expect(opening(without.prompt)).toMatch(/ The \d+ turns before these are not shown\.\]$/);
    expect(without.notes[0]).toMatch(/^its session began new here, so it was told what was said before: the newest \d+ of 40 turns$/);
  });

  test("a first prompt the CLI refused: the turn fails and its session is let go; reopened at the next turn, it is told still", async () => {
    // A CLI need not keep a prompt it refused: the session was never told, whatever it reopens with.
    const dir = workspace();
    const service = start(dir, { FAKE_FAIL_FIRST: "1" });
    await expect(turn(service, agent(dir), "and the third?", HISTORY)).rejects.toThrow();
    const again = await turn(service, agent(dir), "and the third?", HISTORY);
    const cli = await service.connection(agent(dir));
    expect(cli.sessionOf("telegram:coder|555")).toBe("s1");
    expect(cli.stderrTail).toContain("loaded:s1");
    expect(again.prompt.startsWith(TOLD)).toBe(true);
    expect(again.notes).toEqual([NOTE]);
    // Answered now: its next prompt is the message alone.
    expect((await turn(service, agent(dir), "and next?", [...HISTORY, user("and the third?"), reply("answer 3")])).prompt).not.toContain("What was said");
  });

  test("after a restart, a CLI that reopens no session: the new one is told", async () => {
    const dir = workspace();
    const before = start(dir, { FAKE_LOAD: "none" });
    await turn(before, agent(dir), "question 1", []);
    await before.stopAll();
    const after = start(dir, { FAKE_LOAD: "none" });
    const told = await turn(after, agent(dir), "and the third?", HISTORY);
    expect(told.prompt.startsWith(TOLD)).toBe(true);
  });
});

describe("a session that holds its conversation is told nothing again", () => {
  test("a conversation's first turn; a kept session reopened after a restart; a helper's own session", async () => {
    const dir = workspace();
    const before = start(dir);
    const first = await turn(before, agent(dir), "question 1", []);
    expect(first.prompt).not.toContain("What was said");
    expect(first.notes).toEqual([]);
    await before.stopAll();
    // Reopened: the CLI has what was said, and is not told it again.
    const after = start(dir);
    const reopened = await turn(after, agent(dir), "and the third?", HISTORY);
    expect(reopened.prompt).not.toContain("What was said");
    expect(reopened.prompt).toContain("] Mira: and the third?");
    expect(reopened.notes).toEqual([]);
    // A helper's session is its own, with nothing said before it.
    const helper = await turn(after, agent(dir), "look this up", [], { cliSession: "helper:1" });
    expect(helper.prompt).not.toContain("What was said");
  });
});
