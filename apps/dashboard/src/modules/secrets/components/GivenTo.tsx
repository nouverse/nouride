/**
 * Which agents a saved secret is given to, in its row, and the way to give it to one or take it back.
 *
 * Before this an agent's commands got a secret only where the agent had kept it itself from a chat, or somebody edited
 * that agent's settings file by hand. An orchestrator that needed a key already saved here asked its person, in a
 * paragraph, to press a menu on this page that did not exist. It is here now, and the agents' `nouride secret give`
 * does the same.
 */

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { UserPlus, X } from "lucide-react";
import type { SecretEntry } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { failureWords } from "@/commons/lib/api.client";
import { orchestratorFirst } from "@/commons/lib/agents";
import type { Confirmation } from "@/commons/components/ui/confirm";

/** Which commands, in a few words: "every command", or the programs named. Pure. */
export function commandsWords(commands: readonly string[]): string {
  if (commands.length === 0 || commands.includes("*")) return "every command";
  return `only ${commands.join(", ")}`;
}

/** The programs a person typed, as the daemon takes them: split on commas and spaces, each once. Pure. */
export function commandsFrom(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).map((one) => one.trim()).filter(Boolean))];
}

/** What the row's "Needed by" still says once its agents are said here: the rest of what uses it. Pure. */
export function usesBesideAgents(entry: Pick<SecretEntry, "usedBy" | "givenTo">): string[] {
  const agents = new Set((entry.givenTo ?? []).map((given) => `agent ${given.agent}'s commands`));
  return entry.usedBy.filter((use) => !agents.has(use));
}

export function GivenTo({
  entry,
  agents,
  admin,
  busy,
  onGive,
  onTake,
}: {
  entry: SecretEntry;
  /** Every agent, the orchestrator first. */
  agents: readonly string[];
  admin: boolean;
  busy: boolean;
  /** Null when it was given; else why not, in the person's words, said in the form beside its button. */
  onGive: (agent: string, commands: string[]) => Promise<string | null>;
  onTake: (agent: string) => void;
}) {
  const given = entry.givenTo ?? [];
  const [agent, setAgent] = useState<string | null>(null);
  const [some, setSome] = useState(false);
  const [text, setText] = useState("");
  // Why the last Give was refused, in the form: at the page's top, out of sight on a phone, it was never read.
  const [refused, setRefused] = useState<string | null>(null);
  // A secret nothing sets has nothing to give: the daemon refuses it, so the page does not offer it.
  const canGive = admin && entry.origin !== "missing" && agents.length > 0;
  const has = given.find((one) => one.agent === agent);
  const commands = some ? commandsFrom(text) : [];

  const open = () => {
    const first = agents.find((id) => !given.some((one) => one.agent === id)) ?? agents[0]!;
    setAgent(first);
    setSome(false);
    setText("");
    setRefused(null);
  };

  if (given.length === 0 && !canGive) return null;
  return (
    <div className="mt-2 ps-7 space-y-2" data-given>
      <div className="flex flex-wrap items-center gap-1.5">
        {given.length > 0 ? <span className="text-xs text-base-content/65">Given to</span> : null}
        {given.map((one) => (
          <span key={one.agent} className="badge badge-sm badge-ghost rounded-md gap-1 max-w-full font-mono" data-given-agent={one.agent}>
            <span className="font-medium">{one.agent}</span>
            <span className="text-base-content/65">· {commandsWords(one.commands)}</span>
            {admin ? (
              <button
                type="button"
                className="btn btn-ghost btn-xs btn-circle -me-1 min-h-0 size-4 max-sm:size-7"
                aria-label={`Take ${entry.name} from ${one.agent}`}
                title={`Take it from ${one.agent}`}
                disabled={busy}
                onClick={() => onTake(one.agent)}
              >
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </span>
        ))}
        {canGive && agent === null ? (
          <button type="button" className="btn btn-ghost btn-xs rounded-lg gap-1.5" disabled={busy} onClick={open}>
            <UserPlus size={13} aria-hidden="true" /> Give to an agent
          </button>
        ) : null}
      </div>

      {agent !== null ? (
        <div className="space-y-2 rounded-lg border border-base-300/60 bg-base-100 p-2.5" data-give-form>
          <label className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-base-content/70">Agent</span>
            <select className="select select-sm rounded-xl w-auto" value={agent} onChange={(e) => setAgent(e.target.value)} disabled={busy}>
              {agents.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="space-y-1.5 text-xs">
            <legend className="sr-only">Which of its commands</legend>
            <label className="flex items-center gap-2">
              <input type="radio" className="radio radio-xs radio-primary" checked={!some} onChange={() => setSome(false)} disabled={busy} />
              Every command it runs
            </label>
            <label className="flex flex-wrap items-center gap-2">
              <input type="radio" className="radio radio-xs radio-primary" checked={some} onChange={() => setSome(true)} disabled={busy} />
              Only these programs
              {some ? (
                <input
                  className="input input-xs rounded-lg font-mono w-44"
                  placeholder="curl, gh"
                  aria-label="Programs, by the name you type them with"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setRefused(null);
                  }}
                  disabled={busy}
                />
              ) : null}
            </label>
          </fieldset>
          <p className="text-xs text-base-content/65">
            {has ? `${agent} has it now for ${commandsWords(has.commands)}; this replaces that. ` : ""}
            {agent} can use it from its next message on, by its name; the value is not shown to it.
          </p>
          {refused ? (
            <p role="alert" className="text-xs text-error" data-give-refused>
              {refused}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-xs rounded-lg" disabled={busy} onClick={() => setAgent(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs rounded-lg"
              disabled={busy || (some && commands.length === 0)}
              onClick={async () => {
                const why = await onGive(agent, commands);
                if (why === null) setAgent(null);
                setRefused(why);
              }}
            >
              {has ? "Change" : "Give"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Giving and taking, for the page: each row's agents and handlers by the secret's name. Taking asks first, saying what
 * stops; giving does not, since the form already said what it does and it is taken back as easily.
 */
export function useSecretGiving(ask: Confirmation["ask"], refresh: () => Promise<unknown>) {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const agents = orchestratorFirst(status.data?.agents ?? [], status.data?.orchestrator).map((agent) => agent.id);
  const give = useMutation({
    mutationFn: ({ name, agent, commands }: { name: string; agent: string; commands: string[] }) => api.secretGive(name, agent, commands),
    onSuccess: () => void refresh(),
  });
  const take = useMutation({
    mutationFn: ({ name, agent }: { name: string; agent: string }) => api.secretTake(name, agent),
    onSuccess: () => void refresh(),
  });
  return {
    busy: give.isPending || take.isPending,
    // A refused Give is said in its row's form; a failed take back here.
    error: take.error,
    row: (name: string) => ({
      agents,
      onGive: async (agent: string, commands: string[]) => {
        try {
          await give.mutateAsync({ name, agent, commands });
          return null;
        } catch (error) {
          return failureWords(error).said;
        }
      },
      onTake: async (agent: string) => {
        const body = `${agent} cannot use it from its next message on. It stays saved here, and you can give it back.`;
        if (await ask({ title: `Take ${name} from ${agent}?`, body, confirmLabel: "Take away" })) take.mutate({ name, agent });
      },
    }),
  };
}
