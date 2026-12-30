/**
 * A coding CLI that speaks ACP on stdin/stdout, for the external-agent tests: started as a real process, as an agent's
 * CLI is. `FAKE_MODE` picks how it behaves:
 *
 * - (unset) a turn: a thought, a tool call, a permission for `git push` (or the command in `FAKE_RUNS`) that decides
 *   whether its call completes, a plan, and a reply that repeats the prompt;
 * - `auth` — refuses to open a session, as a CLI that is not signed in does; so does any mode on a profile
 *   (`FAKE_HOME`) holding a `signed-out` file, as a real CLI's sign-in lives in its profile;
 * - `slow` — a prompt that says it started, then runs until it is cancelled (`cancel:<session>` on stderr);
 * - `command` — a prompt that runs a command until it is cancelled, then closes the command's call as Claude Code
 *   records one its prompt was cancelled in, in a person's words, and ends the prompt as cancelled; sent SIGTERM, it
 *   closes the call with its command's exit, ends the prompt as cancelled and exits, as one stopped with its daemon does;
 * - `deaf` — a prompt that says it started, then runs whatever is said to it: a cancel too;
 * - `badplan` — a turn that first sends a plan without its entries, which no reader can take;
 * - `overloaded` — says on stderr, as a session opens, that an MCP server was "not found", then refuses every prompt;
 * - `usage` — as the default, its prompt's answer reporting the tokens it spent (0.8.7) — the cache read and written
 *   beside the input, as claude-agent-acp sends them — and its context said first (`usage_update`, 0.8.8);
 * - `explain` — a turn as Claude Code writes one: its explanation in two chunks, a command announced while its input
 *   still streams, then a closing line (0.8.7);
 * - `look` — answers with the prompt's blocks as it got them, JSON, so a test reads what reached it (0.8.7);
 * - `script` — the updates in `FAKE_SCRIPT`, JSON, sent in order, `{"sleep": ms}` a pause between them (0.8.7).
 *   `FAKE_STOPS`, a list of stop reasons: how each prompt in turn ends;
 * - `steer` (0.8.10) — offers `_session/steering` (`_meta.steering.supported` in its handshake) and answers it with
 *   `FAKE_STEER`: `injected` puts the words into the running prompt, which then answers "Steered: <words>" — or, with no
 *   prompt running, `promptRequired`, as claude-agent-acp does with `idleBehavior`; `promptRequired`, `failed` and
 *   `startedNewTurn` as said. A prompt says "Working.", then — 50 ms on — holds a tool call open for `FAKE_TOOL_MS` where set —
 *   `FAKE_TOOLS` of them back to back, 5 ms apart, as Codex runs its steps — and waits for a steer up to
 *   `FAKE_STEER_WAIT_MS` (3 s), then answers "Done: <prompt>". Each steer goes to stderr as `steer:<words>`.
 *   `FAKE_STEER_OFFER=no`: the same CLI, not offering the extension. `FAKE_TOOL_HELPER=1`: the tool call is a
 *   helper's the CLI started itself, marked in its `_meta` as `{ fake: { startedBy: "agent-1" } }`. `FAKE_STEER_DIES=1`:
 *   the process exits a moment after it answered a steer, its prompt unanswered.
 * - `byprompt` — takes a message mid-prompt as a second `session/prompt`, as Antigravity does (seen on the live box):
 *   a prompt says "Working." 50 ms on, and only then is running; a prompt that comes into a running one answers that
 *   one at once, with no usage, and goes on: "Steered: <words>", its usage 20 (`byprompt:<words>` on stderr). With none,
 *   "Done: <prompt>" after `FAKE_STEER_WAIT_MS`, usage 10. `FAKE_ASK=1`: the prompt first asks permission for a
 *   command, and a prompt that comes while it waits is refused as Antigravity refuses it (`refused:<words>`).
 * - `held` — a CLI that starts a helper of its own in the background and keeps the prompt open for it, as Claude
 *   Code's connector does: the first prompt of a session says "Started.", opens the helper's call (marked in its
 *   `_meta` as `{ fake: { startedBy: "agent-1" } }`), says its own turn ended with a usage update that carries `cost`,
 *   and does not answer. It answers once the helper has ended (`FAKE_HELPER_MS`) or the session's next prompt comes,
 *   which is answered "Done: <prompt>" while the helper goes on. When the helper ends, its call is closed and the CLI
 *   says "Helper done." by itself. `held-working`: the same, and the agent goes on working itself after its turn
 *   "ended", as one a message was steered into does: "Still at it." a moment later (`FAKE_WORK_MS`), then, eight
 *   times as long after, the answer.
 * - `forks` — a CLI whose helper of its own goes on in its background past the prompt that started it, as Claude
 *   Code's `Agent` call left there does: a prompt answers "Started." at once, and a prompt that says "end it" ends the
 *   helper and answers "Ended.". Where its session was opened, or reopened, asked for it (`_meta.fake.saysHelpers`),
 *   it says the session's helpers at work, all of them each time they change, in a notification of its own beside the
 *   protocol's (`_fake/helpers`): one, "Slow count", then none. Not asked, it says nothing of them;
 * - `background` — a prompt that answers "Started it." and, a moment after its end (`FAKE_LATER_MS`), goes on by itself
 *   with no prompt running, as Claude Code does when a command it left running ends: a step, then — 50 ms on, as a busy
 *   machine reads them apart — "Finished: …", and `went-on:<session>` on stderr once it has. With `FAKE_LATER_SAYS`, those
 *   words and one more step come between the step and "Finished: …". A session it reopens replays its history first;
 * - `mcp` — a prompt that lists the tools of the `nouride` MCP server its session was given, calls `notes` with the
 *   prompt and `update`, and replies with what each answered. Its headers' `${VAR}`s are filled from its environment, as
 *   Claude Code fills them, and each session's headers as given go to stderr. A prompt holding
 *   `CALL:<tool> ARGS:{json}` on one line calls that one tool with those arguments instead, and replies
 *   "called=<tool> <what it answered>/<whether it was an error>": a CLI that hands work off with `delegate` on a tier.
 *   `FAKE_MCP_QUIET=1`: it makes that call and ends its turn with no words, as a CLI told it may add nothing does;
 *   `FAKE_MCP_QUIET=dot`: with a full stop for all its words, as one that cannot end a turn on none does.
 *   `FAKE_MCP_LISTS=open`: it lists the tools once, as its session opens, and says that list at every prompt, as a real
 *   CLI holds the tools it listed then. `FAKE_MCP_FIRST`, JSON: the updates it sends before any of that, what it did
 *   with a tool of its own first (a page it fetched itself);
 *
 * `FAKE_LIMITED`, a list of tokens: started with one of them in `FAKE_TOKEN`, as a shared account's token reaches a real
 * CLI, every prompt is refused as an account at its limit is: the limit said as a message, then a refusal whose data is
 * `{ errorKind: "rate_limit" }`, with `rateLimit.resetsAt` where `FAKE_LIMIT_RESETS` says it, in seconds. `FAKE_LIMITED_AFTER=step`: after one step of work; `=words`: the same, with "Looking." said before it; `=fetch`: as it reads a page, whose end it never says; `=mute`: after the
 * step and a word on it, the limit said in the refusal alone. A message that went into the prompt is refused as a turn of
 * its own, the limit said once more for it, as Claude Code does. Each prompt goes to stderr as
 * `prompted-as:<token> in <the profile folder's name>`. `FAKE_LIMIT_SAID`, in seconds: when the limit ends is said beside
 * the use instead, once, as it is first met in a prompt or with none running (`_meta["fake/use"].refused`), as Claude Code does.
 *
 * `FAKE_USE`, JSON by token (`{"tok-first":0.93}`): each prompt on that account says how much of its limits is used,
 * beside the context's size as claude-agent-acp says it: `_meta["fake/use"].windows`, a short one at that share
 * starting again in an hour, and a long one at a tenth.
 *
 * `FAKE_GATES=<folder>`: a prompt is held at work, or leaves a command running, on a test's word, its sessions are kept
 * in that folder, and what each process did is written there (`fake-gates.ts`). With no `FAKE_TOKEN` there, its account is
 * what `auth.json` in `FAKE_HOME` holds.
 *
 * `FAKE_TAKES`, JSON, is what it says at its handshake it takes in a prompt (`{"image":true}`); unset, text alone.
 *
 * `FAKE_AUTH=hangs` or `refuses`: told a method signed out, it never answers, or refuses it at once.
 * `FAKE_AUTH_METHODS`, a list of ids: the sign-in methods its handshake offers. `FAKE_NEEDS_TOLD`: one of them, which
 * it must be told (`authenticate`) before it opens a session, as Cursor's and Grok Build's CLIs must; each method it is
 * told goes to stderr as `told:<id>`.
 *
 * `FAKE_EFFORTS`, JSON of each model's efforts (`{"small":["low","high"]}`), adds an effort option filed under ACP's
 * `thought_level` with an id of its own, `reasoning`, whose values follow the model as Claude Code's do: a model change
 * sets the effort back to the model's first. Unset, the CLI offers no effort. An option or value it did not offer is
 * refused, as a real CLI refuses it. `FAKE_MODELS=none`: its sessions offer no model at all, as a CLI with the one
 * model does, and a session cannot be set to any.
 *
 * `FAKE_RESUMED_ON=<model>`: a session it reopens says its options, on that model, as Claude Code's says the model its
 * transcript ends on. Unset, reopening answers nothing.
 *
 * `FAKE_OPEN_GATE=<file>`: while `<file>.shut` is there, a session opened or reopened says `opening` and waits for `<file>`.
 * `FAKE_MODE_GATE=<file>`: the same, for setting a session's mode;
 * `FAKE_START_GATE=<file>`: the same, before it answers anything. Each says it waits in `<file>.waiting` too.
 *
 * Each session's folder, each mode, model and effort it is set to, and each session reopened or closed goes to stderr,
 * which the connection keeps. A closed session refuses a prompt, as claude-agent-acp does ("Session not found"), until
 * it is reopened.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { AcpError, AcpServer, authRequired, type ContentBlock, type McpServer, type PromptUsage, type SessionChannel, type SessionConfigOption, type StopReason, type ToolCall } from "@nouride/acp";
import { eventually, sleep } from "../../wait.ts";
import { Gates, LIMIT, type Speaks } from "./fake-gates.ts";

const mode = process.env.FAKE_MODE ?? "";
/** The command a default turn asks permission for. */
const RUNS = process.env.FAKE_RUNS || "git push";
// `FAKE_STARTS=<file>`: a line for each start of this CLI and each session it opens, so a test counts how often the
// daemon asked it.
if (process.env.FAKE_STARTS) appendFileSync(process.env.FAKE_STARTS, "started\n");
let sessions = 0;
/** The account it was started on: the token it was given, else the sign-in in its folder, as a CLI that keeps it in a file reads it. */
const signIn = join(process.env.FAKE_HOME ?? "", "auth.json");
const token = process.env.FAKE_TOKEN ?? (process.env.FAKE_GATES && existsSync(signIn) ? readFileSync(signIn, "utf8") : "-");
/** Whether that account is at its limit (`FAKE_LIMITED`). */
const limited = (process.env.FAKE_LIMITED ?? "").split(",").includes(token);
const gates = process.env.FAKE_GATES ? new Gates(process.env.FAKE_GATES, token, limited) : null;
const waiting = new Map<string, () => void>();
const servers = new Map<string, McpServer[]>();
/** What each session listed as it opened, under `FAKE_MCP_LISTS=open`. */
const listedAtOpen = new Map<string, string>();
/** How many prompts said their context from `FAKE_CONTEXTS`. */
let contexts = 0;
/** How many `script` prompts ended, for `FAKE_STOPS`. */
let scripted = 0;
const efforts = JSON.parse(process.env.FAKE_EFFORTS ?? "{}") as Record<string, string[]>;
const settings = new Map<string, { model: string; effort?: string }>();
const closed = new Set<string>();
/** `held` mode: each session whose first prompt is held for its helper, and what answers it when the next prompt comes. */
const heldSessions = new Map<string, () => void>();
/** `forks` mode: the sessions asked to say their helpers, as each was opened or reopened. */
const saysHelpers = new Set<string>();
const asksHelpers = (meta: unknown) => (meta as { fake?: { saysHelpers?: unknown } } | undefined)?.fake?.saysHelpers === true;
/** The folders a session was told to ask about, said on stderr. */
const saysFolders = (meta: unknown): void => {
  const about = (meta as { fake?: { asksAbout?: unknown } } | undefined)?.fake?.asksAbout;
  if (about) process.stderr.write(`asks-about:${JSON.stringify(about)}\n`);
};
/** `steer` mode: each running prompt's ear for the words a steer brings; and how many went into one of its session's. */
const steered = new Map<string, (words: string) => void>();
const wentIn = new Map<string, number>();
/** `byprompt` mode: each running prompt's end, by session, and the sessions waiting on a permission. */
const byPrompt = new Map<string, () => void>();
const asking = new Set<string>();
/** The handshake's request ids — answered with the steering extension in `steer` mode. */
const handshakes = new Set<unknown>();
const text = (blocks: ContentBlock[]) => blocks.map((block) => (block.type === "text" ? block.text : "")).join("");
/** `steer` mode: each picture it was handed, and how (`prompt`, or `steer` for one into a running prompt), to stderr. */
const picturesSaid = (how: "prompt" | "steer", blocks: ContentBlock[]) => {
  for (const block of blocks) if (block.type === "image") process.stderr.write(`picture:${how}:${block.mimeType}:${block.data}\n`);
};
/** The sign-in method it was told, where it must be told one (`FAKE_NEEDS_TOLD`). */
let told: string | null = null;
/** Whether the first prompt was refused already (`FAKE_FAIL_FIRST`), and whether the limit's end was said (`FAKE_LIMIT_SAID`). */
let refusedOnce = false;
let saidEnd = false;

