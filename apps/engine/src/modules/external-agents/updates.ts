/**
 * What a coding CLI says while it works, read as a turn of Nouride's (0.8.1).
 *
 * ACP streams a prompt as `session/update`s; the executor's own turn is a run of steps — `tool`, `tool_done`,
 * `reasoning` — and the reply's deltas. This reads one into the other, so a CLI's turn lands in the same turn record,
 * event stream, chat bubble and mission count a model's does, with nothing downstream told which it was. Pure: the
 * runner feeds it updates and hands what comes out to the turn's sinks.
 */

import { blockText, endsTurn, helpersUpdate, type CliRow, type PlanEntry, type RequestPermissionParams, type SessionUpdate, type ToolCall, type ToolKind } from "@nouride/acp";
import { clip, contained, createLogger, fileOf } from "@nouride/shared";
import type { ToolStep } from "@/modules/llm/executor/types.ts";
import { lentToolOf } from "./permission.ts";
import { PromptSpend } from "./usage.ts";
import { OUTPUT_LINE_MS, OutputLine, PrintedLines } from "@/commons/output-line.ts";

const log = createLogger("external-agents");

/** Where a read update goes: the turn's own sinks. */
export interface UpdateSink {
  text(delta: string): void;
  activity(kind: "reasoning" | "tool" | "tool_done" | "output", text: string, detail?: Record<string, unknown>): void;
  plan(entries: PlanEntry[]): void;
  /**
   * The reply's words before a step, said to the chat now, each a message of its own as the CLI's terminal shows it
   * (`ExecutorDeps.onPreamble`). Resolves true where they went out, so the answer at the end does not say them again.
   */
  preamble(text: string): Promise<boolean>;
  /** Its context as it says now: the tokens in it, of its window — what `/status` tells (0.8.8). */
  context?(used: number, size: number): void;
  /** The last tool call open has ended: a message held for it goes in now (`steering.ts`). */
  idle?(): void;
}

/** A tool result's text in a step line, cut: the step is a line in a chat bubble, not the output. */
const RESULT_LINE = 160;

/**
 * How long a CLI is quiet after words it wrote while a step of its own runs before they are a message of their own.
 * Antigravity's chunks of one message came 0.4 s apart on the live box; a start, not measured further.
 */
const WORDS_WHILE_WORKING_QUIET_MS = 2_000;

/**
 * The tool of Nouride's a call of this kind is like: the chat's bubble marks a step by it (`chat-progress.ts`). A CLI's
 * step is its command alone — "git status" — which names none, and every one was marked 🔧 (0.8.5).
 */
const LIKE: Partial<Record<ToolKind, string>> = { execute: "exec", read: "read", edit: "edit", delete: "edit", move: "edit", search: "search", fetch: "web_fetch" };

/**
 * How long a command's step waits for what its CLI says the command is for. Claude Code writes that after the command,
 * and its connector reports the input as it is written: the command comes a moment before the words for it, and runs
 * only once both are there.
 */
const WORDS_FOR_COMMAND_MS = 1_500;

/**
 * What a command's own input says it is for, its CLI's words for a person ("Run the test suite"), under either name
 * Claude Code takes it by. Asked of a command alone: another tool's `description` is one of its arguments.
 */
function aboutOf(call: Pick<OpenCall, "like" | "seen">): string | undefined {
  const input = call.seen.rawInput;
  if (call.like !== "exec" || input === null || typeof input !== "object") return undefined;
  const { description, command_description } = input as Record<string, unknown>;
  return [description, command_description].find((words): words is string => typeof words === "string" && words.trim() !== "")?.trim();
}

interface OpenCall {
  name: string;
  title: string;
  like: string | undefined;
  startedAt: number;
  /** Whether its `tool` step is out. Not while Claude Code still streams the input: its title is "Terminal" then. */
  announced: boolean;
  /** Whether it is the agent's own: not a call of a helper the CLI started itself (`CliRow.helper`). */
  own: boolean;
  /** Whether it is the agent's own read of the web (`readsWeb`): outside content for the turn, and for its step. */
  outside: boolean;
  /** What the CLI has said of the call so far, for a permission request that names it by its id alone (`filled`). */
  seen: Pick<ToolCall, "name" | "title" | "kind" | "rawInput">;
  /** Whether where it works was told (`says.worksAt`): once a call. */
  placed: boolean;
  /** The dashboard page of what it works at, where that is an artifact of the agent's: its step carries it once it ends. */
  page?: string;
  /** The line its command is at, from the output its CLI reports while it runs, masked as a stream first (`commons/output-line.ts`). */
  output?: { mask: (piece: string) => string; lines: PrintedLines };
}

