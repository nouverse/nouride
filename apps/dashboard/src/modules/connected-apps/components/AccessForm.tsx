/**
 * What an app may do, for whom, with which agents and for how long: the same form for a new connection and for one that
 * is there. Each switch that is on says what the app will be told, which is what its set-up then gives to paste. What
 * only an app trusted with everything is given is folded, and says how much of it is on.
 */

import { useState } from "react";
import { MessageSquare } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { McpScope, PersonRecord } from "@nouride/wire";
import { AgentMultiSelect } from "@/commons/components/agents/AgentMultiSelect";
import { ToggleRow } from "@/commons/components/ui/ToggleRow";
import { Card, Field } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { ACCESS, granted, isOn, LASTS, MORE_ACCESS, onlyReads, switched, type Access } from "../lib/access";

export interface AccessChoice {
  person: string;
  agents: string[];
  scopes: McpScope[];
  /** Days from today; null keeps the end it has. */
  days: number | null;
}

/** Whether a connection could be made of it: an app acts for somebody, with an agent, and may do something. */
export const isWhole = (choice: AccessChoice): boolean => choice.person !== "" && choice.agents.length > 0 && choice.scopes.length > 0;

/** `choice` as it can be had: what only an admin's app may do is off where it acts for somebody else. */
export const fitting = (choice: AccessChoice, admins: readonly string[]): AccessChoice => ({ ...choice, scopes: granted(choice.scopes, admins.includes(choice.person)) });

interface Switching {
  /** Say what the app will be told of each that is on: its set-up gives that to paste. */
  told: boolean;
  scopes: McpScope[];
  /** The app acts for an admin. */
  admin: boolean;
  onSwitch: (scopes: McpScope[]) => void;
}

function Switches({ of, told, scopes, admin, onSwitch }: Switching & { of: readonly Access[] }) {
  return (
    <ul className="divide-y divide-base-content/[0.08]">
      {of.map((access) => {
        const on = isOn(access, scopes);
        const closed = access.admins === true && !admin;
        return (
          <li key={access.label} className="space-y-2.5 py-4">
            <ToggleRow
              end
              label={access.label}
              hint={closed ? "Only for an app that acts for an admin." : access.hint}
              checked={on}
              disabled={closed}
              onChange={(next) => onSwitch(switched(access, scopes, next))}
            />
            {told && on && access.told ? (
              <p className="flex items-start gap-2.5 rounded-xl bg-secondary/10 px-3.5 py-2.5 text-sm leading-relaxed" data-told>
                <MessageSquare size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-secondary" />
                <span>
                  <b className="text-secondary">It will be told:</b> {access.told}
                </span>
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function MoreAccess(switching: Switching) {
  const [open, setOpen] = useState(false);
  const on = MORE_ACCESS.filter((access) => isOn(access, switching.scopes)).length;
  return (
    <Card
      title="More access"
      description={`${on === 0 ? "All off" : `${on} on`}. For an app you trust with your whole Nouride.`}
      folded={{ open, toggle: () => setOpen((was) => !was) }}
      bodyClassName="py-1.5 sm:py-2"
    >
      <Switches of={MORE_ACCESS} {...switching} />
      {on > 0 ? <p className="mb-2.5 rounded-xl bg-warning/15 px-3.5 py-2.5 text-sm leading-relaxed">Whoever gets hold of this app, or its key, can do this too.</p> : null}
    </Card>
  );
}

export function AccessForm({
  choice,
  people,
  admins,
  onlyLook,
  ends,
  told = true,
  onChange,
}: {
  choice: AccessChoice;
  people: readonly PersonRecord[];
  /** Who of them is an admin here, by key. */
  admins: readonly string[];
  /** Who of them may only look here, by key. */
  onlyLook: readonly string[];
  /** When the access it has ends, in words, for a connection that is there. */
  ends?: string;
  told?: boolean;
  onChange: (next: AccessChoice) => void;
}) {
  const { picks } = useAgentPicks();
  const never = LASTS.find(({ days }) => days === 0)!.label;
  const switching: Switching = { told, scopes: choice.scopes, admin: admins.includes(choice.person), onSwitch: (scopes) => onChange({ ...choice, scopes }) };
  return (
    <>
      <Card bodyClassName="py-1.5 sm:py-2">
        <Switches of={ACCESS} {...switching} />
      </Card>
      <MoreAccess {...switching} />
      <Card>
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {people.length > 0 ? (
              <Field label="Acts for" {...(onlyLook.includes(choice.person) ? { hint: onlyReads(people.find(({ key }) => key === choice.person)?.name ?? choice.person) } : {})}>
                <select className="select w-full rounded-xl text-sm" value={choice.person} onChange={(event) => onChange(fitting({ ...choice, person: event.target.value }, admins))}>
                  {people.map((person) => (
                    <option key={person.key} value={person.key}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field group label="Acts for">
                <p className="text-sm text-base-content/75">
                  Nobody yet. An app acts for someone in People who has an account here. <Link to="/people" className="link">Open People</Link>
                </p>
              </Field>
            )}
            <Field label="Access lasts">
              <select
                className="select w-full rounded-xl text-sm"
                value={choice.days ?? ""}
                onChange={(event) => onChange({ ...choice, days: event.target.value === "" ? null : Number(event.target.value) })}
              >
                {ends === undefined ? null : <option value="">{ends}</option>}
                {LASTS.filter(({ label }) => label !== ends).map(({ days, label }) => (
                  <option key={days} value={days}>
                    {ends === undefined || label === never ? label : `${label} from today`}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field group label="With these agents">
            <AgentMultiSelect label="Agents this app may ask" picks={picks} selected={choice.agents} onChange={(agents) => onChange({ ...choice, agents })} none="None yet. Add at least one." />
          </Field>
        </div>
      </Card>
    </>
  );
}
