/**
 * Forgetting a person — `docs/SPEC.md` §12.2. Two modes, one shared core.
 *
 * Both delete: the person's profile and its history; every episode they took part in, with its
 * archive copy, vectors and the facts it sourced; `mentions` of them elsewhere; proposals about them.
 * What others said about them elsewhere, in facts too, is `forget-facts.ts`'s.
 *
 * They differ on the other episodes that talk about the person:
 *
 * - **anonymize**: their name, aliases and key become `[forgotten]` in summaries and kept transcripts.
 *   Instant, no model — and honest in the UI: the information itself stays.
 * - **forget**: each such summary is rewritten by a model without the person, then checked: if a
 *   name or alias still appears, the summary is anonymized as well and the episode is reported for a
 *   person to look at. A model may answer that the episode is about nobody else, and then the episode
 *   is deleted instead. Transcripts are verbatim records and are anonymized, not rewritten.
 *
 * A name of theirs that is an ordinary word here goes only where it is written as a name (`ordinaryWords`), and the
 * conversations that still hold the word are counted for whoever asked.
 *
 * Neither can be undone, so nothing is kept where Undo or a person could find it again: no version of
 * any profile in `.history` holds what their conversations taught (`deleteEpisodes`), their own profile's
 * versions go with it, Recent changes loses the changes about them and those their conversations made,
 * Gave up loses those conversations, their vectors go, and a day hub is drawn again wherever a summary
 * changed. What stays is outside memory: the weekly vault snapshots, until `[daemon] backup_keep` rotates
 * them out, and the turn log, until `session_days`.
 */

import { gunzipText, gzipText, readFileBytes, writeFileAtomic } from "@nouride/runtime";
import { readEpisode } from "./episodes.ts";
import { forgetInFacts, forgetInProposals } from "./forget-facts.ts";
import { anonymize, asWritten, mentionsAny, namesOf, namesThem, ordinaryWords, withoutThem, type ForgetMode, type Names, type Rewrite, type Weighed } from "./forget-names.ts";
import { deleteEpisodes, refreshDays } from "./maintain.ts";
import type { MemoryIndexPort } from "./memory-index.store.ts";
import type { MemoryMessagesPort } from "./memory-messages.store.ts";
import { identityOf } from "./people.ts";
import { idsOf } from "@/modules/people/match.ts";
import type { Person } from "@nouride/shared";
import type { MemoryStatePort } from "./memory-state.store.ts";
import type { MemoryVectorPort } from "./memory-vectors.store.ts";
import { ftsDoc, ftsExact } from "./terms.ts";
import type { Vault } from "./vault.ts";
import { changeEpisode, removeProfile } from "./write.ts";

export interface ForgetReport {
  episodesDeleted: number;
  factsRemoved: number;
  /** Other people's facts that named them and now do not; and those left, which hold the name in small letters alone. */
  factsChanged: number;
  factsLeft: number;
  /** Other people's conversations that hold the name in small letters, where it is an ordinary word: left so. */
  episodesLeft: number;
  summariesRewritten: number;
  summariesAnonymized: number;
  /** Episodes where the name was still there after a rewrite — anonymized, and left for a person to read. */
  flagged: string[];
  /** Episodes whose archived transcript could not be read, and so still says what it said, their name included. */
  unreadable: string[];
  proposals: number;
}

export interface ForgetDeps {
  vault: Vault;
  index: MemoryIndexPort;
  /** The archive: their words go with their conversations, and their names are taken out of everyone else's. */
  messages: Pick<MemoryMessagesPort, "deleteEpisodes" | "deleteIds" | "matching" | "get" | "ofEpisode" | "outsideEpisodes" | "rewrite">;
  config: { people: readonly Person[] };
  /** What memory records beside its files: the changes feed and the pass's failed attempts. */
  state: Pick<MemoryStatePort, "forget" | "recordChanges" | "scrubChanges">;
  vectors?: MemoryVectorPort;
  now: () => number;
  rewrite?: Rewrite;
}