/** The fields of `update` the CLI set, over what was seen of the call before. */
function seenWith(seen: OpenCall["seen"], update: ToolCall): OpenCall["seen"] {
  return {
    ...seen,
    ...(update.name?.trim() ? { name: update.name } : {}),
    ...(update.title?.trim() ? { title: update.title } : {}),
    ...(update.kind ? { kind: update.kind } : {}),
    ...(update.rawInput !== undefined && update.rawInput !== null ? { rawInput: update.rawInput } : {}),
  };
}

/** The reply between two steps: one message of the CLI's, and whether the chat already has it. */
interface Part {
  text: string;
  said: boolean;
  offered: boolean;
}

export class UpdateReader {
  private reply = "";
  private thought = "";
  /** Whether a step came since the reply's last words: what the CLI says next is a message of its own. */
  private stepped = false;
  /** Whether its words surely ended since: a call of its own began, it thought, or what it said was set apart. */
  private ended = false;
  /** The message its last words were of, where its connector names one (`messageId`). */
  private message: string | undefined;
  private readonly open = new Map<string, OpenCall>();
  private readonly done: ToolStep[] = [];
  private readonly parts: Part[] = [];
  private readonly offers: Promise<unknown>[] = [];
  private calls = 0;
  /** Whether its prompt did a step: none of what was read in front of it (`apart`), and none of a helper's at work beside it. */
  worked = false;
  private readonly spend = new PromptSpend();
  /** Words written while a step of the agent's own runs, waiting for the CLI to go quiet (`whileWorking`). */
  private quiet: ReturnType<typeof setTimeout> | undefined;
  /** The command whose step waits for what it is for (`moreOf`). */
  private wordless: { callId: string; timer: ReturnType<typeof setTimeout> } | undefined;

  constructor(
    private readonly sink: UpdateSink,
    private readonly now: () => number = Date.now,
    /**
     * How this CLI's connector marks a helper's call and says the CLI's own turn ended (`CliRow`); neither where it
     * says none. `made`: what a tool of Nouride's the CLI called made that a page follows, handed over once
     * (`LentTools.takeMade`), for the step that ends next. `fetches`: its own tools that read the web, by name
     * (`CliRow.fetches`). `outside`: told when a call of the agent's own reads the web, by the name a person is then
     * asked with (`LentTools.readOutside`). `worksAt`: told where a call of the agent's own works, a file or a folder,
     * once its CLI says: a project there has conventions its next turn is told (`ProjectNotes.stepped`), and an artifact
     * there is answered with its page, which the step carries once it ends well. `madeSince`: for a call that named no
     * artifact, the page of the one changed since it began. `masked`: a masker for one running command's output, as a
     * stream (`KeptMasked.printed`).
     */
    private readonly says: { helper?: CliRow["helper"]; ended?: CliRow["ended"]; notice?: CliRow["notice"]; fetches?: readonly string[]; made?: () => { page?: string; liveEdit?: string } | null; outside?: (what: string) => void; worksAt?: (path: string) => string | null; madeSince?: (since: number) => string | null; masked?: () => (piece: string) => string } = {},
    private readonly quietMs = WORDS_WHILE_WORKING_QUIET_MS,
    private readonly wordsMs = WORDS_FOR_COMMAND_MS,
  ) {}

  /** A message's text without what the CLI says of itself at its start (`CliRow.notice`), each such line logged. */
  private withoutNotice(said: string): string {
    let left = said;
    for (let found = this.says.notice?.exec(left); found && found[0]; found = this.says.notice?.exec(left)) {
      log.info("a coding CLI's own warning was kept out of the agent's words", { warning: clip(found[0].trim(), 300, 0) });
      left = left.slice(found[0].length);
    }
    return left;
  }

