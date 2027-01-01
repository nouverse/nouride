/**
 * An agent on two accounts of one CLI, `first` and `second`, for the tests of what happens as it moves from one to the
 * other: the service as the daemon has it, with the stand-in CLI (`fake-cli.ts`) at work on a test's word
 * (`fake-gates.ts`). What was asked is read from what each process of the CLI did, by the account it was started on.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow, CliUse } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import { privateWorkspace } from "@nouride/persona";
import { spawnInteractive, spawnLongLived } from "@nouride/runtime";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import type { LeftRunningFile } from "@/modules/external-agents/left-running.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { eventually } from "../../wait.ts";
import { clockDeps } from "./clock.ts";

const services: ExternalAgents[] = [];
const dirs: string[] = [];

/** Every CLI a test started stopped, and its folders gone: after each test. */
export async function stopAll(): Promise<void> {
  for (const service of services.splice(0)) await service.stopAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

/** What the chat is told of the move. */
export const NOTE = "_Account first reached its limit: it did not say until when. Coder goes on with second._\n\n";
/** What a conversation is told of a command it left running before its agent changed accounts. */
export const ENDED = "[Nouride: something you left running in the background before your account changed has ended.";
/** All a CLI has to say of it on the account at its limit is the limit's sentence; and that after a first part, where it reads the log first. */
export const SAID = `${ENDED} Of it, this was said there: "You have hit your limit."`;
export const SAID_IN_TWO = `${ENDED} Of it, this was said there: "It has ended: reading its log.\n\nYou have hit your limit."`;

interface Options {
  /** The accounts at their limit, by what the CLI is signed in with: `tok-first`, unless said. */
  limited?: string;
  /** The CLI's account is a file in the agent's folder, not a token it is started with. */
  files?: true;
  /** More of the stand-in's environment, and of the agent's pack. */
  env?: Record<string, string>;
  external?: Record<string, unknown>;
  /** What the CLIs left running, as it is kept for the next daemon. */
  leftRunning?: LeftRunningFile;
  /** What the last looks at the agent's sign-ins found, as kept from before a restart, by `agent|account`. */
  lastLooks?: Record<string, { signedIn: boolean | null; reason: string | null; at: number }>;
  /** The credentials its commands could have met, by name. */
  known?: Record<string, string>;
  /** The secrets its CLI is started with, as they are now. */
  secrets?: () => Record<string, string>;
  /** The account, by its token, on which the CLI does not start. */
  broken?: string;
  /** How long the CLI is quiet before what it said by itself is all of it. */
  quietMs?: number;
  /** Its CLI says a spent account as its answer; and how much of each account's limit is used, in percent, as its maker says when asked: a test may change it as it goes. */
  used?: Record<string, number | Promise<number>>;
}

/** An agent on accounts `first` and `second` of one CLI, each conversation of it at work on a test's word. */
export function setup(options: Options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "account-move-"));
  dirs.push(dir);
  const gates = join(dir, "gates");
  mkdirSync(gates);
  mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
  for (const account of ["first", "second"]) {
    mkdirSync(join(dir, "accounts/fake", account, "profile"), { recursive: true });
    if (options.files) writeFileSync(join(dir, "accounts/fake", account, "profile/auth.json"), `tok-${account}`);
  }
  const row: CliRow = {
    id: "fake",
    name: "Fake CLI",
    command: process.execPath,
    args: [join(import.meta.dir, "fake-cli.ts")],
    install: "it is a test",
    versionArgs: ["--version"],
    profileEnv: "FAKE_HOME",
    env: { FAKE_MODE: "", FAKE_GATES: gates, FAKE_LIMITED: options.limited ?? "tok-first", ...options.env },
    modes: { folder: "yolo", risky: "default", all: "default" },
    instructionFile: "AGENTS.md",
    // Its sign-in prints a token, as a person's in a terminal ends.
    ...(options.files ? { signInFiles: ["auth.json"] } : { sharedLogin: { args: ["-e", "console.log('tok-signed-in-again-on-this-account')"], env: "FAKE_TOKEN", tokenPrefix: "tok-" } }),
    limit: { key: "errorKind", value: "rate_limit", resets: "rateLimit.resetsAt" },
    use: saidUse,
    ended: { usage: "cost" },
    ...(options.used ? { spentAsAnswer: true as const, readUse: { kind: "http" as const, method: "GET" as const, url: "https://maker.example.test/usage", token: [{ env: "FAKE_TOKEN" }], parse: (answer: unknown) => answer as CliUse } } : {}),
    login: ["-e", "0"],
  };
  const audits: { action: string; details?: unknown }[] = [];
  let later = 0;
  const service = new ExternalAgents({
    rows: () => [row],
    workspaceDir: () => dir,
    signInsDir: () => join(dir, "accounts"),
    secretsFor: options.secrets ?? (() => ({})),
    sessions: { load: () => ({}), save: () => {} },
    // Kept, as the daemon keeps them: without, a session is opened to ask for them each time one is reopened.
    models: { load: () => ({}), save: () => {} },
    now: () => Date.now() + later,
    quietMs: options.quietMs ?? 30,
    interactive: (cmd, opts) => spawnInteractive(cmd, { ...opts, tty: false }),
    spawn: (cmd, opts) => spawnLongLived(options.broken && opts.env.FAKE_TOKEN === options.broken ? ["/bin/false"] : cmd, opts),
    ...(options.leftRunning ? { leftRunning: options.leftRunning } : {}),
    ...(options.lastLooks ? { signInChecks: { load: () => ({ ...options.lastLooks }), save: (kept) => void Object.assign(options.lastLooks!, kept) } } : {}),
    ...(options.used ? { fetch: makerOf(options.used) } : {}),
    knownSecrets: () => options.known ?? {},
    audit: { record: ({ action, details }) => void audits.push({ action, details }) },
    // `default` is an agent's own profile: no token of it is ever kept.
    accounts: { tokens: { get: (name: string) => (name === "cli-fake-default" ? undefined : name.replace(/^cli-fake-/, "tok-")), set: async () => {}, delete: async () => false } },
  });
  services.push(service);
  const agent = {
    config: { id: "coder", displayName: "Coder", external: { cli: "fake", profile: "first", accounts: ["first", "second"], ...options.external } },
    persona: { identity: "" },
    dir,
  } as unknown as LoadedAgent;
  const woken: string[] = [];
  service.onOwnWords = (where) => void woken.push(where.chatId);
  // Each turn asks which account it goes to, one that waits at each look.
  let looks = 0;
  const accountFor = service.rotation.accountFor.bind(service.rotation);
  service.rotation.accountFor = (...asked) => ((looks += 1), accountFor(...asked));

  /** One conversation of the agent's: its messages sent, what its turn has written so far, and, with `posts`, each message sent there before an answer, kept in that or handed to it. */
  const chat = (chatId: string, posts?: string[] | ((words: string) => Promise<boolean>)) => {
    let read = "";
    const approvals = { available: true, request: async () => ({ status: "approved", by: "555", decision: "allow-once" }) };
    const onPreamble = Array.isArray(posts) ? (words: string) => posts.push(words) > 0 : posts;
    const deps = { ...clockDeps, now: () => new Date(clockDeps.now().getTime() + later), approvals, onText: (delta: string) => void (read += delta), onActivity: () => {}, onPreamble } as unknown as ExecutorDeps;
    const request = { agent, toolset: { definitions: [], get: () => undefined }, history: [], gateway: "telegram", gatewayId: "telegram:coder", chatId, senderId: "555", senderName: "Mira" };
    // With what is read as it goes on (a getter: the turn's deadline) still read, not copied once.
    const send = (text: string, extra: Partial<TurnRequest> = {}) => service.runnerFor(agent, deps)!.run(Object.defineProperties({ ...request, userMessage: { role: "user", content: text } }, Object.getOwnPropertyDescriptors(extra)) as unknown as TurnRequest);
    return {
      read: () => read,
      send,
      /** The turn its chat is woken with, for what the CLI said there by itself. */
      woken: () => send("(woken)", { ownWords: true, systemEvent: true }),
    };
  };

  /** What each process of the CLI did, in order, a prompt with all it was sent. */
  const log = () => readFileSync(join(gates, "log"), "utf8").trim().split("\n");
  /** The same, a prompt by the message it was sent. */
  const did = () =>
    log().map((line) => {
      const [, asked, text] = /^(\S+ prompt \S+) (.*)$/.exec(line) ?? [];
      if (!text) return line;
      const words = JSON.parse(text) as string;
      return `${asked}: ${/Mira: ([^\n]*)/.exec(words)?.[1] ?? words.split("\n")[0]}`;
    });
  return {
    service,
    row,
    agent,
    chat,
    audits,
    /** The chats woken for what the CLI said by itself, in order. */
    woken,
    /** Lets what waits at a gate go on: answered, or refused in a process on the account named. */
    open: (name: string, refusedOn = "") => writeFileSync(join(gates, name), refusedOn),
    ran: (name: string) => existsSync(join(gates, `${name}.ran`)),
    did,
    /** Which process was sent a message, and in which session, each time it was. */
    sent: (message: string) => did().filter((line) => line.endsWith(`: ${message}`)).map((line) => line.slice(0, line.indexOf(":"))),
    /** What a prompt opened with, by the message it carried. */
    opened: (message: string) => log().flatMap((line) => (line.includes(` prompt `) && line.includes(message) ? [JSON.parse(line.slice(line.indexOf('"'))) as string] : [])),
    starts: () => did().filter((line) => line.endsWith(" started")).map((line) => line.split(" ")[0]),
    /** Whether nothing is at work in any process: what a command did has ended, and the machine lists it no more. */
    quiet: () => service.processes.running("coder").every((one) => !service.processes.inUse(one)),
    /** Whether the CLI has said by itself all it has to say in a session, with no turn that has read it. */
    said: (sessionId: string) => existsSync(join(gates, `${sessionId}.told`)) && service.ownWords.saidAll(`coder|${sessionId}`),
    /** A turn that waits has looked once more at what it waits for. */
    looked: async () => {
      const before = looks;
      await eventually(() => looks > before, 4_000, "the turn that waits looked again");
    },
    /** The clock, moved on. */
    waits: (ms: number) => void (later += ms),
    /** The idle sweep, at two looks half a minute apart: what it takes to stop a process no turn goes to. */
    sweeps: async () => {
      const first = await service.stopIdle();
      later += 31_000;
      return first + (await service.stopIdle());
    },
  };
}

/** The accounts' maker, asked for the use of one: its window starts again in an hour. */
const makerOf = (used: NonNullable<Options["used"]>) =>
  (async (_url: string, init: RequestInit) => {
    const account = (init.headers as Record<string, string>).authorization!.replace("Bearer tok-", "");
    return Response.json({ limits: [{ id: "short", label: "short", windows: [{ usedPercent: (await used[account]) ?? 0, minutes: 300, resetsAt: Date.now() + 3_600_000 }] }], creditsLeft: false });
  }) as unknown as typeof fetch;

/** The stand-in's word of its account's use (`FAKE_USE`, `FAKE_LIMIT_SAID`), read into the one shape. */
function saidUse(update: unknown) {
  const { windows, refused } = (update as { _meta?: Record<string, { windows?: Record<string, { share: number; starts: number }>; refused?: number }> })._meta?.["fake/use"] ?? {};
  const limits = Object.entries(windows ?? {}).map(([id, window]) => ({ id, label: id, windows: [{ usedPercent: window.share * 100, minutes: null, resetsAt: window.starts * 1000 }] }));
  return limits.length > 0 ? { limits, ...(refused ? { refusedUntil: refused * 1000 } : {}) } : null;
}
