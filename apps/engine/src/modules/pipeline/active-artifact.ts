/**
 * The active artifact of a conversation: one pointer, kept on its row, to one artifact of its agent's, or none. Not a
 * lock: the agent and the person may still change any file, and another conversation may point at the same one.
 *
 * Set by `nouride artifact link` in the conversation, by a step of the agent's that writes an `.html` under its own
 * `artifacts/` (the last one written wins), and by the person from the chat. Every way holds the same rule
 * (`artifactIn`): the agent's own folder, the real path under `artifacts/`, an `.html` file there. Each turn of the
 * conversation is told it in one line beside the message, never in the system prompt; a file deleted or moved drops
 * the pointer at the next turn, and the turn says nothing of it.
 */

import { basename, dirname, isAbsolute, join, realPathStrict } from "@nouride/runtime";
import { privateWorkspace } from "@nouride/persona";
import { dashboardLink, pagePath } from "@/modules/web/links.ts";
import type { SessionsPort } from "@/modules/sessions/sessions.store.ts";

type Pointers = Pick<SessionsPort, "activeArtifact" | "setArtifact">;

/**
 * `path` (whole, or in the agent's folder) as one of the agent's artifacts: its path in the folder, or null. With
 * `coming`, a file not there yet is judged by its folder's real path: a coding CLI says where a write works as the write
 * begins, before the file is made. The next turn's line looks again, and drops a pointer to a file that never came.
 */
export function artifactIn(workspaceDir: string, agentId: string, path: string, coming = false): string | null {
  const own = realPathStrict(privateWorkspace(workspaceDir, agentId));
  if (!own) return null;
  const asked = join(isAbsolute(path) ? path : join(own, path));
  const real = realPathStrict(asked) ?? (coming ? comingAt(asked) : null);
  if (!real || !real.startsWith(`${own}/artifacts/`) || !/\.html?$/i.test(real)) return null;
  return real.slice(own.length + 1);
}

/** A path not made yet, where it will be: the real path of its nearest folder that is there, and the rest of it. */
function comingAt(path: string): string | null {
  const rest = [basename(path)];
  let folder = dirname(path);
  for (let real = realPathStrict(folder); real === null; real = realPathStrict(folder)) {
    if (folder === dirname(folder)) return null;
    rest.unshift(basename(folder));
    folder = dirname(folder);
  }
  return `${realPathStrict(folder)}/${rest.join("/")}`;
}

/**
 * A step of the agent's worked at `path`: where it is one of its artifacts, the conversation points at it, and the step
 * carries the artifact's page (`tool_done.page`), which the chat draws as the page's card under the reply. The card is
 * the daemon's, whatever the agent said: a page it could not link to was still made.
 */
export function stepAtArtifact(sessions: Pick<SessionsPort, "setArtifact">, workspaceDir: string, at: { agentId: string; sessionId: string }, path: string): string | null {
  const artifact = artifactIn(workspaceDir, at.agentId, path, true);
  if (!artifact) return null;
  sessions.setArtifact(at.sessionId, artifact);
  return pagePath({ kind: "artifact", agentId: at.agentId, path: artifact });
}

/**
 * The line a turn of the conversation carries, or null where it points at none. A file no longer there (or no longer
 * the agent's artifact) drops the pointer here, with nothing said.
 */
export function activeArtifactNote(sessions: Pointers, config: { daemon: { workspaceDir: string }; dashboard: { publicUrl: string } }, at: { agentId: string; sessionId: string }): string | null {
  const path = sessions.activeArtifact(at.sessionId);
  if (!path) return null;
  if (artifactIn(config.daemon.workspaceDir, at.agentId, path) !== path) {
    sessions.setArtifact(at.sessionId, null);
    return null;
  }
  const page = { kind: "artifact" as const, agentId: at.agentId, path };
  const link = dashboardLink(config.dashboard, page) ?? `on the dashboard at /dashboard${pagePath(page)}`;
  return `The active artifact of this conversation is \`${path}\`, its page ${link}; a request about a page, a slide or a mockup with no file named means this one.`;
}