  /** When the CLI's own turn last ended, where nothing of the agent's own came since; null while it works. */
  private endedAt: number | null = null;
  /** When a helper the CLI started last did something. */
  private helperAt: number | null = null;

  /**
   * Whether the agent's own work has ended and helpers it started work on behind a prompt its connector keeps open:
   * its turn ended `quietMs` ago or more, nothing of its own came since, and a helper is at work now or was within
   * that time. The chat's turn ends there (`runner.ts`); the helpers go on, and what the agent says of them when they
   * end is said by itself.
   */
  heldFor(quietMs: number): boolean {
    if (this.endedAt === null || this.now() - this.endedAt < quietMs || this.running > 0) return false;
    return this.open.size > 0 || (this.helperAt !== null && this.now() - this.helperAt < quietMs);
  }

  /** The reply as it stands: every message chunk, in order. */
  get text(): string {
    return this.reply.trim();
  }

  get steps(): readonly ToolStep[] {
    return this.done;
  }

  get toolCalls(): number {
    return this.calls;
  }

  /** What the prompt has spent so far, estimated from its context as the CLI said it (`PromptSpend`). */
  get spent(): number {
    return this.spend.tokens;
  }

  /** Whether a step is open: the CLI is still at work, however long it has said nothing (`own-words.ts`). */
  get working(): boolean {
    return this.open.size > 0;
  }

  /** The reply as the chat still needs it: every message of it the chat was not already given before a step. */
  get unsaid(): string {
    return this.parts.filter((part) => !part.said).map((part) => part.text.trim()).filter(Boolean).join("\n\n");
  }

  /** Whether any message of the reply went to the chat on its own, before the answer. Final once `settled`. */
  get spoke(): boolean {
    return this.parts.some((part) => part.said);
  }

  /** The reply's last message, said already or not: the answer of a turn that ended on a step's opening line. */
  get last(): string {
    return this.parts.at(-1)?.text.trim() ?? "";
  }

  /**
   * The end of what it said taken back, each message there that its `refusal` says too: a CLI refused for its account's
   * limit says that in the agent's words, once for each message that was refused. With no refusal to go by, its last and
   * any like it. `whole`: all of it since what was read in front of the prompt, or since its last step, as its message
   * is sent again and answered anew. Never a message the chat was offered: that is the agent's.
   */
  takeBack(whole: boolean, refusal = this.last): void {
    while (this.parts.at(-1)?.offered === false && (whole || refusal.includes(this.last))) this.parts.pop();
    this.reply = this.parts.map((part) => part.text.trim()).filter(Boolean).join("\n\n");
  }

  /** Every line offered to the chat, answered: `unsaid` is final after this. */
  async settled(): Promise<void> {
    await Promise.all(this.offers);
  }

  /** What the chat was not told yet, said now: the answer to a message another one follows in the same turn. */
  async sayRest(): Promise<void> {
    this.offerRest();
    await this.settled();
  }

  /**
   * What it said so far offered to the chat now, and what it says next a message of its own: what the CLI said by
   * itself, read before a prompt's own answer (`own-words.ts`) — joined to it, the two read as one sentence. `refused`:
   * its account's limit ended that, and the limit's sentence at the end of it is not the agent's to offer.
   */
  async apart(refused = false): Promise<void> {
    this.flushThought();
    if (refused) this.takeBack(false);
    this.offerRest();
    this.worked = false;
    this.stepped = this.stepped || this.reply !== "";
    this.ended = this.stepped;
    await this.settled();
  }

  /**
   * A call the CLI asks permission for, with what it said of it before where the request leaves it out. ACP lets a
   * request name a call by its id alone: Codex asks for one of Nouride's tools with its id, its kind and nothing else,
   * after a `tool_call` that said `mcp.nouride.ask_agent` and its input, and the person was asked "Codex asks to
   * codex:execute" about nothing they could see. Its step is announced first, so it stands above the question.
   */
  asked(request: RequestPermissionParams): RequestPermissionParams {
    const open = this.open.get(request.toolCall.toolCallId);
    if (open) open.seen = seenWith(open.seen, request.toolCall);
    const toolCall = { ...request.toolCall, ...open?.seen };
    this.announce(toolCall.toolCallId, toolCall.title);
    return { ...request, toolCall };
  }

