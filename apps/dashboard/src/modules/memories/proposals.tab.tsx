/**
 * What memory will not settle on its own, as one list a person decides on.
 *
 * - **A change** the nightly pass would make and did not (`docs/SPEC.md` §12.2): anything for shared knowledge, what a
 *   connected app wrote, and every change where `[memory] facts` is set to ask. Applying one works only while the fact
 *   still says what it said when proposed; otherwise the engine refuses and says so.
 * - **Two facts that disagree**, where nothing said which is true: one is kept, the other, or both.
 * - **An old plan** with no end, that nobody has mentioned for months: still true, or removed.
 *
 * What was answered can be taken back from the note that says it was done, and then waits here again.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { AskedFact, Disagreement, OldPlan, Proposal, ProposedChange } from "@nouride/wire";
import { useToast } from "@/commons/components/ui/toast";
import { EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { ListCard } from "@/commons/components/ui/ListCard";
import { EpisodeView } from "./episode-view";
import { factWords } from "./fact-words";
import { useNames } from "./names";
import { Leaving } from "@/commons/components/ui/OverPage";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { parseLocalDate } from "./timeline-date";

const WHY: Record<Proposal["why"], string> = {
  shared: "Shared knowledge: every agent reads it, in every chat",
  review: "You approve every change",
  app: "Written by a connected app",
  doubt: "Two facts that disagree",
  plan: "An old plan",
};

type Answer = "approve" | "deny" | "first" | "second" | "both";

/** What an answer did, in the past tense. Dismissing a plan's removal is saying that it still holds. */
function saidOf(why: Proposal["why"], answer: Answer): string {
  if (answer === "both") return "Both kept";
  if (answer === "first" || answer === "second") return "Kept, and the other one is gone";
  if (why === "plan") return answer === "approve" ? "Removed" : "Kept as still true";
  return answer === "approve" ? "Applied" : "Dismissed";
}

/** How long the way back is offered: longer than a note that only says it was done, since this one may be needed. */
const UNDO_MS = 10_000;

const day = (of: string) => parseLocalDate(of).toLocaleDateString();

interface RowProps {
  nameOf: (key: string) => string;
  onOpen: (episode: string) => void;
  /** The answers, or none for somebody who may only read. */
  answer?: (answer: Answer) => void;
  busy: boolean;
}

/** Why it waits and whose it is, then what else is to be said of it. */
function About({ one, nameOf, children }: { one: Proposal; nameOf: RowProps["nameOf"]; children?: ReactNode }) {
  return (
    <p className="text-base-content/65 flex flex-wrap items-center gap-x-2 text-xs">
      <span className="badge badge-ghost badge-xs font-mono">{WHY[one.why]}</span>
      <span>{one.subject === "shared" ? "Shared knowledge" : nameOf(one.subject)}</span>
      {children}
    </p>
  );
}

function Press({ onPress, disabled, tone = "btn-ghost", children }: { onPress: () => void; disabled: boolean; tone?: string; children: ReactNode }) {
  return (
    <button type="button" className={`btn ${tone} btn-xs gap-1 rounded-lg`} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  );
}

/** What is asked, with its answers beside it, or under it on a phone. */
function Row({ children, answers }: { children: ReactNode; answers: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <div className="min-w-0 space-y-1">{children}</div>
      {answers ? <div className="flex shrink-0 gap-1">{answers}</div> : null}
    </div>
  );
}

function ChangeText({ proposal }: { proposal: ProposedChange }) {
  const op = proposal.operation;
  if (op.op === "add") return <p className="text-sm"><span className="text-success font-semibold">+ </span>{factWords(op.text)}{op.section ? <span className="text-base-content/65"> · {op.section}</span> : null}</p>;
  if (op.op === "remove") return <p className="text-sm line-through decoration-error/60"><span className="text-error font-semibold no-underline">− </span>{factWords(proposal.current ?? `fact ${op.n}`)}</p>;
  return (
    <div className="space-y-0.5 text-sm">
      <p className="text-base-content/65 line-through">{factWords(proposal.current ?? `fact ${op.n}`)}</p>
      <p><span className="text-info font-semibold">→ </span>{factWords(op.text)}</p>
    </div>
  );
}

function ChangeRow({ one, nameOf, onOpen, answer, busy }: RowProps & { one: ProposedChange }) {
  return (
    <Row
      answers={
        answer ? (
          <>
            <Press tone="btn-success" disabled={busy} onPress={() => answer("approve")}>
              <Check size={12} /> Apply
            </Press>
            <Press disabled={busy} onPress={() => answer("deny")}>
              <X size={12} /> Dismiss
            </Press>
          </>
        ) : null
      }
    >
      <ChangeText proposal={one} />
      <About one={one} nameOf={nameOf}>
        <button type="button" className="link link-hover" onClick={() => onOpen(one.episode)}>
          {one.revisedAt ? `updated by a conversation on ${new Date(one.revisedAt).toLocaleDateString()}` : `from a conversation on ${new Date(one.createdAt).toLocaleDateString()}`}
        </button>
      </About>
    </Row>
  );
}

