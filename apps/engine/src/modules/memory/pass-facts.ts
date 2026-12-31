/**
 * What the pass does with the facts a model took from one conversation — `docs/SPEC.md` §12.2.
 *
 * Planned first, with nothing held: which say nothing new, which are a kept fact told again, and, for each that comes
 * near a kept one, what the two are to each other (`near.ts`, `weigh.ts`), one more question to the model where there is
 * anything near and none where there is not. Written after, under the conversation's lock (`pass.ts`): at once, or as a
 * proposal where a person decides.
 *
 * Two facts are put side by side only where the same people read both (`comparable`). Decided here, and again where a
 * mark is written and where it is read (`fact-marks.ts`): the model is never shown a pair it should not have seen.
 */

import { readTextFileIfExists } from "@nouride/runtime";
import type { FactsMode } from "@nouride/shared";
import { localTime } from "@/commons/clock.ts";
import { canSeeFact, writtenByApp, type Audience } from "./access.ts";
import type { Episode } from "./episode.ts";
import { inDoubtWith, readTogether } from "./fact-marks.ts";
import { markStill } from "./old-plans.ts";
import type { PassDeps } from "./pass.ts";
import { ADDS_PER_PERSON, SHARED_MIN_IMPORTANCE, SHARED_PER_EPISODE, type PassAnswer, type PassFact, type PromptFact } from "./pass-prompt.ts";
import { factsModeFor, nameOf } from "./people.ts";
import { nearestTo } from "./near.ts";
import { factsOf, findFact, keptOn, readProfile, sourcesOf, type Fact, type FactOperation, type Provenance } from "./profile.ts";
import { propose, writtenFrom, type Proposal } from "./proposals.ts";
import { likeness, saysMore } from "./restate.ts";
import { SAME_FACT, sharedWords, wordSet } from "./terms.ts";
import { episodeDay, SHARED, subjectFile, type Vault } from "./vault.ts";
import { parseVerdicts, weighPrompt, type NearPair, type Verdict } from "./weigh.ts";
import { editProfile } from "./write.ts";

/** Word overlap past which an addition says nothing a kept fact does not. */
const KNOWN = 0.9;
/** Pairs weighed for one conversation, at most: the nearest of each new fact first. */
const PAIRS = 8;
/*
 * Limits imported from `pass-prompt.ts`, so the prompt states the numbers enforced here.
 *
 * `SHARED_MIN_IMPORTANCE`, `SHARED_PER_EPISODE`: shared knowledge only from a conversation that
 * mattered, and a couple at most from any one.
 *
 * `ADDS_PER_PERSON`: new facts one conversation may add about one person. A long working session
 * otherwise turns into a work log in the profile — watched on the live box: twelve "implemented…",
 * "architected…" lines from one pass, into a profile its owner had just cut to seven facts by hand.
 * Updates and removals are not counted: keeping a fact current is the point.
 */

export async function profileFacts(vault: Vault, subject: string): Promise<Fact[]> {
  return factsOf(readProfile((await readTextFileIfExists(subjectFile(vault, subject))) ?? "").body);
}

/** What the conversation being filed may see, and what the model was shown of it. */
export interface PassContext {
  audience: Audience;
  /** The numbered facts the model was shown, by subject. */
  visible: ReadonlyMap<string, readonly PromptFact[]>;
  /** The change already waiting on a numbered fact, where the model was shown it: an answer revises that one. */
  revisable: ReadonlyMap<string, ReadonlyMap<number, Proposal>>;
  provenance: Provenance;
}

/** One change to make. Its numbers are those of the facts as they were read before the model was asked. */
interface Planned {
  subject: string;
  operation: FactOperation;
  /** Where what it writes came from and who may read it: this conversation, and any kept fact whose words it holds. */
  provenance: Provenance;
}

export interface FactsPlan {
  changes: Planned[];
  /** The facts it came back to and said nothing new of, by their numbers in `facts`: a plan among them still holds. */
  still: PassAnswer["still"];
  dropped: number;
  /** Each subject's facts as they were compared, by the numbers the changes go by. */
  facts: ReadonlyMap<string, readonly Fact[]>;
}

/** What one conversation's facts came to: kept, proposed, and passed over. */
export interface Applied {
  applied: number;
  proposed: number;
  dropped: number;
}

