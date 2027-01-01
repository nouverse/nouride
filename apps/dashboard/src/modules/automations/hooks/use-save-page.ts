/**
 * What the automation's page does around a save (`use-save.ts`): the page stays usable while one is on its way, so a
 * save that lands lets go of what it sent and of nothing typed since.
 */

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { api } from "@/commons/lib/api";
import { carried, differing, draftOf, type Draft } from "../lib/draft";
import { baseOf } from "../lib/kept-draft";
import type { Editor } from "./use-editor";
import { keep, type Keeping } from "./use-kept-drafts";
import { useSave, type Saving } from "./use-save";

/** `id`: none for one being made. `over`: a change an agent wrote to the one being made is done with once it is. */
export function useSavePage(id: string | null, loaded: Draft, editor: Editor, keeping: Keeping | null, over: () => void): Saving {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The draft as it is when the answer comes, not as it was at the press.
  const latest = useRef(editor.draft);
  latest.current = editor.draft;
  const here = useRef(true);
  // Where it was opened: on the way to another page, this one is drawn until that one has what it reads first.
  const router = useRouter();
  const at = useRef(router.state.location.pathname);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const typedSince = (sent: Draft) => differing(sent, latest.current).length > 0;

  // One just made is another page's now: what was typed since is kept under its own id, for that page to open on.
  const keepFor = async (made: string, sent: Draft) => {
    if (!keeping || !typedSince(sent)) return;
    const saved = await queryClient
      .fetchQuery({ queryKey: ["automations", "detail", made], queryFn: () => api.automation(made) })
      // Read as its own page reads it: in the time zone the answer names.
      .then((detail) => draftOf(detail.automation, detail.timezone))
      // Not read back: kept as it was sent, so that page offers it as older changes.
      .catch(() => null);
    keep({ key: keeping.key, id: made }, { draft: saved ? carried(sent, latest.current, saved) : latest.current, at: Date.now(), base: baseOf(saved ?? sent) });
  };

  return useSave(
    id,
    loaded,
    editor.draft,
    async (saved, sent) => {
      if (id) {
        // Nothing of it is left to keep, unless it was written in since.
        if (!typedSince(sent)) editor.forgetKept();
        editor.landed();
        return;
      }
      await keepFor(saved, sent);
      // Its draft would open on the next "New automation".
      editor.forgetKept();
      // And a change the agent wrote to the one being made, still waiting: it was for this draft, which is over.
      over();
      // A person who has left the page is not taken back to it.
      if (here.current && router.state.location.pathname === at.current) void navigate({ to: "/automations/$id", params: { id: saved } });
    },
    editor.sending,
  );
}
