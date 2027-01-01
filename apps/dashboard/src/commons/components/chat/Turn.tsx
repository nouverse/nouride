/**
 * One exchange on screen: what was asked, what the agent did, what it answered.
 *
 * A turn is drawn from the daemon's record, so the finished form and the live form differ only in what
 * is not there yet. That is deliberate — the old view built the two from different data and they
 * disagreed the moment the page reloaded.
 */

import { ArtifactCard } from "@/commons/components/artifacts/ArtifactCard";
import { artifactOfPage } from "@/commons/components/artifacts/beside";
import { artifactsIn } from "@/commons/lib/conversation-artifacts";
import { useAskedIn } from "@/commons/hooks/use-asked-in";
import { useSentInCards } from "@/commons/hooks/use-sent-in-cards";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Paperclip, Pencil, PencilLine, Square } from "lucide-react";
import { Markdown } from "@/commons/components/ui/Markdown";
import { HtmlBlocks, turnHtmlPreview } from "@/commons/lib/html-preview";
import type { ChatTurn, LiveTurn, QuotedMessage, TurnAttachment, TurnStep } from "@nouride/wire";
import { AttachmentList } from "./Attachments";
import { saidWhileWorking, splitThinking } from "@/commons/lib/steps";
import { answerIn, askedIn, saidAtWork } from "@/commons/lib/said";
import { answersAnEdit, filesWords, saidAsDrawn, wordsOf } from "@/commons/lib/turn-display";
import { StepPill } from "@/commons/components/turns/Steps";
import { LiveStepLine } from "@/commons/components/turns/StepLine";
import { BETWEEN_MESSAGES, MessageFrame, MessageRow, PinnedMark } from "@/commons/components/chat/MessageRow";
import { PersonMessage } from "@/commons/components/chat/PersonMessage";
import { Quoted } from "@/commons/components/chat/Quoted";
import { AgentReply } from "@/commons/components/chat/AgentReply";
import { AskAnswers } from "@/commons/components/chat/AskAnswers";
import { SystemNote } from "@/commons/components/chat/SystemNote";
import { ChoiceQuestion } from "@/commons/components/chat/ChoiceQuestion";
import { sectionTitle } from "@/commons/components/floating-chat/page-open";
import { TaggedText, TagsInMarkdown } from "@/commons/components/chat/AgentTag";
import { UnreadLine } from "@/commons/components/chat/UnreadLine";
import { useToast } from "@/commons/components/ui/toast";
import { showEdit } from "@/commons/hooks/use-page-follows";

export function UserBubble({
  text,
  quoted,
  attachments = [],
  awaited = 0,
  sessionId = "",
  edited,
  motion = "",
}: {
  text: string;
  /** What it answers. */
  quoted?: QuotedMessage[] | undefined;
  /** What the person sent with it. */
  attachments?: TurnAttachment[];
  /** How many files it was sent with, until they can be drawn: a picture asked about was nowhere while it waited. */
  awaited?: number | undefined;
  sessionId?: string;
  /** The person edited it after sending, and what is shown — and was answered — is how it reads now (`answersAnEdit`). */
  edited?: boolean;
  /** How it arrives (`useMotionList`), growing from its own corner. */
  motion?: string;
}) {
  return (
    <div className={`flex flex-col items-end space-y-1.5 origin-bottom-right ${motion}`}>
      <PinnedMark />
      <AttachmentList sessionId={sessionId} files={attachments} align="end" />
      {awaited > 0 ? (
        <span className="flex items-center gap-1.5 rounded-xl border border-base-content/[0.12] bg-base-100/80 px-2.5 py-1.5 text-[11px] text-base-content/75" data-files-awaited="">
          <Paperclip size={12} aria-hidden="true" /> {filesWords(awaited)}
        </span>
      ) : null}
      {text || quoted?.length ? (
        // Mist, not the brand blue: the blue is for signals and actions, and a message is neither (the Nouverse design rules).
        // Markdown as an agent's answer is, so what a person writes as a list or code reads as one; tags stay tags.
        <div className="min-w-0 max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-xs bg-secondary/20 text-base-content px-4 py-3 text-sm shadow-xs font-normal leading-relaxed [overflow-wrap:anywhere]">
          <Quoted quoted={quoted} here />
          {text ? (
            <TagsInMarkdown>
              <Markdown source={text} />
            </TagsInMarkdown>
          ) : null}
        </div>
      ) : null}
      {edited && <EditedMark />}
      <MessageRow end />
    </div>
  );
}

/**
 * Under a message the person edited: quiet, in the metadata voice, because it is a fact about the message and not
 * something to act on. The words say it; the pencil is decoration.
 */
