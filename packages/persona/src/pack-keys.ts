/**
 * Every key a pack's `config.toml` reads, by table — and the ones a pack writes that nothing reads.
 *
 * The daemon's config has always warned about a key it does not know (`config/global/merge.ts`); a pack did not, so a
 * typo — `[llm] modle` — or a key a release deleted was silent: the agent loaded and the line did nothing. Warned about
 * now, by file, table and key, and still loaded: a word nothing reads changes nothing, so refusing the agent over it
 * would cost more than the line does. A key a release *renamed*, whose loss would change what the agent does, is
 * refused by `parseAgentConfig` instead, naming the new one.
 *
 * The keys are the ones `pack-schema.ts` describes, and a key the parser gains goes there: one missing would be warned
 * about on every load of a pack that writes it. The example pack every operator copies (`content/agents/example`) loads
 * without a word (`agent-example.test.ts`), which holds the two together for what it shows.
 */

import { PACK_FIELDS } from "./pack-schema.ts";

/**
 * What the parser refuses by name, saying what replaced it: known here so it is refused once rather than also warned
 * about. `[llm] fallback_model` is `fallbacks` now, and a pack's own `[[mcp_servers]]` belong in the install's library.
 */
const REFUSED = ["llm.fallback_model", "mcp_servers"];

/** A table's keys, or `"open"` for one whose keys are the operator's, such as `[channels]`, by gateway id. */
const PACK_KEYS: Readonly<Record<string, readonly string[] | "open">> = (() => {
  const paths = [...PACK_FIELDS.map((field) => field.path), ...REFUSED].map((path) => path.split(".") as [string, string | undefined]);
  const keysOf = (table: string) => paths.flatMap(([of, key]) => (of === table && key !== undefined ? [key] : []));
  return Object.fromEntries(paths.map(([table, key]) => [table, key === undefined ? "open" : keysOf(table)]));
})();

/** Each key `raw` holds that no table reads, as the file writes it: `[llm] modle`, or `[rsi]` for a whole table. */
export function unknownPackKeys(raw: unknown): string[] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [];
  const unknown: string[] = [];
  for (const [table, value] of Object.entries(raw)) {
    const known = PACK_KEYS[table];
    if (known === undefined) {
      unknown.push(`[${table}]`);
      continue;
    }
    if (known === "open" || typeof value !== "object" || value === null || Array.isArray(value)) continue;
    for (const key of Object.keys(value)) if (!known.includes(key)) unknown.push(`[${table}] ${key}`);
  }
  return unknown;
}
