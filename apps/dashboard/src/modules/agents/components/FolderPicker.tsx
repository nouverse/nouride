/**
 * Choosing a folder of this machine for an agent: a browser over the folders Nouride's own user can see, a field for
 * a path pasted, and whether the agent may write there or only read. The add sheet and the New Agent form both use it.
 * Picking a row fills the path; the arrow beside it goes into that folder.
 */

import { useState } from "react";
import { MachineBrowser } from "@/commons/components/files/MachineBrowser";
import { cn } from "@/commons/lib/utils";

export type FolderAccess = "write" | "read";

const ACCESS: { value: FolderAccess; label: string }[] = [
  { value: "write", label: "Read and write" },
  { value: "read", label: "Read only" },
];

/** Read and write, or Read only: the one choice, Read and write first. */
function AccessChoice({ value, onChange }: { value: FolderAccess; onChange: (access: FolderAccess) => void }) {
  return (
    <div role="radiogroup" aria-label="Access" className="grid grid-cols-2 gap-2">
      {ACCESS.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn("rounded-xl border px-3 py-2 text-sm transition-all", value === option.value ? "border-primary/40 bg-primary/10" : "border-base-content/[0.08] hover:bg-base-200/60")}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The path field every picker has: monospace, filled by a pick, typed or pasted over. */
function PathField({ value, onChange, label = "Or paste a path" }: { value: string; onChange: (path: string) => void; label?: string }) {
  return (
    <input type="text" aria-label={label} className="input input-sm w-full rounded-xl font-mono" placeholder="/home/you/projects/app" value={value} onChange={(event) => onChange(event.target.value)} />
  );
}

/** The whole picker: browser, path field and access. */
export function FolderPicker({ path, onPath, access, onAccess }: { path: string; onPath: (path: string) => void; access: FolderAccess; onAccess: (access: FolderAccess) => void }) {
  return (
    <div className="space-y-4">
      <MachineBrowser picked={[path]} onPick={(folder) => onPath(folder.path)} />
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold">Or paste a path</span>
        <PathField value={path} onChange={onPath} />
      </div>
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold">Access</span>
        <AccessChoice value={access} onChange={onAccess} />
      </div>
    </div>
  );
}

/** The New Agent form's optional folder: a path to type, the browser behind a button, and the access once a path is there. */
export function ProjectFolderField({ path, onPath, access, onAccess }: { path: string; onPath: (path: string) => void; access: FolderAccess; onAccess: (access: FolderAccess) => void }) {
  const [browsing, setBrowsing] = useState(false);
  const label = "A project folder for it? (optional)";
  return (
    <div className="space-y-1.5">
      <span className="text-base-content/85 block font-mono text-xs font-semibold uppercase tracking-wider">{label}</span>
      <div className="space-y-3">
        <PathField value={path} onChange={onPath} label={label} />
        {browsing ? (
          <MachineBrowser picked={[path]} onPick={(folder) => onPath(folder.path)} />
        ) : (
          <button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setBrowsing(true)}>
            Browse folders
          </button>
        )}
        {path.trim() ? <AccessChoice value={access} onChange={onAccess} /> : null}
      </div>
    </div>
  );
}
