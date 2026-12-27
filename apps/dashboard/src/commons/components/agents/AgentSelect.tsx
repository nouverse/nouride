/**
 * Picking an agent from a list: each with its face, and a field to type its name or what it is for into. The automation
 * page offered agents as a plain list of names, where every other place an agent is picked shows whose face it is, and
 * seven names are read one by one where two letters find one.
 *
 * The answer is always an agent of the list (`SearchSelect`): what is typed narrows the list and is no answer itself.
 * Every place one agent is picked draws this: a form's field, a list's filter (`every`), a chat's start. Several are
 * picked with `AgentMultiSelect`, which is this list with the picked ones as chips over it.
 */

import { Users } from "lucide-react";
import type { Look } from "@/commons/cat/look";
import { SearchSelect, type SearchSelectOption } from "@/commons/components/ui/SearchSelect";
import { foundByWords } from "@/commons/lib/agent-words";
import { AgentAvatar } from "./AgentAvatar";

export interface AgentPick<V extends string = string> {
  value: V;
  name: string;
  /** What it is for, its headline, which finds it as its name does. Null where there is none; asked for, so no list leaves it out. */
  about: string | null;
  /** Absent for an agent the daemon no longer has: its name's first letter stands in. */
  look?: Look | undefined;
  /** Its row's words where they say more than its name: "Nouva, who runs this automation". */
  words?: string;
  /** A few characters at its row's far side: how many of a list's rows are its. */
  detail?: string;
}

/** An agent's face at a row's size, or its initial where there is no face to draw. */
export function AgentFace({ pick }: { pick: Pick<AgentPick, "name" | "look"> }) {
  // Beside its name, which says who it is: the picture adds no words of its own.
  if (pick.look) {
    return (
      <span aria-hidden="true" className="shrink-0">
        <AgentAvatar look={pick.look} name={pick.name} size="xxs" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-[8px] bg-base-content/[0.07] text-xs font-bold text-base-content/65">
      {pick.name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** The row that is no agent: every one of them, for a list's filter. Drawn with many faces' mark, never an initial. */
function EveryFace() {
  return (
    <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-[8px] bg-base-content/[0.07] text-base-content/65">
      <Users size={13} />
    </span>
  );
}

/** The rows that what is typed finds, by an agent's name, its id or what it is for: the rule of the Agents page's own search. */
export function findAgents<V extends string>(typed: string, among: readonly SearchSelectOption<V>[]): SearchSelectOption<V>[] {
  return foundByWords(typed, among, (option) => `${option.label} ${option.value} ${option.about ?? ""}`);
}

export function AgentSelect<V extends string>({
  label,
  picks,
  value,
  onChange,
  every,
  disabled = false,
  small = false,
  placeholder = "",
  width,
  className,
}: {
  /** What is being picked, as the button and the list are named. */
  label: string;
  picks: readonly AgentPick<V>[];
  value: V;
  onChange: (next: V) => void;
  /** A first row for all of them, picked as "": a list's filter ("Every agent"). Left out where one agent must be picked. */
  every?: string;
  disabled?: boolean;
  /** As tall as a small field from a tablet's width up, in a form of small fields. */
  small?: boolean;
  /** The button's words while `value` is none of the picks. */
  placeholder?: string;
  /** The list's width where the window has room for it. */
  width?: number;
  className?: string;
}) {
  return (
    <SearchSelect
      label={label}
      searchLabel="Find an agent"
      find={findAgents}
      noMatch={(typed) => `No agent matches “${typed}”`}
      align="start"
      small={small}
      className={className ?? "w-full"}
      disabled={disabled}
      options={[
        ...(every !== undefined ? [{ value: "" as V, label: every, lead: <EveryFace /> }] : []),
        ...picks.map((pick) => ({ value: pick.value, label: pick.words ?? pick.name, lead: <AgentFace pick={pick} />, ...(pick.about ? { about: pick.about } : {}), ...(pick.detail ? { detail: pick.detail } : {}) })),
      ]}
      value={value}
      placeholder={placeholder}
      {...(width !== undefined ? { width } : {})}
      onChange={onChange}
    />
  );
}
