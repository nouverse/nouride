/**
 * `/status`'s list: what the conversation it was asked in has running or waiting, a line each, and how many more
 * things the agent has running from other chats.
 *
 * `/status` said counts only ("working (1 job, 1 mission)"): which job, since when, and whether a mission waited for
 * the person was the agent's to say, or the dashboard's. The lines are read from the rows the dashboard's chat draws
 * over its message box (`pipeline/running-here.ts`), so a chat app and the dashboard say the same list.
 *
 * Another chat's work is a number here and never a line: a command or a goal can hold what that chat said, and
 * `/status` answers whoever writes to the agent. `/helpers` and `/backgrounds` say more of each, to whom they may.
 */

import { clipTrimmed, oneLine } from "@nouride/shared";
import type { RunningJob } from "@nouride/wire";
import type { RunningIn } from "@/modules/pipeline/running-here.ts";
import { formatDuration } from "../format.ts";

/** One line of what it was given, short enough that a phone shows the row on two lines at most. */
const SHOWN = 100;

/** What a row is, how long it has been there and how it stands, then what it was given. */
function rowSaid(row: RunningJob, nameOf: (agentId: string) => string, now: number): string {
  const since = formatDuration(Math.max(0, Math.round((now - row.startedAt) / 1000)));
  const given = clipTrimmed(oneLine(row.task ?? row.command), SHOWN);
  if (row.kind === "mission") return `- A mission · ${since} · ${row.draft ? "a draft, not started" : (row.mission?.state ?? row.state ?? "working")}: ${given}`;
  if (row.kind === "ask") return `- ${row.agentId ? nameOf(row.agentId) : "Another agent"}, asked · ${since} · ${row.state ?? "working"}: ${given}`;
  if (row.kind === "helper") return `- A helper · ${since} · ${row.state ?? "working"}: ${given}`;
  // A command's own line is shown as code, with nothing in it that would end the code early.
  return `- ${row.service ? `A server · ${since} · serves until stopped` : `A command · ${since}`}: \`${given.replace(/`/g, "'")}\``;
}

/** The lines under `/status`'s state: none while nothing runs here or elsewhere. */
export function runningSaid(running: RunningIn, nameOf: (agentId: string) => string, now: number): string[] {
  const { rows, elsewhere } = running;
  if (rows.length === 0) return elsewhere > 0 ? [`Running from other chats: ${elsewhere}`] : [];
  return [
    `Running from this chat (${rows.length}):`,
    ...rows.map((row) => rowSaid(row, nameOf, now)),
    ...(elsewhere > 0 ? [`And ${elsewhere} more from other chats.`] : []),
  ];
}
