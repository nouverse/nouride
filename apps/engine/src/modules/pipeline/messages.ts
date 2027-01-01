/**
 * Pure text: what the daemon says when the model, the queue or the platform leaves a gap.
 *
 * Every function here is a function of its arguments and nothing else — no config, no gateway, no
 * clock. That is deliberate: these are the strings a person actually reads, they get reworded often,
 * and each rewording has been driven by someone misreading the previous one. Testable in isolation
 * is the point.
 */

import type { DropReason } from "@nouride/queue";
import {
  type ApprovalRequest,
  type Attachment,
  type AudioRefPart,
  type ChatMessage,
  clip,
  clipTrimmed,
  commandAsked,
  fileOf,
  type ImageRefPart,
  joinLines,
  type MessageContent,
  type MessageEnvelope,
  messageText,
  oneLine,
  type OpenPage,
  plural,
  type StopReason,
  type TakenSecret,
} from "@nouride/shared";
import { duration } from "@/modules/jobs/wake-text.ts";
import { PAGES_NOTE_START, pagesNote } from "@/modules/web/dashboard-pages.ts";
import { foldReplies } from "./quoted.ts";

/**
 * Under an answer whose requests went without this chat's `/effort` level, because the model refused it (0.8.17): once,
 * with the answer that met it (`ModelOverrides.refused`). Only what was sent: a model that takes the level and ignores
 * it cannot be told apart, so nothing here says the model now thinks harder or less.
 */
export function effortRefusedNote(refusal: { effort: string; model: string }): string {
  return `\`${refusal.model}\` refused effort \`${refusal.effort}\`, so it is sent none. \`/effort default\` clears this chat's level.`;
}

/**
 * An answer that stopped at the output limit, with a line under it that says so: it ended in the middle of a sentence, or
 * of a block of code, and was sent as if that were all of it. Where it is a conversation's (`goesOn`), whose history holds
 * the model's own words and not this line, "continue" is answered from the last of them.
 */
export function cutAnswer(text: string, where: { goesOn: boolean }): string {
  return `${withBlockClosed(text)}\n\n${where.goesOn ? 'This answer stopped at the output limit, so its end is missing. Say "continue" for the rest.' : "This message stopped at the output limit, so its end is missing."}`;
}

/** A text cut inside a block of code, with the block closed: what goes under it was drawn as one more line of the code. */
function withBlockClosed(text: string): string {
  let open = "";
  for (const line of text.split(/\r?\n/)) {
    const [, marks, after = ""] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    // Backticks after a run of backticks are code within a line: read as a block's start, a stray fence was added.
    if (!marks || (!open && marks.startsWith("`") && after.includes("`"))) continue;
    if (!open) open = marks;
    else if (marks.startsWith(open) && !after.trim()) open = "";
  }
  return open ? `${text}\n${open}` : text;
}

/**
 * Where the note of a message's files begins in what is stored for it: every form it opens with (`describeStoredAttachments`,
 * `describeForAnOpenAgent`, and the pictures carried from earlier, `turn-request.ts`), at the message's start or after a
 * blank line.
 */
