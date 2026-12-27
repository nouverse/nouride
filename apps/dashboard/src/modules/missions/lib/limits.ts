/**
 * The Limits form's decisions, apart from drawing it (0.8.0): what each field shows, and what a save sends. Pure, so
 * each is tested on its own (`tests/missions-lib.test.ts`).
 *
 * A field at its default is left empty, the default showing in grey, so what a person changed stands out; emptying a
 * field sends `null`, which takes its key out of the file — written, today's default would stop following the default.
 * The slots on the box are at their default only while they follow the agents: the same number set by hand is set.
 * Tokens are typed in millions — 50, not 50000000, which nobody reads at a glance — and sent as tokens.
 */

import type { MissionLimits, MissionSettings, MissionSettingsPatch } from "@nouride/wire";
import { serverSlots, type ServerSlots } from "@/commons/lib/mission-slots";

export type LimitKey = keyof MissionLimits;
type Bounds = MissionSettings["bounds"][LimitKey];
/** What was typed since the last save, by field. */
type Draft = Partial<Record<LimitKey, string>>;

/** How many of a setting one unit of its field is. */
const SCALE: Partial<Record<LimitKey, number>> = { limitTokens: 1_000_000 };

/** A setting as its field shows it: tokens in millions. */
export function shown(key: LimitKey, value: number): number {
  return value / (SCALE[key] ?? 1);
}

/** Whether a setting is at its default: the slots on the box while they follow the agents, the rest at the default's value. */
function atDefault(settings: MissionSettings, key: LimitKey): boolean {
  return key === "maxRunning" ? settings.auto : settings[key] === settings.defaults[key];
}

/** What a field holds before anyone types: empty at the default, the value otherwise. */
export function fieldText(settings: MissionSettings, key: LimitKey): string {
  return atDefault(settings, key) ? "" : String(shown(key, settings[key]));
}

/** Whether a value fits its bounds — the same test the daemon applies. */
export function fits(value: number, bounds: Bounds): boolean {
  return Number.isFinite(value) && value >= bounds.min && (bounds.max === undefined || value <= bounds.max) && (!bounds.integer || Number.isInteger(value));
}

/** `1–6`, `0.25–168, fractions allowed`, `0.1M or more` — in the field's units. */
export function range(key: LimitKey, bounds: Bounds): string {
  const unit = (n: number) => `${shown(key, n)}${SCALE[key] ? "M" : ""}`;
  return `${unit(bounds.min)}${bounds.max === undefined ? " or more" : `–${unit(bounds.max)}`}${bounds.integer || SCALE[key] ? "" : ", fractions allowed"}`;
}

/**
 * The bounds of the form as it stands. The server may run as many as every agent at its own number, so the most it
 * takes moves with the agents' number typed beside it, as it does in the daemon, which takes both in one save. Held to
 * the most of the number saved, ten for an agent and ten for the server could not be saved together.
 */
export function boundsNow(settings: MissionSettings, draft: Draft): MissionSettings["bounds"] {
  const { maxRunning, perAgent } = settings.bounds;
  if (maxRunning.max === undefined) return settings.bounds;
  const text = draft.perAgent?.trim();
  const typed = text === "" ? settings.defaults.perAgent : Number(text);
  const more = fits(typed, perAgent) ? settings.following * (typed - settings.perAgent) : 0;
  return { ...settings.bounds, maxRunning: { ...maxRunning, max: maxRunning.max + more } };
}

/**
 * The save, from what was typed: each field whose text is not what it held — its value as the daemon reads it, or `null`
 * for one emptied — and the fields whose value does not fit, which keep the save from being sent.
 */
export function limitsPatch(settings: MissionSettings, draft: Draft): { patch: MissionSettingsPatch; bad: LimitKey[] } {
  const bounds = boundsNow(settings, draft);
  const patch: MissionSettingsPatch = {};
  const bad: LimitKey[] = [];
  for (const [key, typed] of Object.entries(draft) as [LimitKey, string][]) {
    const text = typed.trim();
    if (text === fieldText(settings, key)) continue;
    if (text === "") {
      patch[key] = null;
      continue;
    }
    const scale = SCALE[key];
    const value = scale ? Math.round(Number(text) * scale) : Number(text);
    if (fits(value, bounds[key])) patch[key] = value;
    else bad.push(key);
  }
  return { patch, bad };
}

/**
 * What the note under the form speaks of: the server's slots as a save would leave them, and the most missions either
 * field asks for. No number for the server is one that follows what it has room for, saved so or only just emptied.
 */
export function slotsNow(settings: MissionSettings, draft: Draft): { slots: number; server: ServerSlots } {
  const { patch } = limitsPatch(settings, draft);
  const each = patch.perAgent === undefined ? settings.perAgent : (patch.perAgent ?? settings.defaults.perAgent);
  const saved = settings.auto ? null : settings.maxRunning;
  const set = patch.maxRunning === undefined ? saved : patch.maxRunning;
  return { slots: Math.max(each, set ?? 0), server: serverSlots({ auto: set === null, maxRunning: set ?? 0, room: settings.room }) };
}