/** What a kept fact says as things stand: its waiting change's words where one waits, which an answer writes on top of. */
const wordsOf = (fact: PromptFact): string => (fact.waiting?.op === "update" ? fact.waiting.text : fact.text);

/** The changes that wait on one person's facts, by their numbers. */
type Waiting = ReadonlyMap<number, Proposal> | undefined;

/** The change whose words were read in a kept fact's place (`wordsOf`): they have conversations and readers of their own. */
const changeRead = (fact: PromptFact, waiting: Waiting): Proposal | undefined => (fact.waiting?.op === "update" ? waiting?.get(fact.n) : undefined);

/** Whether what was read of a kept fact is kept to direct chats, by the fact itself or by the change that waits on it. */
const inDirectChats = (fact: PromptFact, waiting: Waiting): boolean => Boolean(fact.readers?.direct || changeRead(fact, waiting)?.provenance.readers.direct);

/**
 * The kept facts something with these readers may be compared with: read by the same people in the same places. In a
 * direct chat also what its person kept to their direct chats, which what comes of it is kept to as well: told again in
 * passing, it would otherwise stand a second time without the mark, and be read in groups.
 */
function comparable(subject: string, facts: readonly PromptFact[], { readers }: Provenance): PromptFact[] {
  const kept = readers.chat === undefined ? { readers: { ...readers, direct: true as const } } : null;
  return facts.filter((fact) => readTogether(subject, fact, { readers }) || (kept !== null && readTogether(subject, fact, kept)));
}

/**
 * The kept fact an addition tells again in nearly the same words, and what it comes to: `known`, nothing it does not say
 * already; `longer`, all of it and something besides, which replaces it; `changed`, a few words of it say something
 * else. "Born on 13 March" is one digit from "born on 3 March", and which of the two holds is asked (`weigh.ts`).
 */
function retold(text: string, among: readonly PromptFact[]): { fact: PromptFact; is: "known" | "longer" | "changed" } | null {
  let closest: { fact: PromptFact; overlap: number } | null = null;
  for (const fact of among) {
    const overlap = likeness(fact.text, text);
    if (overlap >= SAME_FACT && (!closest || overlap > closest.overlap)) closest = { fact, overlap };
  }
  if (!closest) return null;
  const { fact, overlap } = closest;
  if (overlap >= KNOWN && !saysMore(text, fact.text)) return { fact, is: "known" };
  const kept = wordSet(fact.text);
  return { fact, is: sharedWords(kept, wordSet(text)) === kept.size ? "longer" : "changed" };
}

/** A fact about to be written, with the kept ones it may be compared with and those it came near to. */
interface Wanted extends PassFact {
  provenance: Provenance;
  /** The kept fact it rewrites or removes, which may be read by more people than what is written. */
  target?: PromptFact;
  /** For an addition: a kept fact in nearly its words, whose place it takes where the model does not say what the two are. */
  again?: PromptFact;
  among: PromptFact[];
  near: PromptFact[];
}

/** The heading a fact is written under. */
const headingOf = ({ operation, target }: Wanted): string => (operation.op === "add" ? operation.section : (target?.section ?? ""));

