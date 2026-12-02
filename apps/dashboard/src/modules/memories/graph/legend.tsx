/**
 * The graph's legend: every kind of dot, each a switch, and under "Lines" every kind of line there is to draw, each a
 * switch too. Conversations were the one kind that could not be switched off ("hiding them leaves dots with nothing
 * between"); switched off now, they are folded into lines (`shown.ts`).
 *
 * The lines are behind a button: eleven kinds beside six would cover a phone's canvas, and most looks need none of
 * them. It says how many are off, so a canvas that looks thin says why.
 */

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { GraphNodeKind } from "@nouride/wire";
import { KIND_LABEL, usePalette } from "./palette";
import type { LineKind, Shown } from "./shown";

/** A line's kind in a person's words: what joins the two dots. */
const LINE_LABEL: Record<LineKind, string> = {
  shared: "Share a conversation",
  agent: "Its agent",
  participant: "Took part",
  mention: "Talked about",
  tag: "Tagged",
  related: "Related conversations",
  opened: "Opened a document",
  collection: "In a collection",
  link: "Linked documents",
  about: "About a person",
  similar: "Close in meaning",
};

/** The lines drawn dashed, as the canvas draws them: a looser tie than taking part or a link. */
const DASHED: readonly LineKind[] = ["mention", "similar"];

/** A chip switched off is still words to read and a control to press: struck through at a tint that reads, not faded out. */
const OFF = "text-base-content/65 line-through";

export function Legend({
  kinds,
  counts,
  hidden,
  onToggle,
  lines,
  hiddenLines,
  onToggleLine,
}: {
  kinds: readonly GraphNodeKind[];
  counts: Record<GraphNodeKind, number>;
  hidden: ReadonlySet<GraphNodeKind>;
  onToggle: (kind: GraphNodeKind) => void;
  lines: Shown["lines"];
  hiddenLines: ReadonlySet<LineKind>;
  onToggleLine: (kind: LineKind) => void;
}) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const off = lines.filter((line) => hiddenLines.has(line.kind)).length;
  return (
    <div data-graph-legend className="border-base-content/[0.08] bg-base-100/85 absolute top-3 left-3 max-w-[calc(100%-1.5rem)] space-y-1 rounded-xl border p-1 shadow-sm backdrop-blur sm:max-w-[calc(100%-23rem)]">
      <div className="flex flex-wrap gap-1">
        {kinds.map((kind) => {
          const isOff = hidden.has(kind);
          return (
            <button
              key={kind}
              type="button"
              data-kind={kind}
              aria-pressed={!isOff}
              title={isOff ? `Show ${KIND_LABEL[kind].toLowerCase()}` : `Hide ${KIND_LABEL[kind].toLowerCase()}`}
              onClick={() => onToggle(kind)}
              className={`hover:bg-base-200 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-all ${isOff ? OFF : ""}`}
            >
              <span className="size-2.5 rounded-full" style={{ background: isOff ? "transparent" : palette.kinds[kind], boxShadow: `0 0 0 1.5px ${palette.kinds[kind]}` }} />
              {KIND_LABEL[kind]}
              <span className="text-base-content/65 tabular-nums">{counts[kind]}</span>
            </button>
          );
        })}
        {lines.length > 0 ? (
          <button
            type="button"
            data-lines-open
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="hover:bg-base-200 text-base-content/70 flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium"
          >
            Lines{off > 0 ? ` · ${off} off` : ""}
            <ChevronDown size={12} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {open && lines.length > 0 ? (
        <div className="border-base-content/[0.06] flex flex-wrap gap-1 border-t pt-1" data-graph-lines>
          {lines.map(({ kind, count }) => {
            const isOff = hiddenLines.has(kind);
            return (
              <button
                key={kind}
                type="button"
                data-line={kind}
                aria-pressed={!isOff}
                title={isOff ? `Show the lines: ${LINE_LABEL[kind].toLowerCase()}` : `Hide the lines: ${LINE_LABEL[kind].toLowerCase()}`}
                onClick={() => onToggleLine(kind)}
                className={`hover:bg-base-200 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-all ${isOff ? OFF : ""}`}
              >
                <span className={`border-base-content/60 w-3.5 border-t-2 ${DASHED.includes(kind) ? "border-dashed" : ""}`} aria-hidden="true" />
                {LINE_LABEL[kind]}
                <span className="text-base-content/65 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
