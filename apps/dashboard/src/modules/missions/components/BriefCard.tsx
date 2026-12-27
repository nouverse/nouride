/**
 * A mission's brief (0.8.11): its own folder's `BRIEF.md`, or the file its goal names, on its page. Folded to its header
 * until opened, but for a draft's, which is what a person reads before they start it. It opens whole by its file's name
 * as its report does (`MissionResult`), folded or not.
 */

import { useState, type ReactNode } from "react";
import { FileText } from "lucide-react";
import { Card } from "@/commons/components/ui/ui";
import { Markdown } from "@/commons/components/ui/Markdown";
import { MarkdownPreview } from "@/commons/components/ui/MarkdownPreview";
import { Leaving } from "@/commons/components/ui/OverPage";
import { Expandable } from "@/commons/components/ui/ListCard";

export function BriefCard({ brief, shown, unfolded = false, children }: { brief: string; shown: { name: string; said: string }; unfolded?: boolean; /** Under the brief, while it is open. */ children?: ReactNode }) {
  const [open, setOpen] = useState(unfolded);
  const [reading, setReading] = useState(false);
  return (
    <>
      <Card
        title="Brief"
        description={shown.said}
        folded={{ open, toggle: () => setOpen((was) => !was) }}
        actions={
          <button type="button" className="btn btn-ghost btn-xs gap-1 rounded-lg font-mono" onClick={() => setReading(true)}>
            <FileText size={12} aria-hidden="true" /> Read it whole
          </button>
        }
      >
        <Expandable maxHeight="max-h-96" className="[overflow-wrap:anywhere]">
          <Markdown source={brief} compact />
        </Expandable>
        {children}
      </Card>
      {/* Outside the card's body: folded, the body is not there, and the file still opens from the header. */}
      <Leaving value={reading}>{() => <MarkdownPreview name={shown.name} source={brief} onClose={() => setReading(false)} />}</Leaving>
    </>
  );
}