/** `FAKE_OPEN_GATE=<file>`: opening or reopening a session says `opening`, and waits for the file while `<file>.shut` is there. */
async function openGate(gate: string | undefined): Promise<void> {
  if (!gate || !existsSync(`${gate}.shut`)) return;
  process.stderr.write("opening\n");
  writeFileSync(`${gate}.waiting`, "");
  // Not for good: a test that has gone would leave this process behind.
  await eventually(() => existsSync(gate), 60_000, "the gate");
}

const server = new AcpServer({
  transport: {
    send: (line) => {
      if (mode === "steer" && process.env.FAKE_STEER_OFFER !== "no") {
        // The handshake's answer says it takes a message mid-prompt, as both installed adapters do.
        const message = JSON.parse(line) as { id?: unknown; result?: Record<string, unknown> };
        if (message.result && handshakes.delete(message.id)) message.result._meta = { steering: { supported: true } };
        return void process.stdout.write(`${JSON.stringify(message)}\n`);
      }
      process.stdout.write(`${line}\n`);
    },
  },
  agentInfo: { name: "fake-cli", version: "9.9.9" },
  // `FAKE_MCP_UNSAID`: its handshake names no MCP transport, as one built-in CLI's does not.
  mcpCapabilities: process.env.FAKE_MCP_UNSAID === "1" ? {} : { http: true },
  promptCapabilities: JSON.parse(process.env.FAKE_TAKES ?? "{}") as { image?: boolean; audio?: boolean },
  authMethods: (process.env.FAKE_AUTH_METHODS?.split(",") ?? []).map((id) => ({ id, name: id })),
  handlers: {
    authenticate: async (methodId) => {
      process.stderr.write(`told:${methodId}\n`);
      // Signed out: one CLI never answers the method (Grok Build's), another refuses it at once (Cursor's).
      if (process.env.FAKE_AUTH === "hangs") await new Promise(() => {});
      if (process.env.FAKE_AUTH === "refuses") throw new Error("Failed to open browser for login");
      told = methodId;
    },
    newSession: async ({ cwd, mcpServers, meta }) => {
      if (mode === "auth" || existsSync(join(process.env.FAKE_HOME ?? "/nonexistent", "signed-out"))) {
        if (process.env.FAKE_STARTS) appendFileSync(process.env.FAKE_STARTS, "refused\n");
        throw authRequired("Authentication required");
      }
      await openGate(process.env.FAKE_OPEN_GATE);
      if (process.env.FAKE_NEEDS_TOLD && told !== process.env.FAKE_NEEDS_TOLD) throw authRequired("Authentication required: no auth method id provided");
      const sessionId = nextId();
      if (process.env.FAKE_STARTS) appendFileSync(process.env.FAKE_STARTS, "session\n");
      process.stderr.write(`cwd:${cwd}\n`);
      if (mode === "overloaded") process.stderr.write("[mcp] server 'github' not found\n");
      servers.set(sessionId, mcpServers);
      if (asksHelpers(meta)) saysHelpers.add(sessionId);
      saysFolders(meta);
      gates?.opened(sessionId);
      for (const given of mcpServers) if ("headers" in given) process.stderr.write(`mcp-headers:${given.headers.map((header) => header.value).join(" ")}\n`);
      if (mode === "mcp" && process.env.FAKE_MCP_LISTS === "open") listedAtOpen.set(sessionId, await nourideRpc(mcpServers)("tools/list", {}).then((result) => result?.tools?.map((tool) => tool.name).join(",") ?? ""));
      return {
        sessionId,
        // `FAKE_MODES` (0.8.24): the modes a stand-in for a real CLI offers, for the weekly handshake check's tests.
        modes: { currentModeId: "default", availableModes: (process.env.FAKE_MODES?.split(",") ?? ["default", "yolo"]).map((id) => ({ id, name: id })) },
        configOptions: optionsOf(sessionId),
      };
    },
    // `FAKE_LOAD=none`: a CLI that reopens no session, and says so at its handshake. `gone`: one that does, and no
    // longer has the session it is asked for.
    ...(process.env.FAKE_LOAD === "none"
      ? {}
      : {
          loadSession: async ({ sessionId, meta }: { sessionId: string; meta?: unknown }, channel: SessionChannel) => {
            if (process.env.FAKE_LOAD === "gone") throw new Error(`Session not found: ${sessionId}`);
            gates?.reopened(sessionId);
            await openGate(process.env.FAKE_OPEN_GATE);
            process.stderr.write(`loaded:${sessionId}\n`);
            closed.delete(sessionId);
            // One begun after it is another session, as a real CLI's ids are.
            sessions = Math.max(sessions, Number(/^s(\d+)$/.exec(sessionId)?.[1] ?? 0));
            if (asksHelpers(meta)) saysHelpers.add(sessionId);
            saysFolders(meta);
            if (mode === "background") channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Said long ago." } });
            if (process.env.FAKE_RESUMED_ON) {
              settings.set(sessionId, { model: process.env.FAKE_RESUMED_ON });
              return { configOptions: optionsOf(sessionId) };
            }
          },
        }),
    // Only under `FAKE_GATES`, whose sessions hold something a copy can be told by. `FAKE_FORK=none`: a CLI that copies none.
    ...(!gates || process.env.FAKE_FORK === "none"
      ? {}
      : {
          forkSession: async ({ sessionId: from, mcpServers, meta }: { sessionId: string; mcpServers: McpServer[]; meta?: unknown }) => {
            const sessionId = nextId();
            gates.copied(from, sessionId);
            servers.set(sessionId, mcpServers);
            if (asksHelpers(meta)) saysHelpers.add(sessionId);
            saysFolders(meta);
            return { sessionId, modes: { currentModeId: "default", availableModes: [{ id: "default", name: "default" }] }, configOptions: optionsOf(sessionId) };
          },
        }),
    setMode: async (_sessionId, modeId) => {
      await openGate(process.env.FAKE_MODE_GATE);
      process.stderr.write(`mode:${modeId}\n`);
    },
    setConfigOption: async (sessionId, configId, value) => {
      const option = optionsOf(sessionId).find((entry) => entry.id === configId);
      if (!option) throw new Error(`Unknown config option: ${configId}`);
      if (!option.options?.some((entry) => entry.value === value)) throw new Error(`Invalid value for config option ${configId}: ${value}`);
      const set = settings.get(sessionId)!;
      // A model's change puts the level back to the new model's first, as Claude Code's follows its model; `keepeffort`
      // keeps the level where the new model offers it, as Codex does.
      const keeps = mode === "keepeffort" && set.effort !== undefined && efforts[value]?.includes(set.effort);
      if (configId === "model") settings.set(sessionId, { model: value, ...(keeps ? { effort: set.effort } : efforts[value]?.[0] ? { effort: efforts[value][0] } : {}) });
      else set.effort = value;
      process.stderr.write(`${configId}:${value}\n`);
      return { configOptions: optionsOf(sessionId) };
    },
    prompt: async ({ sessionId, prompt }, channel) => {
      if (closed.has(sessionId)) throw new Error(`Session not found: ${sessionId}`);
      if (await answeredAtGate(sessionId, text(prompt), channel)) return ended();
      // `FAKE_FAIL_FIRST=1`: the process's first prompt is refused as an overloaded model's is, and the ones after it are answered.
      if (process.env.FAKE_FAIL_FIRST === "1" && !refusedOnce) {
        refusedOnce = true;
        throw new Error("the model is overloaded, try again later");
      }
      if (mode === "mcp") {
        for (const update of JSON.parse(process.env.FAKE_MCP_FIRST ?? "[]") as never[]) channel.update(update);
        if (!(await mayCallNouride(channel))) {
          channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "refused before the call" } });
          return "end_turn";
        }
        const said = await useNouride(servers.get(sessionId) ?? [], text(prompt), listedAtOpen.get(sessionId));
        const quiet = process.env.FAKE_MCP_QUIET;
        if (quiet !== "1") channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: quiet === "dot" ? "." : said } });
        return "end_turn";
      }
      if (mode === "steer") {
        picturesSaid("prompt", prompt);
        channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Working." } });
        const toolMs = Number(process.env.FAKE_TOOL_MS ?? 0);
        const tool = (left: number) => {
          const id = `s${sessions}-${left}`;
          const helpers = process.env.FAKE_TOOL_HELPER === "1" ? { _meta: { fake: { startedBy: "agent-1" } } } : {};
          channel.update({ sessionUpdate: "tool_call", toolCallId: id, title: "bun test", kind: "execute", name: "Bash", status: "in_progress", ...helpers });
          setTimeout(() => {
            process.stderr.write("tool-done\n");
            channel.update({ sessionUpdate: "tool_call_update", toolCallId: id, status: "completed" });
            if (left > 1) setTimeout(() => tool(left - 1), 5);
          }, toolMs);
        };
        // 50 ms after "Working.", as a busy machine reads the two apart: a test sends its words once the call is open.
        if (toolMs > 0) setTimeout(() => tool(Number(process.env.FAKE_TOOLS ?? 1)), 50);
        const words = await new Promise<string | null>((resolve) => {
          steered.set(sessionId, resolve);
          setTimeout(() => resolve(null), Number(process.env.FAKE_STEER_WAIT_MS ?? 3_000));
        });
        steered.delete(sessionId);
        channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: words ? `Steered: ${words}` : `Done: ${text(prompt)}` } });
        return "end_turn";
      }
      if (mode === "byprompt") return await byPromptAnswer(sessionId, prompt, channel);
      if (mode === "held" || mode === "held-working") {
        const said = (words: string) => channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: words } });
        if (heldSessions.has(sessionId)) {
          // The session's next prompt: the one held for the helper answers now, and this one is answered for itself.
          heldSessions.get(sessionId)!();
          said(`Done: ${text(prompt)}`);
          return "end_turn";
        }
        const helpers = { _meta: { fake: { startedBy: "agent-1" } } };
        said("Started.");
        channel.update({ sessionUpdate: "tool_call", toolCallId: "h1", title: "bun test", kind: "execute", name: "Bash", status: "in_progress", ...helpers });
        channel.update({ sessionUpdate: "usage_update", used: 1_000, size: 200_000, cost: { amount: 0.01, currency: "USD" } } as never);
        if (mode === "held-working") {
          const work = Number(process.env.FAKE_WORK_MS ?? 150);
          return await new Promise<"end_turn">((resolve) => {
            setTimeout(() => {
              said(" Still at it.");
              // Then quiet for longer than it was before its word: nothing of its own, the helper's call open all the while.
              setTimeout(() => {
                channel.update({ sessionUpdate: "tool_call_update", toolCallId: "h1", status: "completed", ...helpers });
                said(" All done.");
                resolve("end_turn");
              }, work * 8);
            }, work);
          });
        }
        const movedOn = new Promise<"moved on">((resolve) => heldSessions.set(sessionId, () => resolve("moved on")));
        const helperEnded = new Promise<"helper ended">((resolve) => setTimeout(() => resolve("helper ended"), Number(process.env.FAKE_HELPER_MS ?? 400)));
        const ended = await Promise.race([helperEnded, movedOn]);
        const finish = () => {
          channel.update({ sessionUpdate: "tool_call_update", toolCallId: "h1", status: "completed", ...helpers });
          // One more step of the helper's, then the agent's own word of what came of it.
          channel.update({ sessionUpdate: "tool_call", toolCallId: "h2", title: "cat report", kind: "read", name: "Read", status: "in_progress", ...helpers });
          channel.update({ sessionUpdate: "tool_call_update", toolCallId: "h2", status: "completed", ...helpers });
          said("Helper done.");
          process.stderr.write(`helper-done:${sessionId}\n`);
        };
        // `FAKE_HELPER_ASKS=1`: the helper asks leave for a command of its own before it ends, the turn over by then.
        if (ended === "helper ended" && process.env.FAKE_HELPER_ASKS === "1") {
          const asked = await channel.requestPermission({ toolCallId: "h3", title: "git push", kind: "execute", name: "Bash", rawInput: { command: "git push" }, ...helpers } as never, [{ optionId: "ok", name: "Allow", kind: "allow_once" }]);
          process.stderr.write(`helper-asked:${asked.outcome}\n`);
        }
        if (ended === "helper ended") finish();
        // Handed off to the next prompt: the helper goes on, and what comes of it is said with no prompt running.
        else setTimeout(finish, Number(process.env.FAKE_HELPER_MS ?? 400));
        process.stderr.write(`held-answered:${ended}\n`);
        // `FAKE_HELD_TOKENS`: what the whole prompt spent, its helpers' work with it.
        const spent = Number(process.env.FAKE_HELD_TOKENS ?? 0);
        return spent > 0 ? { stopReason: "end_turn" as const, usage: { totalTokens: spent, inputTokens: spent, outputTokens: 0, cachedReadTokens: null, cachedWriteTokens: null } } : "end_turn";
      }
      if (mode === "command") {
        channel.update({ sessionUpdate: "tool_call", toolCallId: "c1", title: "ffmpeg -i talk.mp4 cut.mp4", kind: "execute", name: "Bash", status: "in_progress" });
        // Told to stop itself, as a stop sent to every process of a service reaches it: it kills its command, closes
        // the call with the command's exit, ends the prompt as cancelled, and the process after it — as Claude Code does.
        const told = await new Promise<"cancel" | "term">((resolve) => (waiting.set(sessionId, () => resolve("cancel")), process.once("SIGTERM", () => resolve("term"))));
        if (told === "term") setTimeout(() => process.exit(0), 50);
        channel.update({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "failed", content: [{ type: "content", content: { type: "text", text: told === "term" ? "Exit code 137" : "The user doesn't want to proceed with this tool use." } }] });
        return "cancelled";
      }
      if (mode === "slow" || mode === "deaf") {
        channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "On it." } });
        return await new Promise((resolve) => waiting.set(sessionId, () => mode === "slow" && resolve("cancelled")));
      }
      if (mode === "forks") return forksAnswer(sessionId, prompt, channel);
      if (mode === "background") return goesOnByItself(sessionId, prompt, channel);
      if (mode === "script") {
        for (const entry of JSON.parse(process.env.FAKE_SCRIPT ?? "[]") as Record<string, unknown>[]) {
          // Fixed: the CLI's own pace between its updates, which is what a test using this mode is about.
          if (typeof entry.sleep === "number") await sleep(entry.sleep);
          // The prompt as it came, said back: what a test reads a note in.
          else if (entry.echo === true) channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: text(prompt) } });
          else channel.update(entry as never);
        }
        // `FAKE_STOPS`, a list: how each prompt in turn ends.
        return (process.env.FAKE_STOPS?.split(",")[scripted++] as StopReason | undefined) ?? "end_turn";
      }
      if (mode === "look") {
        channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: JSON.stringify(prompt) } });
        return "end_turn";
      }
      if (mode === "explain") {
        channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "The build failed on step two: the cache " } });
        channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "held an old lockfile, so I clear it and run it again." } });
        channel.update({ sessionUpdate: "tool_call", toolCallId: "e1", title: "Terminal", kind: "execute", name: "Bash", status: "pending", rawInput: {} });
        channel.update({ sessionUpdate: "tool_call_update", toolCallId: "e1", title: "rm -rf .cache && bun run build", rawInput: { command: "rm -rf .cache && bun run build" } });
        channel.update({ sessionUpdate: "tool_call_update", toolCallId: "e1", status: "in_progress" });
        channel.update({ sessionUpdate: "tool_call_update", toolCallId: "e1", status: "completed", content: [{ type: "content", content: { type: "text", text: "built" } }] });
        channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Green now." } });
        return "end_turn";
      }
      if (mode === "byid") return await askedById(channel);
      if (mode === "badplan") channel.update({ sessionUpdate: "plan" } as never);
      if (mode === "usage") channel.update({ sessionUpdate: "usage_update", used: 42_000, size: 200_000 });
      // `FAKE_CONTEXTS`, a list of token counts: the context each prompt in turn says, as one the CLI compacted falls.
      const context = process.env.FAKE_CONTEXTS?.split(",")[contexts++];
      if (context) channel.update({ sessionUpdate: "usage_update", used: Number(context), size: 200_000 });
      if (mode === "overloaded") throw new Error("the model is overloaded, try again later");
      if (process.env.FAKE_TOKEN) process.stderr.write(`prompted-as:${process.env.FAKE_TOKEN} in ${basename(process.env.FAKE_HOME ?? "")}\n`);
      const share = (JSON.parse(process.env.FAKE_USE ?? "{}") as Record<string, number>)[token];
      if (share !== undefined) {
        const seconds = Math.floor(Date.now() / 1000);
        const windows = { short: { share, starts: seconds + 3_600 }, long: { share: 0.1, starts: seconds + 86_400 } };
        channel.update({ sessionUpdate: "usage_update", used: 1_000, size: 200_000, _meta: { "fake/use": { windows } } } as never);
      }
      if (limited) limitReached(sessionId, channel);
      channel.update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Looking first." } });
      channel.update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "echo hi", kind: "execute", name: "Bash", status: "in_progress" });
      channel.update({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", content: [{ type: "content", content: { type: "text", text: "hi" } }] });
      channel.update({ sessionUpdate: "tool_call", toolCallId: "t2", title: RUNS, kind: "execute", name: "Bash", status: "pending", rawInput: { command: RUNS } });
      const answer = await channel.requestPermission({ toolCallId: "t2", title: RUNS, kind: "execute", name: "Bash", rawInput: { command: RUNS } }, [
        { optionId: "ok", name: "Allow", kind: "allow_once" },
        { optionId: "no", name: "Reject", kind: "reject_once" },
      ]);
      const allowed = answer.outcome === "selected" && answer.optionId === "ok";
      channel.update({ sessionUpdate: "tool_call_update", toolCallId: "t2", status: allowed ? "completed" : "failed" });
      channel.update({ sessionUpdate: "plan", entries: [{ content: "push it", priority: "high", status: allowed ? "completed" : "pending" }] });
      channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Done: ${text(prompt)}` } });
      return ended();
    },
    cancel: (sessionId) => {
      process.stderr.write(`cancel:${sessionId}\n`);
      waiting.get(sessionId)?.();
    },
    closeSession: async (sessionId) => {
      closed.add(sessionId);
      gates?.closed(sessionId);
      process.stderr.write(`closed:${sessionId}\n`);
    },
  },
});

/** A prompt answered; `usage`: with what it spent, as ACP's unstable `PromptResponse.usage` says it. */
const ended = () => (mode === "usage" ? ({ stopReason: "end_turn", usage: { totalTokens: 1234, inputTokens: 100, outputTokens: 234, cachedReadTokens: 800, cachedWriteTokens: 100 } } as const) : ("end_turn" as const));

/** A prompt that is the gates' to answer (`fake-gates.ts`), answered or refused as they say; false for any other. */
async function answeredAtGate(sessionId: string, prompt: string, channel: SessionChannel): Promise<boolean> {
  // Its context is counted as each of its messages starts, not for a request refused, and once more as a turn of its own ends.
  const counted = { sessionUpdate: "usage_update", used: 1_000, size: 200_000 } as const;
  const adds = (words: string) => channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: words } });
  const cli: Speaks = {
    says: (words) => {
      if (words === LIMIT) saysEnd(channel);
      else channel.update(counted);
      adds(words);
    },
    adds,
    reads: (status) =>
      channel.update(status === "in_progress" ? { sessionUpdate: "tool_call", toolCallId: "r1", title: "cat its.log", kind: "read", status } : { sessionUpdate: "tool_call_update", toolCallId: "r1", status }),
    // Its model's own limit: the account's windows, said beside it, have room.
    helperRefused: () => saysEnd(channel, 0.4),
    ends: () => channel.update({ ...counted, cost: { amount: 0.01, currency: "USD" } } as never),
  };
  const came = await gates?.prompted(sessionId, prompt, cli);
  if (came === "refused") limitReached(sessionId, channel);
  return came === "answered";
}

/** The id of a session begun here: `s1`, `s2`, and under `FAKE_GATES` its process's too, as no two real sessions share one. */
function nextId(): string {
  sessions += 1;
  return `${gates?.ids ?? ""}s${sessions}`;
}

/** When the limit ends, beside the use (`FAKE_LIMIT_SAID`), of which `share` is used: the first time alone. */
function saysEnd(channel: SessionChannel, share = 1): void {
  const starts = Number(process.env.FAKE_LIMIT_SAID ?? 0);
  if (!starts || saidEnd) return;
  saidEnd = true;
  channel.update({ sessionUpdate: "usage_update", used: 1_000, size: 200_000, _meta: { "fake/use": { windows: { short: { share, starts } }, refused: starts } } } as never);
}

/** A prompt refused as an account at its limit is (`FAKE_LIMITED`), after some work (`FAKE_LIMITED_AFTER`): said as a message, then refused with the limit in its data. */
function limitReached(sessionId: string, channel: SessionChannel): never {
  const after = process.env.FAKE_LIMITED_AFTER ?? "";
  const says = (words: string) => channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: words } });
  if (after === "words") says("Looking.");
  if (["step", "words", "mute"].includes(after)) {
    channel.update({ sessionUpdate: "tool_call", toolCallId: "l1", title: "git status", kind: "execute", name: "Bash", status: "in_progress" });
    channel.update({ sessionUpdate: "tool_call_update", toolCallId: "l1", status: "completed", content: [{ type: "content", content: { type: "text", text: "clean" } }] });
  }
  if (after === "fetch") channel.update({ sessionUpdate: "tool_call", toolCallId: "l1", title: "Fetch https://example.com", kind: "fetch", name: "WebFetch", status: "in_progress" });
  gates?.refused(sessionId);
  saysEnd(channel);
  says(after === "mute" ? "Pushed; no tag yet." : LIMIT);
  for (let left = wentIn.get(sessionId) ?? 0; left > 0; left -= 1) {
    channel.update({ sessionUpdate: "usage_update", used: 1_000, size: 200_000, cost: { amount: 0.01, currency: "USD" } } as never);
    says(LIMIT);
  }
  const resets = process.env.FAKE_LIMIT_RESETS;
  throw new AcpError(-32603, `Internal error: ${LIMIT}`, { errorKind: "rate_limit", ...(resets ? { rateLimit: { resetsAt: Number(resets) } } : {}) });
}

/** A session's options: its model, and its effort where `FAKE_EFFORTS` gives its model any. */
function optionsOf(sessionId: string): SessionConfigOption[] {
  if (!settings.has(sessionId)) settings.set(sessionId, { model: "small", ...(efforts.small?.[0] ? { effort: efforts.small[0] } : {}) });
  const set = settings.get(sessionId)!;
  const levels = efforts[set.model] ?? [];
  return [
    ...(process.env.FAKE_MODELS === "none" ? [] : [{ id: "model", category: "model", type: "select" as const, currentValue: set.model, options: [{ value: "small" }, { value: "big" }] }]),
    ...(levels.length > 0 ? [{ id: "reasoning", name: "Reasoning", category: "thought_level", type: "select", currentValue: set.effort, options: levels.map((value) => ({ value })) }] : []),
  ];
}

/**
 * `background`: answers "Started it." and goes on by itself a moment after the prompt's end, with no prompt running. With
 * `FAKE_LATER_SAYS`, those words and one more step come before "Finished: …", as Claude Code writes "checking two things
 * before I report" between reading a command's output and looking further.
 */
function goesOnByItself(sessionId: string, prompt: ContentBlock[], channel: SessionChannel): "end_turn" {
  const call = sessions;
  channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Started it." } });
  setTimeout(() => {
    channel.update({ sessionUpdate: "usage_update", used: 1, size: 10 });
    channel.update({ sessionUpdate: "tool_call", toolCallId: `b${call}`, title: "cat out.log", kind: "read", name: "Read", status: "in_progress" });
    channel.update({ sessionUpdate: "tool_call_update", toolCallId: `b${call}`, status: "completed" });
    if (process.env.FAKE_LATER_SAYS) {
      channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: process.env.FAKE_LATER_SAYS } });
      channel.update({ sessionUpdate: "tool_call", toolCallId: `c${call}`, title: "cat full.out", kind: "read", name: "Read", status: "in_progress" });
      channel.update({ sessionUpdate: "tool_call_update", toolCallId: `c${call}`, status: "completed" });
    }
    setTimeout(() => {
      channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Finished: ${text(prompt)}` } });
      process.stderr.write(`went-on:${sessionId}\n`);
    }, 50);
  }, Number(process.env.FAKE_LATER_MS ?? 100));
  return "end_turn";
}

