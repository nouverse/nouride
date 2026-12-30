/**
 * The box under a conversation: the text being typed, the `/` and `@` menus over it, and its send.
 *
 * Kept apart from `Conversation` so a keystroke re-renders the box alone, never the header, the drawers or the
 * transcript above it; the conversation hands in what the box sends with and is told only what was sent.
 */

import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type SetStateAction } from "react";
import { useQuery } from "@tanstack/react-query";
import type { LiveTurn, Room, SlashCommand } from "@nouride/wire";
import type { Attachments } from "@/commons/hooks/use-attachments";
import type { ChatAgents } from "@/commons/hooks/use-chat-agents";
import type { Conversation as ConversationState } from "@/commons/hooks/use-conversation";
import { goesOnTyping, leavesBox } from "@/commons/hooks/use-chat-box";
import { useDraft } from "@/commons/hooks/use-draft";
import { api } from "@/commons/lib/api";
import { takeMessage, useAnswers, useWords, type Outgoing } from "@/commons/lib/chat-box";
import type { ChatAsks } from "@/commons/lib/chat-draft";
import { fitTextarea } from "@/commons/lib/fit-textarea";
import { answeredAs, type SaidMessage } from "@/commons/lib/said";
import { Composer } from "./Composer";
import { applyMention, matchMentions, mentionToken, orderMentions } from "./MentionMenu";
import { Answering } from "./Quoted";
import { applyCommand, matchCommands, slashToken } from "./SlashMenu";

export interface ConversationComposerHandle {
  pickPrompt: (prompt: string) => void;
  /** Puts a message over the box: what is written there answers it. */
  reply: (said: SaidMessage) => void;
}

/** Under a room's box: who answers a message that tags nobody. The daemon's own answer, never a guess. */
function untaggedWords(answers: string | undefined, nameOf: (agentId: string) => string): ReactNode {
  return (
    <>
      Type @ to tag an agent. No tag: {answers ? <b className="font-semibold">{nameOf(answers)} answers</b> : "nobody answers here"}.
    </>
  );
}

/**
 * Draws the words in the chat's box and both completion menus, so keystrokes stay inside the composer
 * instead of re-rendering the conversation header, drawers and transcript on every character.
 */
