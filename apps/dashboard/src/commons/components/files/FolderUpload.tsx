/**
 * Files put into the folder open here, from this device: an Upload button, which opens the system's file picker on
 * every device, and a drop onto the listing where there is a pointer (`useFolderDrop`). One request a file, its bytes
 * as the body, with a row of progress each (`POST /system/files/upload`). A name already there is never replaced
 * without asking: the page asks once for all of them, a choice each (Replace, Keep both, Skip), and sends those again.
 * A file whose name looks like a credential is refused by the daemon, and its row points to the secret store.
 *
 * A folder goes the same two ways: dropped onto the listing, or picked with Upload folder where the browser can pick
 * one. It lands whole, each file in the folders it was in, with one row for the folder and one for each file that did
 * not land (a credential's name, as beside it). A folder of that name already there is asked about once, before
 * anything is sent: Keep both, Merge or Skip. One over what a folder goes up with is said in words and not sent
 * (`folder-tree.ts`).
 *
 * Each pick or drop is a batch with rows of its own. One still going keeps them when another begins, and two that meet
 * names already there ask one after the other.
 *
 * Only where the folder's listing says files may go in (`upload`); elsewhere the button stays, disabled, with why
 * said under it in words: as the button's hint alone it was never read on a phone, and only on a hover elsewhere, so a
 * person at the top of the workspace met a dead button and a drop that did nothing.
 */

import { useRef, useState, type ReactNode } from "react";
import { FolderUp, Upload } from "lucide-react";
import type { SystemFolderListing } from "@nouride/wire";
import { Link } from "@tanstack/react-router";
import { useConfirm, type Confirmation } from "@/commons/components/ui/confirm";
import { useSecretImport } from "@/commons/components/secrets/SecretImport";
import { freeName, keepBothName, send, sendTree, whatIsAt, type Sent } from "@/commons/lib/files/folder-send";
import { readDropped, readPicked, tooMuch, type DroppedEntry, type Tree } from "@/commons/lib/files/folder-tree";
import { formatBytes } from "@/commons/lib/format";

/** Files a pick or a drop takes at once, as the daemon's routes take a chat's: a choice. */
const AT_ONCE = 10;
const BUTTON = "btn btn-ghost btn-sm min-h-11 gap-1.5 rounded-xl border border-base-content/10 sm:min-h-8";

type Choice = "replace" | "both" | "skip" | "merge";
interface Row {
  /** The pick or drop it came from: two may hold one name. */
  batch: number;
  /** A file's name, a folder's with a `/` after it, or the path of a file in a folder that did not land. */
  name: string;
  size: number;
  /** 0 to 1 while it goes; then how it ended. */
  done: number;
  state: "going" | "done" | "exists" | "credential" | "failed";
  said?: string;
  /** Where a credential's file was to go, for the secret store's note of where it came from. */
  into: string;
}

const keyOf = (row: Pick<Row, "batch" | "name">): string => `${row.batch}/${row.name}`;

/** What an upload works with: the folder open, its batch's rows and notes, the question, and where a file kept out is held. */
interface Going {
  folder: string;
  set: (name: string, change: Partial<Row>) => void;
  add: (row: Omit<Row, "batch" | "into"> & { into?: string }) => void;
  say: (note: string) => void;
  ask: Confirmation["ask"];
  hold: (name: string, file: File) => void;
}

const count = (n: number): string => `${n} ${n === 1 ? "file" : "files"}`;

/** The choices for names already there, one each, Keep both first: nothing is lost by it. */
function Choices({ names, into, folders }: { names: string[]; into: Map<string, Choice>; folders?: ReadonlySet<string> }): ReactNode {
  const [, redraw] = useState(0);
  return (
    <div className="mt-3 space-y-2">
      <p>{folders ? "Merge puts these files into the folder there: a file of the same name in it is replaced, and no copy of it is kept." : "A replaced file is gone: no copy of it is kept."}</p>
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
            {/* A file at a folder's name is no folder to merge into. */}
            {folders ? folders.has(name) ? <option value="merge">Merge</option> : null : <option value="replace">Replace</option>}
            <option value="skip">Skip</option>
          </select>
        </div>
      ))}
    </div>
  );
}

