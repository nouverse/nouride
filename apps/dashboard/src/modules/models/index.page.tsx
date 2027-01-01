/**
 * Provider profiles — the endpoints agents run against — and, on a tab of their own, the coding CLIs and their accounts
 * that external agents answer with (0.8.1): both are where an agent's answers come from, and the sign-in they take.
 * Remade with Apple HIG: clean profile cards and endpoint probe testing. Which agent uses which
 * model is each agent's own page; here a profile only says which agents use it — and, collapsed above the list, the
 * install's model tiers and what each helper runs on (0.8.0).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ExternalLink, Plus, Trash2 } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { ProviderProfileView } from "@nouride/wire";
import { Card, EmptyState, ErrorNote, Field, PageHeader } from "@/commons/components/ui/ui";
import { useConfirm } from "@/commons/components/ui/confirm";
import { SearchSelect } from "@/commons/components/ui/SearchSelect";
import { gatewayPage, nougateConsoleUrl } from "@/commons/lib/bundled-gateway";
import { useSaved } from "@/commons/hooks/use-saved";
import { useProviderDraft } from "@/commons/hooks/use-provider-draft";
import { ExtraHeaders } from "@/commons/components/providers/ExtraHeaders";
import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { StickyBar } from "@/commons/components/ui/StickyBar";
import { ModelTiersButton } from "./components/ModelTiers";
import { OpenNougate, ProfileBadge } from "./components/ProviderState";
import { CodingClis } from "./components/CodingClis";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { PAGE_ASKS } from "@/commons/components/agents/page-asks";
import { KeyHints } from "@/commons/components/providers/KeyHints";

/**
 * What an install with no model provider is told, where its agents answer through a coding CLI: that Nouride's own
 * work around them runs through the CLI as well, and the one thing nothing does, the answer while that CLI cannot.
 */
const ON_SUBSCRIPTION =
  "Your agents answer through their coding app, signed in with your own account. The rest of what Nouride does for them runs through it too, on the same plan: filing what they remember each night, learning a skill from their work, a helper's errand. With one subscription, nothing answers while the coding app is signed out or at its plan's limit.";

