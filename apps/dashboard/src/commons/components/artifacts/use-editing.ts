/**
 * An artifact's edit session: the frame's address, its loads, and the changes its messages told (`ArtifactView`).
 *
 * Edit loads the frame again for editing (`/preview/artifact/edit`): the page's own scripts do not run there, one
 * script of the engine's does, and each change it tells comes with the channel id this page put in the frame's address.
 * A message without it is dropped, and so is any while the page is not being edited. If the frame loads a second time
 * while editing (the page moved it), the edit session ends and it is loaded again. What to save, and for which agent
 * and file, is the page's own: the frame says only which element and what words.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { artifactFrame, type ArtifactEdit } from "@/commons/lib/api.artifacts";

interface Pending extends ArtifactEdit {
  computed: string | null;
}

/** A channel id: 24 characters a frame cannot guess, made for each load for editing. */
function newChannel(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36]).join("");
}

/** The edit session: the frame's address, its loads, and the changes its messages told. */
export function useEditing(agentId: string, path: string) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [channel, setChannel] = useState<string | null>(null);
  const loads = useRef(0);
  const [pending, setPending] = useState<Map<string, Pending>>(new Map());
  const [note, setNote] = useState<string | null>(null);
  const [computed, setComputed] = useState<string | null>(null);
  /** How many elements the frame's script made editable, once it says it started; null until then. */
  const [editable, setEditable] = useState<number | null>(null);

  const begin = useCallback(() => {
    loads.current = 0;
    setEditable(null);
    setPending(new Map());
    setComputed(null);
    setChannel(newChannel());
  }, []);
  const end = useCallback(() => {
    loads.current = 0;
    setEditable(null);
    setPending(new Map());
    setComputed(null);
    setChannel(null);
  }, []);

  useEffect(() => {
    if (!channel) return;
    const heard = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { nrArtifact?: unknown; kind?: string; id?: string; before?: string[]; after?: string[]; computed?: string | null; script?: string };
      if (!data || data.nrArtifact !== channel || typeof data.id !== "string" && data.kind !== "ready") return;
      if (data.kind === "edit" && Array.isArray(data.before) && Array.isArray(data.after)) {
        const { id, before, after } = data as Required<Pick<typeof data, "id" | "before" | "after">>;
        setPending((now) => {
          const next = new Map(now);
          if (JSON.stringify(before) === JSON.stringify(after)) next.delete(id);
          else next.set(id, { id, before, after, computed: typeof data.computed === "string" ? data.computed : null });
          return next;
        });
      } else if (data.kind === "ready") setEditable(typeof (data as { count?: unknown }).count === "number" ? (data as { count: number }).count : 0);
      else if (data.kind === "broken") setNote("Only words can be changed here: that change took part of the page with it, so it is not kept. Undo it, or Discard.");
      else if (data.kind === "computed" && typeof data.script === "string") setComputed(data.script);
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [channel]);

  /** A second load while editing is the page moving itself: the session ends and the frame is loaded for editing again. */
  const onLoad = () => {
    if (!channel) return;
    loads.current += 1;
    if (loads.current > 1) {
      setNote("The page moved itself, so it was opened again for editing. Changes not saved were dropped.");
      begin();
    }
  };

  const src = artifactFrame(agentId, path, channel ?? undefined);
  return { frame, channel, src, onLoad, begin, end, pending, note, setNote, computed, editable };
}
