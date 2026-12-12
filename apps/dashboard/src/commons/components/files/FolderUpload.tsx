/**
 * Files put into the folder open here, from this device: an Upload button, which opens the system's file picker on
 * every device, and a drop onto the listing where there is a pointer (`useFolderDrop`). One request a file, its bytes
 * as the body, with a row of progress each (`POST /system/files/upload`). A name already there is never replaced
 * without asking: the page asks once for all of them, a choice each (Replace, Keep both, Skip), and sends those again.
 * A file whose name looks like a credential is refused by the daemon, and its row points to the secret store.
 *
 * Only where the folder's listing says files may go in (`upload`); elsewhere the button stays, disabled, with why
 * said under it in words: as the button's hint alone it was never read on a phone, and only on a hover elsewhere, so a
 * person at the top of the workspace met a dead button and a drop that did nothing.
 */

import { useRef, useState, type ReactNode } from "react";
import { Upload } from "lucide-react";
import type { SystemFolderListing } from "@nouride/wire";
import { Link } from "@tanstack/react-router";
import { useConfirm } from "@/commons/components/ui/confirm";
import { useSecretImport } from "@/commons/components/secrets/SecretImport";
import { control } from "@/commons/lib/api.client";
import { formatBytes } from "@/commons/lib/format";

/** Files a pick or a drop takes at once, as the daemon's routes take a chat's: a choice. */
const AT_ONCE = 10;

type Choice = "replace" | "both" | "skip";
interface Row {
  name: string;
  size: number;
  /** 0 to 1 while it goes; then how it ended. */
  done: number;
  state: "going" | "done" | "exists" | "credential" | "failed";
  said?: string;
}

