/**
 * The bytes of a page open in `ArtifactView`: its title and hash (`/artifacts/about`, read every few seconds while
 * nobody edits it), the ids given first for whoever may edit, and which version of the page the frame shows, counted
 * up when the file changes, with when, so a change asked for in the chat or from the page is seen without a reload.
 */

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";

/** How often an open page asks whether its file changed. */
const CHANGED_MS = 3_000;

export function usePageVersion({ agentId, path, writer, signingIn, editing, onError }: { agentId: string; path: string; writer: boolean; signingIn: boolean; editing: boolean; onError: (err: unknown) => void }) {
  const [ready, setReady] = useState(false);
  const about = useQuery({ queryKey: ["artifact-about", agentId, path], queryFn: () => api.artifactAbout(agentId, path), retry: false, refetchInterval: editing ? false : CHANGED_MS });
  const seen = useRef<string | null>(null);
  const [version, setVersion] = useState(0);
  const [changedAt, setChangedAt] = useState<number | null>(null);

  // Loaded again when its bytes change, never under an edit session.
  useEffect(() => {
    const now = about.data?.sha256;
    if (!now || editing || !ready) return;
    if (seen.current !== null && seen.current !== now) {
      setVersion((was) => was + 1);
      setChangedAt(Date.now());
    }
    seen.current = now;
  }, [about.data?.sha256, editing, ready]);

  // Ids first, by a POST, for whoever may edit; a viewer sees the page as it is. The bytes are then read again for
  // what counts as unchanged: the ids are a write of their own, and a hash cached from the view before (beside, then
  // full screen) is older still. Counted from either, the page loaded once more and said "changed just now" on open.
  useEffect(() => {
    if (signingIn) return;
    let gone = false;
    const begin = async () => {
      if (writer) await api.artifactIds({ agent: agentId, path }).catch(onError);
      const now = await about.refetch();
      if (gone) return;
      seen.current = now.data?.sha256 ?? null;
      setReady(true);
    };
    void begin();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `about` and `onError` are new each render, the same query and setter
  }, [agentId, path, writer, signingIn]);

  return { about: about.data, ready, version, changedAt };
}
