/**
 * Missions (0.8.0): long work an agent finishes alone — one record, and one conversation (`web:mission`, the chat id
 * the mission's id) where it does the work. The record is read here; the conversation through the routes every
 * conversation has, by the `sessionId` a mission's page is handed. Spread into `api`, like the chat's own calls.
 * The payload types are `@nouride/wire`'s.
 */

import { control, post, request } from "./api.client";
import type { MissionDetail, MissionEdit, MissionInputs, MissionLimitsAnswer, MissionLimitsChange, MissionSettings, MissionSettingsPatch, MissionStart, MissionVerb, MissionView, MissionWorksOn } from "@nouride/wire";

/** What a person says to a mission: their words, the question they answer, and what goes with them. */
export interface MissionWords {
  text?: string;
  /** When the question it answers was asked: refused where another was asked since. */
  question?: number;
  /** From the device the page is on. */
  files?: File[];
  /** Files and folders of the machine Nouride runs on, an admin's alone to name. */
  paths?: string[];
}

/** Words alone go as JSON, as every write here does; with files from the device, as a form, given longer to arrive. */
function sentAs({ text, question, files = [], paths = [] }: MissionWords): { body: string } | { body: FormData; timeoutMs: number } {
  if (files.length === 0) return { body: JSON.stringify({ ...(text ? { text } : {}), ...(question !== undefined ? { question } : {}), ...(paths.length > 0 ? { paths } : {}) }) };
  const form = new FormData();
  if (text) form.append("text", text);
  if (question !== undefined) form.append("question", String(question));
  for (const file of files) form.append("files", file);
  for (const path of paths) form.append("paths", path);
  return { body: form, timeoutMs: 120_000 };
}

export const missionsApi = {
  /**
   * Sorted by the daemon: needs you first, then working, then the rest, newest first within each. 501 without missions.
   * `days`: how far back the ended ones go (0.8.8) — the daemon lists a week unless asked, and a month at most.
   * `whose`: the reader's own unless said; `everyone`, one person's (`person:<key>`) or nobody's (`unknown`), an
   * admin's alone to ask. `elsewhere`: for an admin reading their own, how many more are other people's or nobody's.
   */
  missions: (agent?: string, days?: number, whose = "mine") => {
    const query = new URLSearchParams({ ...(agent ? { agent } : {}), ...(days ? { days: String(days) } : {}), ...(whose !== "mine" ? { whose } : {}) }).toString();
    return request<{ missions: MissionView[]; elsewhere?: number }>(`${control}/missions${query ? `?${query}` : ""}`);
  },

  mission: (id: string) => request<MissionDetail>(`${control}/missions/${encodeURIComponent(id)}`),

  /** Where one of the files a mission handed back is read from, by its place among them: drawn, shown or downloaded. */
  missionFileUrl: (id: string, index: number): string => `${control}/missions/${encodeURIComponent(id)}/files/${index}`,

  /** 201 with the mission; a refusal (no such agent, no goal, a relative folder) is a 400 whose `error` is a sentence. */
  startMission: (input: MissionStart) => post<{ mission: MissionView; briefFailed?: string; note?: string; plain?: string }>(`${control}/missions`, input),

  /** A draft changed before it starts (0.8.11); a 409 says why not — it started, or nothing changes. */
  editMission: (id: string, change: MissionEdit) =>
    post<{ mission: MissionView; changed: string[]; briefFailed?: string; plain?: string }>(`${control}/missions/${encodeURIComponent(id)}/edit`, change),

  /** Files given to a draft, kept in its folder and named in its brief; a 409 once it has started. */
  addMissionInputs: (id: string, files: File[]) => {
    const form = new FormData();
    for (const file of files) form.append("files", file);
    return request<MissionInputs>(`${control}/missions/${encodeURIComponent(id)}/inputs`, { method: "POST", body: form, timeoutMs: 120_000 });
  },
  removeMissionInput: (id: string, name: string) =>
    request<MissionInputs>(`${control}/missions/${encodeURIComponent(id)}/inputs/${encodeURIComponent(name)}`, { method: "DELETE" }),

  /** The model and the effort it works on, picked by a person: each a value, or null for what it takes by itself. A 409 once it has ended. */
  chooseForMission: (id: string, choice: { model?: string | null; effort?: string | null }) => post<{ worksOn?: MissionWorksOn; note: string; plain: string }>(`${control}/missions/${encodeURIComponent(id)}/model`, choice),

  /** Its own limits, changed while it is under way: the ones sent. Refused in the page's words, with what the field can hold from there. */
  changeMissionLimits: (id: string, change: MissionLimitsChange) => post<MissionLimitsAnswer>(`${control}/missions/${encodeURIComponent(id)}/limits`, change),

  /**
   * The mission as it is after, and where words to it went: in the chat's (`said`) and in the page's (`plain`). A 409 says
   * why it does not apply now: it ended already, it is not waiting for that, it has asked another question since.
   */
  actOnMission: (id: string, verb: MissionVerb, words: MissionWords = {}) =>
    request<{ mission: MissionView; said?: string; plain?: string }>(`${control}/missions/${encodeURIComponent(id)}/${verb}`, { method: "POST", ...sentAs(words) }),

  /** Where what came with a note or an answer is read from, by its place there: a note is `key` by its id, an answer by when its question was asked. */
  missionCameUrl: (id: string, key: string, index: number): string => `${control}/missions/${encodeURIComponent(id)}/came/${encodeURIComponent(key)}/${index}`,

  /**
   * An ended mission deleted (0.8.13): its record, conversation and own folder. A 409 says why not — it is still open, or
   * its folder holds work nobody committed, which `force` loses. A copy of a large project takes minutes to remove.
   */
  deleteMission: (id: string, force = false) =>
    request<{ ok: true; mission: string; turns: number }>(`${control}/missions/${encodeURIComponent(id)}${force ? "?force=1" : ""}`, { method: "DELETE", timeoutMs: 5 * 60_000 }),

  missionSettings: () => request<MissionSettings>(`${control}/policy/missions`),

  /** Operators and up. A value outside its bounds is a 400 naming the key and the range; nothing is saved then. */
  setMissionSettings: (patch: MissionSettingsPatch) => post<MissionSettings & { ok: true }>(`${control}/policy/missions`, patch),

  /** One agent's own missions at once (0.8.11). `null` means "follow the daemon". */
  setAgentMissionsPerAgent: (agent: string, perAgent: number | null) => post<{ ok: true }>(`${control}/agents/${agent}/missions`, { perAgent }),
};