/**
 * The archive copy of an episode, with the same names replaced; false when there is one and it cannot be
 * read. A corrupt archive threw here, half way through, with the person's profile and episodes already
 * gone and the rest of the forget — other summaries, proposals — never reached.
 */
async function scrubArchive(vault: Vault, id: string, names: Names): Promise<boolean> {
  const file = vault.archive(id);
  let bytes: Uint8Array;
  try {
    bytes = await readFileBytes(file);
  } catch {
    return true;
  }
  let text: string;
  try {
    text = gunzipText(bytes);
  } catch {
    return false;
  }
  await writeFileAtomic(file, gzipText(anonymize(text, names)));
  return true;
}

/**
 * The archive's talk in no episode: what they said there goes, as their conversations did, and their names where
 * someone else said them become `[forgotten]`. A forget cuts every chat first, so this is the talk still being answered
 * and the talk no agent was part of.
 */
function forgetInTheArchive(deps: Pick<ForgetDeps, "messages" | "config">, key: string, names: Names, match: ReturnType<typeof ftsExact>): void {
  const outside = deps.messages.outsideEpisodes();
  deps.messages.deleteIds(outside.filter((row) => !row.agent && identityOf(deps.config.people, { gatewayId: row.gateway, senderId: row.sender }) === key).map((row) => row.id));
  for (const id of match ? deps.messages.matching(match) : []) {
    const row = deps.messages.get(id);
    if (!row || row.episode || !namesThem(row.text, names)) continue;
    const text = anonymize(row.text, names);
    deps.messages.rewrite(id, text, ftsDoc({ body: text }));
  }
}

/**
 * The conversations of others that hold a name of theirs, for `ordinaryWords`: about them where the model that summarized
 * one tagged them, or named them in its summary, which is English and gives a name its capital. One no model has read
 * says nothing either way.
 */
async function* weighed(deps: Pick<ForgetDeps, "vault" | "messages">, key: string, names: Names, ids: Iterable<string>): AsyncGenerator<Weighed> {
  for (const id of ids) {
    const episode = await readEpisode(deps.vault, id);
    if (!episode?.summary) continue;
    yield { about: episode.mentions.includes(key) || namesThem(episode.summary, asWritten(names)), said: [episode.transcript, ...deps.messages.ofEpisode(id).map((row) => row.text)] };
  }
}

/**
 * Every identity a conversation of theirs may be filed under: their key, and each account People has for them. One cut
 * before they were in People, or before that account was theirs, names the account they wrote from (`identityOf`) for
 * good: looked for by the key alone it stayed, whole, after the person had been forgotten.
 */
function identitiesOf(people: readonly Person[], key: string): string[] {
  const entry = people.find((person) => person.key === key);
  return [key, ...(entry ? idsOf(entry) : [])];
}

