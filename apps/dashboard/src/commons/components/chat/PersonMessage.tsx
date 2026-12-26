/**
 * What a person said in a conversation that lives on a chat app: on the left, under their name, beside their initials.
 * The right-hand bubble is the one reading's own words, and in a group on Telegram or a private chat on Discord the
 * one reading said none of them — drawn there, every person in the group read as "you".
 */

import type { ReactNode } from "react";
import { Forward } from "lucide-react";
import type { QuotedMessage, RoomMessage } from "@nouride/wire";
import { PersonAvatar } from "@/commons/components/chat/Avatars";
import { FACE_GAP } from "@/commons/components/chat/AgentReply";
import { AttachmentList } from "@/commons/components/chat/Attachments";
import { MessageFrame, MessageRow } from "@/commons/components/chat/MessageRow";
import { Quoted } from "@/commons/components/chat/Quoted";
import { TagsInMarkdown } from "@/commons/components/chat/AgentTag";
import { Markdown } from "@/commons/components/ui/Markdown";
import { sentWith } from "@/commons/lib/group-stream";
import { saidInRoom } from "@/commons/lib/said";

export function PersonMessage({
  name,
  text,
  quoted,
  files,
  children,
  forwarded = false,
  motion = "",
}: {
  name: string | undefined;
  text: string;
  /** What it answers. */
  quoted?: QuotedMessage[] | undefined;
  /** What they sent with it, above the words, as the reader's own bubble draws its files. */
  files?: ReactNode;
  /** Under the words: a mark that it was edited. */
  children?: ReactNode;
  /** They passed it on from another chat: a line above it says so, as the chat apps show one. */
  forwarded?: boolean | undefined;
  motion?: string;
}) {
  const who = name?.trim() || "Someone";
  return (
    <div className={`flex w-full items-start ${FACE_GAP} origin-top-left ${motion}`} data-person={who}>
      <PersonAvatar name={who} />
      <div className="flex min-w-0 max-w-[85%] flex-col items-start gap-1 sm:max-w-[75%]">
        <span className="max-w-full truncate text-xs font-semibold text-base-content/80">{who}</span>
        {forwarded ? <ForwardedMark /> : null}
        {files}
        {text || quoted?.length ? (
          <div className="min-w-0 max-w-full rounded-2xl rounded-tl-xs border border-base-content/[0.06] bg-base-200/70 px-4 py-2.5 text-sm leading-relaxed text-base-content [overflow-wrap:anywhere]">
            <Quoted quoted={quoted} />
            {text ? (
              <TagsInMarkdown>
                <Markdown source={text} />
              </TagsInMarkdown>
            ) : null}
          </div>
        ) : null}
        {children}
        <MessageRow />
      </div>
    </div>
  );
}

/** A line of a room as the daemon keeps it (`RoomMessage`): who said it, what, with which files, and whether it was passed on. */
export function RoomLine({ message, motion }: { message: RoomMessage; motion?: string }) {
  return (
    <MessageFrame said={saidInRoom(message)}>
      <PersonMessage name={message.senderName} text={message.text} quoted={message.quoted} files={<AttachmentList files={sentWith(message)} />} forwarded={message.forwarded} {...(motion ? { motion } : {})} />
    </MessageFrame>
  );
}

/** The words are somebody else's, passed on: said once, small, above them, in the shape of the edited mark. */
function ForwardedMark() {
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-base-content/65" title="Passed on from another chat" data-forwarded="">
      <Forward className="h-3 w-3" aria-hidden="true" />
      Forwarded
      <span className="sr-only">: passed on from another chat</span>
    </span>
  );
}
