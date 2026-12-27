/**
 * What an app may do, for whom, with which agents and for how long: the same form for a new connection and for one that
 * is there. Each switch that is on says what the app will be told, which is what its set-up then gives to paste.
 */

import { MessageSquare } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { McpScope, PersonRecord } from "@nouride/wire";
import { AgentMultiSelect } from "@/commons/components/agents/AgentMultiSelect";
import { ToggleRow } from "@/commons/components/ui/ToggleRow";
import { Card, Field } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { ACCESS, isOn, LASTS, switched } from "../lib/access";

export interface AccessChoice {
  person: string;
  agents: string[];
  scopes: McpScope[];
  /** Days from today; null keeps the end it has. */
  days: number | null;
}

/** Whether a connection could be made of it: an app acts for somebody, with an agent, and may do something. */
export const isWhole = (choice: AccessChoice): boolean => choice.person !== "" && choice.agents.length > 0 && choice.scopes.length > 0;

export function AccessForm({
  choice,
  people,
  ends,
  onChange,
}: {
  choice: AccessChoice;
  people: readonly PersonRecord[];
  /** When the access it has ends, in words, for a connection that is there. */
  ends?: string;
  onChange: (next: AccessChoice) => void;
}) {
  const { picks } = useAgentPicks();
  const never = LASTS.find(({ days }) => days === 0)!.label;
  return (
    <>
      <Card bodyClassName="py-1.5 sm:py-2">
        <ul className="divide-y divide-base-content/[0.08]">
          {ACCESS.map((access) => (
            <li key={access.label} className="space-y-2.5 py-4">
              <ToggleRow
                end
                label={access.label}
                hint={access.hint}
                checked={isOn(access, choice.scopes)}
                onChange={(on) => onChange({ ...choice, scopes: switched(access, choice.scopes, on) })}
              />
              {isOn(access, choice.scopes) ? (
                <p className="flex items-start gap-2.5 rounded-xl bg-secondary/10 px-3.5 py-2.5 text-sm leading-relaxed" data-told>
                  <MessageSquare size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-secondary" />
                  <span>
                    <b className="text-secondary">It will be told:</b> {access.told}
                  </span>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {people.length > 0 ? (
              <Field label="Acts for">
                <select className="select w-full rounded-xl text-sm" value={choice.person} onChange={(event) => onChange({ ...choice, person: event.target.value })}>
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