/** What is to be done with the facts of one conversation's answer. Writes nothing. */
export async function planFacts(deps: PassDeps, episode: Episode, parsed: PassAnswer, context: PassContext): Promise<FactsPlan> {
  const facts = new Map<string, readonly PromptFact[]>(context.visible);
  /** Someone who did not take part: nothing of theirs was shown, and what this chat may read of them is compared here. */
  const known = async (subject: string) => {
    if (!facts.has(subject)) facts.set(subject, (await profileFacts(deps.vault, subject)).filter((fact) => canSeeFact(fact, subject, context.audience)));
    return facts.get(subject)!;
  };
  let dropped = 0;
  const still = parsed.still.filter(({ subject, n }) => context.visible.get(subject)?.some((fact) => fact.n === n));
  const wanted: Wanted[] = [];
  const want = async (said: PassFact) => {
    // A number is only meaningful if the model was shown that fact.
    const { n } = { n: undefined, ...said.operation };
    if (n !== undefined && !context.visible.get(said.subject)?.some((fact) => fact.n === n)) {
      dropped += 1;
      return;
    }
    const all = await known(said.subject);
    const numbered = all.find((fact) => fact.n === n);
    const among = comparable(said.subject, all, keptOn(context.provenance, numbered));
    const one = { ...said, provenance: context.provenance, among, near: [] };
    const before = said.operation.op === "add" ? retold(said.operation.text, among) : null;
    if (before?.is === "known") {
      dropped += 1;
      still.push({ subject: said.subject, n: before.fact.n });
    } else if (before?.is === "longer" && said.operation.op === "add") wanted.push({ ...one, operation: { op: "update", n: before.fact.n, text: said.operation.text }, target: before.fact });
    else wanted.push({ ...one, ...(numbered ? { target: numbered } : {}), ...(before ? { again: before.fact } : {}) });
  };

  const added = new Map<string, number>();
  for (const said of parsed.facts) {
    const count = (added.get(said.subject) ?? 0) + (said.operation.op === "add" ? 1 : 0);
    added.set(said.subject, count);
    if (factsModeFor(deps.config, said.subject) === "off" || (said.operation.op === "add" && count > ADDS_PER_PERSON)) dropped += 1;
    else await want(said);
  }
  /**
   * Shared knowledge is read by every agent in every chat and waits for a person, so what reaches
   * Proposals has to be worth that — and nothing at all unless `propose_shared` is on: nothing from small talk or a question answered (importance 1-2),
   * nothing already known, at most a couple per conversation.
   */
  const sharedWorthIt = deps.config.memory.proposeShared && parsed.importance >= SHARED_MIN_IMPORTANCE ? parsed.shared.slice(0, SHARED_PER_EPISODE) : [];
  dropped += parsed.shared.length - sharedWorthIt.length;
  for (const said of sharedWorthIt) await want(said);

  const verdicts = await weighed(deps, episode, parsed.summary, wanted, context.revisable);
  for (const [{ subject }, pairs] of verdicts) for (const { fact, verdict } of pairs) if (verdict?.is === "same") still.push({ subject, n: fact.n });
  const taken: Taken = new Map();
  // What the answer itself rewrites or removes, first: what a verdict would do to the same fact comes after it.
  for (const { subject, operation } of wanted) if (operation.op !== "add") taken.set(`${subject} ${operation.n}`, "said");
  const changes = wanted.flatMap((one): Planned[] => {
    const planned = settled(one, verdicts.get(one) ?? [], taken, context.revisable.get(one.subject));
    if (!planned.length) dropped += 1;
    return planned;
  });
  return { changes, still, dropped, facts };
}

/** The kept facts this answer already changes, and how: the answer's own word, or the verdict that did. */
type Taken = Map<string, "said" | Verdict["is"]>;

/** A kept fact beside a new one, and what the model called the two. None where it was not asked, or its answer was no use. */
interface Weighed {
  fact: PromptFact;
  verdict?: Verdict;
}

/** What each fact about to be written is to those near it: one question for the conversation, and none with nothing near. */
async function weighed(deps: PassDeps, episode: Episode, summary: string, wanted: readonly Wanted[], revisable: PassContext["revisable"]): Promise<Map<Wanted, Weighed[]>> {
  const changed = new Set(wanted.flatMap(({ subject, operation }) => (operation.op === "add" ? [] : [`${subject} ${operation.n}`])));
  const told = wanted.flatMap((one) => ("text" in one.operation ? [{ one, text: one.operation.text }] : []));
  const nearest = await nearestTo(
    deps,
    told.map(({ one, text }) => ({
      subject: one.subject,
      section: headingOf(one),
      text,
      ...(one.closest ? { closest: one.closest } : {}),
      // Not what this same answer rewrites or removes: those words are going.
      among: one.among.filter((fact) => !changed.has(`${one.subject} ${fact.n}`)),
    })),
  );
  told.forEach(({ one }, i) => {
    // What a rewritten fact was in doubt with is weighed again, near or not: the new words may settle it.
    const doubted = one.target ? inDoubtWith(one.subject, one.target, one.among) : [];
    const first = [...doubted, ...(one.again ? [one.again] : [])].filter((fact) => !changed.has(`${one.subject} ${fact.n}`));
    one.near = [...new Set([...first, ...(nearest[i] as PromptFact[])])];
  });

  // Each new fact's nearest, then each one's second: a cap that falls on the first fact alone would leave the last unread.
  const pairs = [0, 1, 2, 3].flatMap((rank) => told.flatMap(({ one, text }) => (one.near[rank] ? [{ one, text, fact: one.near[rank] }] : []))).slice(0, PAIRS);
  const out = new Map<Wanted, Weighed[]>();
  if (pairs.length === 0) return out;
  // How few read what a pair holds: everyone what is shared, then who was in this conversation, then their direct chats alone.
  const few = pairs.map(({ one: { subject, target }, fact }) =>
    subject === SHARED ? 0 : [fact, ...(target ? [target] : [])].some((kept) => inDirectChats(kept, revisable.get(subject))) ? 2 : 1,
  );
  const asked = pairs.map(({ one, text, fact }, i): NearPair => {
    const day = fact.still ?? episodeDay(fact.source);
    return {
      about: one.subject === SHARED ? "everyone here (shared)" : nameOf(deps.config.people, one.subject),
      told: { section: headingOf(one), text, day: episode.day },
      kept: { section: fact.section, text: wordsOf(fact), ...(day ? { day } : {}) },
      ownWords: few[i] === Math.max(...few),
    };
  });
  const answer = await deps.ask(episode.agents[0] ?? "", weighPrompt({ today: localTime(deps.now(), deps.timeZone).day, summary, pairs: asked }));
  parseVerdicts(answer, asked).forEach((verdict, i) => {
    const { one, fact } = pairs[i]!;
    out.set(one, [...(out.get(one) ?? []), { fact, ...(verdict ? { verdict } : {}) }]);
  });
  return out;
}

