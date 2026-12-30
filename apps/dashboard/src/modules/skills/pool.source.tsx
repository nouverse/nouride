/**
 * The open row's `SKILL.md`, in a text box when it may be written and a `<pre>` when it may not.
 */

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { ErrorNote } from "@/commons/components/ui/ui";
import { Details } from "@/commons/components/ui/Details";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { useToast } from "@/commons/components/ui/toast";
import { afterSave, type Typed, type TypedWrite } from "./pool.typed";
import { showsError } from "@/commons/lib/held-read";

/**
 * The `SKILL.md` itself, fetched only when a row is opened.
 *
 * Not preloaded with the catalogue: a body is a few KB and a pool of thirty would make the page's
 * first render carry everything nobody asked to read.
 */
export function SkillSource({ name, editable, typed, setTyped }: { name: string; editable: boolean; typed: Typed | null; setTyped: (next: TypedWrite) => void }) {
  const queryClient = useQueryClient();
  const source = useQuery({
    queryKey: ["skill-source", name],
    queryFn: () => api.skillSource(name),
    retry: false,
  });
  /*
    `typed` is null until somebody types, then the local copy and the text it was typed over, kept by the page.

    Dropped on save so the box shows what the daemon actually wrote — it rewrites the frontmatter,
    stamping `updated:` and forcing `name:` back to the directory, so what comes back is not byte
    for byte what was sent and the editor should not pretend otherwise.
  */
  const toast = useToast();
  // A row closed while its save is on the way has nowhere left to show a refusal, opened again or not.
  const drawn = useRef(true);
  useEffect(() => {
    drawn.current = true;
    return () => {
      drawn.current = false;
    };
  }, []);
  const save = useMutation({
    mutationFn: (next: Typed) => api.saveSkillSource(name, next.text, next.base),
    // A save refused because the file changed: read it again, so Revert shows what it holds now.
    onError: (error) => {
      if (!drawn.current) toast.error(`${name} was not saved`, error);
      return queryClient.invalidateQueries({ queryKey: ["skill-source", name] });
    },
    onSuccess: async (written, sent) => {
      // Before the box is let go: typing begun on the old text here would be refused as written over another.
      queryClient.setQueryData(["skill-source", name], (was: object | undefined) => was && { ...was, source: written.source });
      setTyped(afterSave(sent.text, written.source));
      await queryClient.invalidateQueries({ queryKey: ["skill-source", name] });
      // The catalogue too: `description` is in this file, and it is what the list renders.
      await queryClient.invalidateQueries({ queryKey: ["skill-catalog"] });
    },
  });

  if (source.isPending) return <TextLoading lines={5} className="mt-3 ml-10" />;
  if (showsError(source)) return <div className="mt-3 ml-10"><ErrorNote error={source.error} /></div>;

  const saved = source.data?.source ?? "";
  const text = typed?.text ?? null;
  const value = text ?? saved;

  return (
    <div className="mt-3 ml-10 space-y-2">
      <Details>
        <p className="font-mono break-all">{source.data?.path}</p>
      </Details>
      <ErrorNote error={save.error} />
      {editable ? (
        <>
          <textarea
            className="textarea bg-base-200/60 h-96 w-full font-mono text-xs leading-relaxed"
            value={value}
            spellCheck={false}
            onChange={(event) => setTyped({ text: event.target.value, base: typed?.base ?? saved })}
            aria-label={`${name}: the skill's text`}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-primary btn-xs"
              disabled={text === null || save.isPending || !value.trim()}
              onClick={() => typed && save.mutate(typed)}
            >
              {save.isPending ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={text === null || save.isPending}
              onClick={() => {
                setTyped(null);
                save.reset();
              }}
            >
              Revert
            </button>
            <span className="text-xs text-base-content/65">
              {text === null
                ? "Every agent picks it up on its next message, no restart."
                : "Unsaved. `description:` is what a task is matched against, so keep it."}
            </span>
          </div>
        </>
      ) : (
        /*
          Read-only for a built-in, and shown rather than hidden. The file is worth reading — it is
          often the best example of how a skill is written — and the daemon refuses to write it
          anyway: it ships inside the executable, so an edit here would look permanent and be undone
          by the next upgrade. Switching it off per agent is the operation that exists.
        */
        <>
          {/* Wide content scrolls inside its own box; the page body must never scroll sideways. */}
          <pre className="bg-base-200/60 max-h-96 overflow-auto rounded-xl p-3 text-xs leading-relaxed whitespace-pre-wrap">
            {saved}
          </pre>
          <p className="text-xs text-base-content/65">
            Built-in skills ship with Nouride and cannot be edited. Switch it off for the agents
            that should not carry it, or copy it into the pool under another name.
          </p>
        </>
      )}
    </div>
  );
}
