/**
 * What waits for a person about what is remembered, as the one list they decide it on: the changes the pass proposed
 * (`proposals.ts`), two facts that disagree (`fact-marks.ts`), and plans nobody has spoken of for long (`old-plans.ts`).
 *
 * Only the first are kept somewhere as waiting. The others are read out of the facts as they are, from the marks and the
 * days on their lines, so each question is there exactly as long as what it asks about: a conversation that settles it
 * takes it away, a deleted fact takes its own, and an Undo brings it back with the fact.
 *
 * Any answer can be taken back for a while (`undo`), and the question is then on the list again: a press on the wrong
 * one of two facts would otherwise have removed the true one, and a dismissal is as easily pressed.
 */

import type { Person } from "@nouride/shared";
import { inDoubtWith, readersKey } from "./fact-marks.ts";
import type { IndexedFact, MemoryIndexPort } from "./memory-index.store.ts";
import { isOldPlan, lastHeardOf, markStill } from "./old-plans.ts";
import { readProfile, factsOf, rewriteFacts, writeProfile, type Fact } from "./profile.ts";
import { appliedOr, approveProposal, denyProposal, listProposals, putBack, writtenFrom, type Decision, type Proposal, type ProposalReason } from "./proposals.ts";
import { textHash } from "./terms.ts";
import { episodeDay, SHARED, type Vault } from "./vault.ts";
import { editProfile, rewriteProfile, undoProfile, type ProfileWrites } from "./write.ts";

/** A fact as the list shows it. `day`: when it was learned, or last heard of. `waiting`: not kept yet, and why it waits with its question. */
export interface AskedFact {
  text: string;
  section: string;
  day?: string;
  episode?: string;
  waiting?: ProposalReason;
}

export type ProposedChange = Omit<Proposal, "against"> & { why: ProposalReason };

export type Question =
  | ProposedChange
  /** Two that cannot both be true, the one learned first before the other. */
  | { id: string; subject: string; why: "doubt"; facts: [AskedFact, AskedFact] }
  | { id: string; subject: string; why: "plan"; fact: AskedFact };

/** What a person answers. A change or a plan's removal is applied or not; of two facts, which one holds. */
export type Answer = "approve" | "deny" | "first" | "second" | "both";

/** An id for a question nothing is kept of: from what it asks, so it is the same at each look and another once that changes. */
const idOf = (...parts: string[]): string => `${textHash(parts.join("\n"))}${textHash(parts.reverse().join("\n"))}`.slice(0, 12);

function asked(fact: Pick<Fact, "text" | "section" | "source">, day = episodeDay(fact.source)): AskedFact {
  return { text: fact.text, section: fact.section, ...(day ? { day } : {}), ...(fact.source ? { episode: fact.source } : {}) };
}

/** The questions one subject's facts ask as they are now. */
function questionsIn(subject: string, facts: readonly IndexedFact[], today: string): Question[] {
  const doubts = facts.flatMap((fact, i) =>
    inDoubtWith(subject, fact, facts.slice(i + 1)).map((other): Question => {
      const [first, second] = (episodeDay(other.source) ?? "") < (episodeDay(fact.source) ?? "") ? [other, fact] : [fact, other];
      return { id: idOf("doubt", subject, readersKey(fact.readers), first.text, second.text), subject, why: "doubt", facts: [asked(first), asked(second)] };
    }),
  );
  const plans = facts.filter((fact) => isOldPlan(fact, today)).map((fact): Question => ({ id: idOf("plan", subject, readersKey(fact.readers), fact.text), subject, why: "plan", fact: asked(fact, lastHeardOf(fact)) }));
  return [...doubts, ...plans];
}

export interface QuestionDeps {
  vault: Vault;
  index: Pick<MemoryIndexPort, "facts">;
  people: readonly Person[];
  /** The local day a plan's age is counted to. */
  today: string;
}

/** Everything that waits: what would change an answer first, then the proposed changes, then the old plans. */
async function listQuestions(deps: QuestionDeps): Promise<Question[]> {
  const subjects = [SHARED, ...deps.people.flatMap((person) => (person.key ? [person.key] : []))];
  const facts = deps.index.facts(subjects);
  const found = subjects.flatMap((subject) => questionsIn(subject, facts.filter((fact) => fact.subject === subject), deps.today));
  const proposed = (await listProposals(deps.vault)).map(({ against, ...proposal }): Question => {
    const { operation } = proposal;
    const kept = facts.find((fact) => fact.subject === proposal.subject && fact.text === against);
    if (!kept || operation.op !== "add") return proposal;
    const day = episodeDay(proposal.episode);
    return { id: proposal.id, subject: proposal.subject, why: "doubt", facts: [asked(kept), { text: operation.text, section: operation.section, ...(day ? { day } : {}), episode: proposal.episode, waiting: proposal.why }] };
  });
  const order = (question: Question) => (question.why === "doubt" ? 0 : question.why === "plan" ? 2 : 1);
  return [...found, ...proposed].sort((a, b) => order(a) - order(b));
}

type AnswerDeps = ProfileWrites & Pick<QuestionDeps, "people" | "today">;

const NOT_AN_ANSWER = (id: string, instead: string) => ({ status: "refused" as const, reason: `${id} is answered with ${instead}` });

