/**
 * `[memory]`, as a form — every key is install-wide (each in `config.example.toml`).
 *
 * Saved as a patch of what changed, checked by the engine with the loader's own rules, and live: the
 * next turn and the next night read it. An operator's. Who the owner is comes from the welcome step,
 * and is shown on the People tab.
 *
 * One card per thing it decides, every default one that works. The rest sits beside what it shapes:
 * what is learned about people on the People tab, shared knowledge on Shared, how long transcripts
 * are kept on the Timeline.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { MemorySettings } from "@nouride/wire";
import { useSaved } from "@/commons/hooks/use-saved";
import { SETTINGS_SECTIONS } from "./sections";
import { Card, ErrorNote, Field } from "@/commons/components/ui/ui";
import { AskAgentButton } from "@/commons/components/agents/AskAgentButton";
import { SEMANTIC_SEARCH_ASK } from "@/commons/components/agents/page-asks";
import { useToast } from "@/commons/components/ui/toast";
import { Details } from "@/commons/components/ui/Details";
import { ModelField } from "@/commons/components/models/ModelField";
import { ProviderSelect } from "@/commons/components/providers/ProviderSelect";
import { SearchSelect } from "@/commons/components/ui/SearchSelect";
import { ToggleRow } from "@/commons/components/ui/ToggleRow";
import { EmbeddingHelp } from "./embedding-help";
import { HelperStatus } from "./helper-status";

type Editable = Omit<MemorySettings, "semantic" | "summaryModel">;
type Semantic = MemorySettings["semantic"];

/** One memory setting as the form holds it, and how it is changed there. */
interface FormOf {
  value: <K extends keyof Editable>(key: K) => Editable[K];
  set: <K extends keyof Editable>(key: K, next: Editable[K]) => void;
}

/** What goes into a prompt of what is remembered, and where a person's own facts are used. */
function WhatAgentsSee({ value, set, editable }: FormOf & { editable: boolean }) {
  return (
    <Card title="What agents see">
      <div className="space-y-4">
        <ToggleRow
          label="Put what is remembered into each prompt"
          hint="People's facts, shared knowledge, what is coming up and the latest conversations. Off, the nightly pass still learns and agents still search memory when they need it. A person's own setting on the People tab wins."
          disabled={!editable}
          checked={value("recall")}
          onChange={(next) => set("recall", next)}
        />
        <ToggleRow
          label="In a group, an agent uses what a person told it in private when that person is the one asking"
          hint="A car's plate, a plan, a preference: said in a direct chat, known in a group on that person's own messages and on nobody else's. Off, an agent in a group knows only what was said in that group. A person can ask an agent to keep one thing to their direct chats."
          disabled={!editable}
          checked={value("privateInGroups") ?? true}
          onChange={(next) => set("privateInGroups", next)}
        />
        <Field label="Recent conversations in each prompt" hint="Summaries only, never transcripts, and only those the chat may see. 0 leaves them out.">
          <input type="number" min={0} max={20} className="input input-sm w-24 rounded-xl" disabled={!editable} value={value("promptRecent")} onChange={(event) => set("promptRecent", Number(event.target.value))} />
        </Field>
      </div>
    </Card>
  );
}

/** The model that runs the nightly pass and summarizes long conversations: each agent's own, or one for all. Its own card: the model is the pass's and compaction's both (`summarizerRoute`), and its trouble is said here. */
function HelperModel({ value, set, editable, admin, profiles, summaryModel }: FormOf & { editable: boolean; admin: boolean; profiles: string[]; summaryModel?: string }) {
  return (
  <Card title="Helper model" description="Runs the nightly pass, and summarizes conversations that get too long for an agent to carry whole.">
    <div className="space-y-3">
      <Field label="Model">
        <SearchSelect
          small
          align="start"
          className="w-full sm:w-1/2"
          label="Helper model"
          disabled={!editable}
          // Offered with no provider to run it on too, and said so on its row: left out, the choice read as missing.
          options={[{ value: "own", label: "Each agent's own model" }, { value: "one", label: "One model for every agent", ...(profiles.length === 0 ? { detail: "No provider yet" } : {}) }]}
          value={value("passProvider") ? "one" : "own"}
          onChange={(next) => {
            if (next === "one" && profiles.length === 0) return;
            set("passProvider", next === "own" ? "" : (profiles[0] ?? ""));
            set("passModel", "");
          }}
        />
      </Field>
      {value("passProvider") ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Provider">
            <ProviderSelect small profiles={profiles.map((name) => ({ name }))} disabled={!editable} value={value("passProvider")} onChange={(next) => { set("passProvider", next); set("passModel", ""); }} />
          </Field>
          <Field label="Model" hint="A small, cheap model is enough.">
            <ModelField provider={value("passProvider")} kind="chat" admin={admin} disabled={!editable} value={value("passModel")} onChange={(next) => set("passModel", next)} />
          </Field>
        </div>
      ) : null}
      {/* A tier (0.8.0) has no provider of its own: it is each agent's model of it, chosen on the Models page. */}
      {!value("passProvider") && value("passModel") ? (
        <p className="text-base-content/65 text-xs">
          Runs on each agent's own <strong>{value("passModel")}</strong>-tier model, set under Model tiers on the Models page.
        </p>
      ) : null}
      {summaryModel ? (
        <div className="text-base-content/65 space-y-1 text-xs">
          <p>
            Long conversations are summarized with <b className="font-mono">{summaryModel}</b> instead, on each agent's own provider, set by whoever runs the server.
          </p>
          <Details>
            <p>
              <code className="font-mono">[llm.context] summary_model</code> in config.toml.
            </p>
          </Details>
        </div>
      ) : null}
      <HelperStatus />
    </div>
  </Card>
  );
}