function EditedMark() {
  return (
    <span
      className="inline-flex items-center gap-1 pr-1 font-mono text-[10px] uppercase tracking-wider text-base-content/65"
      title="Edited after it was sent; answered as it reads now"
    >
      <Pencil className="w-3 h-3" aria-hidden="true" />
      edited
      <span className="sr-only">: answered as it reads now</span>
    </span>
  );
}

/**
 * What was said while the turn worked: a message the person sent it, read at its next step rather than after
 * the answer, and what they were told back at once — "↪ Got it", then a line in the agent's own words.
 *
 * Under the steps and above the answer, because that is when it happened: the answer was written after the
 * message was read. In a room the message is a bubble of the room's own, drawn where it was said, so here it is
 * only quoted — enough to say what the lines under it answer, without drawing it twice.
 */
function SaidWhileWorking({ steps, quote }: { steps: TurnStep[]; quote: boolean }) {
  const said = saidWhileWorking(steps);
  if (said.length === 0) return null;
  return (
    <div className="w-full space-y-1.5 py-1">
      {said.map((step) => {
        const { text, edited } = saidAsDrawn(step);
        return step.kind === "steer_reply" ? (
          <p
            key={step.seq}
            className="w-fit max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tl-xs border border-base-content/[0.06] bg-base-200/70 px-3.5 py-2 text-[13px] leading-relaxed text-base-content/75 whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            <TaggedText text={step.text} />
          </p>
        ) : quote ? (
          <p
            key={step.seq}
            className="max-w-[85%] sm:max-w-[75%] line-clamp-2 border-l-2 border-primary/40 pl-2.5 text-xs leading-relaxed text-base-content/65 [overflow-wrap:anywhere]"
          >
            {edited && <span className="font-mono text-[10px] uppercase tracking-wider">edited · </span>}
            <TaggedText text={text} />
          </p>
        ) : (
          <MessageFrame key={step.seq} said={saidAtWork(step)}>
            <UserBubble text={text} quoted={step.quoted} edited={edited} />
          </MessageFrame>
        );
      })}
    </div>
  );
}

/**
 * What a turn was asked: a wake-up as the daemon's note, a person on a chat app on the left under their name, and in the
 * dashboard's own conversation the reader's own bubble.
 */
function Asked({ turn, sessionId, asker }: { turn: ChatTurn; sessionId: string; asker: string | undefined }) {
  if (turn.system) return <SystemNote text={turn.prompt} cause={turn.cause} />;
  const inbound = (turn.attachments ?? []).filter((file) => file.direction !== "out");
  return (
    <MessageFrame said={askedIn(turn)}>
      {asker === undefined ? (
        <UserBubble text={wordsOf(turn)} quoted={turn.quoted} attachments={inbound} sessionId={sessionId} edited={answersAnEdit(turn)} />
      ) : (
        <PersonMessage name={asker} text={wordsOf(turn)} quoted={turn.quoted} files={sessionId && inbound.length > 0 ? <AttachmentList sessionId={sessionId} files={inbound} /> : null}>
          {answersAnEdit(turn) ? <EditedMark /> : null}
        </PersonMessage>
      )}
    </MessageFrame>
  );
}

/**
 * What is over a turn's answer: what it was asked, where the turn draws that, and the line where the unread part begins
 * (`unread`: how much there is of it). Under a person's words, which they have read: over them, a reader back from
 * another chat found "1 new message" above their own. The daemon's note is new as the answer is, and stands under it.
 */
function OverAnswer({ unread, asked, ...ask }: Parameters<typeof Asked>[0] & { unread: number | undefined; asked: boolean }) {
  const line = unread === undefined ? null : <UnreadLine count={unread} />;
  return (
    <>
      {ask.turn.system ? line : null}
      {asked ? <Asked {...ask} /> : null}
      {ask.turn.system ? null : line}
    </>
  );
}