/** Codex's form (codex-acp 2.13.0, seen in the dev sandbox): the call said in full, then asked for by its id alone. */
async function askedById(channel: SessionChannel): Promise<"end_turn"> {
  channel.update({ sessionUpdate: "tool_call", toolCallId: "m1", kind: "execute", title: "nouride: memory", status: "in_progress", rawInput: { server: "nouride", tool: "memory", arguments: { query: "pineapple" } } });
  const answer = await channel.requestPermission({ toolCallId: "m1", kind: "execute", status: "pending" } as never, [
    { optionId: "ok", name: "Allow", kind: "allow_once" },
    { optionId: "no", name: "Cancel", kind: "reject_once" },
  ]);
  channel.update({ sessionUpdate: "tool_call_update", toolCallId: "m1", status: answer.outcome === "selected" && answer.optionId === "ok" ? "completed" : "failed" });
  return "end_turn";
}

/** What the CLI would do with Nouride's MCP server: list its tools, call two, and say what came back. */
/**
 * `FAKE_MCP_ASKS`: it asks before calling this tool of the server it was given, as a CLI on a mode that asks does.
 * `FAKE_MCP_ASKS_AS=grok`: it asks as Grok Build does, with no name: the tool in the title and in its input's `tool_name`.
 * `FAKE_MCP_ASKS_AS=antigravity`: as the newest Antigravity does, by its one tool for every server's.
 * `FAKE_MCP_ASKS_AS=command`: it asks for a command of its own that has the tool's name among its words.
 * `FAKE_MCP_ASKS_AS=codex`: as Codex does (codex-acp 2.13.0), the call said first, `nouride: notes` over its server and
 * tool, then asked for by its id alone.
 */
