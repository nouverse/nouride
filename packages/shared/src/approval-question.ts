/**
 * What an approval asks, for whoever puts it to a person: a chat, a connected app, an editor. Most are answered by
 * reading the call. Some are not: `read /home/peb/photos/a.jpg` names one file, and a yes to "Nouva asks to read
 * /home/peb/photos." gives the folder for good. The dashboard's own rule is `commons/lib/asked-as.ts`.
 */

import { commandAsked, previewHeadline } from "./approval-preview.ts";
import type { ApprovalRequest } from "./types/tool.ts";

/**
 * The questions that say all of it themselves: who asks, for what of whose, and what a yes allows ("Nestor asks for a
 * copy of Nouva's sign-in to x.com (@nouride_ai). With it …"), and a setting, with whose it is, its value now and the
 * new one. Asked in those words alone: the tool's name and its arguments beside them tell a person nothing more. A
 * command that names another agent's private folder, or changes a setting past the `nouride` tool, is asked under the
 * same class, and is answered by reading the command; so is a command of that tool's that is no setting by its key (a
 * connector added, somebody let in), which comes with the command to show. A folder asked for by name (`folder`) is one
 * too: its arguments are the folder its question names.
 */
export function saysItself({ tool, hardlineClass, preview }: Pick<ApprovalRequest, "tool" | "hardlineClass" | "preview">): boolean {
  const byItsKey = tool === "nouride" && preview?.kind !== "command";
  return (tool === "agent_copy" && hardlineClass === "agent-copy") || (tool === "folder" && hardlineClass === "folder") || (byItsKey && (hardlineClass === "setting" || hardlineClass === "admin-setting"));
}

/**
 * Whether its reason is the question: one of those, or a folder asked for, which the call shows one file of. What a yes
 * to one gives stays: the folder is the agent's from then on, the copy is made, the setting is changed.
 */
export const asksInWords = (request: Pick<ApprovalRequest, "tool" | "hardlineClass" | "preview">): boolean =>
  saysItself(request) || (request.hardlineClass === "folder" && request.preview?.kind !== "command");

/** What the call is about, as a line: its command, its file, else what it was given. Empty where its tool's name says it all. */
export function askedAbout(request: Pick<ApprovalRequest, "params" | "preview">): string {
  const about = commandAsked(request) ?? (request.preview ? previewHeadline(request.preview) : "");
  return about === "{}" ? "" : about;
}
