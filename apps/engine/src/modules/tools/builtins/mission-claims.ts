/**
 * What a mission's turn hands back when it ends its work: `done` with a summary, a report and files, or `fail` with why.
 * Each is refused, while the agent can still put it right, where a part is missing, not in English, or a file is not
 * the mission's.
 */
import { resolveWithin, statFile } from "@nouride/runtime";
import { clip, type ToolResult } from "@nouride/shared";
import type { MissionFile } from "@nouride/wire";
import { workTextIsEnglish } from "@/modules/memory/index.ts";
import { openQuestion } from "@/modules/missions/asking.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import type { Mission } from "@/modules/missions/types.ts";

export function refused(content: string): ToolResult {
  return { content, isError: true };
}

/**
 * A claim ends the turn at once, its words the turn's reply (`ToolControl` "end"). Told "end your turn now", a model on
 * the live box went on for 30 more calls — re-claiming, reading the mission back, reading the logs — and a two-line
 * mission cost 1.3M tokens. What it is acted on with is the next turn's page, so nothing after the claim is wanted.
 */
export function claimed(content: string, reply: string): ToolResult {
  return { content, isError: false, metadata: { control: { finishTurn: "end", note: "mission_claim", reply } } };
}

export function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The most files one mission hands back: a choice, so a result is something a person can look through. */
export const FILES_MAX = 50;

/**
 * What `done` or `fail` hands back, each a file inside the mission's folder (a link out of it refused, by
 * `resolveWithin`), with whether its chat is sent it; or the refusal, while the agent can still name it right.
 */
function handedBack(value: unknown, workdir: string, action: "done" | "fail"): MissionFile[] | ToolResult {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return refused("`files` is a list, each `{ path, send }`.");
  if (value.length > FILES_MAX) return refused(`\`files\` names ${value.length}, and a mission hands back ${FILES_MAX} at most: name the ones that matter, or put the rest in a folder or an archive.`);
  const files: MissionFile[] = [];
  for (const entry of value) {
    const named = entry && typeof entry === "object" ? (entry as { path?: unknown; send?: unknown }) : null;
    if (!named || typeof named.path !== "string" || !named.path.trim()) return refused("Each of `files` is `{ path, send }`: `path` inside the mission's folder, `send: true` to send it to the person's chat too.");
    const file = named.path.trim();
    let path: string;
    try {
      path = resolveWithin(workdir, file);
    } catch {
      return refused(`${file} is not inside the mission's folder (${workdir}). Put it there first.`);
    }
    // Checked here, while the agent can still name it right: a video named as `worktree/apps/…` from inside the
    // worktree resolved to a path that was not there, and the person got "Not sent as files", live.
    const found = statFile(path);
    if (!found || found.isDirectory) {
      return refused(`${file} is not a file: ${path} ${found ? "is a folder" : "does not exist"}. Relative paths start at the mission's folder, ${workdir}. Name each file where it is, then call ${action} again.`);
    }
    files.push({ path, send: named.send === true });
  }
  return files;
}

/**
 * What a claim is refused with when a part of it is not in English, or null. The summary, the reason and the report are
 * the mission's page, read as its brief is, whatever the person speaks; an empty part is not judged.
 */
function notInEnglish(parts: Record<string, string>): string | null {
  const foreign = Object.entries(parts).find(([, value]) => value && !workTextIsEnglish(value));
  if (!foreign) return null;
  return (
    `${foreign[0]} is not in English. A mission's summary, reason and report are written in English, formally, whatever ` +
    "language the person speaks, as its brief is. Nothing was kept: write it again in English. A person's words may stay " +
    "as they said them, in quotation marks, and names, paths, code and tables as they are."
  );
}

/** `done`, claimed: refused without a summary or a report, or with either not in English; held while a question waits. */
export function claimDone(missions: Missions, mission: Mission, args: Record<string, unknown>): ToolResult {
  const summary = text(args.summary);
  if (!summary) return refused("`done` needs a `summary`: the result, in two or three sentences, for the chat.");
  const report = text(args.report);
  if (!report) return refused("`done` needs a `report`: the whole account of the work, which the person receives as `report.md`.");
  const foreign = notInEnglish({ "The summary": summary, "The report": report });
  if (foreign) return refused(foreign);
  const files = handedBack(args.files, mission.workdir, "done");
  if (!Array.isArray(files)) return files;
  missions.claim(mission.id, { kind: "done", summary, report, files });
  // Its question still open: said now, while the agent that asked is the one reading.
  const open = openQuestion(missions.get(mission.id) ?? mission);
  if (open?.check) {
    return claimed(
      "Noted. The person has not said yet whether they agree to the check you proposed. Once they do, the checks run on this result at once; refused, the old check stays and your next turn says so.",
      `Done: ${summary}`,
    );
  }
  if (open) {
    return claimed(
      `Noted, but your question has no answer yet: "${clip(open.question.trim(), 300)}". If the answer comes before this turn ends, the mission goes on to be checked. If not, the mission waits for the answer, this \`done\` is not kept, and the answer starts your next turn: do what it changes, then call done again.`,
      `Done: ${summary}`,
    );
  }
  return claimed(mission.checks.length > 0 ? `Noted. This turn ends here and the daemon runs the checks: ${mission.checks.join("; ")}.` : "Noted. This turn ends here and a reviewer judges the result against the goal.", `Done: ${summary}`);
}


/** `fail`, claimed: refused without a reason, or with it or the report not in English. */
export function claimFail(missions: Missions, mission: Mission, args: Record<string, unknown>): ToolResult {
  const reason = text(args.reason);
  if (!reason) return refused("`fail` needs a `reason`.");
  const foreign = notInEnglish({ "The reason": reason, "The report": text(args.report) });
  if (foreign) return refused(foreign);
  const files = handedBack(args.files, mission.workdir, "fail");
  if (!Array.isArray(files)) return files;
  missions.claim(mission.id, { kind: "fail", reason, report: text(args.report), files });
  return claimed("Noted. This turn ends here and the mission ends as failed.", `Cannot be done: ${reason}`);
}