/**
 * One fact about to be written, as the changes its verdicts come to; none when it says nothing new.
 *
 * The same as a kept one: that one is rewritten, or left where it says it all already. In a kept one's place: that one
 * is rewritten, and any other it is over goes. In doubt with one: both stay, each marked with the other. With no
 * verdict, it is written as the model that filed the conversation wrote it, over the kept one it has nearly the words
 * of. A kept fact is changed once: a second new one that says the same as it is nothing new either, and one that also
 * came in its place stands by itself.
 */
function settled(one: Wanted, weighed: readonly Weighed[], taken: Taken, waiting: Waiting): Planned[] {
  const { subject, operation, target, again } = one;
  if (operation.op === "remove") return [{ subject, operation, provenance: one.provenance }];
  const key = (fact: Fact) => `${subject} ${fact.n}`;
  const as = (is: Verdict["is"]) => weighed.filter((pair) => pair.verdict?.is === is);
  if (!target && as("same").some((pair) => taken.get(key(pair.fact)) === "same")) return [];

  const unsaid = again && !weighed.some((pair) => pair.fact === again && pair.verdict) ? again : undefined;
  if (unsaid && taken.has(key(unsaid))) return [];

  const free = (pair: Weighed) => !taken.has(key(pair.fact));
  const over = as("newer").filter(free);
  const joined = as("same").find(free) ?? over[0];
  // A doubt the model gave no answer about is still one.
  const doubted = [...as("unclear"), ...weighed.filter((pair) => !pair.verdict && target && inDoubtWith(subject, target, [pair.fact]).length)].find(free)?.fact;
  const text = joined?.verdict && "text" in joined.verdict ? joined.verdict.text : operation.text;
  const line = target ?? joined?.fact ?? unsaid;
  if (joined?.verdict) taken.set(key(joined.fact), joined.verdict.is);
  else if (line === unsaid && unsaid) taken.set(key(unsaid), "newer");
  for (const pair of over) taken.set(key(pair.fact), "newer");
  const gone = [...new Set([...(target && joined ? [joined.fact] : []), ...over.map((pair) => pair.fact)])].filter((fact) => fact !== line);
  const removed = gone.map((fact): Planned => ({ subject, operation: { op: "remove", n: fact.n }, provenance: one.provenance }));

  const nothingToMark = !doubted || (line !== undefined && inDoubtWith(subject, line, [doubted]).length > 0);
  if (!target && line && text === wordsOf(line) && nothingToMark) return removed;
  // Words of a kept fact in the new line: the conversations that taught them stay named on it, so deleting one takes it.
  const change = joined && changeRead(joined.fact, waiting);
  const older = joined && text !== operation.text ? [...sourcesOf(joined.fact), ...(change ? writtenFrom(change) : [])] : [];
  // What is written beside a fact kept to direct chats, or with its words, or in its place, is kept to them too.
  const inDirect = doubted?.readers?.direct || [...(line ? [line] : []), ...gone].some((fact) => inDirectChats(fact, waiting));
  const direct = inDirect ? { readers: { ...one.provenance.readers, direct: true as const } } : {};
  const provenance: Provenance = { ...one.provenance, ...direct, ...(older.length ? { older } : {}) };
  const against = doubted ? { against: doubted.n } : {};
  const written: FactOperation = line ? { op: "update", n: line.n, text, ...against } : { op: "add", section: operation.op === "add" ? operation.section : "", text, ...against };
  return [{ subject, operation: written, provenance }, ...removed];
}