const KINDS: { id: "anthropic" | "openai"; label: string; baseUrl: string }[] = [
  { id: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com/v1" },
  { id: "openai", label: "OpenAI-compatible", baseUrl: "https://api.openai.com/v1" },
];

/**
 * `tab` and `cli`: where the address says the page is, the Coding CLIs and one of them open. `onWhere`: told as the
 * person moves, so the address follows and a reload comes back to the same tab and the same CLI.
 */
export default function ModelsPage({ tab, cli, onWhere }: { tab?: "clis" | undefined; cli?: string | undefined; onWhere?: (where: { tab?: "clis"; cli?: string }) => void } = {}) {
  const queryClient = useQueryClient();
  const providers = useQuery({ queryKey: ["providers"], queryFn: api.providers });
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const setup = useQuery({ queryKey: ["setup"], queryFn: api.setupState });
  const [adding, setAdding] = useState(false);
  const [source, setSourceOnly] = useState<"providers" | "clis">(tab ?? "providers");
  const setSource = (next: "providers" | "clis") => {
    setSourceOnly(next);
    onWhere?.(next === "clis" ? { tab: "clis" } : {});
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["providers"] });
  const list = providers.data?.providers ?? [];
  const onSubscription = (status.data?.agents ?? []).some((agent) => agent.external !== undefined);
  // By wire format: the one thing that decides which models and features a profile can carry.
  const [wire, setWire] = useState<"all" | "openai" | "anthropic">("all");
  const shown = list.filter((profile) => wire === "all" || profile.kind === wire);
  const count = (kind: string) => list.filter((profile) => profile.kind === kind).length;

  return (
    <div className="space-y-6 *:animate-fade">
      <PageHeader
        // The Coding CLIs have their own ask, in their explanation: "to add a model" is the other tab's, and two on a screen say nothing of which asks what.
        {...(source === "clis" ? {} : { ask: PAGE_ASKS.models })}
        title="Models"
        description="Where your agents' answers come from: the AI providers and their keys, and the coding CLIs some agents work inside (Claude Code, Codex), with their accounts."
        actions={
          source === "clis" ? undefined : (
            <div className="flex flex-wrap items-center gap-2">
              {/* Nougate's own page, where its accounts are signed in: opened from here, beside its two providers. */}
              {gatewayPage(setup.data) ? <OpenNougate /> : null}
              <ModelTiersButton />
              <button
                type="button"
                className="btn btn-primary btn-sm rounded-xl gap-2 shadow-xs active:scale-95 transition-all"
                onClick={() => setAdding(true)}
              >
                <Plus size={16} /> Add Provider
              </button>
            </div>
          )
        }
      />

      {/* Which list, and for the providers which kind: both stay at the top of the window while the list scrolls. */}
      <StickyBar
        label="Which models"
        tools={
          source === "providers" && list.length > 0 ? (
            <SegmentedTabs
              tabs={[
                { value: "all" as const, label: "All", after: <Count n={list.length} /> },
                { value: "openai" as const, label: "OpenAI-compatible", after: <Count n={count("openai")} /> },
                { value: "anthropic" as const, label: "Anthropic", after: <Count n={count("anthropic")} /> },
              ]}
              value={wire}
              onChange={setWire}
            />
          ) : undefined
        }
      >
        <SegmentedTabs
          tabs={[
            { value: "providers" as const, label: "Model providers" },
            { value: "clis" as const, label: "Coding CLIs" },
          ]}
          value={source}
          onChange={setSource}
        />
      </StickyBar>

      {source === "clis" ? <CodingClis open={cli} onOpen={(open) => onWhere?.(open ? { tab: "clis", cli: open } : { tab: "clis" })} /> : null}

      {source === "providers" && adding && (
        <ProviderForm
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            void refresh();
          }}
        />
      )}

      {source !== "providers" ? null : providers.isPending ? (
        <ListLoading />
      ) : !providers.data ? (
        <ErrorNote error={providers.error} />
      ) : list.length === 0 ? (
        <Card>
          {/* An install on a subscription alone has none by choice: what that means is said, not "yet". */}
          {onSubscription ? <EmptyState pose="ready" title="Running on your subscription" description={ON_SUBSCRIPTION} /> : <EmptyState pose="ready" title="No providers yet" />}
        </Card>
      ) : (
        <>
        {shown.length === 0 ? <EmptyState pose="searching" title="No provider of this kind" /> : null}
        {/* Keyed by the kind picked, to fade in anew. */}
        <div key={wire} className="space-y-4">
          {shown.map((profile) => (
            <ProfileCard
              key={profile.name}
              profile={profile}
              // Its own provider or a fallback: the daemon refuses the removal for either.
              usedBy={(status.data?.agents ?? []).flatMap((agent) => {
                if (agent.provider === profile.name) return [agent.id];
                return agent.fallbacks?.some((pair) => pair.provider === profile.name) ? [`${agent.id} (fallback)`] : [];
              })}
              onChanged={refresh}
            />
          ))}
        </div>
        </>
      )}

    </div>
  );
}

/** Said where removing a provider leaves its saved key behind, against what the question said. */
const KEY_STAYS = {
  used: "Its saved key stays, since something else uses it.",
  failed: "Its saved key could not be deleted: delete it on the Secrets page.",
};

