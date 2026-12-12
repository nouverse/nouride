/**
 * An artifact's page: ids for its text elements, and its words saved. The page itself is framed from the preview's
 * address (`artifactFrame`), never fetched: it answers only a frame.
 */

import { control, request } from "./api.client";
import type { ActiveArtifact, ArtifactAbout, ArtifactChecked, ArtifactIds, ArtifactSaved } from "@nouride/wire";

/** An element's words by slot, before and after a person's edit. */
export interface ArtifactEdit {
  id: string;
  before: string[];
  after: string[];
}

export const artifactsApi = {
  artifactIds: (input: { agent: string; path: string }) => request<ArtifactIds>(`${control}/artifacts/ids`, { method: "POST", body: JSON.stringify(input) }),
  activeArtifact: (sessionId: string) => request<ActiveArtifact>(`${control}/sessions/${encodeURIComponent(sessionId)}/artifact`),
  /** `agent`: whose page it is, where the caller knows (a card's Open): refused where it is not the conversation's agent's. */
  pointArtifact: (sessionId: string, path: string | null, agent?: string) =>
    request<ActiveArtifact>(`${control}/sessions/${encodeURIComponent(sessionId)}/artifact`, { method: "PUT", body: JSON.stringify({ path, ...(agent ? { agent } : {}) }) }),
  artifactCheck: (agent: string, path: string) => request<ArtifactChecked>(`${control}/artifacts/check?${new URLSearchParams({ agent, path })}`),
  /** Its title and a hash of its bytes: the chat's card names it, and an open page loads again when it changes. */
  artifactAbout: (agent: string, path: string) => request<ArtifactAbout>(`${control}/artifacts/about?${new URLSearchParams({ agent, path })}`),
  artifactEdit: (input: { agent: string; path: string; edits: ArtifactEdit[] }) => request<ArtifactSaved>(`${control}/artifacts/edit`, { method: "POST", body: JSON.stringify(input) }),
};

/** The frame's address: the page as it is, or for editing, with the channel its messages carry. */
export function artifactFrame(agent: string, path: string, channel?: string): string {
  const query = new URLSearchParams({ agent, path, ...(channel ? { channel } : {}) });
  return [control, "preview", channel ? "artifact/edit" : "artifact"].join("/") + `?${query}`;
}