/** The weekly tidy of tags: on unless turned off, and what becomes of what the helper model proposes. */
function TagsTidy({ value, set, editable }: FormOf & { editable: boolean }) {
  return (
    <Card title="Tags" description="As conversations are filed, tags drift: a plural beside its singular, two words for one subject.">
      <div className="space-y-4">
        <ToggleRow
          label="Tidy tags every week"
          hint="Once a week, after a night's pass, tags that are plainly the same are folded together: what Tidy tags does when you press it. The card above the tabs says when it has run, and Undo puts it back."
          disabled={!editable}
          checked={value("tidyTags") ?? false}
          onChange={(next) => set("tidyTags", next)}
        />
        {value("tidyTags") ? (
          <Field
            label="What the helper model proposes beyond that"
            hint="The model also looks for tags that mean one subject in other words. Applied at once, they are folded in the same tidy, and Undo puts the whole of it back. Seen first, nothing of the model's is applied: what it proposed waits under Tidy tags."
          >
            <SearchSelect
              small
              align="start"
              className="w-full sm:w-1/2"
              label="What the helper model proposes beyond that"
              disabled={!editable}
              options={[{ value: "apply", label: "Apply it at once" }, { value: "review", label: "Let me see it first" }]}
              value={value("tidyTagsProposals") ?? "apply"}
              onChange={(next) => set("tidyTagsProposals", next === "review" ? "review" : "apply")}
            />
          </Field>
        ) : null}
      </div>
    </Card>
  );
}

/** Where semantic search stands, and a way to catch it up — beside the switch it is about. */
function SemanticStatus({ editable }: { editable: boolean }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["memory-status"], queryFn: api.memoryStatus, refetchInterval: 15_000 });
  const toast = useToast();
  // Said when refused: without it, Embed now did nothing a person could see (found in 0.8.20).
  const embed = useMutation({
    mutationFn: api.embedMemory,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["memory-status"] }),
    onError: (error) => toast.error("Could not embed", error),
  });
  const semantic = status.data?.semantic;
  if (!semantic?.enabled) return null;
  return (
    <div className="ml-12 flex flex-wrap items-center gap-2 text-xs">
      <span className="text-base-content/65">
        {semantic.items} item(s) embedded with {semantic.model}.
        {semantic.ranking
          ? ` Until it has as many as the model before it, ${semantic.ranking.model} (${semantic.ranking.items}), searches are ranked by that one. Its vectors go once this one has every item.`
          : ""}
        {semantic.reachable === false ? " The model isn't responding; search falls back to keywords." : ""}
      </span>
      {editable ? (
        <button type="button" className="btn btn-ghost btn-xs rounded-lg" disabled={embed.isPending || semantic.running} onClick={() => embed.mutate()}>
          {semantic.running ? "Embedding…" : "Embed now"}
        </button>
      ) : null}
    </div>
  );
}

