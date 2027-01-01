/**
 * What an app may do, for whom, with which agents and for how long: the same form for a new connection and for one that
 * is there. Each switch that is on says what the app will be told, which is what its set-up then gives to paste. What
 * only an app trusted with everything is given is folded, and says how much of it is on.
 */

import { type ReactNode, useState } from "react";
import { type LucideIcon, MessageSquare, SquareTerminal } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { McpScope, PersonRecord } from "@nouride/wire";
import { AgentMultiSelect } from "@/commons/components/agents/AgentMultiSelect";
import { ToggleRow } from "@/commons/components/ui/ToggleRow";
import { Card, Field } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { ACCESS, granted, heldBack, hintOf, isOn, isOpenTo, isTold, LASTS, MORE_ACCESS, SESSIONS, switched, type Access, type Here } from "../lib/access";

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
export const fitting = (choice: AccessChoice, here: Here): AccessChoice => ({ ...choice, scopes: granted(choice.scopes, choice.person, here) });

/** A list the person changed, put on the newest one: what they added and took off, and everything else as it is now. */
const moved = <T,>(was: readonly T[], mine: readonly T[], now: readonly T[]): T[] => [
  ...now.filter((item) => mine.includes(item) || !was.includes(item)),
  ...mine.filter((item) => !was.includes(item) && !now.includes(item)),
];

/**
 * The form's choice over `newest`, what there is to start from as it stands now: what the person changed is kept, and
 * the rest follows. Held as it was when the form opened, saving gave back what somebody else had taken away meanwhile.
 */
export function useChoice(newest: AccessChoice, here: Here): [AccessChoice, (next: AccessChoice) => void] {
  const [made, setMade] = useState<{ was: AccessChoice; mine: AccessChoice } | null>(null);
  const choice = made
    ? fitting(
        {
          person: made.mine.person === made.was.person ? newest.person : made.mine.person,
          agents: moved(made.was.agents, made.mine.agents, newest.agents),
          scopes: moved(made.was.scopes, made.mine.scopes, newest.scopes),
          days: made.mine.days === made.was.days ? newest.days : made.mine.days,
        },
        here,
      )
    : newest;
  return [choice, (next) => setMade({ was: newest, mine: next })];
}

/** An app whose sessions can be saved automatically: whether they are until now. */
export interface Saving {
  was: boolean;
}

interface Switching {
  /** Say what the app will be told of each that is on: its set-up gives that to paste. */
  told: boolean;
  /** Left out, that switch is not there. */
  saving?: Saving | undefined;
  choice: AccessChoice;
  here: Here;
  onSwitch: (scopes: McpScope[]) => void;
}

/** What a switch comes with, said under it. */
const Comes = ({ icon: Icon, children, ...rest }: { icon: LucideIcon; children: ReactNode; "data-told"?: true; "data-sessions"?: true }) => (
  <p className="flex items-start gap-2.5 rounded-xl bg-secondary/10 px-3.5 py-2.5 text-sm leading-relaxed" {...rest}>
    <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-secondary" />
    <span>{children}</span>
  </p>
);

function Switches({ of, told, saving, choice: { scopes, person }, here, onSwitch }: Switching & { of: readonly Access[] }) {
  return (
    <ul className="divide-y divide-base-content/[0.08]">
      {of.filter((access) => access !== SESSIONS || saving).map((access) => {
        const on = isOn(access, scopes);
        const closed = !isOpenTo(access, person, here);
        return (
          <li key={access.label} className="space-y-2.5 py-4">
            <ToggleRow
              end
              label={access.label}
              hint={closed ? "Only for an app that acts for an admin." : hintOf(access, scopes, here)}
              checked={on}
              disabled={closed}
              onChange={(next) => onSwitch(switched(access, scopes, next))}
            />
            {told && isTold(access, scopes) ? (
              <Comes icon={MessageSquare} data-told>
                <b className="text-secondary">It will be told:</b> {access.told}
              </Comes>
            ) : null}
            {access === SESSIONS && saving && on !== saving.was ? (
              <Comes icon={SquareTerminal} data-sessions>
                {on ? (
                  <>
                    <b className="text-secondary">One command to run</b> on the computer where you use it. You get it in the next step.
                  </>
                ) : (
                  <>
                    <b className="text-secondary">Nothing more is saved</b> from then on. What was put into the app takes itself out the next time you use it there.
                  </>
                )}
              </Comes>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function MoreAccess(switching: Switching) {
  const [open, setOpen] = useState(false);
  const on = MORE_ACCESS.filter((access) => isOn(access, switching.choice.scopes)).length;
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
  here,
  ends,
  told = true,
  saving,
  onChange,
}: {
  choice: AccessChoice;
  people: readonly PersonRecord[];
  here: Here;
  /** When the access it has ends, in words, for a connection that is there. */
  ends?: string;
  told?: boolean;
  saving?: Saving | undefined;
  onChange: (next: AccessChoice) => void;
}) {
  const { picks } = useAgentPicks();
  const never = LASTS.find(({ days }) => days === 0)!.label;
  const short = heldBack(here.stands[choice.person], people.find(({ key }) => key === choice.person)?.name ?? choice.person);
  const switching: Switching = { told, saving, choice, here, onSwitch: (scopes) => onChange({ ...choice, scopes }) };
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
              <Field label="Acts for" {...(short ? { hint: short } : {})}>
                <select className="select w-full rounded-xl text-sm" value={choice.person} onChange={(event) => onChange(fitting({ ...choice, person: event.target.value }, here))}>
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