async function mayCallNouride(channel: SessionChannel): Promise<boolean> {
  const asks = process.env.FAKE_MCP_ASKS;
  if (!asks) return true;
  if (process.env.FAKE_MCP_ASKS_AS === "codex") channel.update({ sessionUpdate: "tool_call", toolCallId: "m1", kind: "execute", title: `nouride: ${asks}`, status: "in_progress", rawInput: { server: "nouride", tool: asks, arguments: { text: "hello" } } });
  const line = `cat list.txt nouride__${asks}`;
  const forms: Record<string, Omit<ToolCall, "toolCallId">> = {
    grok: { title: `nouride__${asks}`, kind: "other", rawInput: { variant: "UseTool", tool_name: `nouride__${asks}`, tool_input: { text: "hello" } } },
    antigravity: { title: `MCP Tool ${asks}`, name: "call_mcp_tool", kind: "other", rawInput: { ServerName: "nouride", ToolName: asks, Arguments: { text: "hello" } } },
    codex: { kind: "execute", status: "pending" },
    command: { title: line, kind: "execute", rawInput: { command: line } },
  };
  const form = forms[process.env.FAKE_MCP_ASKS_AS ?? ""] ?? { title: `mcp_nouride_${asks}`, name: `mcp_nouride_${asks}`, kind: "other", rawInput: { text: "hello" } };
  const call = { toolCallId: "m1", ...form } as ToolCall & { title: string };
  const asked = await channel.requestPermission(call, [
    { optionId: "ok", name: "Allow", kind: "allow_once" },
    { optionId: "no", name: "Reject", kind: "reject_once" },
  ]);
  return asked.outcome === "selected" && asked.optionId === "ok";
}