/** Write the plan, the conversation's lock held: each person's facts at once, or as proposals where somebody decides. */
export async function applyPlan(deps: PassDeps, episode: Episode, plan: FactsPlan, context: PassContext): Promise<Applied> {
  const out: Applied = { applied: 0, proposed: 0, dropped: plan.dropped };
  const app = writtenByApp(episode.chat);
  const atOnce = new Map<string, Planned[]>();
  for (const change of plan.changes) {
    const mode: FactsMode = factsModeFor(deps.config, change.subject);
    const why = change.subject === SHARED ? "shared" : app ? "app" : mode === "ask" ? "review" : null;
    if (!why) atOnce.set(change.subject, [...(atOnce.get(change.subject) ?? []), change]);
    else if (await proposed(deps, episode, change, why, plan, context)) out.proposed += 1;
    else out.dropped += 1;
  }

  for (const [subject, changes] of atOnce) {
    // One edit per profile, the way every other writer makes one. An operation the file no longer fits is dropped, never forced.
    const before = plan.facts.get(subject) ?? [];
    const stamps = new Map<FactOperation | undefined, Provenance>();
    const written = await editProfile(deps, subject, {
      operations: (facts) => {
        const now = numbersNow(before, facts.filter((fact) => canSeeFact(fact, subject, context.audience)));
        return changes.flatMap(({ operation, provenance }): FactOperation[] => {
          const found = onFactsNow(operation, now);
          if (found) stamps.set(found, provenance);
          return found ? [found] : [];
        });
      },
      provenance: (replaced, operation) => keptOn(stamps.get(operation) ?? context.provenance, replaced),
      cause: "pass",
      secondhand: !episode.people.includes(subject),
      name: nameOf(deps.config.people, subject),
    });
    out.applied += written.applied;
    out.dropped += changes.length - written.applied;
  }

  // Not on an app's word: it is not its person who still has the plan.
  for (const { subject, n } of app ? [] : plan.still) {
    const fact = plan.facts.get(subject)?.find((kept) => kept.n === n);
    if (fact && factsModeFor(deps.config, subject) !== "off") await markStill(deps, subject, fact, episode.day, { keepVersion: false });
  }
  return out;
}

/** A change to a numbered fact names it by the words the model read, never by a line of the file as it is by now. */
async function proposed(deps: PassDeps, episode: Episode, change: Planned, why: Proposal["why"], plan: FactsPlan, context: PassContext): Promise<boolean> {
  const { subject, provenance } = change;
  const facts = plan.facts.get(subject) ?? [];
  const { against, ...operation } = { against: undefined, ...change.operation };
  const was = operation.op === "add" ? undefined : facts.find((fact) => fact.n === operation.n);
  if (operation.op !== "add" && !was) return false;
  const beside = operation.op === "add" ? facts.find((fact) => fact.n === against) : undefined;
  const revises = operation.op === "add" ? undefined : context.revisable.get(subject)?.get(operation.n);
  const proposal = { episode: episode.id, subject, operation, ...(was ? { current: was.text } : {}), ...(beside ? { against: beside.text } : {}), provenance, why };
  return (await propose(deps.vault, proposal, deps.now(), revises)) !== null;
}

/** What each number read before the model was asked is by now: the facts may have moved, or gone. */
function numbersNow(before: readonly Fact[], now: readonly Fact[]): (n: number) => number | undefined {
  return (n) => {
    const was = before.find((fact) => fact.n === n);
    return was && findFact(now, was)?.n;
  };
}

/** An operation on the facts as they are now, or null when the one it changes is gone. */
function onFactsNow(operation: FactOperation, now: (n: number) => number | undefined): FactOperation | null {
  if (operation.op === "remove") {
    const n = now(operation.n);
    return n ? { op: "remove", n } : null;
  }
  const { against, ...rest } = operation;
  const beside = against ? now(against) : undefined;
  const marked = beside ? { against: beside } : {};
  if (rest.op === "add") return { ...rest, ...marked };
  const n = now(rest.n);
  return n ? { ...rest, n, ...marked } : null;
}
