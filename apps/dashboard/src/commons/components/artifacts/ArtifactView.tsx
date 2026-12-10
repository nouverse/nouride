/**
 * An artifact open to be looked at: beside its chat (`mode: "beside"`, on the Chats page from a laptop's width up), or
 * full screen on its own address (`"full"`), edge to edge, with a field at its foot that asks the agent of the
 * conversation it came from. Its page sat in a framed card with no way back and no chat (the first walk of this flow).
 *
 * It opens to be looked at: the page as the agent wrote it, with no edit marks, until Edit words. It loads again by
 * itself when its file changes (`/artifacts/about`'s hash, read every few seconds while nobody edits it), so a change
 * asked for in the chat, or from the field, is seen without a reload. Opened by a signed-in member, the daemon is first
 * asked (a POST) to give each text element an id, so an edit names the element it changes.
 */

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { SearchCheck } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { ArtifactEdit } from "@/commons/lib/api.artifacts";
import { canWrite, useMe } from "@/commons/lib/session";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useToast } from "@/commons/components/ui/toast";
import { cn } from "@/commons/lib/utils";
import { BesideBar, FullBar, type BarActions } from "./ArtifactBar";
import { AskThisPage } from "./AskThisPage";
import { folderName, type ArtifactAt } from "./beside";
import { useAskPage } from "./use-ask-page";
import { useEditing } from "./use-editing";

/** How often an open page asks whether its file changed. */
const CHANGED_MS = 3_000;

/** What Share asks the agent, in the conversation the page came from: its `share-preview` skill does the rest. */
const shareAsk = (path: string) => `Share this page with someone outside the dashboard, with a link they can open: ${path}`;

export function ArtifactView({ at, mode, from, agentName, onClose }: { at: ArtifactAt; mode: "beside" | "full"; from?: string; agentName?: string; onClose?: () => void }) {
  const { agentId, path } = at;
  const me = useMe();
  const toast = useToast();
  const writer = canWrite(me.data ?? null);
  const [phone, setPhone] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** A person's words a save refused: the frame shows the page as it is now, and these beside it. */
  const [lost, setLost] = useState<string[]>([]);
  const editing = useEditing(agentId, path);
  const asking = useAskPage(from);
  const check = useQuery({ queryKey: ["artifact-check", agentId, path], queryFn: () => api.artifactCheck(agentId, path), retry: false, enabled: ready });
  const about = useQuery({ queryKey: ["artifact-about", agentId, path], queryFn: () => api.artifactAbout(agentId, path), retry: false, refetchInterval: editing.channel ? false : CHANGED_MS });
  const title = about.data?.title ?? folderName(path);
  const who = agentName ?? agentId;

  // The page as it is now: loaded again when its bytes change, never under an edit session, and said when.
  const seen = useRef<string | null>(null);
  const [version, setVersion] = useState(0);
  const [changedAt, setChangedAt] = useState<number | null>(null);
  useEffect(() => {
    const now = about.data?.sha256;
    if (!now || editing.channel) return;
    if (seen.current !== null && seen.current !== now) {
      setVersion((was) => was + 1);
      setChangedAt(Date.now());
    }
    seen.current = now;
  }, [about.data?.sha256, editing.channel]);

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

  const actions: BarActions = {
    phone,
    setPhone,
    ...(writer
      ? { edit: editing.channel ? { label: changes.length > 0 ? "Discard" : "Done", onPress: editing.end, editing: true } : { label: "Edit words", onPress: editing.begin, disabled: !ready, editing: false } }
      : {}),
    ...(from && writer
      ? {
          share: () => {
            asking.ask(shareAsk(path));
            toast.info(`Asked ${who} to share it`, "The link comes back in the chat, said to be public.");
          },
        }
      : {}),
  };

  return (
    <div className={cn("flex min-h-0 flex-col bg-base-100", mode === "full" ? "h-dvh" : "h-full border-l border-base-content/[0.08]")} data-artifact-view={mode} data-artifact-path={path}>
      {mode === "beside" ? (
        <BesideBar at={at} title={title} actions={actions} {...(from ? { from } : {})} onClose={onClose ?? (() => {})} />
      ) : (
        <FullBar at={at} title={title} line={changedAt ? `${who} · changed just now` : `${who} · ${path.replace(/\/index\.html$/, "")}`} actions={actions} {...(from ? { from } : {})} />
      )}
      {editing.channel ? (
        <div className="shrink-0 space-y-2 bg-base-200/50 px-3 py-2 text-sm" data-edit-bar>
          <p className="text-base-content/75" data-edit-ready={editing.editable ?? undefined}>
            {editing.editable === null ? "Opening it for editing…" : editing.editable === 0 ? "Nothing on this page can be edited here: it has no words of its own outside its scripts." : "Press a word on the page to change it. Only words change here: never a picture, a link or the layout."}
          </p>
          {editing.computed ? (
            <p className="rounded-lg border border-warning/40 bg-warning/10 px-2 py-1 text-base-content" data-computed-note>
              This figure comes from <code className="font-mono">{editing.computed}</code>. Changing it here changes the words on the page, not the data. To change the data, ask {who} to run the script again.
            </p>
          ) : null}
          {editing.note ? <p className="text-base-content/75">{editing.note}</p> : null}
          {changes.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base-content/75" data-changes={changes.length}>
                {changes.length === 1 ? "1 change" : `${changes.length} changes`}
              </span>
              <button type="button" className="btn btn-primary btn-sm min-h-11 rounded-full sm:min-h-8" disabled={save.isPending} onClick={() => save.mutate(changes.map(({ id, before, after }) => ({ id, before, after })))} data-save>
                Save
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="shrink-0 px-3 empty:hidden">
        <ErrorNote error={error} />
        {(check.data?.findings?.length ?? 0) > 0 && check.data ? (
          <details className="my-2 rounded-xl bg-base-200/50 px-3 py-2 text-sm" data-check-findings={check.data.findings.length}>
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
          <div className="my-2 rounded-xl bg-base-200/50 px-3 py-2 text-sm" data-lost>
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
      </div>
      <div className={cn("relative flex min-h-0 flex-1 justify-center", phone && "bg-base-200/60 py-3")}>
        {ready ? (
          <iframe
            ref={editing.frame}
            key={`${editing.src}#${version}`}
            src={editing.src}
            onLoad={editing.onLoad}
            title={`Artifact ${title}`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            data-artifact-frame={editing.channel ? "edit" : "view"}
            data-version={version}
            className={cn("h-full bg-white", phone ? "w-[390px] max-w-full rounded-xl border border-base-content/10" : "w-full")}
          />
        ) : (
          <span className="loading loading-spinner loading-sm self-center" />
        )}
        {mode === "full" && from && writer ? <AskThisPage who={who} asking={asking} /> : null}
      </div>
    </div>
  );
}