/** One file sent under `name`, its row kept as it goes; how it ended. */
async function one(going: Going, file: File, name: string, replace: boolean): Promise<Row["state"]> {
  const answer = await send(going.folder, file, name, replace, (share) => going.set(file.name, { done: share }));
  if (answer.status === 201) {
    going.set(file.name, { state: "done", done: 1, ...(name !== file.name ? { said: `kept as ${name}` } : {}) });
    return "done";
  }
  if (answer.status === 409) return "exists";
  if (answer.status === 422) going.hold(file.name, file);
  going.set(file.name, { state: answer.status === 422 ? "credential" : "failed", ...(answer.plain ? { said: answer.plain } : {}) });
  return answer.status === 422 ? "credential" : "failed";
}

/** Files beside each other: sent, then the ones whose name is there asked about once and sent again as chosen. */
async function takeFiles(going: Going, picked: File[]): Promise<string[]> {
  const there: File[] = [];
  const done: string[] = [];
  for (const file of picked) {
    const ended = await one(going, file, file.name, false);
    if (ended === "exists") there.push(file);
    if (ended === "done") done.push(file.name);
  }
  if (there.length === 0) return done;
  const choices = new Map<string, Choice>();
  const go = await going.ask({ title: there.length === 1 ? `${there[0]!.name} is already there` : `${there.length} files are already there`, body: <Choices names={there.map((file) => file.name)} into={choices} />, confirmLabel: "Go on", cancelLabel: "Skip them", danger: false });
  for (const file of there) {
    const choice = go ? (choices.get(file.name) ?? "both") : "skip";
    if (choice === "skip") {
      going.set(file.name, { state: "exists", said: "skipped: one of that name is there" });
      continue;
    }
    if (choice === "replace") {
      if ((await one(going, file, file.name, true)) === "done") done.push(file.name);
      continue;
    }
    for (let n = 2; n < 100; n += 1) {
      const ended = await one(going, file, keepBothName(file.name, n), false);
      if (ended === "done") done.push(keepBothName(file.name, n));
      if (ended !== "exists") break;
    }
  }
  return done;
}

/** A file of a folder that did not land: a row of its own, by its path in the folder. */
function refusedRow(going: Going, path: string, file: File, answer: Sent): void {
  const credential = answer.status === 422;
  if (credential) going.hold(path, file);
  const said = answer.status === 409 && answer.reason !== "blocked" ? "skipped: one of that name is there" : answer.plain;
  going.add({ name: path, size: file.size, done: 0, state: credential ? "credential" : "failed", ...(said ? { said } : {}), into: `${going.folder}/${path.slice(0, path.lastIndexOf("/"))}` });
}

