/**
 * Every tool this daemon has, grouped, each one a switch — for a Custom agent on the New Agent form
 * and for an existing agent's tools on its Tools tab. One component, so choosing tools at creation and
 * changing them later look the same.
 */

import type { AgentPresets } from "@nouride/wire";
import { Tag } from "@/commons/components/ui/Tag";

export function ToolPicker({
  groups,
  hints,
  fresh,
  selected,
  disabled,
  onChange,
}: {
  groups: AgentPresets["groups"];
  /** What a switch takes with it or comes with, by tool: said under it, never a lock. */
  hints?: AgentPresets["hints"];
  /** Tools an update added since this list was last saved: each marked, so a person sees what is there to turn on. */
  fresh?: readonly string[];
  selected: ReadonlySet<string>;
  disabled?: boolean;
  onChange: (next: Set<string>) => void;
}) {
  const toggle = (tool: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(tool);
    else next.delete(tool);
    onChange(next);
  };
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {groups.map((group) => (
        <fieldset key={group.label} className="space-y-1.5 max-sm:space-y-0">
          <legend className="text-base-content/65 mb-1.5 text-[11px] font-bold uppercase tracking-wider font-mono">{group.label}</legend>
          {group.tools.map((tool) => (
            <div key={tool}>
              <label className="flex cursor-pointer items-center gap-2 text-sm max-sm:min-h-8">
                <input
                  type="checkbox"
                  className="checkbox checkbox-primary checkbox-xs"
                  checked={selected.has(tool)}
                  disabled={disabled}
                  onChange={(event) => toggle(tool, event.target.checked)}
                />
                <span className="font-mono text-xs">{tool}</span>
                {fresh?.includes(tool) ? (
                  <Tag tone="mine" title="Added by an update since this list was last saved. It is off until you turn it on.">
                    New
                  </Tag>
                ) : null}
              </label>
              {hints?.[tool] ? (
                <p data-tool-hint={tool} className="mb-1 ml-6 text-xs leading-snug text-base-content/65 [overflow-wrap:anywhere]">
                  {hints[tool]}
                </p>
              ) : null}
            </div>
          ))}
        </fieldset>
      ))}
    </div>
  );
}