export async function forgetPerson(deps: ForgetDeps, person: { key: string; name: string; aliases?: string[] }, mode: ForgetMode): Promise<ForgetReport> {
  const names = namesOf(person.key, person.name, person.aliases);
  const theirIds = identitiesOf(deps.config.people, person.key);
  const report: ForgetReport = { episodesDeleted: 0, factsRemoved: 0, factsChanged: 0, factsLeft: 0, episodesLeft: 0, summariesRewritten: 0, summariesAnonymized: 0, flagged: [], unreadable: [], proposals: 0 };

  // Their own conversations first, with everything those sourced; the others that name them as a mention, for below.
  const theirs: string[] = [];
  const named = new Set<string>();
  for (const page of deps.index.pages({ people: theirIds })) {
    for (const episode of page) {
      if (episode.participants.some((who) => theirIds.includes(who))) theirs.push(episode.id);
      else named.add(episode.id);
    }
  }
  const deleted = await deleteEpisodes(deps, theirs);
  report.episodesDeleted += deleted.episodes;
  report.factsRemoved += deleted.facts;
  report.proposals += deleted.proposals;

  // Their profile, every earlier version of it, its facts' vectors, and the changes recorded about them.
  deps.vectors?.remove(deps.index.facts([person.key]).map((fact) => fact.id));
  await removeProfile(deps, person.key);
  deps.state.forget({ subject: person.key });

  // Everyone else's conversations that talk about them: tagged as a mention, or naming them in words.
  // Their names as written, whole: each candidate is still confirmed against its text below.
  const match = ftsExact(names.whole.join(" "));
  for (const item of match ? deps.index.matching(match) : []) if (!item.startsWith("fact:")) named.add(item);
  // And by the archive's words: a compacted episode's transcript is in no index but the archive's.
  for (const id of match ? deps.messages.matching(match) : []) {
    const episode = deps.messages.get(id)?.episode;
    if (episode) named.add(episode);
  }
  const spelled = asWritten(names, await ordinaryWords(names, weighed(deps, person.key, names, named)));
  const toDelete: string[] = [];
  // Days whose hub lists a summary changed here: a hub copies each episode's summary, and drawn before, it
  // went on naming them in a folder built to be opened as a graph.
  const days = new Set<string>();
  for (const id of named) {
    const episode = await readEpisode(deps.vault, id);
    if (!episode) continue;
    const rows = deps.messages.ofEpisode(id);
    const said = [episode.transcript, ...rows.map((row) => row.text)];
    const tied = episode.mentions.includes(person.key) || [episode.summary ?? "", ...said].some((text) => namesThem(text, spelled));
    const inSummary = tied && mentionsAny(episode.summary ?? "", spelled);
    const outcome = inSummary ? await withoutThem("summary", episode.summary ?? "", spelled, mode, deps.rewrite) : null;
    if (outcome?.delete) {
      toDelete.push(id);
      continue;
    }
    if ([outcome?.text ?? episode.summary ?? "", ...said].some((text) => namesThem(anonymize(text, spelled), names))) report.episodesLeft += 1;
    if (!tied) continue;
    let archived = true;
    await changeEpisode(deps, id, async (current) => {
      // Its archive copy with it, under the same lock: a delete meanwhile takes both, or finds both scrubbed.
      archived = await scrubArchive(deps.vault, id, spelled);
      return {
        ...current,
        mentions: current.mentions.filter((key) => key !== person.key),
        ...(outcome?.text !== undefined ? { summary: outcome.text } : {}),
        transcript: anonymize(current.transcript, spelled),
      };
    });
    if (outcome) {
      days.add(episode.day);
      // Made from the summary as it named them; the next catch-up makes it again from the summary as it is.
      deps.vectors?.remove([id]);
    }
    // Its words in the archive, as its transcript's: anonymized, never rewritten.
    for (const row of rows) if (mentionsAny(row.text, spelled)) deps.messages.rewrite(row.id, anonymize(row.text, spelled), ftsDoc({ body: anonymize(row.text, spelled) }));
    if (!archived) report.unreadable.push(id);
    if (outcome?.rewritten) report.summariesRewritten += 1;
    else if (outcome) report.summariesAnonymized += 1;
    if (outcome?.flagged) report.flagged.push(id);
  }
  const extra = await deleteEpisodes(deps, toDelete);
  report.episodesDeleted += extra.episodes;
  report.factsRemoved += extra.facts;
  report.proposals += extra.proposals;
  await refreshDays(deps.vault, deps.index, days);
  forgetInTheArchive(deps, person.key, spelled, match);

  const facts = await forgetInFacts(deps, person.key, names, mode);
  report.factsRemoved += facts.removed;
  report.factsChanged = facts.changed;
  report.factsLeft = facts.left;
  report.proposals += await forgetInProposals(deps, person.key, names, mode);
  return report;
}