/** Settle one question. What it asks about is looked for again under the file's lock, by its words: changed since, it is refused. */
async function answerQuestion(deps: AnswerDeps, id: string, answer: Answer): Promise<Decision> {
  const question = (await listQuestions(deps)).find((one) => one.id === id);
  const which = answer === "first" || answer === "second" || answer === "both";
  // A pair may be a waiting proposal's, which is decided as one: the new fact is kept, takes the other's place, or is let go.
  const waiting = question?.why === "doubt" ? question.facts.some((fact) => fact.waiting) : question?.why !== "plan";
  if (waiting) {
    if (question?.why !== "doubt" && which) return NOT_AN_ANSWER(id, "approve or deny");
    if (answer === "deny" || answer === "first") return await denyProposal(deps.vault, id);
    return await approveProposal(deps, id, "approval", answer === "second" ? "instead" : "both");
  }
  if (question?.why === "plan") {
    if (which) return NOT_AN_ANSWER(id, "approve, which removes it, or deny: it still holds");
    return answer === "deny" ? appliedOr(await markStill(deps, question.subject, question.fact, deps.today), question.subject) : await removeFact(deps, question.subject, (facts) => facts.find((fact) => fact.text === question.fact.text));
  }
  if (question?.why !== "doubt" || !which) return NOT_AN_ANSWER(id, "which one to keep: the first, the second, or both");
  const { subject } = question;
  /** The two as they are now, if they are still in doubt with each other. */
  const pair = (facts: readonly Fact[]): [Fact, Fact] | undefined => {
    const [first, second] = question.facts.map((shown) => facts.find((fact) => fact.text === shown.text));
    return first && second && inDoubtWith(subject, first, [second]).length ? [first, second] : undefined;
  };
  if (answer !== "both") return await removeFact(deps, subject, (facts) => pair(facts)?.[answer === "first" ? 1 : 0]);
  const written = await rewriteProfile(deps, subject, (existing) => {
    const { front, body } = readProfile(existing);
    const both = pair(factsOf(body));
    if (!both) return { refused: CHANGED };
    const [first, second] = both;
    const apart = (fact: Fact, other: Fact) => [fact.n, { ...fact, doubts: fact.doubts!.filter((mark) => !other.doubts!.includes(mark)) }] as const;
    return { text: writeProfile({ front, body: rewriteFacts(body, new Map([apart(first, second), apart(second, first)])) }) };
  });
  return appliedOr(written, subject);
}

const CHANGED = "what it asked about has changed since";

/** How long an answer can be taken back from the list. Later, a document's own earlier versions are the way back. */
const UNDO_FOR_MS = 10 * 60_000;

/** The list, its answers, and the way back from one. */
export function createQuestions(deps: () => AnswerDeps) {
  /** What each answer did, by its question: held here and in no file, and gone with a restart. */
  const answered = new Map<string, { at: number; subject: string; after?: string; proposal?: Proposal }>();
  return {
    list: (): Promise<Question[]> => listQuestions(deps()),

    async answer(id: string, answer: Answer): Promise<Decision> {
      const current = deps();
      const decision = await answerQuestion(current, id, answer);
      for (const [old, { at }] of answered) if (current.now() - at > UNDO_FOR_MS) answered.delete(old);
      if (decision.status !== "refused") {
        const after = decision.status === "applied" ? decision.after : undefined;
        answered.set(id, { at: current.now(), subject: decision.subject, ...(after ? { after } : {}), ...(decision.proposal ? { proposal: decision.proposal } : {}) });
      }
      return decision;
    },

    /** Take an answer back: what it changed as it was before, unless something else changed there since, and the question waiting again. */
    async undo(id: string): Promise<{ subject: string } | { refused: string }> {
      const made = answered.get(id);
      const current = deps();
      if (!made || current.now() - made.at > UNDO_FOR_MS) return { refused: `no answer to ${id} that can still be taken back` };
      if (made.after !== undefined) {
        const undone = await undoProfile(current, made.subject, made.after);
        if (undone !== true) return { refused: undone === false ? "there is no version before it" : undone.refused };
      }
      if (made.proposal) await putBack(current.vault, made.proposal);
      answered.delete(id);
      return { subject: made.subject };
    },

    /**
     * Conversations were deleted, or a person forgotten: no answer brings their words back. With `episodes`, only what was
     * answered about a change those had brought: an app's session is saved again all day, and any other answer can still
     * be taken back.
     */
    forget(episodes?: readonly string[]): void {
      if (!episodes) return answered.clear();
      for (const [id, { proposal }] of answered) if (proposal && writtenFrom(proposal).some((from) => episodes.includes(from))) answered.delete(id);
    },
  };
}

/** One fact gone on a person's word. The record of it names the conversation that had taught it, and goes with that one. */
async function removeFact(deps: ProfileWrites, subject: string, find: (facts: readonly Fact[]) => Fact | undefined): Promise<Decision> {
  let fact: Fact | undefined;
  const written = await editProfile(deps, subject, {
    operations: (facts) => {
      fact = find(facts);
      return fact ? [{ op: "remove", n: fact.n }] : { refused: CHANGED };
    },
    provenance: () => ({ readers: { people: [] }, ...(fact?.source ? { source: fact.source } : {}) }),
    cause: "approval",
    whole: true,
  });
  return appliedOr(written, subject);
}
