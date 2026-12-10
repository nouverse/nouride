/**
 * A file of credentials into the secret store: a `.env` as one secret a key, a key file as one whole. From the Secrets
 * page's Import, and from an upload Files refused for its credential's name ("Import to Secrets"), where the browser
 * still holds the file. The daemon reads it twice, so nothing is held between: first for the names it would make,
 * which the person sees (never a value), ticks, renames, gives a prefix, and for a name the store has answers Replace
 * or Skip, none chosen; then for what was kept. Whether a name is stored is asked of the name as it is shown, after a
 * prefix or a rename, from the store's list.
 */

import { useCallback, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { FileUp, KeyRound } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { SecretImportRead } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useToast } from "@/commons/components/ui/toast";

interface Row {
  key: string;
  line: number | null;
  /** The name the daemon made from the key, before any prefix. */
  base: string;
  /** Typed by the person; null follows the prefix and the base. */
  edited: string | null;
  tick: boolean;
  /** Stored already, by the daemon's read: the name before any prefix or rename, until the store's list is in. */
  exists: boolean;
  /** For a name the store has: none chosen until the person picks, so nothing is replaced by default. */
  answer: "replace" | "skip" | null;
  badName?: string;
}

/** A prefix as a name's start: lowercase, anything but a letter, digit or `_` made `_`. */
function plain(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_]/g, "_");
}

async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  bytes.fill(0);
  return btoa(text);
}

export function useSecretImport() {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [read, setRead] = useState<SecretImportRead | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [prefix, setPrefix] = useState("");
  const [error, setError] = useState<unknown>(null);

  const nameOf = (row: Row) => row.edited ?? `${plain(prefix)}${row.base}`;
  const stored = useQuery({ queryKey: ["secrets"], queryFn: api.secrets, enabled: read !== null });
  const storedNames = stored.data ? new Set(stored.data.secrets.filter((one) => one.origin === "store").map((one) => one.name)) : null;
  const existsOf = (row: Row) => (storedNames ? storedNames.has(nameOf(row).trim()) : row.exists);

  /** A file to import: read for its names, and the dialog opened on them. `folder` suggests a prefix. */
  const start = useCallback(async (picked: File, folder?: string) => {
    setError(null);
    setRead(null);
    setRows([]);
    setPrefix(folder ? `${plain(folder.split("/").filter(Boolean).pop() ?? "")}_` : "");
    ref.current?.showModal();
    try {
      const content = await base64Of(picked);
      setFile({ name: picked.name, content });
      const answer = await api.secretImportRead({ fileName: picked.name, content });
      setRead(answer);
      setRows(answer.items.map((item) => ({ key: item.key, line: item.line, base: item.name, edited: null, tick: !item.badName, exists: item.exists, answer: null, ...(item.badName ? { badName: item.badName } : {}) })));
    } catch (err) {
      setError(err);
    }
  }, []);

  const save = useShownMutation({
    mutationFn: () =>
      api.secretImport({
        fileName: file!.name,
        content: file!.content,
        keys: rows.map((row) => row.key),
        keep: rows.filter((row) => row.tick).map((row) => ({ key: row.key, name: nameOf(row), ...(row.answer === "replace" && existsOf(row) ? { replace: true } : {}) })),
      }),
    onSuccess: (done) => {
      toast.success(`Imported ${done.imported.length}`, done.plain);
      ref.current?.close();
      setFile(null);
    },
    onError: setError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["secrets"] }),
  });

  const set = (key: string, change: Partial<Row>) => setRows((now) => now.map((row) => (row.key === key ? { ...row, ...change } : row)));
  // What will be stored: ticked, and new or picked to replace; a stored name kept or skipped is not counted.
  const kept = rows.filter((row) => row.tick && (!existsOf(row) || row.answer === "replace")).length;

  const dialog = (
    <dialog ref={ref} className="modal" aria-label="Import secrets" onClose={() => setFile(null)}>
      <div className="modal-box max-w-2xl space-y-4 rounded-2xl text-start">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          <KeyRound size={16} aria-hidden="true" /> Import {file?.name ?? "secrets"}
        </h3>
        <p className="text-sm text-base-content/70">Only names are shown here: nothing reads a value back, not even this page.</p>
        {read ? (
          <>
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-base-content/80">Prefix</span>
              <input className="input input-sm w-48 rounded-xl font-mono" value={prefix} placeholder="none" onChange={(event) => setPrefix(event.target.value)} data-prefix />
            </label>
            <ul className="space-y-2" data-import-rows>
              {rows.map((row) => (
                <li key={row.key} className="flex flex-wrap items-center gap-2" data-import-row={row.key}>
                  <input type="checkbox" className="checkbox checkbox-sm" checked={row.tick} disabled={Boolean(row.badName)} aria-label={`Import ${row.key}`} onChange={(event) => set(row.key, { tick: event.target.checked })} />
                  <input className="input input-sm min-w-0 flex-1 rounded-xl font-mono text-xs" value={nameOf(row)} aria-label={`Name for ${row.key}`} onChange={(event) => set(row.key, { edited: event.target.value })} />
                  <span className="shrink-0 font-mono text-[11px] text-base-content/65">{row.line ? `line ${row.line}` : "whole file"}</span>
                  {existsOf(row) ? (
                    <select className="select select-sm rounded-xl" aria-label={`${nameOf(row)} is stored already`} value={row.answer ?? ""} onChange={(event) => set(row.key, { answer: (event.target.value || null) as Row["answer"] })} data-answer>
                      <option value="">Stored already: keep it</option>
                      <option value="replace">Replace</option>
                      <option value="skip">Skip</option>
                    </select>
                  ) : null}
                  {row.badName ? <span className="w-full text-xs text-error">{row.badName}</span> : null}
                </li>
              ))}
            </ul>
            {read.refused.length > 0 ? (
              <ul className="space-y-0.5 text-xs text-base-content/70" data-import-refused>
                {read.refused.map((one) => (
                  <li key={one.line}>
                    Line {one.line}: {one.why}
                  </li>
                ))}
              </ul>
            ) : null}
            {read.notes.map((note) => (
              <p key={note} className="text-xs text-base-content/70">
                {note}
              </p>
            ))}
            <p className="text-xs text-base-content/70">
              None is handed to a command until an agent's settings or a grant name it:{" "}
              <Link to="/secrets" className="link link-primary">
                where a secret is used
              </Link>
              .
            </p>
          </>
        ) : error ? null : (
          <span className="loading loading-spinner loading-sm" />
        )}
        <ErrorNote error={error} />
        <div className="modal-action">
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-sm rounded-xl" disabled={!read || kept === 0 || save.isPending} onClick={() => save.mutate()} data-import-go>
            Import {kept}
          </button>
        </div>
      </div>
    </dialog>
  );

  /** The Secrets page's Import: a button that opens the system's file picker, and the file picked imported. */
  const picker = (disabled: boolean) => (
    <>
      <button type="button" className="btn btn-ghost btn-sm min-h-11 gap-2 rounded-xl border border-base-content/10 sm:min-h-8" disabled={disabled} onClick={() => input.current?.click()} data-secret-import>
        <FileUp size={16} aria-hidden="true" /> Import
      </button>
      <input
        ref={input}
        type="file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void start(file);
          event.target.value = "";
        }}
      />
    </>
  );

  return { start, dialog, picker };
}