export function ConversationComposer({
  handleRef,
  box,
  known,
  draft,
  writable,
  busy,
  room,
  agents,
  agentName,
  untagged,
  nameOf,
  attachments,
  conversation,
  asks,
  onSend,
}: {
  handleRef: RefObject<ConversationComposerHandle | null>;
  /** The chat's box, by its name (`chat-box.ts`): what is written in it outlives this one drawn on a page. */
  box: string;
  /** Whether it is known whose chat this is (`use-chat-box.ts`): until then a message is written here and waits to go. */
  known: boolean;
  draft: { text: string | undefined; onTaken: () => void } | undefined;
  writable: boolean;
  busy: boolean;
  room: Room | null;
  agents: ChatAgents["agents"];
  agentName: string | undefined;
  /** In a room, who answers a message that tags nobody and answers no agent's. */
  untagged: string | undefined;
  nameOf: (agentId: string) => string;
  attachments: Attachments;
  conversation: Pick<ConversationState, "error" | "liveTurns" | "session" | "stop">;
  /** Elements picked on a page: they go with the next message, as a list after what is typed, and are gone once it is sent. */
  asks: ChatAsks | undefined;
  onSend: (message: Outgoing) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [input, setInput] = useWords(box);
  const [answers, setAnswers] = useAnswers(box);
  // As tall as the words in it, however they came there: typed, kept from before, put back.
  useLayoutEffect(() => {
    if (textareaRef.current) fitTextarea(textareaRef.current);
  }, [input]);

  useLayoutEffect(() => {
    const written = textareaRef.current;
    if (!written || !writable || !goesOnTyping(box)) return;
    written.focus();
    written.setSelectionRange(written.value.length, written.value.length);
  }, [box, writable]);
  useLayoutEffect(() => () => leavesBox(box), [box]);

  useImperativeHandle(
    handleRef,
    () => ({
      pickPrompt(prompt: string) {
        setInput(prompt);
        textareaRef.current?.focus();
      },
      reply(said: SaidMessage) {
        setAnswers(answeredAs(said));
        // Told not to scroll to it, a phone's browser leaves the box under the keyboard this brings up.
        textareaRef.current?.focus();
      },
    }),
    [setInput, setAnswers],
  );

  // A message written for the person to send (`AskAgentButton`): in the box once, in place of all it held, and never
  // sent from here.
  useDraft({ draft: known ? draft?.text : undefined, onTaken: () => draft?.onTaken(), setInput, onPut: () => (attachments.clear(), setAnswers(null)), textareaRef });

  const { slash, mention } = useCompletionMenus({
    input,
    setInput,
    writable,
    room,
    agents,
    liveTurns: conversation.liveTurns,
    withFiles: attachments.files.length > 0,
    textareaRef,
  });

  const canSend =
    writable && known && !attachments.unsent && (input.trim().length > 0 || attachments.ready.length > 0 || (asks?.rows.length ?? 0) > 0);

  const submit = () => {
    if (canSend) onSend(takeMessage(box, asks));
  };

  // A reply to an agent's message goes to that agent, as on a chat app, while the agent is in the room.
  const answered = room?.members.some((member) => member.agentId === answers?.agentId) ? answers?.agentId : undefined;
  const drop = () => {
    setAnswers(null);
    textareaRef.current?.focus();
  };

  return (
    <Composer
      input={input}
      setInput={setInput}
      submit={submit}
      canSend={canSend}
      writable={writable}
      busy={busy}
      textareaRef={textareaRef}
      room={room}
      agentName={agentName}
      hint={room ? untaggedWords(answered ?? untagged, nameOf) : null}
      over={answers ? <Answering message={answers} onDrop={drop} /> : null}
      attachments={attachments}
      conversation={conversation}
      asks={asks}
      slash={slash}
      mention={mention}
    />
  );
}

/** Slash command and `@mention` completion state for the conversation composer. */
function useCompletionMenus({
  input,
  setInput,
  writable,
  room,
  agents,
  liveTurns,
  withFiles,
  textareaRef,
}: {
  input: string;
  setInput: (next: SetStateAction<string>) => void;
  writable: boolean;
  room: Room | null;
  agents: ChatAgents["agents"];
  liveTurns: readonly LiveTurn[];
  withFiles: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  /**
   * The `/` menu.
   *
   * The command list is fetched once — it is fixed for the life of a build — and everything else is
   * about *when* the menu is up. There are two ways in, and they are not the same thing:
   *
   * - typing `/`, which opens it as an autocomplete over the word being written, and
   * - **pressing the button**, which opens it as a list of what there is.
   *
   * The second is why the button exists at all. A feature that only appears once you have typed the
   * character that summons it is a feature for people who already knew about it, and the commands are
   * most useful to exactly the people who do not.
   */
  const commandList = useQuery({
    queryKey: ["commands"],
    queryFn: api.commands,
    staleTime: Infinity,
    retry: false,
  });
  const [slashActive, setSlashActive] = useState(-1);
  const [slashDismissed, setSlashDismissed] = useState(false);
  /** Opened by the button rather than by typing, so it survives an empty box. */
  const [slashBrowsing, setSlashBrowsing] = useState(false);
  const commands = commandList.data?.commands ?? [];
  const token = slashToken(input);
  /**
   * Which row Enter would pick. **0, not -1** — the opposite of the slash menu, deliberately.
   *
   * The slash menu starts with nothing highlighted so that typing `/status` and pressing Enter still
   * *sends* `/status`: the text is meaningful exactly as typed, and a menu that swallowed it would be
   * a regression for anybody who already knows the commands.
   *
   * A half-typed mention is not meaningful as typed. `@no` is not an address — it reaches nobody —
   * so there is nothing to protect by leaving it alone, and every chat app completes it on Enter.
   * Picking rewrites the token and closes the menu, so the next Enter sends.
   */
  const [mentionActive, setMentionActive] = useState(0);
  /**
   * Escape and clicking away shut it, and the next keystroke opens it again.
   *
   * Same shape as the slash menu's dismissal and for the same reason: without it the menu is derived
   * purely from the text, so clicking elsewhere on the page leaves it hanging over a composer that no
   * longer has focus.
   */
  const [mentionDismissed, setMentionDismissed] = useState(false);
  /**
   * Who can be addressed, while `@` is being typed.
   *
   * Rooms only. In a one-to-one chat a tag reaches nobody — each bot has its own private
   * conversation — so offering one would be offering a token the daemon tells the *agents* does
   * nothing, and it would arrive as plain text in the message.
   */
  const mentionAt = room ? mentionToken(input) : null;
  /**
   * Who is mid-turn right now, from the room's own live feed, and whether it reads what this person sends it.
   *
   * The daemon refuses a message addressed to an agent that is working for somebody else, so the menu says so
   * before the message is sent rather than after, and it is the same fact either way, read from the running turns
   * rather than guessed. An agent working on what this person asked reads their words into its turn; a file is
   * a message of its own, and is refused as anybody else's is.
   */
  const atWork = new Map(liveTurns.filter((turn) => turn.status === "running").map((turn) => [turn.agentId, turn.readsYours === true && !withFiles]));
  const mentionMatches =
    room && mentionAt !== null && !mentionDismissed
      ? orderMentions(
          matchMentions(
            room,
            agents.map((agent) => ({
              agentId: agent.id,
              displayName: agent.displayName,
              busy: atWork.get(agent.id) === false,
              listening: atWork.get(agent.id) === true,
            })),
            mentionAt,
            input,
          ),
        )
      : [];

  // Clamped, because the list shrinks as the token gets longer and an index left pointing past the
  // end would make Enter do nothing at all.
  const mentionIndex = Math.min(Math.max(mentionActive, 0), Math.max(mentionMatches.length - 1, 0));

  const pickMention = (agentId: string) => {
    // The keyboard path needs the same refusal the disabled row gives the mouse.
    if (atWork.get(agentId) === false) return;
    setInput((current) => applyMention(current, agentId));
    setMentionActive(0);
    setMentionDismissed(false);
    textareaRef.current?.focus();
  };
  const slashOpen = writable && !slashDismissed && (token !== null || slashBrowsing);
  const slashMatches = slashOpen ? matchCommands(commands, token ?? "") : [];

  const pickCommand = (command: SlashCommand) => {
    // Whatever is already typed becomes the argument rather than being thrown away — see
    // `applyCommand`.
    setInput(applyCommand(input, command.command));
    setSlashActive(-1);
    setSlashDismissed(true);
    setSlashBrowsing(false);
    textareaRef.current?.focus();
  };

  const closeSlash = () => {
    setSlashDismissed(true);
    setSlashBrowsing(false);
    setSlashActive(-1);
  };

  /**
   * The button's own job: show the list, or put the person in a position to type one.
   *
   * An empty box gets a `/` written into it, so that dismissing the menu and carrying on typing
   * lands somewhere sensible rather than back at nothing. A box that already has a message in it is
   * left alone — the menu is a reference then, not a composer.
   */
  const toggleSlash = () => {
    if (slashOpen) {
      closeSlash();
      return;
    }
    if (input.trim() === "") setInput("/");
    setSlashDismissed(false);
    setSlashBrowsing(true);
    setSlashActive(-1);
    textareaRef.current?.focus();
  };

  return {
    slash: {
      matches: slashMatches,
      active: slashActive,
      setActive: setSlashActive,
      pick: pickCommand,
      close: closeSlash,
      onTyped: () => {
        setSlashDismissed(false);
        setSlashActive(-1);
      },
      open: slashOpen,
      toggle: toggleSlash,
    },
    mention: {
      matches: mentionMatches,
      active: mentionActive,
      index: mentionIndex,
      setActive: setMentionActive,
      pick: (candidate: { agentId: string }) => pickMention(candidate.agentId),
      close: () => {
        setMentionDismissed(true);
        setMentionActive(0);
      },
      onTyped: () => {
        setMentionDismissed(false);
        setMentionActive(0);
      },
    },
  };
}
