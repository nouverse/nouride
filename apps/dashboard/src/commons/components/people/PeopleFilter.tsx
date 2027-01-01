/**
 * Whose an admin reads, picked in one place beside a list's search: Mine, Everyone, each person in People by name, and
 * what nobody in People is known for. The same control on Chats, Automations and Missions; what the last choice is
 * called is the page's (`nobody`): a chat nobody is known for is "Not known", an automation with no person is
 * "Nobody's".
 *
 * One control in the search's row: Mine and Everyone as a bar of their own, with a field for the person under it, were
 * three rows stacked above the list before anything in it showed.
 *
 * The person the reader is in People is not named apart: Mine is theirs already. An admin read "Mine" and their own
 * name as two choices for one person.
 */

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { SearchSelect, type SearchSelectOption } from "@/commons/components/ui/SearchSelect";
import type { Whose } from "@/commons/hooks/use-whose";

/** What the list offers before anybody in it is known. Everything else comes under these, so nothing moves under a finger. */
const FIRST: readonly SearchSelectOption<Whose>[] = [
  { value: "mine", label: "Mine" },
  { value: "everyone", label: "Everyone" },
];

/**
 * What the list offers: the reader's own first, everyone's, each other person by name, then nobody's. `mine` is the
 * key of the person the reader is, where they are one: left out of the names, since Mine is that person's.
 */
export function peopleOptions(people: readonly { key: string; name: string }[], mine?: string, nobody = "Not known"): SearchSelectOption<Whose>[] {
  return [
    ...FIRST,
    ...people
      .filter((person) => person.key !== mine)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((person) => ({ value: `person:${person.key}` as Whose, label: person.name })),
    { value: "unknown", label: nobody },
  ];
}

export function PeopleFilter({
  value,
  onChange,
  label = "Whose chats",
  nobody,
}: {
  value: Whose;
  onChange: (next: Whose) => void;
  /** What is being picked, as a screen reader hears the button: "Whose chats". */
  label?: string;
  /** What the last choice is called on this page; "Not known" unless said. */
  nobody?: string;
}) {
  // Who there is to pick is read as the list is reached for, by a pointer, a finger or the keys: every opening of the
  // page asked for it, and it is opened now and then. At once where a person is picked already, whose name it says.
  const [reached, setReached] = useState(false);
  const enabled = reached || !FIRST.some((option) => option.value === value);
  const people = useQuery({ queryKey: ["people"], queryFn: api.people, staleTime: 60_000, enabled });
  const me = useQuery({ queryKey: ["people-me"], queryFn: api.peopleMe, staleTime: 60_000, enabled });
  const mine = me.data?.person?.key;
  const known = !people.isPending && !me.isPending;
  // A choice kept in this browser from when their own name was one of the list's: it is Mine now.
  useEffect(() => {
    if (mine !== undefined && value === `person:${mine}`) onChange("mine");
  }, [mine, value, onChange]);
  return (
    <div className="contents" onPointerEnter={() => setReached(true)} onFocus={() => setReached(true)}>
      <SearchSelect
        options={known || value === "unknown" ? peopleOptions(people.data?.people ?? [], mine, nobody) : FIRST}
        value={value}
        onChange={onChange}
        label={label}
        searchLabel="Find a person"
        noMatch={(typed) => `Nobody called “${typed}”`}
        placeholder="Mine"
        className="max-w-[9.5rem]"
      />
    </div>
  );
}
