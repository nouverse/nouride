/**
 * Files and folders of the machine Nouride runs on, picked to go with a note: looked for in its folders, or named by a
 * path that was copied somewhere. For an admin, the one the daemon lets name them.
 */

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { MachineBrowser, type MachinePlace } from "@/commons/components/files/MachineBrowser";
import { api } from "@/commons/lib/api";

export function PickPlaces({ picked, onPick, onDone }: { picked: readonly string[]; onPick: (place: MachinePlace) => void; onDone: () => void }) {
  const [typed, setTyped] = useState("");
  // What a path names is asked of the daemon, which lists a folder and nothing else. One that is neither is taken as a
  // file here, and refused in words as the note is sent.
  const add = useMutation({
    mutationFn: async (path: string): Promise<MachinePlace> => {
      const kind = await api.browseFolders(path).then(() => "folder" as const, () => "file" as const);
      return { path, name: path.split("/").at(-1) || path, kind };
    },
    onSuccess: (place) => {
      if (!picked.includes(place.path)) onPick(place);
      setTyped("");
    },
  });
  const path = typed.trim().replace(/(?<=.)\/+$/, "");
  return (
    <div className="flex flex-col gap-3 p-4" data-places>
      <p className="font-semibold max-md:hidden">On Nouride's machine</p>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (path.startsWith("/")) add.mutate(path);
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">A whole path</span>
          <input className="input h-11 w-full rounded-[14px] font-mono text-sm" value={typed} placeholder="/a/whole/path" spellCheck={false} autoCapitalize="none" onChange={(event) => setTyped(event.target.value)} />
        </label>
        <button type="submit" className="btn btn-ghost h-11 border border-base-content/20 text-sm" disabled={!path.startsWith("/") || add.isPending}>
          Add
        </button>
      </form>
      <MachineBrowser files picked={picked} onPick={onPick} />
      <button type="button" className="btn btn-secondary btn-soft h-11 text-sm" onClick={onDone}>
        Done
      </button>
    </div>
  );
}
