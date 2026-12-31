/**
 * A profile's facts, as a person reads them: under their topic headings, each with the conversation
 * it came from and who may read it.
 *
 * The file format is the engine's (`modules/memory/profile.ts`); this reads it for display only, so a
 * fact line `- Uses a MacBook Pro. ([[2026-09-20-1405-nix]]) {sam}` shows as the sentence, a link
 * to its conversation, and "Sam". One that another fact disagrees with says so and leads to where that is settled.
 * Editing is the document editor's, on the file itself.
 */

import { Link } from "@tanstack/react-router";
import { Link2 } from "lucide-react";
import { factWords } from "./fact-words";
import { parseLocalDate } from "./timeline-date";

export interface Fact {
  section: string;
  text: string;
  source?: string;
  readers?: { people: string[]; chat?: string; direct?: true };
  /** Another fact kept about the same person disagrees with it. */
  doubted?: true;
  /** The day it was last said to still hold. */
  still?: string;
}

/** How a line says its fact is kept to direct chats, as the engine writes it. */
const DIRECT_ONLY = "direct only";

const HEADING = /^##\s+(.+?)\s*$/;
/** A merged fact names every conversation it came from, the newest first: that one is linked. */
const FACT = /^[-*]\s+(.*?)(?:\s+\(\[\[([^\]|]+)\]\](?:, \[\[[^\]|]+\]\])*\))?(?:\s+\{([^}]*)\})?\s*$/;

/** What a line says of its fact between the words and the conversations. */
const DOUBTED = /\s+\(in doubt [0-9a-f]{4}(?:, [0-9a-f]{4})*\)$/;
const STILL = /\s+\(still true on (\d{4}-\d{2}-\d{2})\)$/;

/** The body after the frontmatter. */
function bodyOf(text: string): string {
  const fence = /^---\s*\n[\s\S]*?\n---\s*(?:\n|$)/.exec(text);
  return fence ? text.slice(fence[0].length) : text;
}

export function factsOf(text: string): Fact[] {
  const facts: Fact[] = [];
  let section = "Notes";
  for (const line of bodyOf(text).split("\n")) {
    const heading = HEADING.exec(line);
    if (heading) {
      section = heading[1]!;
      continue;
    }
    const match = FACT.exec(line);
    if (!match?.[1]?.trim()) continue;
    const readers = match[3]
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const said = match[1].trim();
    const undoubted = said.replace(DOUBTED, "");
    const still = STILL.exec(undoubted)?.[1];
    facts.push({
      section,
      text: undoubted.replace(STILL, ""),
      ...(undoubted === said ? {} : { doubted: true as const }),
      ...(still ? { still } : {}),
      ...(match[2] ? { source: match[2] } : {}),
      ...(readers
        ? {
            readers: {
              people: readers.filter((item) => !item.startsWith("in ") && item !== DIRECT_ONLY),
              ...(readers.find((item) => item.startsWith("in ")) ? { chat: readers.find((item) => item.startsWith("in "))!.slice(3) } : {}),
              ...(readers.includes(DIRECT_ONLY) ? { direct: true as const } : {}),
            },
          }
        : {}),
    });
  }
  return facts;
}

/**
 * Who may read a fact, in words. One said in a direct chat is its person's: read wherever they are the one asking, a
 * group included, unless they kept it to their direct chats or the install keeps private things out of groups
 * (`inGroups` false).
 */
export function readersLabel(fact: Fact, nameOf: (key: string) => string, inGroups = true): string {
  if (!fact.readers) return "Written by hand";
  const people = fact.readers.people.map(nameOf).join(", ");
  if (fact.readers.chat) return `Said in a group with ${people}`;
  if (fact.readers.direct) return `Kept to direct chats with ${people}`;
  return inGroups ? `Wherever ${people} ${fact.readers.people.length > 1 ? "are" : "is"} the one asking` : `Only in direct chats with ${people}`;
}

export function FactList({ facts, nameOf, onOpenEpisode, inGroups }: { facts: Fact[]; nameOf: (key: string) => string; onOpenEpisode: (id: string) => void; inGroups?: boolean }) {
  const sections = [...new Set(facts.map((fact) => fact.section))];
  return (
    <div className="space-y-3">
      {sections.map((section) => (
        <div key={section} className="space-y-1">
          <p className="text-base-content/65 text-[11px] font-semibold uppercase tracking-wider font-mono">{section}</p>
          <ul className="space-y-1">
            {facts
              .filter((fact) => fact.section === section)
              .map((fact) => (
                <li key={`${section}:${fact.text}`} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span>{factWords(fact.text)}</span>
                  {fact.doubted ? (
                    <Link to="/memories" search={{ tab: "proposals" }} className="badge badge-warning badge-soft badge-sm font-mono">
                      In doubt
                    </Link>
                  ) : null}
                  {fact.still ? <span className="text-base-content/65 text-xs">Still true on {parseLocalDate(fact.still).toLocaleDateString()}</span> : null}
                  <span className="text-base-content/65 text-xs">{readersLabel(fact, nameOf, inGroups)}</span>
                  {fact.source ? (
                    <button type="button" className="link link-hover text-base-content/65 inline-flex items-center gap-0.5 text-xs" onClick={() => onOpenEpisode(fact.source!)}>
                      <Link2 size={11} /> from a conversation
                    </button>
                  ) : null}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
