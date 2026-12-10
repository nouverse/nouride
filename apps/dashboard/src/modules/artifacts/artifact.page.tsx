/**
 * An artifact's own page: a static HTML file an agent wrote in its folder, shown in the preview's sandboxed frame at a
 * desktop's or a phone's width, with Edit, which makes its words editable in place.
 *
 * Opened by a signed-in member, the daemon is first asked (a POST) to give each text element an id, so an edit names
 * the element it changes. Edit loads the frame again for editing (`/preview/artifact/edit`): the page's own scripts do
 * not run there, one script of the engine's does, and each change it tells comes with the channel id this page put in
 * the frame's address. A message without it is dropped, and so is any while the page is not being edited. If the frame
 * loads a second time while editing (the page moved it), the edit session ends and it is loaded again. What to save,
 * and for which agent and file, is this page's own: the frame says only which element and what words.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FolderOpen, Monitor, Pencil, SearchCheck, Smartphone, X } from "lucide-react";
import { api } from "@/commons/lib/api";
import { artifactFrame, type ArtifactEdit } from "@/commons/lib/api.artifacts";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { FILL_PAGE } from "@/commons/components/ui/ScrollCard";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { useToast } from "@/commons/components/ui/toast";

const ACTION = "btn btn-ghost btn-sm min-h-11 gap-1.5 rounded-lg sm:min-h-8";

interface Pending extends ArtifactEdit {
  computed: string | null;
}

/** A channel id: 24 characters a frame cannot guess, made for each load for editing. */
function newChannel(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36]).join("");
}