/** The Semantic search card: the switch, the model that embeds, and how far the vectors have got. */
function SemanticSearch({
  semantic,
  setSemantic,
  embedders,
  editable,
  admin,
}: {
  semantic: <K extends keyof Semantic>(key: K) => Semantic[K];
  setSemantic: <K extends keyof Semantic>(key: K, next: Semantic[K]) => void;
  /** The providers that can embed; with none, the provider is typed. */
  embedders: string[];
  editable: boolean;
  admin: boolean;
}) {
  return (
    <div id={SETTINGS_SECTIONS.semantic} className="scroll-mt-28">
    <Card title="Semantic search" actions={<AskAgentButton {...SEMANTIC_SEARCH_ASK} variant="soft" whole />}>
      <div className="space-y-3">
        <ToggleRow
          label="Search by meaning"
          hint="Optional. Finds memories by meaning, not just matching words. Needs an embedding model. It turns on once the model responds."
          disabled={!editable}
          checked={semantic("enabled")}
          onChange={(next) => setSemantic("enabled", next)}
        />
        {semantic("enabled") ? (
          <div className="ml-12 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Provider (one that embeds)" hint="OpenAI-compatible providers only. A provider that only chats may not offer this; the model is checked before it is switched on.">
              {embedders.length > 0 ? (
                <ProviderSelect small label="Provider (one that embeds)" profiles={embedders.map((name) => ({ name }))} disabled={!editable} value={semantic("provider")} onChange={(next) => setSemantic("provider", next)} />
              ) : (
                <input className="input input-sm w-full rounded-xl" disabled={!editable} placeholder="e.g. ollama" value={semantic("provider")} onChange={(event) => setSemantic("provider", event.target.value)} />
              )}
            </Field>
            <Field label="Embedding model" hint="A model made for embeddings, not a chat model. Checked before it is switched on.">
              <ModelField provider={semantic("provider")} kind="embedding" admin={admin} disabled={!editable} placeholder="e.g. bge-m3 or text-embedding-3-small" value={semantic("model")} onChange={(next) => setSemantic("model", next)} />
            </Field>
            <Field label="Dimensions" hint="Vector size, for models that can shorten theirs. Others keep their own.">
              <input type="number" min={32} max={4096} className="input input-sm w-28 rounded-xl" disabled={!editable} value={semantic("dimensions")} onChange={(event) => setSemantic("dimensions", Number(event.target.value))} />
            </Field>
            <div className="sm:col-span-2">
              <EmbeddingHelp hasEmbedder={embedders.length > 0} />
            </div>
          </div>
        ) : null}
        <SemanticStatus editable={editable} />
      </div>
    </Card>
    </div>
  );
}

/** A draft without the fields that hold the same as `same`. */
function without<T extends object>(draft: Partial<T>, same: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(same[key as keyof T]))) as Partial<T>;
}

/**
 * `section`: the card a link led to, shown from its top once the tab is drawn. The page's own scroll goes to the top
 * of a tab it opens, before this, so the card is where the page ends up. Under the row of tabs that stays at the top
 * of the window, not behind it (`scroll-mt`).
 */
