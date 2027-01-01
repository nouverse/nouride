/**
 * Where an editor's conversations are held, for `nouride acp`: by this machine's daemon, reached as every command
 * reaches it (`control.ts`), or in a Nouride anywhere, with the key of an app connected there (`app.ts`). What is said
 * to the editor, and how, is the same through both (`commands/acp.ts`, `updates.ts`).
 */

import { writtenOnOneLine, writtenOut } from "@nouride/shared";
import { AcpError, type ContentBlock, RESOURCE_NOT_FOUND, type SessionChannel, type Speaker, type StopReason } from "@nouride/acp";
import { drawn } from "@nouride/cli-kit";
import { fenced, literal } from "./prompt.ts";

/** One prompt, while it is answered. */
export interface Prompt {
  session: string;
  blocks: ContentBlock[];
  /** Where what happens is told. */
  channel: SessionChannel;
  /** Ends when the editor calls the prompt off: the agent is stopped then, however far it is. */
  signal: AbortSignal;
}

/** What went wrong, for whoever set this up: on stderr, since stdout is the protocol's. */
export const trouble = (what: unknown): void => void process.stderr.write(`${drawn(`nouride acp: ${what instanceof Error ? what.message : String(what)}`)}\n`);

/**
 * No such session, which an app answers by beginning one. `other`: it is there, with another agent than the app names
 * since. Gone on with, the app's setting would change nothing, and a new agent would have read none of what was said.
 */
export function notFound(session: string, other?: { its: string; asked: string }): AcpError {
  const why = other ? ` with ${other.asked}. It is with ${other.its}: start a new one` : "";
  return new AcpError(RESOURCE_NOT_FOUND, `Session not found: ${session}${why}`, { sessionId: session });
}

/** A call that needs a yes: its tool, what it is about, and the question where the call does not say what a yes gives. */
export interface Asking {
  tool: string;
  what?: string;
  question?: string;
}

/** Such a call as the app's own prompt names it: as the agent's steps do (`commons/activity.ts`), since it is one of them, and whole. */
export const callAsked = ({ tool, what }: Asking): string => writtenOnOneLine(what ? `${tool} ${what}` : tool);

/** One the app is not to answer for its person, in the answer: what it is, and where they do. */
export function waitsForYou({ tool, what, question }: Asking, where: string): string {
  if (question) return `Waiting for your yes in Nouride. ${literal(writtenOut(question))} ${where}`;
  return `Waiting for your yes in Nouride, to use ${writtenOnOneLine(tool)}.${what ? `\n\n${fenced(writtenOut(what))}\n\n` : " "}${where}`;
}

export interface Door {
  /** The editor said who it is. */
  from?(editor: Speaker): void;
  /** A conversation the editor begins, in that folder. Refused where no agent would answer in it. */
  open(session: string, cwd: string): Promise<void>;
  /** One from before, told from its beginning, and answered by its own agent. Refused as not found where there is none (`notFound`). */
  again(session: string, cwd: string, channel: SessionChannel): Promise<void>;
  /** Answered once the agent is done, and what came of it is told. */
  prompt(prompt: Prompt): Promise<StopReason>;
}
