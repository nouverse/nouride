/**
 * What a draft was written from, and whether it still is. A draft carries whole bodies, so approving one written from
 * an earlier text of a skill takes out every line added to it since (`decisions.ts`).
 */

import { readTextFileIfExists, sha256Text } from "@nouride/runtime";
import type { SkillState } from "@nouride/persona";

/** Each skill's file as it reads now, by name. Taken before a model is asked: what changes while it writes counts. */
export async function skillTexts(pool: readonly SkillState[]): Promise<ReadonlyMap<string, string>> {
  const texts = new Map<string, string>();
  for (const skill of pool) {
    const text = await readTextFileIfExists(skill.path);
    if (text !== null) texts.set(skill.name, text);
  }
  return texts;
}

/** What a draft keeps of the skills it would overwrite or archive; null when none of them is there, a new skill's. */
export function basisOf(texts: ReadonlyMap<string, string>, names: readonly (string | undefined)[]): string | null {
  const read = names.flatMap((name): [string, string][] => {
    const text = name === undefined ? undefined : texts.get(name);
    return text === undefined ? [] : [[name!, sha256Text(text)]];
  });
  return read.length ? JSON.stringify(Object.fromEntries(read)) : null;
}

/** The first skill that reads otherwise than the draft was written from. One that is gone is for its writer to say. */
export function changedSince(basedOn: string, texts: ReadonlyMap<string, string>): string | undefined {
  const basis = JSON.parse(basedOn) as Record<string, string>;
  return Object.keys(basis).find((name) => {
    const text = texts.get(name);
    return text !== undefined && sha256Text(text) !== basis[name];
  });
}