export function SettingsTab({ editable, admin, section }: { editable: boolean; admin: boolean; section?: string }) {
  const queryClient = useQueryClient();
  const saved = useSaved();
  const settings = useQuery({ queryKey: ["memory-settings"], queryFn: api.memorySettings });
  // The provider list is an admin's to read; anyone else types the name.
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers, enabled: admin, retry: false });
  const [draft, setDraft] = useState<Partial<Editable>>({});
  const [semanticDraft, setSemanticDraft] = useState<Partial<Semantic>>({});

  // Read again, what was typed stays; only what now says the same as the saved one is nothing left to save. Cleared
  // whole, a change made elsewhere took the unsaved draft with it.
  useEffect(() => {
    const saved = settings.data;
    if (!saved) return;
    setDraft((before) => without(before, saved));
    setSemanticDraft((before) => without(before, saved.semantic));
  }, [settings.data]);

  const save = useShownMutation({
    mutationFn: async () => ({
      answer: await api.setMemorySettings({ ...draft, ...(Object.keys(semanticDraft).length ? { semantic: semanticDraft } : {}) }),
      sent: { draft, semanticDraft },
    }),
    onSuccess: async ({ answer, sent }) => {
      saved(answer, "Memory settings", "In effect from the next turn.");
      await queryClient.invalidateQueries({ queryKey: ["memory-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["memory-people"] });
      await queryClient.invalidateQueries({ queryKey: ["memory-status"] });
      // What was sent is saved now, however the daemon wrote it. A field typed in since keeps its words.
      setDraft((before) => without(before, sent.draft));
      setSemanticDraft((before) => without(before, sent.semanticDraft));
    },
  });

  const current = settings.data;
  // Once its cards are there: before the settings have come, the tab is empty and there is nothing to stand at.
  const drawn = Boolean(current);
  useEffect(() => {
    if (drawn && section) document.getElementById(section)?.scrollIntoView({ block: "start" });
  }, [drawn, section]);
  if (!current) return settings.error ? <ErrorNote error={settings.error} /> : null;
  const value = <K extends keyof Editable>(key: K): Editable[K] => (key in draft ? (draft[key] as Editable[K]) : current[key]);
  const set = <K extends keyof Editable>(key: K, next: Editable[K]) =>
    setDraft((before) => {
      const copy = { ...before, [key]: next };
      if (JSON.stringify(next) === JSON.stringify(current[key])) delete copy[key];
      return copy;
    });
  const semantic = <K extends keyof Semantic>(key: K): Semantic[K] => (key in semanticDraft ? (semanticDraft[key] as Semantic[K]) : current.semantic[key]);
  const setSemantic = <K extends keyof Semantic>(key: K, next: Semantic[K]) =>
    setSemanticDraft((before) => {
      const copy = { ...before, [key]: next };
      if (next === current.semantic[key]) delete copy[key];
      return copy;
    });
  const dirty = Object.keys(draft).length > 0 || Object.keys(semanticDraft).length > 0;
  // A provider chosen for the pass and no model yet: the engine refuses one without the other.
  const incomplete = Boolean(value("passProvider")) && !value("passModel").trim();
  const profiles = providers.data?.providers.map((p) => p.name) ?? [];
  // Only the OpenAI wire has an embeddings endpoint; an Anthropic profile can never be the embedder.
  const embedders = providers.data?.providers.filter((p) => p.kind === "openai").map((p) => p.name) ?? [];

  return (
    <div className="space-y-4">
      <div id={SETTINGS_SECTIONS.pass} className="scroll-mt-28">
      <Card title="Nightly pass" description="Once a night, each finished conversation becomes a summary with tags. What it learns about people is set on the People tab.">
        <div className="space-y-5">
          <div className="space-y-3">
            <ToggleRow label="Run the nightly pass" disabled={!editable} checked={value("pass")} onChange={(next) => set("pass", next)} />
            {value("pass") ? (
              <label className="ml-12 flex items-center gap-2 text-sm">
                <span className="text-base-content/70">At</span>
                <input type="time" className="input input-sm w-32 rounded-xl" disabled={!editable} value={value("passAt")} onChange={(event) => set("passAt", event.target.value)} />
                <span className="text-base-content/65 text-xs">server time</span>
              </label>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Conversations per night" hint="Per agent. Direct conversations go first; the rest wait for the next night.">
              <input type="number" min={1} max={500} className="input input-sm w-24 rounded-xl" disabled={!editable} value={value("passPerNight")} onChange={(event) => set("passPerNight", Number(event.target.value))} />
            </Field>
            <Field label="Tokens per night" /* plain-words-ok: tokens, the unit a model's use is billed in */ hint="All agents together, in and out. The pass stops before the next conversation once they're used; the rest wait. 0 is no limit of its own; today's caps still apply.">
              <input type="number" min={0} step={10000} className="input input-sm w-36 rounded-xl" disabled={!editable} value={value("passMaxTokens")} onChange={(event) => set("passMaxTokens", Number(event.target.value))} />
            </Field>
            <Field label="Attempts per conversation" hint="Before it's left on the Timeline for you to retry. A model that can't be reached doesn't count.">
              <input type="number" min={1} max={10} className="input input-sm w-24 rounded-xl" disabled={!editable} value={value("maxAttempts")} onChange={(event) => set("maxAttempts", Number(event.target.value))} />
            </Field>
          </div>
        </div>
      </Card>
      </div>

      <HelperModel value={value} set={set} editable={editable} admin={admin} profiles={profiles} summaryModel={current.summaryModel} />

      {/* A daemon from before the weekly tidy answers without the setting: there is nothing to switch. */}
      {current.tidyTags !== undefined ? <TagsTidy value={value} set={set} editable={editable} /> : null}

      <WhatAgentsSee value={value} set={set} editable={editable} />

      <SemanticSearch semantic={semantic} setSemantic={setSemantic} embedders={embedders} editable={editable} admin={admin} />

      {editable ? (
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm gap-1 rounded-xl" disabled={!dirty || incomplete || save.isPending} onClick={() => save.mutate()}>
            <Save size={14} /> {save.isPending ? "Saving…" : "Save"}
          </button>
          {dirty ? (
            <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={() => { setDraft({}); setSemanticDraft({}); }}>
              Discard
            </button>
          ) : null}
          {incomplete ? <span className="text-base-content/65 text-xs">Pick the helper model to save.</span> : null}
        </div>
      ) : null}
      {save.error ? <ErrorNote error={save.error} /> : null}
    </div>
  );
}
