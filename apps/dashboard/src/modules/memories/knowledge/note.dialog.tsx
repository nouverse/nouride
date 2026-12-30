/**
 * What a file is, written on its row: for a file whose own words Nouride does not read (a picture, a video, a scan),
 * which is found by its title and by this line and by nothing else. An agent writes it when it keeps such a file from
 * a chat; one put in the folder or dropped on the page had none, and nobody could write one here. Emptied and saved,
 * the line is taken off.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { useState } from "react";
import { Save, X } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { KnowledgeCollection, KnowledgeDocument } from "@nouride/wire";
import { overPage } from "@/commons/components/ui/OverPage";
import { useToast } from "@/commons/components/ui/toast";
import { ErrorNote, Field } from "@/commons/components/ui/ui";
import { NOTE_HINT } from "./words";

/** The longest line the server keeps. */
const NOTE_MAX = 600;

export function NoteDialog({ collection, document, onClose }: { collection: KnowledgeCollection; document: KnowledgeDocument; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState(document.note ?? "");

  const save = useShownMutation({
    mutationFn: () => api.setDocumentNote(collection.id, document.path, note.trim() || null),
    onSuccess: async () => {
      toast.success(note.trim() ? `Saved. ${document.title} is found by these words now.` : `Taken off. ${document.title} is found by its title.`);
      for (const key of [["knowledge-documents", collection.id], ["knowledge"], ["memory-graph"]]) await queryClient.invalidateQueries({ queryKey: key });
      onClose();
    },
  });

  return overPage(
    <div className="modal modal-open" role="dialog" aria-label={`What ${document.title} is`}>
      <form
        className="modal-box flex max-w-lg flex-col gap-3 rounded-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h3 className="font-semibold">What it is</h3>
            <p className="text-base-content/65 text-xs break-words">{document.title}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <Field label="What it is" hint={NOTE_HINT}>
          <textarea className="textarea w-full rounded-xl text-sm" rows={4} value={note} readOnly={save.isPending} maxLength={NOTE_MAX} aria-label="What it is" onChange={(event) => setNote(event.target.value)} />
        </Field>
        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm gap-1.5 rounded-xl" disabled={save.isPending}>
            {save.isPending ? <span className="loading loading-spinner loading-xs" /> : <Save size={14} aria-hidden="true" />} Save
          </button>
        </div>
      </form>
      <button type="button" className="modal-backdrop" aria-label="Close" onClick={onClose} />
    </div>,
  );
}
