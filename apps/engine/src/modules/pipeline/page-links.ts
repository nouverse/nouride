/**
 * The way to the pages a turn made, under its answer in a chat app: "Open page", a button on Telegram and Discord, a
 * line on WhatsApp (`OutboundMessage.links`). The daemon's, from the turn's own steps (`tool_done.page`, the signal the
 * dashboard draws its card from), whatever the agent's words said: an agent that forgot the page's link, or could not
 * make one, still leaves the person a way to it. It opens the page full screen with its chat (`?from=`).
 *
 * Given by the one rule for a dashboard link in a chat (`web/links.ts`): none without a public dashboard address, none
 * in a DM whose person holds no account. Where none goes, nothing is added.
 */

import type { MessageLink } from "@nouride/shared";
import { artifactOfPage, type LinkFor, type LinkReader } from "@/modules/web/links.ts";

/** The most pages a reply carries a way to: past them the card on the dashboard lists every one. */
const MOST = 3;

/** A page's name for a person: its folder under `artifacts/`, or the file where it stands alone there. */
function nameOf(path: string): string {
  const parts = path.split("/");
  return parts.length > 2 ? parts[1]! : (parts.at(-1) ?? path);
}

/**
 * The pages' own names, for a message that carries their links with no words of the agent's over them: a turn that
 * sent the picture and said nothing. A name and not a sentence: it is read in any language.
 */
export function pageNames(pages: readonly string[]): string {
  const names = pages.flatMap((page) => {
    const artifact = artifactOfPage(page);
    return artifact ? [nameOf(artifact.path)] : [];
  });
  return [...new Set(names)].slice(0, MOST).join(", ");
}

export function pageLinks(pages: readonly string[], linkFor: LinkFor | undefined, reader: LinkReader, conversation: string): MessageLink[] {
  if (!linkFor) return [];
  const artifacts = pages.flatMap((page) => {
    const artifact = artifactOfPage(page);
    return artifact ? [artifact] : [];
  });
  const shown = artifacts.slice(0, MOST);
  return shown.flatMap((artifact) => {
    const url = linkFor(reader, { kind: "artifact", agentId: artifact.agentId, path: artifact.path, from: conversation });
    return url ? [{ label: shown.length > 1 ? `Open ${nameOf(artifact.path)}` : "Open page", url }] : [];
  });
}