  /** A call the CLI asks permission for is announced first, so its step stands above the question. */
  announce(callId: string, title?: string): void {
    const call = this.open.get(callId);
    if (call && !call.announced) this.announced(callId, call, title);
  }

  read(update: SessionUpdate): void {
    // Steps keep their order: a command's that waits for its words is out before anything that follows it.
    if (this.wordless && !("toolCallId" in update && update.toolCallId === this.wordless.callId)) this.sayWordless();
    // Whose it is: a helper's, by its mark or by the call it reports on, or the agent's own, which is at work again.
    const helpers = helpersUpdate(this.says.helper, update) || (update.sessionUpdate === "tool_call_update" && this.open.get(update.toolCallId)?.own === false);
    if (helpers) this.helperAt = this.now();
    else if (update.sessionUpdate === "agent_message_chunk" || update.sessionUpdate === "agent_thought_chunk" || update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") this.endedAt = null;
    if (update.sessionUpdate !== "agent_thought_chunk") this.flushThought();
    if (update.sessionUpdate !== "agent_message_chunk" && update.sessionUpdate !== "plan") {
      this.stepped = this.stepped || this.reply !== "";
      const own = !helpers && (update.sessionUpdate === "agent_thought_chunk" || update.sessionUpdate === "tool_call" || (update.sessionUpdate === "tool_call_update" && !this.open.has(update.toolCallId)));
      this.ended = this.ended || (own && this.reply !== "");
    }
    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        const said = this.withoutNotice(blockText(update.content));
        if (!said) return;
        // A CLI's messages around its steps arrive as one stream of chunks: joined as they came, one message ended where
        // the next began — "…sama branch lain.Masih audit." on the live box. A step between them is a paragraph.
        // Where its connector names the message each chunk is of, the name says where one ends: the same message goes
        // on whatever arrived meanwhile (a helper's call, a word on a call still running, its use), and ends only at a
        // call of its own or a thought. Read by the step alone, a message was cut inside a word and inside its code
        // spans while a helper worked behind it.
        const of = update.messageId || undefined;
        const next = of !== undefined && this.message !== undefined ? of !== this.message || this.ended : this.stepped;
        const delta = next ? `\n\n${said.replace(/^\s+/, "")}` : said;
        if (next || this.parts.length === 0) this.parts.push({ text: "", said: false, offered: false });
        this.parts.at(-1)!.text += said;
        this.stepped = false;
        this.ended = false;
        this.message = of;
        this.reply += delta;
        this.sink.text(delta);
        if (this.running > 0) this.whileWorking();
        return;
      }
      case "agent_thought_chunk":
        this.thought += blockText(update.content);
        return;
      case "tool_call":
        this.started(update);
        if (update.status === "completed" || update.status === "failed") this.finished(update);
        return;
      case "tool_call_update": {
        const call = this.open.get(update.toolCallId);
        if (call) call.seen = seenWith(call.seen, update);
        if (call) this.place(call, update);
        if (call && update.status !== "completed" && update.status !== "failed") this.outputOf(update.toolCallId, call, update);
        if (!call) this.started(update);
        else if (!call.announced) this.moreOf(update, call);
        if (update.status === "completed" || update.status === "failed") this.finished(update);
        return;
      }
      case "plan":
        // A plan without its entries says nothing to keep — a CLI that sent one stopped Nouride reading it (0.8.1).
        if (Array.isArray(update.entries)) this.sink.plan(update.entries);
        return;
      case "usage_update":
        // The CLI's own turn has ended, as its connector says it: the prompt's answer may be long in coming (`heldFor`).
        if (endsTurn(this.says.ended, update)) this.endedAt = this.now();
        if (!Number.isFinite(update.used) || !Number.isFinite(update.size)) return;
        this.spend.context(update.used, this.open.size);
        this.sink.context?.(update.used, update.size);
        return;
      default:
        // A mode switched, the agent's own commands: nothing a turn shows.
        return;
    }
  }

  /**
   * The agent's own tool calls open in the prompt now: a steer waits for them (`steering.ts`). Not a call of a helper
   * the CLI started itself: one working in the background keeps the prompt open long after the agent has answered,
   * and a message for the agent then waited out its whole hold for commands that were never the agent's.
   */
  get running(): number {
    let own = 0;
    for (const call of this.open.values()) if (call.own) own += 1;
    return own;
  }

  /**
   * Every call still open goes on behind the turn, not cut off: the turn following what the CLI said by itself stops
   * waiting for a step its CLI never says has ended (`own-words.ts`), and `end` then says none of them failed.
   */
  behind(): void {
    for (const call of this.open.values()) call.own = false;
  }

  /** The end of the prompt: a thought still open is written, and a call the agent never closed is closed as cut off. */
  end(): void {
    clearTimeout(this.quiet);
    this.sayWordless();
    this.flushThought();
    for (const [id, call] of this.open) {
      // A helper's call still open goes on behind the turn: it is not cut off, and is not said to be.
      if (!call.own) continue;
      if (!call.announced) this.announced(id, call);
      call.output?.lines.stop();
      this.sink.activity("tool_done", `${call.name} did not finish`, { callId: id, name: call.name, error: true, outcome: "failed" });
      // Its CLI never said how its read of the web ended: outside content still, for all that is known of it.
      this.done.push({ name: call.name, ok: false, ...(call.outside ? { outside: true as const } : {}) });
    }
    this.open.clear();
  }

  private started(call: ToolCall): void {
    const name = nameOf(call);
    const title = call.title?.trim() || name;
    const own = !helpersUpdate(this.says.helper, call);
    const outside = own && readsWeb(call, name, this.says.fetches);
    const open: OpenCall = { name, title, like: call.kind ? LIKE[call.kind] : undefined, startedAt: this.now(), announced: false, own, outside, seen: seenWith({}, call), placed: false };
    this.open.set(call.toolCallId, open);
    this.place(open, call);
    this.calls += 1;
    this.worked ||= own;
    // Told as the call begins, not as it ends: the page is being read from here, a CLI may never say that a call ended
    // well, and what the turn calls of Nouride's next must already meet it. By the tool's own name, else by Nouride's
    // word for a call the CLI names by its kind alone: a person reads it in the question.
    if (outside) this.says.outside?.(name === "fetch" ? "web_fetch" : name === "search" ? "web_search" : name);
    if (!(call.status === "pending" && streaming(call.rawInput))) this.announced(call.toolCallId, open);
  }

  /**
   * Where a call of the agent's own works, told once: as soon as its CLI says, at its start or in a later report, since
   * Claude Code's first report of a call comes before its input. Not a helper's call, and not a tool of Nouride's it
   * was lent, whose result is Nouride's to write.
   */
  private place(open: OpenCall, said: ToolCall): void {
    if (open.placed || !open.own || !this.says.worksAt || lentToolOf(open.seen) !== null) return;
    const where = whereOf(said.locations, open.seen.rawInput);
    if (where === null) return;
    open.placed = true;
    const page = this.says.worksAt(where);
    if (page) open.page = page;
  }

  /**
   * The page a call of the agent's own made: the one where it said it works (`place`), else, for a call that is no read,
   * the artifact changed while it ran (`madeSince`), since a command names no file it writes.
   *
   * A call that failed made nothing where it named its file: the write did not happen. A command that failed is
   * looked for all the same: its failure is its last part's (`cat > page && render`, the render failing, or a CLI
   * whose own sandbox could not start reporting the command it then ran another way), and the page it wrote is on
   * disk. A coding CLI's mockup had its page there, and the reply no card and no way to it in a chat app.
   */
  private pageOf(open: OpenCall, failed: boolean): { page?: string; liveEdit?: string } | null {
    if (open.page) return failed ? null : { page: open.page };
    if (open.outside || open.like === "read" || open.like === "search" || !this.says.madeSince) return null;
    const page = this.says.madeSince(open.startedAt);
    return page ? { page } : null;
  }

  /**
   * The output a running command of the CLI's reports, as the line it is at. Codex sends each piece as it comes
   * (`_meta.terminal_output_delta`, `terminal_output` where a client asked for that name); Claude Code sends a command's
   * output only when it ends, which is its result's line.
   */
  private outputOf(callId: string, open: OpenCall, update: ToolCall): void {
    const piece = terminalPiece(update._meta);
    // No line without a masker for it: a reader made without one says no command's output, never it unmasked.
    const masked = this.says.masked;
    if (piece === null || !masked) return;
    open.output ??= {
      mask: masked(),
      lines: new PrintedLines(new OutputLine((line) => this.sink.activity("output", line, { callId, name: open.name }), OUTPUT_LINE_MS, this.now)),
    };
    open.output.lines.piece(open.output.mask(piece));
  }

  /**
   * More of a call whose step is not out: Claude Code's first report of one comes while its input still streams, titled
   * "Terminal"; the command comes in an update. Announced at the title that says what it is, or once it runs — every
   * command read "🔧 Terminal" and the bubble, one unchanged line, looked stuck (0.8.5). A command with no words for it
   * yet waits for them, `wordsMs` at most: they are the next report of it.
   */
  private moreOf(update: ToolCall, call: OpenCall): void {
    const runs = Boolean(update.status) && update.status !== "pending";
    const title = update.title?.trim();
    if (!runs && this.wordless?.callId !== update.toolCallId && (!title || title === call.title)) return;
    if (title) call.title = title;
    if (runs || call.like !== "exec" || aboutOf(call)) return this.announced(update.toolCallId, call);
    clearTimeout(this.wordless?.timer);
    const timer = setTimeout(contained(log, "could not say a CLI's command that came without words for it", () => this.sayWordless()), this.wordsMs);
    timer.unref?.();
    this.wordless = { callId: update.toolCallId, timer };
  }

  /** The step of the command that waits for its words, said without them. */
  private sayWordless(): void {
    const call = this.wordless && this.open.get(this.wordless.callId);
    if (this.wordless && call) this.announced(this.wordless.callId, call);
  }

  /** Its `tool` step, after the reply's words before it — said to the chat first, so they stand above the bubble. */
  private announced(callId: string, call: OpenCall, title?: string): void {
    call.announced = true;
    if (this.wordless?.callId === callId) {
      clearTimeout(this.wordless.timer);
      this.wordless = undefined;
    }
    if (title?.trim()) call.title = title.trim();
    const about = aboutOf(call);
    this.offerRest();
    this.sink.activity("tool", call.title, { callId, name: call.name, ...(call.like ? { like: call.like } : {}), ...(about ? { about } : {}) });
  }

  /**
   * Every message of the reply not offered to the chat yet, offered as one, in the order they came. Not the last alone:
   * two messages a thought stood between are two parts, and the first stayed out of the chat until the answer.
   */
  private offerRest(): void {
    const parts = this.parts.filter((part) => !part.offered && part.text.trim());
    if (parts.length === 0) return;
    for (const part of parts) part.offered = true;
    const words = parts.map((part) => part.text.trim()).join("\n\n");
    this.offers.push(this.sink.preamble(words).then((sent) => parts.forEach((part) => void (part.said = sent)), () => undefined));
  }

  private finished(call: ToolCall): void {
    const open = this.open.get(call.toolCallId);
    if (!open) return;
    if (!open.announced) this.announced(call.toolCallId, open, call.title);
    open.output?.lines.stop();
    this.open.delete(call.toolCallId);
    this.spend.step();
    const failed = call.status === "failed";
    const said = resultLine(call);
    const ms = this.now() - open.startedAt;
    // What a call of Nouride's made goes on the agent's own step that ends next: the call's own, which the CLI says
    // has ended once its answer is back. Never on a helper's step or a failed one, where it waits for the next.
    const made = open.own ? ((failed ? null : this.says.made?.()) ?? this.pageOf(open, failed)) : null;
    this.sink.activity("tool_done", `${open.name} ${failed ? "failed" : "ok"}${said ? `: ${said}` : ""} · ${ms}ms`, {
      callId: call.toolCallId,
      name: open.name,
      error: failed,
      outcome: failed ? "failed" : "ok",
      ...(made?.page ? { page: made.page } : {}),
      ...(made?.liveEdit ? { liveEdit: made.liveEdit } : {}),
    });
    // Its own read of the web that did not fail is outside content on the step too, as a model's fetch is: what a
    // mission keeps as its mark for its later turns (`ToolStep.outside`).
    this.done.push({ name: open.name, ok: !failed, ...(open.outside && !failed ? { outside: true as const } : {}) });
    // What it wrote while its own step ran is a message, not the start of what it says of the result.
    if (open.own) this.offerRest();
    // The agent's last own call has ended: what waited for it goes in now, whatever a helper still runs.
    if (this.running === 0) this.sink.idle?.();
  }

  /**
   * Words written while a step of the agent's own runs are a message of their own: Antigravity says "checking the
   * folders now" while its command runs, then nothing until the command ends. Offered once the CLI is quiet, or when
   * the step ends: offered only before the next step, they reached the chat with the answer, 50 minutes late on a
   * long copy, and a short turn's two messages were one bubble (the live box).
   */
  private whileWorking(): void {
    clearTimeout(this.quiet);
    this.quiet = setTimeout(
      contained(log, "could not say a CLI's words written while its step runs", () => {
        this.quiet = undefined;
        if (this.running > 0) this.offerRest();
      }),
      this.quietMs,
    );
    this.quiet.unref?.();
  }

  private flushThought(): void {
    const text = this.thought.trim();
    this.thought = "";
    if (text) this.sink.activity("reasoning", text);
  }
}

