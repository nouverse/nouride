/**
 * What others said about a forgotten person, outside their conversations (`forget.ts`): facts on other people's
 * profiles and in `shared.md`, every kept version of those, what Recent changes quotes of them, and what still waits
 * to be approved. A list of readers that holds their key stays: it says who else may read, nothing about them.
 */

import { listDir, readTextFileIfExists } from "@nouride/runtime";
import { anonymize, asWritten, namesThem, withoutThem, type ForgetMode, type Names, type Rewrite, type Scrubbed } from "./forget-names.ts";
import { factId } from "./index-sync.ts";
import type { MemoryStatePort } from "./memory-state.store.ts";
import type { MemoryVectorPort } from "./memory-vectors.store.ts";
import { factsOf, readProfile, rewriteFacts, rewriteProse, writeProfile } from "./profile.ts";
import { denyProposal, listProposals, rewriteProposal } from "./proposals.ts";
import { isSegment, SHARED, subjectFile } from "./vault.ts";
import { rewriteProfile, scrubVersions, type ProfileWrites } from "./write.ts";

export interface FactForget extends Omit<ProfileWrites, "state"> {
  state: Pick<MemoryStatePort, "recordChanges" | "scrubChanges">;
  vectors?: MemoryVectorPort;
  rewrite?: Rewrite;
}

/** The text with their names replaced, when it is about them. */
const hidden = (text: string, names: Names): string => (namesThem(text, names) ? anonymize(text, names) : text);

/**
 * A profile's text without them: each fact that names them as `scrubbed` has it, one it does not know with their names
 * replaced, and the same for every other line. As it was when nothing names them.
 */
function withoutInText(text: string, names: Names, scrubbed: ReadonlyMap<string, Scrubbed>): { text: string; removed: number; changed: number } {
  const profile = readProfile(text);
  const changes = new Map(
    factsOf(profile.body)
      .filter((fact) => namesThem(fact.text, names))
      .map((fact) => {
        const outcome = scrubbed.get(fact.text);
        return [fact.n, outcome?.delete ? null : { ...fact, text: outcome?.text ?? anonymize(fact.text, names) }] as const;
      }),
  );
  const body = rewriteProse(changes.size ? rewriteFacts(profile.body, changes) : profile.body, (line) => hidden(line, names));
  if (body === profile.body) return { text, removed: 0, changed: 0 };
  const removed = [...changes.values()].filter((fact) => fact === null).length;
  return { text: writeProfile({ front: profile.front, body }), removed, changed: changes.size - removed };
}

/** What became of other people's facts. `left`: those that hold the name in small letters alone, as a word is written. */
export interface FactsForgotten {
  removed: number;
  changed: number;
  left: number;
}

/** Take them out of every profile but their own, and of `shared.md`. */
export async function forgetInFacts(deps: FactForget, key: string, anyCase: Names, mode: ForgetMode): Promise<FactsForgotten> {
  const names = asWritten(anyCase);
  // A profile is named by a key. Another file in there, a sync's conflict copy or a note somebody keeps, is none of memory's.
  const others = listDir(deps.vault.peopleDir)
    .filter((entry) => !entry.isDirectory && entry.name.endsWith(".md"))
    .map((entry) => entry.name.slice(0, -3))
    .filter((name) => name !== key && isSegment(name));
  const done: FactsForgotten = { removed: 0, changed: 0, left: 0 };
  for (const subject of [...others, SHARED]) {
    const file = subjectFile(deps.vault, subject);
    const facts = factsOf(readProfile((await readTextFileIfExists(file)) ?? "").body).filter((fact) => namesThem(fact.text, names));
    // The models are asked outside the file's lock, and each answer is put back by the words it was asked about.
    const scrubbed = new Map<string, Scrubbed>();
    for (const fact of facts) scrubbed.set(fact.text, await withoutThem("fact", fact.text, names, mode, deps.rewrite));
    // No version kept, and the versions before are only ever given the names' replacement: none goes to a model.
    await rewriteProfile(deps, subject, (existing) => {
      const next = withoutInText(existing, names, scrubbed);
      done.removed += next.removed;
      done.changed += next.changed;
      done.left += factsOf(readProfile(next.text).body).filter((fact) => namesThem(fact.text, anyCase)).length;
      return { text: next.text };
    }, { keepVersion: false });
    await scrubVersions(deps.vault, file, (text) => withoutInText(text, names, new Map()).text);
    deps.vectors?.remove(facts.map((fact) => factId(subject, fact.text)));
  }
  // A rewritten fact's change still says what it said: with a forget it goes, otherwise the name in it does.
  // `tags` is the subject of the weekly tidy's line.
  deps.state.scrubChanges([...others, SHARED, "tags"], (text) => namesThem(text, names), mode === "forget" ? null : (text) => hidden(text, names));
  return done;
}

/**
 * Proposals about them go. One about someone else that names them would write the name once approved: dropped with a
 * forget, and otherwise given `[forgotten]`, in the fact it names too, which now reads so. How many were dropped.
 */
export async function forgetInProposals(deps: Pick<FactForget, "vault">, key: string, anyCase: Names, mode: ForgetMode): Promise<number> {
  const names = asWritten(anyCase);
  let dropped = 0;
  for (const proposal of await listProposals(deps.vault)) {
    const { operation, current, against } = proposal;
    const said = [current ?? "", against ?? "", ...(operation.op === "remove" ? [] : [operation.text]), ...(operation.op === "add" ? [operation.section] : [])];
    const namesThese = said.some((text) => namesThem(text, names));
    if (proposal.subject === key || (namesThese && mode === "forget")) {
      if ((await denyProposal(deps.vault, proposal.id)).status === "denied") dropped += 1;
    } else if (namesThese) {
      await rewriteProposal(deps.vault, proposal.id, (waiting) => ({
        ...waiting,
        ...(waiting.current !== undefined ? { current: hidden(waiting.current, names) } : {}),
        ...(waiting.against !== undefined ? { against: hidden(waiting.against, names) } : {}),
        operation:
          waiting.operation.op === "add"
            ? { ...waiting.operation, section: hidden(waiting.operation.section, names), text: hidden(waiting.operation.text, names) }
            : waiting.operation.op === "update"
              ? { ...waiting.operation, text: hidden(waiting.operation.text, names) }
              : waiting.operation,
      }));
    }
  }
  return dropped;
}