function ProfileCard({
  profile,
  usedBy,
  onChanged,
}: {
  profile: ProviderProfileView;
  usedBy: string[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const saved = useSaved();
  const remove = useMutation({
    mutationFn: () => api.deleteProvider(profile.name),
    onSuccess: (answer) => {
      saved(answer, `Provider ${profile.name} removed`, answer.keyStays && KEY_STAYS[answer.keyStays]);
      onChanged();
    },
  });

  const console_ = nougateConsoleUrl(profile.baseUrl);
  // The gateway this daemon hosts has no console to link to, but it does have a page here.
  const bundled = profile.bundled;
  const { ask, dialog } = useConfirm();

  return (
    <Card
      title={profile.name}
      description={profile.baseUrl}
      actions={
        <div className="flex items-center gap-2">
          {/*
            Only for a nougate reachable from wherever this page is open. The bundled gateway binds
            loopback and serves no console, so `nougateConsoleUrl` returns null for it rather than
            offering a link to the reader's own machine.
          */}
          {console_ && (
            <a
              href={console_}
              target="_blank"
              rel="noreferrer noopener"
              className="btn btn-ghost btn-xs rounded-lg font-medium gap-1 hover:bg-base-200"
            >
              Console <ExternalLink size={11} />
            </a>
          )}
          {bundled && (
            <Link to="/llm-gateway" className="btn btn-ghost btn-xs rounded-lg font-medium gap-1 hover:bg-base-200">
              Open Nougate
            </Link>
          )}
          <ProfileBadge profile={profile} />
          <button
            type="button"
            className="btn btn-ghost btn-xs rounded-lg font-medium hover:bg-base-200"
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? "Cancel" : "Edit"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10"
            disabled={usedBy.length > 0}
            title={usedBy.length > 0 ? `Used by: ${usedBy.join(", ")}` : "Delete provider"}
            aria-label={`Delete provider ${profile.name}`}
            onClick={async () => {
              const yes = await ask({
                title: `Remove provider ${profile.name}?`,
                body: profile.hasCredential
                  ? "Its settings and its stored key are deleted. No agent uses it, so nothing stops answering."
                  : "Its settings are deleted. No agent uses it, so nothing stops answering.",
                confirmLabel: "Remove",
              });
              if (yes) remove.mutate();
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      }
    >
      {editing ? (
        <ProviderForm
          existing={profile}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
          embedded
        />
      ) : (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-sm">
          <div className="p-3 rounded-xl bg-base-200/40 border border-base-content/[0.05]">
            <dt className="text-[11px] font-bold uppercase tracking-wider text-base-content/65 mb-1 font-mono">
              Kind
            </dt>
            <dd className="font-semibold capitalize text-base-content">{profile.kind}</dd>
          </div>
          <div className="p-3 rounded-xl bg-base-200/40 border border-base-content/[0.05]">
            <dt className="text-[11px] font-bold uppercase tracking-wider text-base-content/65 mb-1 font-mono">
              Key Saved As
            </dt>
            <dd className="font-mono text-xs text-base-content/85 font-medium">{profile.apiKeySecret}</dd>
          </div>
          <div className="p-3 rounded-xl bg-base-200/40 border border-base-content/[0.05]">
            <dt className="text-[11px] font-bold uppercase tracking-wider text-base-content/65 mb-1 font-mono">
              Used By
            </dt>
            <dd className="font-medium">
              {usedBy.length > 0 ? (
                <span className="text-primary font-semibold">{usedBy.join(", ")}</span>
              ) : (
                <span className="text-base-content/65">No agent</span>
              )}
            </dd>
          </div>
        </dl>
      )}
      <ErrorNote error={remove.error} />
      {dialog}
    </Card>
  );
}

function ProviderForm({
  existing,
  onClose,
  onSaved,
  embedded = false,
}: {
  existing?: ProviderProfileView;
  onClose: () => void;
  onSaved: () => void;
  embedded?: boolean;
}) {
  const draft = useProviderDraft({ name: existing?.name ?? "", kind: existing?.kind ?? "openai", baseUrl: existing?.baseUrl ?? KINDS[1]?.baseUrl ?? "", ...(existing ? { headers: existing.headers, saved: true } : {}) });
  const { kind, setKind, name, setName, baseUrl, setBaseUrl } = draft;
  const [apiKey, setApiKey] = useState("");

  // Tested with what a save would send: the extra headers, and for a saved profile its name, so the key left empty and a header's line with no value are the saved ones.
  const toTest = () => ({ kind, baseUrl, apiKey: apiKey.trim(), headers: draft.sentHeaders(), ...(existing ? { name: existing.name } : {}) });
  const probe = useMutation({ mutationFn: api.probe });
  // An answer speaks only for what was sent: a key or an address changed since has not been tried.
  const tried = JSON.stringify(probe.variables) === JSON.stringify(toTest());
  const answer = tried ? probe.data : undefined;
  const saved = useSaved();
  const save = useShownMutation({
    mutationFn: () =>
      api.saveProviderProfile({
        name,
        kind,
        baseUrl,
        ...(existing ? {} : { adding: true }),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        headers: draft.sentHeaders(),
      }),
    onSuccess: (answer) => {
      saved(answer, `Provider ${name}`, "The next call through it uses these.");
      onSaved();
    },
  });

  const body = (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Name"
          hint="How agents refer to it."
        >
          <input
            className="input w-full rounded-xl text-sm"
            value={name} readOnly={save.isPending}
            disabled={Boolean(existing)}
            placeholder="e.g. anthropic-main, openai-default"
            onChange={(e) => setName(e.target.value)}
            required
          />
        </Field>

        <Field label="Kind" hint="How Nouride talks to it.">
          <SearchSelect
            align="start"
            className="w-full"
            label="Kind"
            options={KINDS.map((entry) => ({ value: entry.id, label: entry.label }))}
            value={kind}
            onChange={(next) => {
              setKind(next);
              const preset = KINDS.find((entry) => entry.id === next);
              if (preset && !existing) setBaseUrl(preset.baseUrl);
            }}
          />
        </Field>
      </div>

      <Field label="Base URL">
        <input
          className="input w-full font-mono text-sm rounded-xl"
          value={baseUrl} readOnly={save.isPending}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="https://api.openai.com/v1"
          required
        />
      </Field>

      <Field
        label="API Key"
        hint={
          existing
            ? "Leave it empty to keep the key saved."
            : "Kept safe on this server and never shown again."
        }
      >
        <input
          className="input w-full font-mono text-sm rounded-xl"
          type="password"
          autoComplete="off"
          placeholder={existing ? "•••••••••••• (unchanged)" : ""}
          value={apiKey} readOnly={save.isPending}
          onChange={(e) => setApiKey(e.target.value)}
        />
      </Field>

      {/* Where a key comes from and what it costs; a line's "Use it" points the form at that service (`useProviderDraft`). */}
      <KeyHints onUse={(hint) => draft.point({ kind: hint.kind, baseUrl: hint.baseUrl, name: hint.id, ...(hint.headers ? { headers: hint.headers } : {}) })} />
      <ExtraHeaders readOnly={save.isPending} value={draft.headers} onChange={draft.setHeaders} saved={Boolean(existing)} />

      {answer && (
        <div className={`alert ${answer.ok ? "alert-success bg-success/10 border-success/30 text-success" : "alert-error bg-error/10 border-error/30 text-error"} text-xs rounded-xl p-3`}>
          {answer.ok ? (
            <div className="flex items-center gap-2 font-medium">
              <Check size={16} />
              <span>Connected: it offers {answer.models.length === 1 ? "1 model" : `${answer.models.length} models`}.</span>
            </div>
          ) : (
            <span>{answer.plain ?? answer.error ?? "It did not answer."}</span>
          )}
        </div>
      )}
      <ErrorNote error={save.error ?? (tried ? probe.error : null)} />

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="submit"
          className="btn btn-primary btn-sm rounded-xl shadow-xs active:scale-95 transition-all"
          disabled={save.isPending}
        >
          {save.isPending ? <span className="loading loading-spinner loading-xs" /> : null}
          {existing ? "Save Changes" : "Add Profile"}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm rounded-xl"
          disabled={(!apiKey.trim() && !existing) || !baseUrl.trim() || probe.isPending}
          onClick={() => probe.mutate(toTest())}
        >
          {probe.isPending ? <span className="loading loading-spinner loading-xs" /> : null}
          Test Connection
        </button>
        <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );

  if (embedded) return body;
  return (
    <Card title="Add a Provider" className="border-primary/30 shadow-lg">
      {body}
    </Card>
  );
}