/** `name (2).ext`, the next free one beside a name that is there. */
function keepBothName(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

/** One file to the folder, with its progress; the daemon's answer as a status and its words. */
function send(folder: string, file: File, name: string, replace: boolean, onProgress: (share: number) => void): Promise<{ status: number; plain?: string }> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${control}/system/files/upload?${new URLSearchParams({ path: folder, name, ...(replace ? { replace: "1" } : {}) })}`);
    request.setRequestHeader("content-type", "application/octet-stream");
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onload = () => {
      let plain: string | undefined;
      try {
        plain = (JSON.parse(request.responseText) as { plain?: string }).plain;
      } catch {
        plain = undefined;
      }
      resolve({ status: request.status, ...(plain ? { plain } : {}) });
    };
    request.onerror = () => resolve({ status: 0, plain: "The connection dropped before it was sent." });
    request.send(file);
  });
}

/** The choices for names already there, one each, Keep both first: nothing is lost by it. */
function Choices({ names, into }: { names: string[]; into: Map<string, Choice> }): ReactNode {
  const [, redraw] = useState(0);
  return (
    <div className="mt-3 space-y-2">
      <p>A replaced file is gone: no copy of it is kept.</p>
      {names.map((name) => (
        <div key={name} className="flex flex-wrap items-center gap-2" data-choice={name}>
          <span className="min-w-0 flex-1 font-mono text-xs break-all">{name}</span>
          <select
            className="select select-sm rounded-xl"
            aria-label={`What to do with ${name}`}
            value={into.get(name) ?? "both"}
            onChange={(event) => {
              into.set(name, event.target.value as Choice);
              redraw((n) => n + 1);
            }}
          >
            <option value="both">Keep both</option>
            <option value="replace">Replace</option>
            <option value="skip">Skip</option>
          </select>
        </div>
      ))}
    </div>
  );
}

export function useFolderUpload(listing: SystemFolderListing | undefined, onDone: (names: string[]) => void) {
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  // The files a credential's name kept out, still in the browser: "Import to Secrets" sends one to the store instead.
  const held = useRef(new Map<string, File>());
  const importing = useSecretImport();
  const folder = listing?.path ?? "";
  const open = listing?.upload?.ok === true;

  const set = (name: string, change: Partial<Row>) => setRows((now) => now.map((row) => (row.name === name ? { ...row, ...change } : row)));

  const one = async (file: File, name: string, replace: boolean): Promise<Row["state"]> => {
    const answer = await send(folder, file, name, replace, (share) => set(file.name, { done: share }));
    if (answer.status === 201) {
      set(file.name, { state: "done", done: 1, ...(name !== file.name ? { said: `kept as ${name}` } : {}) });
      return "done";
    }
    if (answer.status === 409) return "exists";
    if (answer.status === 422) held.current.set(file.name, file);
    set(file.name, { state: answer.status === 422 ? "credential" : "failed", ...(answer.plain ? { said: answer.plain } : {}) });
    return answer.status === 422 ? "credential" : "failed";
  };

  const take = async (files: File[]) => {
    if (!open || files.length === 0) return;
    setNote(files.length > AT_ONCE ? `${AT_ONCE} files at a time: the first ${AT_ONCE} go now.` : null);
    const picked = files.slice(0, AT_ONCE);
    setRows(picked.map((file) => ({ name: file.name, size: file.size, done: 0, state: "going" })));
    const there: File[] = [];
    const done: string[] = [];
    for (const file of picked) {
      const ended = await one(file, file.name, false);
      if (ended === "exists") there.push(file);
      if (ended === "done") done.push(file.name);
    }
    if (there.length > 0) {
      const choices = new Map<string, Choice>();
      const go = await ask({ title: there.length === 1 ? `${there[0]!.name} is already there` : `${there.length} files are already there`, body: <Choices names={there.map((file) => file.name)} into={choices} />, confirmLabel: "Go on", cancelLabel: "Skip them", danger: false });
      for (const file of there) {
        const choice = go ? (choices.get(file.name) ?? "both") : "skip";
        if (choice === "skip") {
          set(file.name, { state: "exists", said: "skipped: one of that name is there" });
          continue;
        }
        if (choice === "replace") {
          if ((await one(file, file.name, true)) === "done") done.push(file.name);
          continue;
        }
        for (let n = 2; n < 100; n += 1) {
          const ended = await one(file, keepBothName(file.name, n), false);
          if (ended === "done") done.push(keepBothName(file.name, n));
          if (ended !== "exists") break;
        }
      }
    }
    onDone(done);
  };

  /** Why files may not go into the folder open, where they may not: the daemon's own words. */
  const why = listing?.upload && !listing.upload.ok ? listing.upload.why : null;
  const button = (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm min-h-11 gap-1.5 rounded-xl border border-base-content/10 sm:min-h-8"
        disabled={!open}
        title={why ?? "Put files from this device into this folder"}
        onClick={() => input.current?.click()}
        data-upload
      >
        <Upload size={14} aria-hidden="true" /> Upload
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          void take([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </>
  );

  const progress =
    rows.length > 0 || note || why ? (
      <div className="space-y-1" data-upload-rows>
        {why ? <p className="text-xs text-base-content/70" data-upload-why>{why}</p> : null}
        {note ? <p className="text-xs text-base-content/70">{note}</p> : null}
        {rows.map((row) => (
          <div key={row.name} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" data-upload-row={row.name} data-state={row.state}>
            <span className="min-w-0 flex-1 font-mono break-all">{row.name}</span>
            <span className="shrink-0 text-base-content/65">{formatBytes(row.size)}</span>
            {row.state === "going" ? <progress className="progress progress-primary h-1.5 w-20" value={Math.round(row.done * 100)} max={100} /> : null}
            {row.state === "done" ? <span className="shrink-0 text-success">{row.said ?? "uploaded"}</span> : null}
            {row.state === "exists" || row.state === "failed" ? <span className="w-full text-base-content/70">{row.said}</span> : null}
            {row.state === "credential" ? (
              <span className="w-full text-base-content/70">
                {row.said}{" "}
                {held.current.has(row.name) ? (
                  <button type="button" className="link link-primary" onClick={() => void importing.start(held.current.get(row.name)!, folder)} data-import-to-secrets>
                    Import to Secrets
                  </button>
                ) : null}
                {/* Two links in a row read as one run of underlined words: a dot stands between them. */}
                {held.current.has(row.name) ? <span aria-hidden="true"> · </span> : " "}
                <Link to="/secrets" className="link link-primary">
                  Open Secrets
                </Link>
              </span>
            ) : null}
          </div>
        ))}
      </div>
    ) : null;

  /** A drop onto the listing: files go, a folder is said not to (yet). */
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    if (!open) return;
    const items = [...event.dataTransfer.items];
    const folders = items.filter((item) => (item.webkitGetAsEntry?.() as { isDirectory?: boolean } | null)?.isDirectory).length;
    if (folders > 0) setNote("Folders are not uploaded yet: drop the files in it.");
    const files = [...event.dataTransfer.files].filter((_, at) => !(items[at]?.webkitGetAsEntry?.() as { isDirectory?: boolean } | null)?.isDirectory);
    if (files.length > 0) void take(files);
  };

  return { button, progress, dialog: (<>{dialog}{importing.dialog}</>), onDrop, open };
}