/** The edit session: the frame's address, its loads, and the changes its messages told. */
function useEditing(agentId: string, path: string) {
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

export default function ArtifactPage({ agentId, path }: { agentId: string; path: string }) {
  const me = useMe();
  const toast = useToast();
  const writer = canWrite(me.data ?? null);
  const [phone, setPhone] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** A person's words a save refused: the frame shows the page as it is now, and these beside it. */
  const [lost, setLost] = useState<string[]>([]);
  const editing = useEditing(agentId, path);
  // What the engine's check found: findings, never a refusal; the page opens all the same.
  const check = useQuery({ queryKey: ["artifact-check", agentId, path], queryFn: () => api.artifactCheck(agentId, path), retry: false, enabled: ready });
  const parts = path.split("/");
  const title = parts.at(-1) === "index.html" && parts.length > 1 ? parts.at(-2)! : parts.at(-1)!;

  // Ids first, by a POST, for whoever may edit; a viewer sees the page as it is.
  useEffect(() => {
    if (me.isLoading) return;
    if (!writer) return void setReady(true);
    api.artifactIds({ agent: agentId, path }).then(
      () => setReady(true),
      (err: unknown) => {
        setError(err);
        setReady(true);
      },
    );
  }, [agentId, path, writer, me.isLoading]);

  const save = useMutation({
    mutationFn: (edits: ArtifactEdit[]) => api.artifactEdit({ agent: agentId, path, edits }),
    onSuccess: (done) => {
      toast.success(done.plain);
      setLost([]);
      setError(null);
      editing.end();
    },
    onError: (err: unknown, edits) => {
      setError(err);
      setLost(edits.map((edit) => edit.after.join("")));
      editing.end();
    },
  });
  const changes = [...editing.pending.values()];

  return (
    <div className={FILL_PAGE} data-artifact-page>
      <Card className="lg:flex lg:min-h-[22rem] lg:flex-1 lg:flex-col" bodyClassName="flex min-h-0 flex-col gap-3 lg:flex-1">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-base-content">{title}</h1>
            <p className="font-mono text-xs break-all text-base-content/65">
              {agentId} · {path}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <div className="join" role="group" aria-label="Width">
              <button type="button" className={`${ACTION} join-item`} aria-pressed={!phone} onClick={() => setPhone(false)} data-width="desktop">
                <Monitor size={14} aria-hidden="true" /> Desktop
              </button>
              <button type="button" className={`${ACTION} join-item`} aria-pressed={phone} onClick={() => setPhone(true)} data-width="phone">
                <Smartphone size={14} aria-hidden="true" /> Phone
              </button>
            </div>
            {writer ? (
              editing.channel ? (
                <button type="button" className={ACTION} onClick={editing.end} data-edit-done>
                  <X size={14} aria-hidden="true" /> {changes.length > 0 ? "Discard" : "Done"}
                </button>
              ) : (
                <button type="button" className={ACTION} disabled={!ready} onClick={editing.begin} data-edit>
                  <Pencil size={14} aria-hidden="true" /> Edit
                </button>
              )
            ) : null}
            {isAdmin(me.data ?? null) ? (
              <Link to="/agents/$agentId/workspace" params={{ agentId }} search={{ path: `workspace/private/${agentId}/${path}` }} className={ACTION} data-in-workspace>
                <FolderOpen size={14} aria-hidden="true" /> In its folder
              </Link>
            ) : null}
          </div>
        </div>
        {editing.channel ? (
          <div className="shrink-0 space-y-2 rounded-xl bg-base-200/50 px-3 py-2 text-sm" data-edit-bar>
            <p className="text-base-content/75" data-edit-ready={editing.editable ?? undefined}>
              {editing.editable === null ? "Opening it for editing…" : editing.editable === 0 ? "Nothing on this page can be edited here: it has no words of its own outside its scripts." : "Press a word on the page to change it. Only words change here: never a picture, a link or the layout."}
            </p>
            {editing.computed ? (
              <p className="rounded-lg border border-warning/40 bg-warning/10 px-2 py-1 text-base-content" data-computed-note>
                This figure comes from <code className="font-mono">{editing.computed}</code>. Changing it here changes the words on the page, not the data. To change the data, ask {agentId} to run the script again.
              </p>
            ) : null}
            {editing.note ? <p className="text-base-content/75">{editing.note}</p> : null}
            {changes.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base-content/75" data-changes={changes.length}>
                  {changes.length === 1 ? "1 change" : `${changes.length} changes`}
                </span>
                <button type="button" className="btn btn-primary btn-sm min-h-11 rounded-lg sm:min-h-8" disabled={save.isPending} onClick={() => save.mutate(changes.map(({ id, before, after }) => ({ id, before, after })))} data-save>
                  Save
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
        <ErrorNote error={error} />
        {check.data && check.data.findings.length > 0 ? (
          <details className="shrink-0 rounded-xl bg-base-200/50 px-3 py-2 text-sm" data-check-findings={check.data.findings.length}>
            <summary className="flex cursor-pointer items-center gap-2 text-base-content/80">
              <SearchCheck size={14} aria-hidden="true" /> {check.data.findings.length === 1 ? "1 thing the check found" : `${check.data.findings.length} things the check found`}
            </summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-base-content/75">
              {check.data.findings.map((finding) => (
                <li key={finding}>{finding}</li>
              ))}
            </ul>
          </details>
        ) : null}
        {lost.length > 0 ? (
          <div className="shrink-0 rounded-xl bg-base-200/50 px-3 py-2 text-sm" data-lost>
            <p className="text-base-content/75">Not saved. The page is shown as it is now; your words were:</p>
            <ul className="mt-1 list-disc pl-5">
              {lost.map((words, i) => (
                <li key={i} className="break-words">
                  {words}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 justify-center">
          {ready ? (
            <iframe
              ref={editing.frame}
              key={editing.src}
              src={editing.src}
              onLoad={editing.onLoad}
              title={`Artifact ${title}`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              data-artifact-frame={editing.channel ? "edit" : "view"}
              className={`h-[75dvh] rounded-xl border border-base-content/10 bg-white lg:h-full ${phone ? "w-[390px] max-w-full" : "w-full"}`}
            />
          ) : (
            <span className="loading loading-spinner loading-sm" />
          )}
        </div>
      </Card>
    </div>
  );
}