type NourideResult = { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean };

/** A call to the `nouride` server a session was given; undefined where it was given none. */
function nourideRpc(given: McpServer[]): (method: string, params: unknown) => Promise<NourideResult | undefined> {
  const server = given.find((entry) => entry.name === "nouride");
  if (!server || !("url" in server)) return async () => undefined;
  const filled = (value: string) => value.replace(/\$\{(\w+)\}/g, (_, name: string) => process.env[name] ?? "");
  const headers = { "content-type": "application/json", ...Object.fromEntries(server.headers.map((header) => [header.name, filled(header.value)])) };
  let id = 0;
  return async (method, params) => {
    const response = await fetch(server.url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
    return ((await response.json()) as { result: NourideResult }).result;
  };
}

async function useNouride(given: McpServer[], prompt: string, listedThen?: string): Promise<string> {
  if (!given.some((entry) => entry.name === "nouride" && "url" in entry)) return "no nouride server";
  const call = nourideRpc(given);
  const rpc = async (method: string, params: unknown) => (await call(method, params))!;
  const asked = /CALL:(\w+) ARGS:(\{.*\})/.exec(prompt);
  if (asked) {
    const called = await rpc("tools/call", { name: asked[1], arguments: JSON.parse(asked[2]!) });
    return `called=${asked[1]} ${called.content?.[0]?.text}/${called.isError}`;
  }
  const listed = listedThen ?? (await rpc("tools/list", {})).tools?.map((tool) => tool.name).join(",");
  const notes = await rpc("tools/call", { name: "notes", arguments: { text: prompt } });
  const update = await rpc("tools/call", { name: "update", arguments: { action: "check" } });
  return `listed=${listed} notes=${notes.content?.[0]?.text}/${notes.isError} update=${update.content?.[0]?.text}/${update.isError}`;
}

/** `steer` mode: the extension `AcpServer` does not know, answered here — true where the line was it. */
function steering(line: string): boolean {
  const message = JSON.parse(line) as { id?: unknown; method?: string; params?: { sessionId?: string; prompt?: ContentBlock[] } };
  if (message.method === "initialize") handshakes.add(message.id);
  if (message.method !== "_session/steering") return false;
  const words = text(message.params?.prompt ?? []);
  process.stderr.write(`steer:${words}\n`);
  picturesSaid("steer", message.params?.prompt ?? []);
  let outcome = process.env.FAKE_STEER ?? "injected";
  const session = message.params?.sessionId ?? "";
  const ear = steered.get(session);
  if (outcome === "injected") {
    if (ear) ear(words);
    else outcome = "promptRequired";
  }
  if (outcome === "startedNewTurn") wentIn.set(session, (wentIn.get(session) ?? 0) + 1);
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { outcome } })}\n`);
  if (process.env.FAKE_STEER_DIES === "1") setTimeout(() => process.exit(1), 50);
  return true;
}

let buffer = "";
await openGate(process.env.FAKE_START_GATE);
process.stdin.on("data", (chunk) => {
  buffer += chunk.toString();
  let index: number;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    if (mode === "steer" && steering(line)) continue;
    server.receive(line);
  }
});
process.stdin.on("end", () => process.exit(0));

/** `forks` mode's prompt: a helper started in the background, or ended, and said where the session was asked to say them. */
function forksAnswer(sessionId: string, prompt: ContentBlock[], channel: SessionChannel): StopReason {
  const ends = text(prompt).includes("end it");
  // Its own notification, written as its connector writes one: no method of the protocol's.
  if (saysHelpers.has(sessionId)) process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", method: "_fake/helpers", params: { sessionId, helpers: ends ? [] : [{ id: "t1", title: "Slow count" }] } })}\n`);
  channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: ends ? "Ended." : "Started." } });
  return "end_turn";
}

