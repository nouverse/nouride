/**
 * A conversation's More, the last button of its bar. From a tablet's width a menu under it: its work notes, its name and
 * its deletion, the bar holding the rest, and History and a new chat too where the bar has no room for them (`packed`: the
 * chat beside what is open). On a phone the phone's one sheet (`Sheet`), "This conversation", holding all that
 * is done to the conversation as a whole: its model and effort, its CLI's use, History, a new chat, its work notes,
 * its name and its deletion. Seven buttons and a cat in a phone's bar left the agent's name no room and pushed More past the
 * screen's edge; the bar keeps the way back, the agent, its artifacts and this.
 *
 * The sheet stays drawn while closed, so a row's own panel (the model's, the use's) lives on after the sheet goes:
 * a row closes the sheet and opens its panel in its place.
 *
 * The bar shows the agent and not what the conversation is called, so its name is changed in a panel of its own, which
 * opens on the name it has, and a line says what it is called once it is.
 */

import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Ellipsis, History, NotebookPen, Pencil, Plus, Trash2 } from "lucide-react";
import { ChatChoice, type FirstChoice } from "@/commons/components/chat/ChatChoice";
import { LimitRing } from "@/commons/components/chat/LimitRing";
import { useConfirm } from "@/commons/components/ui/confirm";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { Sheet } from "@/commons/components/ui/Sheet";
import { RowBody, SHEET_ROW, SheetRow } from "@/commons/components/ui/SheetRow";
import { useToast } from "@/commons/components/ui/toast";
import { useWide } from "@/commons/hooks/use-wide";
import { cn } from "@/commons/lib/utils";
import { AUTOMATIC_NAME, useRename } from "../hooks/use-rename";
import { DELETE_CONVERSATION } from "../lib/history";
import { NameForm } from "./NameForm";

export interface MoreProps {
  agentId: string;
  name: string;
  sessionId: string | undefined;
  /** What it is called, where that is a person's to change. */
  title?: string;
  /** It answers no more here: a deleted agent, or a chat that lives on a chat app. */
  readOnly: boolean;
  gone: boolean | undefined;
  /** Whether a new chat with its agent is offered (`AgentHeader`). */
  starts: boolean;
  history: { open: boolean; toggle: () => void };
  /** A wide window's bar too narrow for History and a new chat: they are rows of the menu. */
  packed?: boolean;
  notes?: { open: boolean; count: number; toggle: () => void };
  choice?: { first: FirstChoice; onFirst: (next: FirstChoice) => void };
  /** Absent for an account that only looks: nothing it can do to the conversation is refused, so none is offered. */
  onDelete?: (() => void) | undefined;
  deleting: boolean;
  /** The bar's button look. */
  buttonClassName: string;
}

const notesWords = (notes: NonNullable<MoreProps["notes"]>) => (notes.open ? "Hide work notes" : "Work notes");
const notesCount = (count: number) => (count > 0 ? `${count} ${count === 1 ? "task" : "tasks"}` : undefined);

/** What More's two forms are handed besides: what each of its rows opens, and its button for a panel to open under. */
interface Acts {
  onRemove: () => void;
  onRename: () => void;
  onButton: (button: HTMLButtonElement | null) => void;
}

export function ConversationMore(props: MoreProps) {
  const { sessionId, title } = props;
  const wide = useWide();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const remove = async () => {
    if (await ask(DELETE_CONVERSATION)) props.onDelete?.();
  };
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [naming, setNaming] = useState(false);
  const rename = useRename((named) => {
    setNaming(false);
    toast.success("Renamed", `This conversation is “${named}” in History.`);
  });
  const acts: Acts = { onRemove: remove, onRename: () => setNaming(true), onButton: (button) => void (anchor.current = button) };
  return (
    <>
      {wide ? <MoreMenu {...props} {...acts} /> : <MoreSheet {...props} {...acts} />}
      {sessionId && title !== undefined ? (
        <PopoverSheet open={naming} onClose={() => setNaming(false)} anchor={anchor} label="Rename this conversation" width={360}>
          <div className="flex flex-col gap-2.5 px-4 pt-1 pb-4 md:pt-4">
            <h3 className="font-display text-base font-medium max-md:hidden">Rename this conversation</h3>
            <NameForm label="The conversation's name" name={title} placeholder={AUTOMATIC_NAME} saving={rename.isPending} onSave={(next) => rename.mutate({ id: sessionId, title: next })} onClose={() => setNaming(false)} />
          </div>
        </PopoverSheet>
      ) : null}
      {dialog}
    </>
  );
}