/** Folders: what is over a folder's size said and left, a name already there asked about once for all, then each sent. */
async function takeTrees(going: Going, trees: Tree[]): Promise<string[]> {
  const fit: { tree: Tree; there: "folder" | "file" | null }[] = [];
  for (const tree of trees) {
    const why = tooMuch(tree);
    if (why) going.say(why);
    else fit.push({ tree, there: await whatIsAt(`${going.folder}/${tree.name}`) });
  }
  const there = fit.filter((one) => one.there !== null);
  const choices = new Map<string, Choice>();
  const go = there.length === 0 || (await going.ask({ title: there.length === 1 ? `${there[0]!.tree.name} is already there` : `${there.length} folders are already there`, body: <Choices names={there.map((one) => one.tree.name)} into={choices} folders={new Set(there.filter((one) => one.there === "folder").map((one) => one.tree.name))} />, confirmLabel: "Go on", cancelLabel: "Skip them", danger: false }));
  const done: string[] = [];
  for (const { tree, there: at } of fit) {
    const choice = at === null ? "new" : go ? (choices.get(tree.name) ?? "both") : "skip";
    const as = choice === "both" ? await freeName(going.folder, tree.name) : tree.name;
    const row = `${tree.name}/`;
    if (choice === "skip" || as === null) {
      going.add({ name: row, size: tree.bytes, done: 0, state: "exists", said: "skipped: one of that name is there" });
      continue;
    }
    const files = tree.leaves.length;
    going.add({ name: row, size: tree.bytes, done: 0, state: "going", said: `0 of ${count(files)}` });
    const { landed, stopped } = await sendTree(going.folder, tree, as, choice === "merge", (sent) => going.set(row, { done: sent / files, said: `${sent} of ${count(files)}` }), (leaf, path, answer) => refusedRow(going, path, leaf.file, answer));
    const kept = as === tree.name ? "" : `, kept as ${as}`;
    // Stopped by what would stop every file left: said once, on the folder's own row, with how far it got.
    if (stopped) going.set(row, { state: "failed", done: 1, said: `stopped after ${landed} of ${count(files)}${kept}. ${stopped.plain ?? "The server did not take it."}` });
    else going.set(row, { state: landed > 0 ? "done" : "failed", done: 1, said: landed === files ? `uploaded: ${count(files)}${kept}` : `uploaded: ${landed} of ${count(files)}${kept}` });
    if (landed > 0) done.push(as);
  }
  return done;
}