/** Where a fact came from: the conversation it opens, or that somebody wrote it. */
function From({ fact, onOpen }: { fact: AskedFact; onOpen: RowProps["onOpen"] }) {
  const said = fact.day ? `${fact.waiting ? "new, " : ""}${fact.waiting === "app" ? "written by a connected app" : "from a conversation"} on ${day(fact.day)}` : "written by hand";
  return fact.episode ? (
    <button type="button" className="link link-hover text-base-content/65 text-xs" onClick={() => onOpen(fact.episode!)}>
      {said}
    </button>
  ) : (
    <span className="text-base-content/65 text-xs">{said}</span>
  );
}

function DoubtRow({ one, nameOf, onOpen, answer, busy }: RowProps & { one: Disagreement }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">These two disagree. Which one is true?</p>
      {one.facts.map((fact, i) => (
        <div key={fact.text} className="border-base-content/[0.08] rounded-xl border px-3 py-2">
          <Row
            answers={
              answer ? (
                <Press tone="btn-outline" disabled={busy} onPress={() => answer(i === 0 ? "first" : "second")}>
                  <Check size={12} /> Keep this one
                </Press>
              ) : null
            }
          >
            <p className="text-sm">{factWords(fact.text)}</p>
            <From fact={fact} onOpen={onOpen} />
          </Row>
        </div>
      ))}
      <Row answers={answer ? <Press disabled={busy} onPress={() => answer("both")}>Both are true</Press> : null}>
        <About one={one} nameOf={nameOf} />
      </Row>
    </div>
  );
}

function PlanRow({ one, nameOf, onOpen, answer, busy }: RowProps & { one: OldPlan }) {
  const since = one.fact.day ? `last mentioned on ${day(one.fact.day)}` : "";
  return (
    <Row
      answers={
        answer ? (
          <>
            <Press tone="btn-success" disabled={busy} onPress={() => answer("deny")}>
              <Check size={12} /> Still true
            </Press>
            <Press disabled={busy} onPress={() => answer("approve")}>
              <X size={12} /> Remove
            </Press>
          </>
        ) : null
      }
    >
      <p className="text-sm">{factWords(one.fact.text)}</p>
      <About one={one} nameOf={nameOf}>
        {one.fact.episode ? (
          <button type="button" className="link link-hover" onClick={() => onOpen(one.fact.episode!)}>
            {since}
          </button>
        ) : (
          <span>{since}</span>
        )}
      </About>
    </Row>
  );
}

export function ProposalsTab({ editable }: { editable: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const nameOf = useNames();
  const [episode, setEpisode] = useState<string | null>(null);
  const proposals = useQuery({ queryKey: ["memory-proposals"], queryFn: api.memoryProposals });

  const readAgain = async () => {
    for (const key of ["memory-proposals", "memory-document", "memory-people", "memory-changes"]) await queryClient.invalidateQueries({ queryKey: [key] });
  };
  const undo = useMutation({
    mutationFn: (id: string) => api.undoProposal(id),
    onSuccess: async () => {
      toast.success("Undone");
      await readAgain();
    },
    onError: async (err) => {
      toast.error("Not undone", err);
      await readAgain();
    },
  });
  const settle = useMutation({
    mutationFn: ({ one, answer }: { one: Proposal; answer: Answer }) => (answer === "approve" || answer === "deny" ? api.decideProposal(one.id, answer) : api.keepProposal(one.id, answer)),
    onSuccess: async (_, { one, answer }) => {
      toast.show({ message: saidOf(one.why, answer), kind: "success", duration: UNDO_MS, action: { label: "Undo", onPress: () => undo.mutate(one.id) } });
      await readAgain();
    },
    onError: async (err) => {
      toast.error("Not applied", err);
      await queryClient.invalidateQueries({ queryKey: ["memory-proposals"] });
    },
  });

  const list = proposals.data?.proposals ?? [];
  const rowOf = (one: Proposal) => {
    const shared = { nameOf, onOpen: setEpisode, busy: settle.isPending || undo.isPending, ...(editable ? { answer: (answer: Answer) => settle.mutate({ one, answer }) } : {}) };
    if (one.why === "doubt") return <DoubtRow one={one} {...shared} />;
    if (one.why === "plan") return <PlanRow one={one} {...shared} />;
    return <ChangeRow one={one} {...shared} />;
  };

  return (
    <div className="space-y-4">
      {proposals.error ? <ErrorNote error={proposals.error} /> : null}
      {proposals.isLoading ? (
        <ListLoading />
      ) : list.length === 0 ? (
        <EmptyState pose="approved" title="Nothing waiting" description="What memory will not settle alone waits here for you: two facts that disagree, a plan nobody has mentioned for months, shared knowledge, what a connected app wrote, and every fact where you chose to approve each." />
      ) : null}
      {list.length > 0 ? (
        <ListCard title={`${list.length} waiting`}>
          <ul className="divide-y divide-base-content/[0.06]">
            {list.map((one) => (
              <li key={one.id} className="py-3">
                {rowOf(one)}
              </li>
            ))}
          </ul>
        </ListCard>
      ) : null}
      <Leaving value={episode}>{(id) => <EpisodeView id={id} editable={editable} nameOf={nameOf} onOpen={setEpisode} onClose={() => setEpisode(null)} />}</Leaving>
    </div>
  );
}
