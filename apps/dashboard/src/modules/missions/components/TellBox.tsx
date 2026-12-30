/**
 * Telling a mission something, in detail and with what goes along: a picture or a file from the device the page is on,
 * dropped or pasted in too, or a file or a folder of Nouride's machine. Open where nothing waits; under something that
 * does, one line that opens it. What was written stays where the daemon refuses it, and while the box is folded.
 *
 * The same box says what is still missing to one that has ended, which opens it again (`again`).
 */

import { useRef, useState } from "react";
import { Paperclip, Plus, X } from "lucide-react";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { DropOverlay, useFileDrop } from "@/commons/components/ui/FileDrop";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { cn } from "@/commons/lib/utils";
import { NOTE_FILES_MAX, type NoteDraft } from "../hooks/use-note-draft";
import { CHIP, CHIP_ICON } from "./NoteFiles";
import { PickPlaces } from "./PickPlaces";
import { pastedFiles } from "@/commons/lib/pasted-text";

const ATTACH = "btn btn-ghost h-11 gap-2 border border-base-content/20 px-3.5 text-sm font-semibold";

/** The word that opens one that ended again: the one its page's header has (`MissionActions`). */
type Again = "Continue" | "Reopen";
/** What the box says, to a mission that reads it before its next step and to one it opens again. */
const TELL = (agent: string) => ({ title: `Tell ${agent} something`, example: "e.g. use the second tab, not the first", under: `An instruction for the work. ${agent} reads it before its next step, and it stays in the list below.`, press: "Tell" });
const AGAIN = (agent: string, press: Again) => ({ title: `${press} this mission`, example: "What is still missing?", under: `${agent} goes on in the same folder, from here.`, press });

export function TellBox({ agent, draft, again, folded, places, pending, onOpen, onTell }: { agent: string; draft: NoteDraft; /** It has ended, and goes on with what is written here. */ again?: Again | undefined; folded: boolean; /** The reader may name files and folders of Nouride's machine. */ places: boolean; pending: boolean; onOpen: () => void; onTell: () => void }) {
  const chooser = useRef<HTMLInputElement>(null);
  const attach = useRef<HTMLButtonElement | null>(null);
  const [picking, setPicking] = useState(false);
  const says = again ? AGAIN(agent, again) : TELL(agent);
  const take = (files: File[]) => {
    onOpen();
    draft.addFiles(files);
  };
  const drop = useFileDrop({ onFiles: take, disabled: pending });
  const fromDevice = () => chooser.current?.click();
  const paperclip = (
    <>
      <Paperclip size={18} aria-hidden="true" /> Attach
    </>
  );

  return (
    <div className="relative" data-tell={folded ? "folded" : "open"} {...drop.handlers}>
      {folded ? (
        <button type="button" aria-expanded={false} onClick={onOpen} className="flex min-h-[46px] w-full cursor-pointer items-center gap-2.5 rounded-[14px] border border-dashed border-base-content/20 px-4 text-sm font-semibold text-secondary transition-colors hover:border-secondary">
          <Plus size={16} aria-hidden="true" /> Tell {agent} something else
        </button>
      ) : (
        <form
          className="rounded-2xl border border-secondary/30 px-4 py-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.text.trim()) onTell();
          }}
        >
          <label className="block">
            <span className="mb-2 block font-semibold">{says.title}</span>
            <textarea
              className="textarea w-full scroll-mt-28 rounded-[14px] text-[15px] leading-normal"
              rows={2}
              value={draft.text}
              disabled={pending}
              data-aim="tell"
              placeholder={says.example}
              // Opened by being written in: a question that arrives now does not fold it under the reader's hands.
              onFocus={onOpen}
              onChange={(event) => draft.setText(event.target.value)}
              onPaste={(event) => {
                const files = pastedFiles(event.clipboardData);
                if (files.length === 0) return;
                event.preventDefault();
                take(files);
              }}
            />
          </label>
          {draft.held.length > 0 && (
            <ul className="mt-2.5 flex flex-wrap gap-2" aria-label="Goes with it">
              {draft.held.map((one) => {
                const Icon = CHIP_ICON[one.kind];
                return (
                  <li key={one.id} className="max-w-full">
                    <button type="button" className={cn(CHIP, "cursor-pointer hover:border-secondary", one.preview && "pl-1.5")} disabled={pending} aria-label={`Remove ${one.name}`} title={one.path} onClick={() => draft.remove(one.id)}>
                      {one.preview ? <img src={one.preview} alt="" className="size-8 shrink-0 rounded-[9px] object-cover" /> : <Icon size={16} className="shrink-0 text-secondary" aria-hidden="true" />}
                      <span className="min-w-0 truncate">{one.name}</span>
                      <X size={14} className="shrink-0 text-base-content/65" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {draft.full && (
            <p role="status" className="mt-1.5 text-[13px] text-base-content/70">
              {NOTE_FILES_MAX} go with one note at most. What was over that is not in it.
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <input
              ref={chooser}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                // Cleared, so that the same file picked again is a change again.
                event.target.value = "";
                if (files.length > 0) take(files);
              }}
            />
            {places ? (
              <DropdownMenu
                trigger={paperclip}
                triggerClassName={ATTACH}
                width={290}
                align="start"
                menuClassName="rounded-2xl border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft"
                onButton={(button) => {
                  attach.current = button;
                }}
              >
                {(close) =>
                  (
                    [
                      ["Picture or file from this device", fromDevice],
                      ["File or folder on Nouride's machine", () => setPicking(true)],
                    ] as const
                  ).map(([label, press]) => (
                    <li key={label}>
                      <button
                        type="button"
                        role="menuitem"
                        className="min-h-11 rounded-[11px] text-sm"
                        onClick={() => {
                          close();
                          press();
                        }}
                      >
                        {label}
                      </button>
                    </li>
                  ))
                }
              </DropdownMenu>
            ) : (
              <button type="button" className={ATTACH} disabled={pending} onClick={fromDevice}>
                {paperclip}
              </button>
            )}
            <p className="order-first basis-full text-[13px] leading-normal text-base-content/70 @2xl/mission:order-none @2xl/mission:flex-1 @2xl/mission:basis-0">
              {says.under}
            </p>
            <button type="submit" className="btn ml-auto h-11 border-0 px-5 text-sm enabled:bg-secondary/25 enabled:text-base-content enabled:hover:bg-secondary/35 disabled:text-base-content/45" disabled={pending || !draft.text.trim()}>
              {says.press}
            </button>
          </div>
        </form>
      )}
      {drop.dragging && <DropOverlay label="Drop it to send it along" />}
      {/* Beside the form and not in it: what is pressed in the panel is no part of the note. */}
      <PopoverSheet open={picking} onClose={() => setPicking(false)} anchor={attach} label="A file or a folder on Nouride's machine" title="On Nouride's machine" width={420} align="start">
        <PickPlaces picked={draft.held.flatMap((one) => (one.path ? [one.path] : []))} onPick={draft.togglePlace} onDone={() => setPicking(false)} />
      </PopoverSheet>
    </div>
  );
}