/** A turn that is over. */
export function TurnView({
  turn,
  sessionId,
  showPrompt,
  asker,
  unread,
  motion = "",
  onChoose,
}: {
  turn: ChatTurn;
  /** In a conversation on a chat app: who asked, drawn on the left under their name rather than as the reader's own. */
  asker?: string | undefined;
  /** Where the unread part of the conversation begins with its answer: how much there is of it (`OverAnswer`). */
  unread?: number | undefined;
  sessionId: string;
  /** Its question's choices pressed (`ChoiceQuestion`): given only while it may still be answered. */
  onChoose?: ((choice: string) => void) | undefined;
  /**
   * How its answer arrives (`useMotionList`). On the answer only: the question above it was drawn as it was sent, and
   * moving it again would read as sending it twice.
   */
  motion?: string;
  /**
   * False in a room, where the question is drawn from the room's own messages.
   *
   * A turn restating its prompt is right in a one-to-one chat, where the turn *is* the exchange. In
   * a room it draws the same message once per agent that answered it — two bubbles for one thing
   * somebody typed — and it cannot draw a message nobody answered at all.
   */
  showPrompt?: boolean;
}) {
  const { thinking, content } = splitThinking(turn.reply);
  const previews = useMemo(() => turnHtmlPreview(turn.id, turn.reply ?? ""), [turn.id, turn.reply]);
  // A turn can end with nothing to say — interrupted, refused — and the record knows which.
  // Silence with no explanation is the impression this daemon spent a session learning not to give.
  // One that was stopped has it from its pill, and was told it twice when this said it too.
  const fallback =
    turn.status === "running"
      ? "_working…_"
      : turn.status === "interrupted"
        ? "_Nouride restarted while this answer was being written_"
        : turn.status === "failed"
          ? `_${turn.error ?? "the turn failed"}_`
          : "";

  const words = content || fallback;

  return (
    <div className={BETWEEN_MESSAGES}>
      <OverAnswer turn={turn} sessionId={sessionId} asker={asker} asked={showPrompt !== false} unread={unread} />
      {/* Whose answer this is, by its cat and its name, with its steps and its words in the column beside them. The
          agent is passed in rather than taken from a "current agent": in a room there is no such thing. */}
      <MessageFrame said={answerIn(turn)}>
        <AgentReply agentId={turn.agentId} motion={motion}>
          <StepPill
            turnId={turn.id}
            status={turn.status}
            steps={turn.steps}
            folded={turn.folded}
            {...(turn.durationMs === undefined ? {} : { durationMs: turn.durationMs })}
            toolCalls={turn.toolCalls}
            {...(turn.iterations === undefined ? {} : { iterations: turn.iterations })}
            {...(turn.inputTokens === undefined ? {} : { inputTokens: turn.inputTokens })}
            {...(turn.outputTokens === undefined ? {} : { outputTokens: turn.outputTokens })}
            {...(turn.model ? { model: turn.model } : {})}
            {...(thinking ? { thinking } : {})}
            {...(turn.error ? { error: turn.error } : {})}
          />
          <SaidWhileWorking steps={turn.steps} quote={showPrompt === false} />
          <AskAnswers answers={turn.answers} />
          {/* A question asked with choices is the answer: what the agent said after it is not sent on a chat app either. */}
          {turn.question ? (
            <ChoiceQuestion question={turn.question} onChoose={onChoose} />
          ) : words ? (
            <div className="w-full min-w-0 text-sm leading-relaxed text-base-content/90 [overflow-wrap:anywhere]">
              {/* A reply that is stored: an `html` block of it can be read back by the daemon, and previewed. */}
              <HtmlBlocks.Provider value={previews}>
                <Markdown source={words} />
              </HtmlBlocks.Provider>
            </div>
          ) : null}
          {/* What the agent sent back with `send`. Under the answer, because that is where the
              sentence about it is. */}
          <SentFiles turn={turn} sessionId={turn.sessionId ?? sessionId} />
          <MadePages turn={turn} sessionId={turn.sessionId ?? sessionId} />
          <MessageRow />
        </AgentReply>
      </MessageFrame>
    </div>
  );
}

/**
 * A change the turn wrote to what the page holds open, drawn on that page again: it was drawn as it arrived, and a
 * person who looked away, or discarded it too soon, has it back from here for as long as the daemon holds it.
 */
function ShowEdit({ id }: { id: string }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      disabled={asking}
      className="btn btn-xs h-7 gap-1.5 rounded-full border-0 bg-secondary/10 text-secondary hover:bg-secondary/20"
      onClick={async () => {
        setAsking(true);
        const shown = await showEdit(id);
        setAsking(false);
        if (shown === "gone") toast.show({ kind: "info", message: "That change is no longer here. Ask for it again." });
        if (shown === "elsewhere") toast.show({ kind: "info", message: "That change is not for the page you have open. Open the page it was written for, then press this again." });
      }}
    >
      <PencilLine size={12} aria-hidden="true" />
      Show the change on the page
    </button>
  );
}

/** What the agent sent back with `send`, each a row, but for a file the reply's own artifact card names. */
function SentFiles({ turn, sessionId }: { turn: Pick<ChatTurn, "steps" | "startedAt" | "endedAt" | "attachments">; sessionId: string }) {
  return <AttachmentList sessionId={sessionId} files={useSentInCards(turn).rows} />;
}

