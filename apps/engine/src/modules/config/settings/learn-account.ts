/**
 * Somebody in People writing from an id nobody wrote down for them: it is added to their entry.
 *
 * A household knows a person by a phone number or a username. A message carries what the platform names its sender by:
 * WhatsApp a hidden id for most people, Telegram and Discord an account in digits, each with what people know beside it
 * (`MessageEnvelope.senderAlso`). Everything kept of somebody is under the id they wrote from: their messages, their
 * automations, what memory has of them. So that is the id their entry has to hold, and whoever runs the install has no
 * way to know it.
 *
 * A username is used up by this. Whoever writes under it first is the person, and from then on their id is: a platform
 * gives a name somebody let go to whoever asks for it, who would be that person to every agent. Nor is one learned from
 * somebody only an open agent lets in, where anybody who took the name can write. A phone number that changed hands
 * comes with another hidden id, so each number has one, and one more is somebody else.
 */

import { createLogger, isAppChat, type MessageEnvelope, type Person } from "@nouride/shared";
import { idFormsFor, idsOf } from "@/modules/people/match.ts";
import { holdingConfigFile } from "./file.ts";
import { ownerUnknown, peopleNow, savePersonHeld, type PeopleWriteDeps, type SavedPerson } from "./people.ts";

const log = createLogger("people");

/** What a message says of who sent it. */
type Writing = Pick<MessageEnvelope, "gatewayId" | "senderId" | "senderAlso" | "senderIsBot">;

/** What is written before an account's own part and after it: the same for every phone number, hidden id, username or account in digits. */
const kindOf = (id: string): string => id.replace(/:(@?)[^@]*/, ":$1");

/** A username, which a platform hands on once it is let go: no id. */
const isUsername = (id: string): boolean => kindOf(id).endsWith(":@");

/**
 * Whose entry this message adds an id to, and the accounts they then have, or null: nobody's it names, two people's,
 * or everything known already. Also where whoever wrote may be somebody else who was given the number or the name
 * since: each of theirs has its own id by now, or it is a name and an open agent's `stranger` says it.
 */
export function accountToLearn(people: readonly Person[], from: Writing, stranger = false): { person: Person; ids: string[] } | null {
  if (from.senderIsBot || isAppChat(from) || !from.senderAlso?.length) return null;
  const account = (senderId: string) => idFormsFor({ gatewayId: from.gatewayId, senderId }).at(-1)!;
  const own = account(from.senderId);
  const also = from.senderAlso.map(account);
  const named = people.filter((person) => idsOf(person).some((id) => id === own || also.includes(id)));
  const [person] = named;
  if (!person || named.length > 1) return null;
  const held = idsOf(person);
  const by = also.find((id) => held.includes(id));
  if (by && stranger && isUsername(by)) return null;
  const ofKind = (id: string) => held.filter((one) => kindOf(one) === kindOf(id)).length;
  if (by && !held.includes(own) && ofKind(own) >= ofKind(by)) return null;
  const ids = held.filter((id) => !(isUsername(id) && also.includes(id)));
  if (!ids.includes(own)) ids.push(own);
  return ids.length === held.length && ids.every((id, at) => id === held[at]) ? null : { person, ids };
}

/**
 * Told every message of somebody let in. The running copy says it at once, so the turn this message begins knows who
 * is writing; their file is written beside it, from what the file says by then.
 */
export function learnAccounts(deps: PeopleWriteDeps): (from: Writing, stranger: boolean) => void {
  return (from, stranger) => {
    const learnt = accountToLearn(deps.config.people, from, stranger);
    if (!learnt) return;
    const { key } = learnt.person;
    learnt.person.ids = learnt.ids;
    void write(deps, from).then(
      (saved) => saved.ok || log.warn("an account somebody in People writes from is known until a restart: it could not be written", { person: key, error: saved.error }),
      (err) => log.warn("an account somebody in People writes from is known until a restart: it could not be written", { person: key, error: err instanceof Error ? err.message : String(err) }),
    );
  };
}

function write(deps: PeopleWriteDeps, from: Writing): Promise<SavedPerson | { ok: true }> {
  return holdingConfigFile(deps, async (file) => {
    const { people, unread } = peopleNow(deps);
    const learnt = accountToLearn(people, from);
    if (!learnt) return { ok: true };
    const doubt = ownerUnknown(learnt.ids, people, unread);
    if (doubt) return { ok: false, field: "ids", error: doubt };
    return savePersonHeld(deps, file, { person: { key: learnt.person.key, name: learnt.person.name, ids: learnt.ids }, actor: "nouride" });
  });
}