function MoreMenu({ agentId, name, title, starts, history, packed, notes, sessionId, onDelete, deleting, buttonClassName, onRemove, onRename, onButton }: MoreProps & Acts) {
  const removes = Boolean(sessionId && onDelete);
  if (!notes && !removes && !packed) return null;
  return (
    <DropdownMenu
      trigger={<Ellipsis size={17} aria-hidden="true" />}
      triggerClassName={cn(buttonClassName, "w-11 px-0 sm:w-9")}
      ariaLabel="More for this conversation"
      width={240}
      menuClassName="rounded-2xl border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft"
      onButton={onButton}
    >
      {(close) => (
        <>
          {packed ? (
            <li>
              <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" aria-expanded={history.open} aria-label={`${name}'s conversations`} onClick={() => { close(); history.toggle(); }}>
                <History size={16} aria-hidden="true" /> History
              </button>
            </li>
          ) : null}
          {packed && starts ? (
            <li>
              <Link to="/chat" search={{ agent: agentId }} className="min-h-11 gap-3 rounded-xl text-sm" onClick={close} aria-label={`New chat with ${name}`}>
                <Plus size={16} aria-hidden="true" /> New chat
              </Link>
            </li>
          ) : null}
          {notes ? (
            <li>
              <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" onClick={() => { close(); notes.toggle(); }}>
                <NotebookPen size={16} aria-hidden="true" />
                {notes.open ? notesWords(notes) : [notesWords(notes), notesCount(notes.count)].filter(Boolean).join(" · ")}
              </button>
            </li>
          ) : null}
          {sessionId && title !== undefined ? (
            <li>
              <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" onClick={() => { close(); onRename(); }}>
                <Pencil size={16} aria-hidden="true" /> Rename
              </button>
            </li>
          ) : null}
          {removes ? (
            <li>
              <button type="button" className="min-h-11 gap-3 rounded-xl text-sm text-error" disabled={deleting} onClick={() => { close(); onRemove(); }}>
                <Trash2 size={16} aria-hidden="true" /> Delete conversation
              </button>
            </li>
          ) : null}
        </>
      )}
    </DropdownMenu>
  );
}

function MoreSheet({ agentId, name, title, sessionId, readOnly, gone, starts, history, notes, choice, onDelete, deleting, buttonClassName, onRemove, onRename, onButton }: MoreProps & Acts) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  /** A row that does its thing once the sheet has gone. */
  const then = (act: () => void) => () => { close(); act(); };
  return (
    <>
      <button ref={onButton} type="button" className={cn(buttonClassName, "w-11 px-0", open && "bg-secondary/10 text-secondary")} aria-label="More for this conversation" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} data-conversation-more="">
        <Ellipsis size={17} aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={close} label="This conversation">
        <div className="flex flex-col gap-0.5 overflow-y-auto overscroll-contain px-2 pt-1 pb-4" data-conversation-more-rows="">
          {choice && !readOnly && !gone ? <ChatChoice agentId={agentId} name={name} sessionId={sessionId} first={choice.first} onFirst={choice.onFirst} buttonClassName="" row={close} /> : null}
          {!gone ? <LimitRing agentId={agentId} name={name} buttonClassName="" row={close} /> : null}
          <hr className="mx-2.5 my-1.5 border-base-content/[0.08]" />
          <SheetRow icon={<History size={17} />} title="History" detail={`${name}'s conversations`} aria-expanded={history.open} onClick={then(history.toggle)} />
          {starts ? (
            <Link to="/chat" search={{ agent: agentId }} className={SHEET_ROW} onClick={close} aria-label={`New chat with ${name}`}>
              <RowBody icon={<Plus size={17} />} title="New chat" />
            </Link>
          ) : null}
          {notes ? <SheetRow icon={<NotebookPen size={17} />} title={notesWords(notes)} detail={notes.open ? undefined : notesCount(notes.count)} onClick={then(notes.toggle)} /> : null}
          {sessionId && onDelete ? (
            <>
              <hr className="mx-2.5 my-1.5 border-base-content/[0.08]" />
              {title !== undefined ? <SheetRow icon={<Pencil size={17} />} title="Rename" detail={title} onClick={then(onRename)} /> : null}
              <SheetRow icon={<Trash2 size={17} />} title="Delete this conversation" className="text-error" disabled={deleting} onClick={then(onRemove)} />
            </>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}