/**
 * What the turn made or changed that has a page of its own (`tool_done.page`: an automation proposed, a mission
 * started), one press away under the answer. The page is the daemon's word, not read out of the agent's: an agent
 * that forgot to say where it put something still leaves a way to it. In the chat that floats over a page the link
 * opens under the chat, which stays.
 */
function MadePages({ turn, sessionId }: { turn: Pick<ChatTurn, "steps" | "startedAt" | "endedAt" | "attachments">; sessionId: string }) {
  const { steps } = turn;
  const { named } = useSentInCards(turn);
  const all = [...new Set(steps.flatMap((step) => (step.kind === "tool_done" && step.page ? [step.page] : [])))];
  // An artifact is a card of its own, one for its folder however many pages it has: what it is, made or changed, and
  // Open beside the chat (`ArtifactCard`). The header counts the same artifacts (`artifactsIn`).
  const artifacts = artifactsIn([turn]);
  const pages = all.filter((page) => !artifactOfPage(page));
  // A change it wrote to what the page under the chat holds open: its last one, since each is written over the one before.
  const edit = steps.flatMap((step) => (step.kind === "tool_done" && step.liveEdit ? [step.liveEdit] : [])).at(-1);
  if (pages.length === 0 && !edit && artifacts.length === 0) return null;
  // The reply's width and no more: under an answer its column draws each thing as wide as its words, and a card with a
  // long title went past the chat beside a page, and past a phone's screen, its Open out of reach.
  return (
    <div className="flex w-full min-w-0 flex-wrap gap-2" data-made-pages>
      {artifacts.map((one) => (
        <ArtifactCard key={one.key} at={one.at} how={one.how} when={one.when} sessionId={sessionId} sent={named.get(one.key) ?? []} gone={one.gone} />
      ))}
      {edit ? <ShowEdit id={edit} /> : null}
      {pages.map((page) => (
        // A path the daemon handed over, which no route's type knows.
        <Link key={page} to={page as "/"} className="btn btn-xs h-7 gap-1.5 rounded-full border-0 bg-secondary/10 text-secondary hover:bg-secondary/20">
          Open in {sectionTitle(page) || "the dashboard"}
          <ArrowRight size={12} aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}

/**
 * The answer, revealed at a readable pace.
 *
 * The daemon writes the reply into the record as the provider streams it — but a provider does not
 * stream evenly. Measured on the live box: a 3,300-character answer arrived as two lumps, 1,781
 * characters and then the rest, which on screen is not streaming at all. It is a page of text
 * appearing twice.
 *
 * So the text is paced here. It only ever *catches up* — a proportional chase, so a big lump is
 * absorbed in under a second and a trickle is followed immediately.
 *
 * A turn that ends is not cut short: what was not shown yet is written out at the same chase. It snapped to the
 * whole thing the moment the turn was over, and a model that hands its answer over in one piece as the turn ends
 * (its calls done, a silence, then every word) was drawn as nothing and then everything. A turn first drawn when it
 * is already over is drawn whole: nothing is withheld from an answer nobody watched being written.
 */
function useTypewriter(target: string, live: boolean): string {
  const [shown, setShown] = useState(() => (live ? 0 : target.length));

  useEffect(() => {
    if (shown >= target.length) {
      // A new turn, or a reply that was replaced by a shorter one (the empty-turn notice). Start over
      // rather than leaving the tail of the last answer on screen.
      if (shown > target.length) setShown(target.length);
      return;
    }
    const frame = setTimeout(() => {
      setShown((previous) => {
        const remaining = target.length - previous;
        // Proportional, with a floor: fast where there is a lot to say, still moving where there is not.
        return previous + Math.max(3, Math.ceil(remaining / 8));
      });
    }, 16);
    return () => clearTimeout(frame);
  }, [target, shown]);

  return target.slice(0, shown);
}

/**
 * A turn that is happening.
 *
 * The steps as they arrive, and the answer as it is written — both read from the record, which is why
 * this survives a reload and why a second tab shows the same thing. The elapsed clock ticks locally
 * from the daemon's `startedAt`, so it is right even for a turn that started before this page opened.
 */
export function LiveTurnView({
  turn,
  sessionId,
  showPrompt,
  asker,
  unread,
  onStop,
  onRevealing,
  motion = "",
}: {
  turn: LiveTurn;
  /**
   * Told, once the turn is over, whether its answer is still being written out, and again when it has been: the
   * conversation draws the turn live until then (`Conversation.reveals`).
   */
  onRevealing?: (turnId: string, on: boolean) => void;
  /** Who asked, on a chat app — see `TurnView`. */
  asker?: string | undefined;
  /** See `TurnView`. */
  unread?: number | undefined;
  sessionId: string;
  /** How its answer arrives — see `TurnView`. */
  motion?: string;
  /** False in a room — see `TurnView`. */
  showPrompt?: boolean;
  /** Cancels this one agent. Absent where there is nothing to stop. */
  onStop?: (agentId: string) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (turn.status !== "running") return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [turn.status]);

  const asked = useAskedIn(turn.chatId, sessionId);
  const { content } = splitThinking(turn.reply);
  const running = turn.status === "running";
  const revealed = useTypewriter(content, running);
  // Behind only once the turn is over, and said again when its answer has been written out: the conversation holds
  // an ended turn live until then (`reveals`). At work it is drawn live whatever has been shown, and saying so each
  // time the text caught up would draw the whole conversation again several times a second.
  const behind = !running && revealed.length < content.length;
  useEffect(() => {
    onRevealing?.(turn.id, behind);
    return () => onRevealing?.(turn.id, false);
  }, [turn.id, running, behind, onRevealing]);

  return (
    <div className={BETWEEN_MESSAGES}>
      <OverAnswer turn={turn} sessionId={sessionId} asker={asker} asked={showPrompt !== false} unread={unread} />
      {/*
        Whose work this is, by its cat and its name above the steps, from before its first word: most of a turn's visible
        life is spent there, and in a room with two agents at work that is when the reader needs to know who is thinking.
      */}
      <AgentReply
        agentId={turn.agentId}
        motion={motion}
        aside={
          // Stopping *this* agent, from the card that is showing its work. A room can have several turns at once, so
          // the composer's single button had to mean "stop everything", which is rarely what somebody watching one
          // card wants.
          onStop && turn.status === "running" ? (
            <button
              type="button"
              onClick={() => onStop(turn.agentId)}
              className="btn btn-ghost btn-xs h-5 max-sm:h-8 min-h-0 gap-1 rounded-lg px-1.5 text-[10px] max-sm:text-xs text-base-content/65 hover:text-error"
              title={`Stop ${turn.agentId}`}
            >
              <Square size={9} className="fill-current" /> stop
            </button>
          ) : null
        }
      >
        <LiveStepLine
          steps={turn.steps}
          running={turn.status === "running"}
          asked={asked}
          {...(turn.output ? { output: turn.output } : {})}
          // The daemon's own clock while it runs, and the recorded duration once it is over — so the
          // number stops moving at the value the record will keep.
          elapsedMs={
            turn.status === "running" ? Math.max(0, now - turn.startedAt) : (turn.durationMs ?? 0)
          }
        />
        <SaidWhileWorking steps={turn.steps} quote={showPrompt === false} />
        <AskAnswers answers={turn.answers} />
        {revealed && (
          <>
            <div className="w-full min-w-0 text-sm leading-relaxed text-base-content/90 [overflow-wrap:anywhere]">
              <Markdown source={revealed} />
              {running && (
                <span className="inline-block w-1.5 h-4 bg-primary rounded-xs ml-1 animate-pulse align-middle" />
              )}
            </div>
            <SentFiles turn={turn} sessionId={turn.sessionId ?? sessionId} />
          </>
        )}
        {/* As soon as the call that made it is done, before the answer says so. */}
        <MadePages turn={turn} sessionId={turn.sessionId ?? sessionId} />
      </AgentReply>
    </div>
  );
}

/** An exchange older than the oldest kept turn: text, and whatever the messages implied. */
export function EarlierMessage({
  message,
  isLast,
}: {
  message: { role: "user" | "assistant"; content: string; steps?: { text: string }[] };
  /** Nothing was said after it. */
  isLast: boolean;
}) {
  // No face and no name: these predate turn records, which is where the agent id lives. Drawing one would mean
  // guessing, and a room's transcript is the one place a wrong name matters most. The column keeps its place.
  return (
    <MessageFrame said={{ from: message.role === "user" ? "person" : "agent", text: message.content, files: [] }} isLast={isLast}>
      {message.role === "user" ? (
        <UserBubble text={message.content} />
      ) : (
        <AgentReply>
          <div className="w-full min-w-0 text-sm leading-relaxed text-base-content/90 [overflow-wrap:anywhere]">
            <Markdown source={message.content} />
          </div>
          <MessageRow />
        </AgentReply>
      )}
    </MessageFrame>
  );
}