/** `byprompt` mode's prompt: one into a running prompt ends that one and goes on, refused while it waits on a permission. */
async function byPromptAnswer(sessionId: string, prompt: ContentBlock[], channel: SessionChannel): Promise<StopReason | { stopReason: StopReason; usage: PromptUsage }> {
  const said = (words: string) => channel.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: words } });
  const running = byPrompt.get(sessionId);
  if (running && asking.has(sessionId)) {
    process.stderr.write(`refused:${text(prompt)}\n`);
    throw new Error(`Can't add this prompt to session ${sessionId}: the running prompt is waiting for a permission or question answer; answer it or send session/cancel, then send this prompt again`);
  }
  if (running) {
    byPrompt.delete(sessionId);
    running();
    process.stderr.write(`byprompt:${text(prompt)}\n`);
    said(`Steered: ${text(prompt)}`);
    return { stopReason: "end_turn", usage: { totalTokens: 20, inputTokens: 15, outputTokens: 5, cachedReadTokens: null, cachedWriteTokens: null } };
  }
  await sleep(50);
  said("Working.");
  const ended = new Promise<"steered" | "done">((resolve) => {
    byPrompt.set(sessionId, () => resolve("steered"));
    setTimeout(() => resolve("done"), Number(process.env.FAKE_STEER_WAIT_MS ?? 3_000));
  });
  if (process.env.FAKE_ASK === "1") {
    asking.add(sessionId);
    const toolCall = { toolCallId: `a${sessions}`, title: "touch b.txt", kind: "execute" as const, name: "Bash", status: "pending" as const, rawInput: { command: "touch b.txt" } };
    channel.update({ sessionUpdate: "tool_call", ...toolCall });
    await channel.requestPermission(toolCall, [
      { optionId: "allow", name: "Allow", kind: "allow_once" },
      { optionId: "reject", name: "Reject", kind: "reject_once" },
    ]);
    asking.delete(sessionId);
    channel.update({ sessionUpdate: "tool_call_update", toolCallId: toolCall.toolCallId, status: "completed" });
  }
  if ((await ended) === "steered") return "end_turn";
  byPrompt.delete(sessionId);
  said(`Done: ${text(prompt)}`);
  return { stopReason: "end_turn", usage: { totalTokens: 10, inputTokens: 8, outputTokens: 2, cachedReadTokens: null, cachedWriteTokens: null } };
}
