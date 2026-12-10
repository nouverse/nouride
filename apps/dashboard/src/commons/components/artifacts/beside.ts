/**
 * Where an artifact opens from a chat: beside the conversation on the Chats page from a laptop's width up, which that
 * page provides (`OpenArtifactContext`); anywhere else, and on a phone, full screen on the page's own address, with the
 * conversation it came from (`from`), so its bar leads back there and its field asks the same agent.
 */

import { createContext } from "react";

export interface ArtifactAt {
  agentId: string;
  /** In the agent's folder: `artifacts/pempek/index.html`. */
  path: string;
}

/** Opens a page beside the conversation; null where nothing beside it can (the floating chat, a room). */
export const OpenArtifactContext = createContext<((at: ArtifactAt) => void) | null>(null);

/** A step's `page` as the artifact it names: `/artifacts/<agent>/<path>`, or null for any other page. */
export function artifactOfPage(page: string): ArtifactAt | null {
  const match = /^\/artifacts\/([^/]+)\/(.+)$/.exec(page);
  return match ? { agentId: decodeURIComponent(match[1]!), path: match[2]!.split("/").map(decodeURIComponent).join("/") } : null;
}

/** The Chats page's search value for a page open beside a conversation, and back. */
export const besideValue = (at: ArtifactAt) => `${at.agentId}/${at.path}`;
export function besideOf(value: string | undefined): ArtifactAt | null {
  const at = value?.indexOf("/") ?? -1;
  return value && at > 0 ? { agentId: value.slice(0, at), path: value.slice(at + 1) } : null;
}

/** A page's name where it has no title of its own: its folder under `artifacts/`, or its file. */
export function folderName(path: string): string {
  const parts = path.split("/");
  return parts.at(-1) === "index.html" && parts.length > 1 ? parts.at(-2)! : parts.at(-1)!;
}
