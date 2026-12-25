/**
 * A note being written to a mission: its words, and what goes with it, a file of this device or a file or folder of the
 * machine Nouride runs on. Held by the page and not by the box, so that nothing written is lost when the box is folded,
 * its tab is left, or the mission moves on under it.
 */

import { useEffect, useRef, useState } from "react";
import type { MachinePlace } from "@/commons/components/files/MachineBrowser";
import type { MissionWords } from "@/commons/lib/api.missions";

/** The most that goes with one note or answer, as the daemon holds it (`NOTE_FILES_MAX`). */
export const NOTE_FILES_MAX = 10;

export interface Held {
  id: string;
  name: string;
  kind: "picture" | "file" | "folder";
  /** A picture of this device, drawn before it is sent. */
  preview?: string;
  /** One or the other: the file itself, or where it lies on Nouride's machine. */
  file?: File;
  path?: string;
}

export interface NoteDraft {
  text: string;
  setText: (text: string) => void;
  held: readonly Held[];
  addFiles: (files: File[]) => void;
  /** Picked on Nouride's machine; picked again, it is taken back. */
  togglePlace: (place: MachinePlace) => void;
  remove: (id: string) => void;
  /** Some were left out: only so many go with one. */
  full: boolean;
  clear: () => void;
  /** As it is sent. */
  words: () => MissionWords;
}

const drawn = (file: File): boolean => /^image\/(?:png|jpeg|gif|webp)$/.test(file.type);

export function useNoteDraft(): NoteDraft {
  const [text, setText] = useState("");
  const [held, setHeld] = useState<readonly Held[]>([]);
  const [full, setFull] = useState(false);
  const count = useRef(0);
  const previews = useRef(new Set<string>());

  const drop = (one: Held) => {
    if (!one.preview) return;
    URL.revokeObjectURL(one.preview);
    previews.current.delete(one.preview);
  };
  // What was drawn and never sent, let go as the page is left.
  useEffect(() => {
    const kept = previews.current;
    return () => {
      for (const address of kept) URL.revokeObjectURL(address);
      kept.clear();
    };
  }, []);

  /** As many as still go with it, made only once they are known to: a preview made for one left out was never let go. */
  const add = <T,>(given: readonly T[], make: (one: T) => Omit<Held, "id">) => {
    const room = Math.max(0, NOTE_FILES_MAX - held.length);
    setFull(given.length > room);
    const taken = given.slice(0, room).map((one) => ({ ...make(one), id: `held-${(count.current += 1)}` }));
    if (taken.length > 0) setHeld([...held, ...taken]);
  };

  return {
    text,
    setText,
    held,
    full,
    addFiles: (files) =>
      add(files, (file) => {
        if (!drawn(file)) return { name: file.name, kind: "file", file };
        const preview = URL.createObjectURL(file);
        previews.current.add(preview);
        return { name: file.name, kind: "picture", file, preview };
      }),
    togglePlace: (place) => {
      if (held.some((one) => one.path === place.path)) {
        setHeld(held.filter((one) => one.path !== place.path));
        setFull(false);
      } else add([place], ({ name, kind, path }) => ({ name, kind, path }));
    },
    remove: (id) => {
      const gone = held.find((one) => one.id === id);
      if (gone) drop(gone);
      setHeld(held.filter((one) => one.id !== id));
      setFull(false);
    },
    clear: () => {
      held.forEach(drop);
      setHeld([]);
      setText("");
      setFull(false);
    },
    words: () => {
      const files = held.flatMap((one) => (one.file ? [one.file] : []));
      const paths = held.flatMap((one) => (one.path ? [one.path] : []));
      return { text: text.trim(), ...(files.length > 0 ? { files } : {}), ...(paths.length > 0 ? { paths } : {}) };
    },
  };
}