/** The rows of what was sent, with why files may not go in and what was left out said above them. */
function UploadRows({ rows, notes, why, held, onImport }: { rows: Row[]; notes: { batch: number; text: string }[]; why: string | null; held: Map<string, File>; onImport: (row: Row) => void }): ReactNode {
  if (rows.length === 0 && notes.length === 0 && !why) return null;
  return (
    <div className="space-y-1" data-upload-rows>
      {why ? <p className="text-xs text-base-content/70" data-upload-why>{why}</p> : null}
      {notes.map((note) => (
        <p key={`${note.batch}/${note.text}`} className="text-xs text-base-content/70" data-upload-note>{note.text}</p>
      ))}
      {rows.map((row) => (
        <div key={keyOf(row)} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" data-upload-row={row.name} data-state={row.state}>
          <span className="min-w-0 flex-1 font-mono break-all">{row.name}</span>
          <span className="shrink-0 text-base-content/65">{formatBytes(row.size)}</span>
          {row.state === "going" ? <progress className="progress progress-primary h-1.5 w-20" value={Math.round(row.done * 100)} max={100} /> : null}
          {row.state === "going" && row.said ? <span className="shrink-0 text-base-content/65">{row.said}</span> : null}
          {row.state === "done" ? <span className="shrink-0 text-success">{row.said ?? "uploaded"}</span> : null}
          {row.state === "exists" || row.state === "failed" ? <span className="w-full text-base-content/70">{row.said}</span> : null}
          {row.state === "credential" ? (
            <span className="w-full text-base-content/70">
              {row.said}{" "}
              {held.has(keyOf(row)) ? (
                <button type="button" className="link link-primary" onClick={() => onImport(row)} data-import-to-secrets>
                  Import to Secrets
                </button>
              ) : null}
              {/* Two links in a row read as one run of underlined words: a dot stands between them. */}
              {held.has(keyOf(row)) ? <span aria-hidden="true"> · </span> : " "}
              <Link to="/secrets" className="link link-primary">
                Open Secrets
              </Link>
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Whether this browser's picker can hand over a folder: a phone's often cannot, and its button would open nothing. */
const picksFolders = (): boolean => "webkitdirectory" in document.createElement("input");

export function useFolderUpload(listing: SystemFolderListing | undefined, onDone: (names: string[]) => void) {
  const [rows, setRows] = useState<Row[]>([]);
  const [notes, setNotes] = useState<{ batch: number; text: string }[]>([]);
  const { ask, dialog } = useConfirm();
  const batches = useRef(0);
  const running = useRef(new Set<number>());
  // A second question answers the open one "no" (`useConfirm`), so a batch asks once the one before it is answered.
  const asked = useRef<Promise<unknown>>(Promise.resolve());
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  // The files a credential's name kept out, still in the browser: "Import to Secrets" sends one to the store instead.
  const held = useRef(new Map<string, File>());
  const importing = useSecretImport();
  const folder = listing?.path ?? "";
  const open = listing?.upload?.ok === true;

  const askInTurn: Confirmation["ask"] = (request) => {
    const answer = asked.current.then(() => ask(request));
    asked.current = answer;
    return answer;
  };

  const take = async (files: File[], trees: Tree[] = [], unread: string[] = []) => {
    const batch = (batches.current += 1);
    // What a batch that ended left goes as the next begins; one still going stays, above it.
    const before = new Set(running.current);
    const stays = (was: { batch: number }) => before.has(was.batch);
    setNotes((now) => [...now.filter(stays), ...unread.map((text) => ({ batch, text }))]);
    if (!open || files.length + trees.length === 0) return;
    const going: Going = {
      folder,
      set: (name, change) => setRows((now) => now.map((row) => (row.batch === batch && row.name === name ? { ...row, ...change } : row))),
      add: (row) => setRows((now) => [...now.filter((was) => was.batch !== batch || was.name !== row.name), { into: folder, ...row, batch }].sort((a, b) => a.batch - b.batch)),
      say: (note) => setNotes((now) => [...now, { batch, text: note }]),
      ask: askInTurn,
      hold: (name, file) => held.current.set(keyOf({ batch, name }), file),
    };
    if (files.length > AT_ONCE) going.say(`${AT_ONCE} files at a time: the first ${AT_ONCE} go now.`);
    const picked = files.slice(0, AT_ONCE);
    running.current.add(batch);
    setRows((now) => [...now.filter(stays), ...picked.map((file): Row => ({ batch, name: file.name, size: file.size, done: 0, state: "going", into: folder }))]);
    try {
      onDone([...(await takeFiles(going, picked)), ...(await takeTrees(going, trees))]);
    } finally {
      running.current.delete(batch);
    }
  };

  /** Why files may not go into the folder open, where they may not: the daemon's own words. */
  const why = listing?.upload && !listing.upload.ok ? listing.upload.why : null;
  const button = (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} disabled={!open} title={why ?? "Put files from this device into this folder"} onClick={() => input.current?.click()} data-upload>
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
      {open && picksFolders() ? (
        <>
          <button type="button" className={BUTTON} title="Put a folder from this device, with what is in it, into this folder" onClick={() => folderInput.current?.click()} data-upload-folder>
            <FolderUp size={14} aria-hidden="true" /> Upload folder
          </button>
          <input
            ref={(element) => {
              folderInput.current = element;
              // No attribute of React's: the picker hands over a folder where the element says so.
              element?.setAttribute("webkitdirectory", "");
            }}
            type="file"
            hidden
            onChange={(event) => {
              void take([], readPicked([...(event.target.files ?? [])]));
              event.target.value = "";
            }}
          />
        </>
      ) : null}
    </div>
  );

  const progress = <UploadRows rows={rows} notes={notes} why={why} held={held.current} onImport={(row) => void importing.start(held.current.get(keyOf(row))!, row.into)} />;

  /** A drop onto the listing: files go as picked ones do, a folder with what is in it. */
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    if (!open) return;
    // Read while the drop is being handled: its items are gone once it is over.
    const items = [...event.dataTransfer.items];
    const entries = items.map((item) => (item.webkitGetAsEntry?.() ?? null) as DroppedEntry | null);
    const files = [...event.dataTransfer.files].filter((_, at) => !entries[at]?.isDirectory);
    const folders = entries.filter((entry): entry is DroppedEntry => entry?.isDirectory === true);
    void Promise.all(folders.map(readDropped)).then(
      (trees) => take(files, trees),
      () => take(files, [], ["The folder could not be read from this device. Try the Upload folder button."]),
    );
  };

  return { button, progress, dialog: (<>{dialog}{importing.dialog}</>), onDrop, open };
}