const FILE_NOTICE = /(?:^|\n\n)\[\d+ (?:file|image)\(s\) (?:came with this message|could not be retrieved|did not arrive|from earlier in this conversation)[\s\S]*$/;

/**
 * A stored message without the note of its files. That note is the one thing put after the person's words, so with
 * a file sent they were no longer last: the dashboard could not tell a chat's first message from the turn it began,
 * and drew it a second time with the note, this server's paths in it, as something the person had said.
 */
export function withoutFileNotice(text: string): string {
  return text.replace(FILE_NOTICE, "");
}

/**
 * The user message for a turn: what was said, and what the room said before it.
 *
 * The case that needs the most care is the one with **no text at all**. `@Nouva` on its own is how a
 * person points at the message above — the tag *is* the request — and until the Discord adapter stopped
 * dropping it, that arrived here as an empty string. An empty user message is not something to send to a
 * provider, and it is not something a model can act on either.
 *
 * So the harness says what happened, in one line, deterministically. Two variants because there are two
 * situations and telling them apart is the whole value: with the room replayed the tag has something to
 * point at, and without it the only honest move is to ask. The note also has to *override* the group
 * block's own "do not answer these" — that instruction is right when there is a question underneath it
 * and exactly wrong when the replayed messages are all the agent has.
 */
export function composeQuestion(params: {
  text: string;
  overheard: string;
  /**
   * What happened *to* the room since this agent last spoke — see `chat-events/format.ts`.
   *
   * Its own parameter rather than concatenated into `overheard` by the caller, because the two
   * blocks carry different labels and the order between them is a decision this function owns:
   * events first, then the chatter. What changed about the room is the frame for what was said in
   * it, and reading them the other way round means re-reading the chatter once the frame arrives.
   */
  events?: string;
  hasAttachments: boolean;
  /**
   * The line in front of what was said when it is a person's edit of a message already answered (`edit-rules.ts`),
   * after the room's blocks, so it reads as part of the question it frames.
   */
  edit?: string;
  /**
   * What the handles in it stand for (`secretsNote`) — in front of the words that hold them, as every block composed
   * into a question is: the person's words stay last, which is where the dashboard finds them (`messagesToTranscript`).
   */
  secrets?: string;
  /**
   * Who is asking, in a room (`speakerName`): their words are written `Name: …`, the same shape as the room's lines above
   * them, so the question is never read as the last background line going on. Absent in a DM, where there is one person.
   */
  speaker?: string;
  /**
   * What the thread this conversation is in was started from (`threadOpenerNote`), on its first question only — before
   * everything else, because it is what the whole thread is about.
   */
  opener?: string;
}): string {
  // Every block, in that order, with whatever is present.
  const context = [params.opener, params.events, params.overheard].filter(Boolean).join("\n\n");
  const typed = params.text.trim();
  const words = typed && params.speaker ? `${params.speaker}: ${typed}` : typed;
  const worded = words && params.edit ? `${params.edit}\n${words}` : words;
  const said = worded && params.secrets ? `${params.secrets}\n\n${worded}` : worded;
  if (said) return context ? `${context}\n\n${said}` : said;

  // A photo with no caption is not a bare tag: `attachmentNotice` describes it, and that is the message.
  if (params.hasAttachments) {
    const sent = params.speaker ? `${params.speaker} sent this:` : "";
    return [context, sent].filter(Boolean).join("\n\n");
  }

  const note = params.overheard
    ? "(You were tagged with no words. The tag is pointing at the messages above: read them and respond to what is actually being asked, rather than treating them as background.)"
    : "(You were tagged with no words, and there is nothing before it to go on. Say hello and ask what they need.)";

  return context ? `${context}\n\n${note}` : note;
}

/** How much of a thread's opening message a first question carries — the gist, not a pasted document. */
const OPENER_CHARS = 2_000;

/**
 * The line a thread's first question opens with (0.7.24): the message the thread was started from, and who wrote it —
 * `name` is theirs by `[[people]]` (`speakerName`), the platform's display name otherwise.
 */
export function threadOpenerNote(opener: { name: string; text: string; where?: string | undefined }): string {
  const text = opener.text.trim();
  const said = clip(text, OPENER_CHARS, OPENER_CHARS);
  return `[This thread was started from a message${opener.where ? ` in ${opener.where}` : ""} by ${opener.name}: ${said}]`;
}

/**
 * The question before the files sent with it are in: its words, and those files by name. What a turn's journal
 * opens with, before the downloads — thirty seconds a file — so a crash among them closes a turn with its question
 * instead of leaving a record with nothing behind it. The composed question replaces it once there is one; a turn
 * taken up from this one is told what never arrived, and can ask for it again.
 */
export function arrivingQuestion(text: string, attachments: MessageEnvelope["attachments"]): string {
  const said = composeQuestion({ text, overheard: "", hasAttachments: Boolean(attachments?.length) });
  if (!attachments?.length) return said;
  const names = attachments.map((attachment) => attachment.filename ?? attachment.type).join(", ");
  const note = `[Sent with this message, and still arriving when this was written: ${names}. If they are not in this conversation, ask for them again.]`;
  return said ? `${said}\n\n${note}` : note;
}

/** Which of the tools that use or keep a credential's handle a turn holds: what the note beside one names. */
export interface HandleTools {
  exec: boolean;
  keeps: boolean;
}

export function handleTools(definitions: readonly { name: string }[]): HandleTools {
  return { exec: definitions.some((tool) => tool.name === "exec"), keeps: definitions.some((tool) => tool.name === "secret_save") };
}

/**
 * What the model is told about the credentials taken out of a message (`chat-secrets.ts`): which handle stands for
 * what, and the one way to use one. With the message rather than in the system prompt — there only where a handle is,
 * and stored with it, so a turn reading the message back later still knows what the handle is.
 *
 * `ownShell`, for a coding CLI's turn (0.8.11, RFC Part C §C.6): its commands run in its own shell, whose environment
 * is the one its process started with, so a handle there is empty — a CLI told the exec line sent
 * `Authorization: Bearer ` with nothing after it. What does reach it is a credential kept with `secret_save`: the CLI is
 * started again with it at the agent's next turn (`ExternalAgents.connection`).
 *
 * `exec`, beside it: the agent holds Nouride's `exec`, lent to its CLI (`lent-tools.ts`), where a handle is the
 * credential as it is in a model's turn. Told only to keep it, an agent asked to use a key once kept it for good, for
 * every command, and could not use it until its next turn.
 *
 * `keeps`: it holds `secret_save`, as every agent on a coding CLI does where the daemon built the tool
 * (`resolveToolset`). Where it built none, and the turn has no `exec` either, nothing of the turn uses or keeps a
 * handle, and told to keep it the agent looked for a tool it did not have: it is told what the person does instead.
 */
export function secretsNote(taken: readonly TakenSecret[] | undefined, options: { ownShell?: boolean } & Partial<HandleTools> = {}): string {
  if (!taken?.length) return "";
  const list = taken.map((secret) => `${secret.handle} (${secret.label})`).join(", ");
  const handle = taken[0]!.handle;
  const head = `[The daemon took ${plural(taken.length, "a credential", "credentials")} out of the message below before you saw it: ${list}. `;
  if (options.ownShell && options.exec) {
    return (
      head +
      `The handle does not reach your own shell: your commands run with the environment your CLI started with, so "${handle}" is empty there. ` +
      `In a command you run with Nouride's \`exec\` tool (the \`nouride\` MCP server's) the handle is the credential: its shell expands "${handle}" to the value, so ` +
      `\`curl -H "Authorization: Bearer ${handle}" …\` works there. You never see the value, and output that prints it comes back masked. ` +
      "Each lasts an hour. Keep one under a name with secret_save only if the person asks you to.]"
    );
  }
  if (options.ownShell && options.keeps === false) {
    return (
      head +
      `The handle does not reach your own shell: your commands run with the environment your CLI started with, so "${handle}" is empty there. ` +
      "No tool of yours uses or keeps one. Where the person wants it used, ask them to keep it under a name themselves, with " +
      "`/secret set <name> <value>` in this chat or on the dashboard's Secrets page: it is in your commands' environment from your next turn after that. " +
      "You never see the value. Each handle lasts an hour.]"
    );
  }
  if (options.ownShell) {
    return (
      head +
      `The handle does not reach your own shell: your commands run with the environment your CLI started with, so "${handle}" is empty there. ` +
      "Where the person wants it used, keep it under a name with secret_save: it is in your commands' environment from your next turn on. " +
      "You never see the value. Each handle lasts an hour. Keep one only if the person asks you to.]"
    );
  }
  return (
    head +
    `In an exec command the handle is the credential: the shell expands "${handle}" to its value from the environment, so ` +
    `\`curl -H "Authorization: Bearer ${handle}" …\` works. You never see the value, and output that prints it comes back masked. ` +
    "Each lasts an hour. Keep one under a name with secret_save only if the person asks you to.]"
  );
}

/**
 * The command a request was about, short enough to sit in a wake-up line.
 *
 * `exec` is the case that matters — an operator reading "the exec call" learns nothing, and the agent
 * needs to know *which* one it is being handed back. Anything else falls back to nothing rather than
 * dumping a JSON blob into the prompt.
 */
export function describeApprovalParams(request: Pick<ApprovalRequest, "params" | "preview">): string {
  const line = commandAsked(request);
  if (line !== undefined) return `\`${clip(line, 200, 200)}\``;
  const path = fileOf(request.params);
  return path ? `\`${path}\`` : "";
}

/** The messages each folded one was made of (`madeOf`). In memory, as the folding is: a restart folds again what waits. */
const parts = new WeakMap<MessageEnvelope, readonly MessageEnvelope[]>();

/** The messages this one was folded from, in the order they were said, each with its own words: itself, where none was. */
export function madeOf(envelope: MessageEnvelope): readonly MessageEnvelope[] {
  return parts.get(envelope) ?? [envelope];
}

export function mergeEnvelopes(base: MessageEnvelope, next: MessageEnvelope): MessageEnvelope {
  const texts = [base.text, next.text].filter((t) => t && t.trim().length > 0);
  const uniqueTexts = Array.from(new Set(texts));
  const mergedText = uniqueTexts.join("\n\n");

  // Each file keeps the message it came with: its ref is that message's, not the burst's (`Attachment.from`).
  const attachments = [...withOrigin(base), ...withOrigin(next)];
  const mentions = Array.from(new Set([...(base.mentions ?? []), ...(next.mentions ?? [])]));
  // What each of them answered: only the first's was kept, and a later reply reached its agent as words about nothing.
  const alsoReplied = foldReplies(base, next);

  // An edit is of one message: the several a burst became are not an edit of it. And the page is where the person is
  // now, which is the newest message's: an earlier one's would name a page they have left. So is what the panel beside
  // the chat has open, closed since and not said, and the folder their editor has.
  const { edit: _edit, page: _page, open: _open, openFolder: _openFolder, typed: _typed, ...rest } = base;
  const merged: MessageEnvelope = {
    ...rest,
    ...(next.page ? { page: next.page } : {}),
    ...(next.open ? { open: next.open } : {}),
    ...(next.openFolder ? { openFolder: next.openFolder } : {}),
    id: next.id,
    mergedIds: [...(base.mergedIds ?? []), base.id],
    timestamp: next.timestamp,
    text: mergedText || base.text,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(mentions.length > 0 ? { mentions } : {}),
    ...(alsoReplied.length > 0 ? { alsoReplied } : {}),
    mentionsSelf: base.mentionsSelf || next.mentionsSelf,
    // Outside content in either is outside content in the one they became. Whose words it begins with is said beside it:
    // a `/btw` typed after a forwarded picture is the sender's, and no command where somebody else wrote it.
    ...(base.forwarded || next.forwarded ? { forwarded: true, ...(ownWords(base.text.trim() ? base : next) ? { typed: true as const } : {}) } : {}),
    // And a handle in either stands for what it did (`chat-secrets.ts`).
    ...(base.secrets || next.secrets ? { secrets: [...(base.secrets ?? []), ...(next.secrets ?? []).filter((secret) => !base.secrets?.some((had) => had.handle === secret.handle))] } : {}),
    ...outsideOf({ outsideContent: [...(base.outsideContent ?? []), ...(next.outsideContent ?? [])] }),
  };
  parts.set(merged, [...madeOf(base), ...madeOf(next)]);
  return merged;
}

/** Whether the words a message begins with are its sender's own, and not somebody else's that they passed on. */
export function ownWords(envelope: Pick<MessageEnvelope, "forwarded" | "typed">): boolean {
  return !envelope.forwarded || envelope.typed === true;
}

function withOrigin(envelope: MessageEnvelope): Attachment[] {
  return (envelope.attachments ?? []).map((attachment, position) => (attachment.from ? attachment : { ...attachment, from: { message: envelope.id, position } }));
}

/**
 * What a message's own text carried from outside, named for the record a memory write after it carries: a
 * forwarded message — the platform's word for it — and what the engine named where it built the message.
 */
export function outsideOf(envelope: Pick<MessageEnvelope, "forwarded" | "outsideContent">): { outsideContent?: string[] } {
  const named = [...new Set([...(envelope.forwarded ? ["a forwarded message"] : []), ...(envelope.outsideContent ?? [])])];
  return named.length > 0 ? { outsideContent: named } : {};
}

/** Without what makes text a mention: `@name`, and the platforms' `<@123>` markup. */
export function inert(text: string): string {
  return text.replace(/<[@#!][^<>\s]*>/g, "").replace(/@(?=[\p{L}\p{N}_])/gu, "");
}

/** At most this much of each part of a page is said: its address, what the dashboard calls it, what it is about. */
const PAGE_NOTE_MAX = { path: 200, title: 80, subject: 120 } as const;

/**
 * Where a message was written from (`MessageEnvelope.page`): the dashboard page its sender had open, so "this one" has
 * something to point at. One line, and each part of it is the browser's claim, held to a line of its own length with
 * nothing in it that tags an agent or closes the quote it is said in: a page's subject is whatever somebody named a
 * mission or a job.
 *
 * On the message and never in the prompt, as `loadNote` is: the page changes with every click, and in the cached part
 * it would write the whole prefix again on every message. Nothing is said for a message that names no page.
 */
export function pageNote(page: OpenPage | undefined): string | null {
  if (!page) return null;
  const part = (text: string, max: number) => clipTrimmed(oneLine(inert(text)), max).replace(/"/g, "'");
  const path = part(page.path, PAGE_NOTE_MAX.path);
  if (!path) return null;
  const subject = page.subject ? part(page.subject, PAGE_NOTE_MAX.subject) : "";
  const named = [part(page.title, PAGE_NOTE_MAX.title), subject ? `"${subject}"` : ""].filter(Boolean);
  return `(Written from the dashboard, with this page open: ${[...named, `at ${path}`].join(", ")}.)`;
}

/**
 * The folder open in the editor a message was written in (`MessageEnvelope.openFolder`), on the message as a page is.
 * Whole, neither cut nor made inert: a path with a sign less is another folder's.
 */
export function folderNote(folder: string | undefined): string | null {
  return folder ? `(Written in an editor on this machine, with this folder open: ${joinLines(folder)})` : null;
}

/**
 * What a turn's message written from the dashboard carries: the page that was open, and before it, once in a
 * conversation, the dashboard's pages (`pagesNote`), so a link the agent writes opens one that is there. Once, because
 * each message is kept as it was sent: on every message, a long conversation would hold the list as many times. Said
 * again once the history no longer holds it, as after a summary took the place of the message that did.
 */
export function pageNotes(page: OpenPage | undefined, history: readonly ChatMessage[]): string[] {
  const open = pageNote(page);
  if (!open) return [];
  const told = history.some((message) => message.role === "user" && messageText(message.content).includes(PAGES_NOTE_START));
  return told ? [open] : [pagesNote(), open];
}

/**
 * What to say when a turn ends with nothing to say.
 *
 * Written to be actionable rather than apologetic: the sender can usually fix this, but only if they
 * are told what actually happened.
 *
 * Never a guess at a cause. Any turn with a tool call in it was once reported as "most likely an approval timed out or
 * was denied" — printed live to a Discord channel after twenty-two tool calls that had all succeeded, with no approval
 * anywhere in the turn. It sent the operator to `nouride approvals`, which showed an empty queue, which read as the
 * daemon being broken in some second way. A turn that was cut off is told as what cut it off (`turn-endings.ts`).
 */
export function emptyTurnMessage(
  stopReason: StopReason,
  toolCalls: number,
  /**
   * `status`: whoever reads it may have `/status`, never said by an agent open to everyone, whose strangers do not.
   * `event`: nobody asked, the turn came to say how something went (`isSystemEvent`).
   */
  to: { status: boolean; event: boolean },
): string {
  // It thought for all of its room, and wrote nothing.
  if (stopReason === "max_tokens") {
    return to.event
      ? "I had something to report here, but ran out of room before I could write it. Ask me how it went."
      : "I ran out of room before I could answer. Try asking for a smaller piece of it.";
  }
  if (toolCalls > 0) {
    return (
      "I did the work but came back with nothing to say, which is a fault on my side rather than " +
      "yours. Ask me what I found and I will summarize it."
    );
  }
  return `I did not manage to produce an answer for that. Try rephrasing${to.status ? ", or `/status` to check my state." : "."}`;
}

/**
 * What to say when a message never reached the handler.
 *
 * Names the cause and what to do about it. "Something went wrong" would be worse than the silence it
 * replaces: at least silence does not claim to be an explanation.
 */
export function droppedNotice(reason: DropReason): string | null {
  if (reason === "timeout") {
    return (
      "I never got to your last message: everything I can work on at once was busy for too long, and it was " +
      "dropped. Send it again and I will pick it up."
    );
  }
  if (reason === "queue_full") {
    return (
      "Messages are arriving faster than I can answer them, so some of the older ones were dropped. " +
      "Resend anything I have not replied to."
    );
  }
  // `duplicate` is the same message the sender already sent; `shutdown` means the gateways are
  // already closing and the notice would not reach anyone.
  return null;
}

/**
 * A question about something recent or changing in the world, to an agent that can search: search first.
 *
 * The harness says it (CHECK BEFORE YOU ANSWER); this is the same rule next to the question, where a
 * model deep into a conversation still weighs it. Worded as a condition, because the words that
 * trigger it ("hari ini", "harga") also turn up in ordinary chat, and there it should cost nothing.
 *
 * Not for a question naming Nouride: that is answered from the `nouride` tool, and the harness says so —
 * a reminder that sent it to the web would point the wrong way.
 */
const WEB_CHECK =
  "(If this is about something recent or changing in the world, such as news, prices, releases, schedules, scores or weather, check with `web_search` before you answer, and answer from what it returns: what you know is older than today.)";

const RECENT = /\b(latest|newest|news|today|this week|price|prices|release[sd]?|weather|score|stocks?|exchange rate|terbaru|terkini|berita|hari ini|minggu ini|harga|kurs|rilis|cuaca|skor|saham)\b/i;

/**
 * Reminders for one turn: short notes placed after the message being answered.
 *
 * The harness block states the rules once, at the top of a long prompt, and a model deep into a
 * conversation weighs what it read last. A rule that keeps losing there can be restated here, next
 * to the question it applies to. The executor appends these to what it sends (`withReminders`), and
 * the session keeps the message as it was sent so the next turn's request repeats it byte for byte —
 * `llm/executor/reminders.ts` says why, and what keeps them out of what a person reads.
 *
 * Each reminder is triggered by the message itself and cheap to decide — no model call. Add one only
 * for a rule that a live turn showed the prompt alone does not hold.
 */
export function turnReminders(text: string, tools: { name: string }[], helpers?: { running: readonly RunningHelper[]; now: number }, load?: LoadNow): string[] {
  const reminders: string[] = [];
  if (tools.some((tool) => tool.name === "web_search") && RECENT.test(text) && !/\bnou(ride|gate)\b/i.test(text)) reminders.push(WEB_CHECK);
  const working = helpers ? helpersNote(helpers.running, helpers.now) : null;
  if (working) reminders.push(working);
  const running = load ? loadNote(load) : null;
  if (running) reminders.push(running);
  return reminders;
}

/** What runs now against what may: this agent's helpers and asks in the background, in every chat, and the box's missions. */
export interface LoadNow {
  background: { running: number; limit: number };
  missions?: { running: number; atOnce: number };
}

/**
 * How much of what the machine carries is taken, on every turn while anything is (`harness-work.ts` says the limits).
 *
 * On the message, never in the prompt: the count moves by the minute, and one figure moving in the harness block would
 * write the whole cached prefix again on every turn. Here it is kept with the message as it was sent, so the next
 * request repeats it byte for byte, and it reads as what it is: the load at that moment. Nothing is said when nothing
 * runs.
 */
function loadNote(load: LoadNow): string | null {
  const parts = [
    ...(load.background.running > 0 ? [`${load.background.running} of the ${load.background.limit} helpers and asks you may have in the background`] : []),
    ...(load.missions && load.missions.running > 0 ? [`${load.missions.running} of the ${load.missions.atOnce} ${plural(load.missions.atOnce, "mission")} this machine runs at once`] : []),
  ];
  return parts.length > 0 ? `(Running now: ${parts.join("; ")}.)` : null;
}

/** A helper still working in the background, as the next turn in its conversation is told about it. */
export interface RunningHelper {
  id: string;
  goal: string;
  startedAt: number;
}

/**
 * What is still working in the background for this conversation, on every turn while it does (0.7.15).
 *
 * "Before starting one, check what is already running" is a rule the harness can state and only this can make
 * answerable without a round trip: the harness is cached and cannot list what changes by the minute, and a model asked
 * to look would call a tool to find out. It also answers "how is it going?" with what is true — running, for this long,
 * no result yet — rather than with a guess. Nothing is said when nothing runs.
 */
function helpersNote(running: readonly RunningHelper[], now: number): string | null {
  if (running.length === 0) return null;
  const list = running.map((helper) => `${helper.id} "${helper.goal}" (${duration(Math.max(0, now - helper.startedAt))} so far)`).join("; ");
  return (
    `(Still working in the background for you: ${list}. Each one's result comes to you as a message of its own when ` +
    `it finishes. Do not start the same work again, and do not say what it found before it reports.)`
  );
}

/**
 * One message's content: the text, and the pictures and voice notes that came with it.
 *
 * A plain string when there are none, and that is not laziness — a one-element parts array
 * changes the bytes of every request for nothing, and several OpenAI-compatible servers handle the
 * two shapes differently.
 */
export function composeContent(text: string, media: readonly (ImageRefPart | AudioRefPart)[]): MessageContent {
  if (media.length === 0) return text;
  return [{ type: "text" as const, text }, ...media];
}