/**
 * Whether a call is the CLI's own read of the web, a page or a search's results: one the protocol calls a `fetch`, or
 * one by a name its row says is such a tool (`CliRow.fetches`). Not by the protocol's `search`, which a search of
 * files is too. And not a tool of Nouride's the CLI was lent, whatever kind its CLI gives the call: that one's result
 * went through Nouride's own gate and says for itself what it carried (`ToolResult.untrusted`).
 */
function readsWeb(call: ToolCall, name: string, fetches: readonly string[] = []): boolean {
  if (lentToolOf(call) !== null) return false;
  return call.kind === "fetch" || fetches.some((tool) => tool.toLowerCase() === name.toLowerCase());
}

/**
 * Where a call works, as its CLI says it: the first place the protocol gives for it, else the file its input names
 * (`fileOf`), else the folder a command is run in. Null where it says none.
 */
function whereOf(locations: ToolCall["locations"], input: unknown): string | null {
  const located = locations?.[0]?.path;
  if (typeof located === "string" && located.trim()) return located;
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { cwd } = input as Record<string, unknown>;
  return fileOf(input as Record<string, unknown>) ?? (typeof cwd === "string" && cwd.trim() ? cwd : null);
}

/** An input still streaming: none yet, or an empty object — what Claude Code's adapter sends at a call's first report. */
function streaming(input: unknown): boolean {
  return input === undefined || input === null || (typeof input === "object" && Object.keys(input).length === 0);
}

/**
 * The agent's name for the tool, else the protocol's kind of it — else, where the kind says nothing (`other`, as omp
 * sends for an MCP tool), the title's first word, which is the tool's name there: `mcp__nouride_notes`.
 */
function nameOf(call: ToolCall): string {
  if (call.name?.trim()) return call.name.trim();
  if (call.kind && call.kind !== "other") return call.kind;
  return call.title?.trim().split(/\s+/)[0] || call.kind || "tool";
}

/** A piece of a running command's output in an update's `_meta`, under either name a CLI says it by. */
function terminalPiece(meta: Record<string, unknown> | undefined): string | null {
  for (const key of ["terminal_output_delta", "terminal_output"]) {
    const data = (meta?.[key] as { data?: unknown } | undefined)?.data;
    if (typeof data === "string" && data !== "") return data;
  }
  return null;
}

/**
 * The first line of what the call returned, where it said anything in words — not a code fence's: Claude Code wraps a
 * command's output in one, and every step read "Bash ok: ```console" on the live box.
 */
function resultLine(call: ToolCall): string {
  const content = call.content?.find((item) => item.type === "content");
  const text = content && content.type === "content" ? blockText(content.content) : typeof call.rawOutput === "string" ? call.rawOutput : "";
  const line = text.split("\n").map((entry) => entry.trim()).find((entry) => entry !== "" && !entry.startsWith("```")) ?? "";
  return clip(line, RESULT_LINE);
}
