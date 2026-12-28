/**
 * A question for a yes as a person reads it: its sentence, what a yes would allow, and whether the command or the
 * arguments still have to stand under it. Used wherever one is drawn (Home, a chat, a mission's page and its history).
 */

import type { ApprovalPreview } from "@nouride/wire";

export interface Asked {
  /** The question whole, where it is a sentence of its own rather than a tool's use. */
  question?: string;
  /** Why it is asked, or what a yes would allow. */
  more?: string;
  /** Its question names whose it is, what it is and who gets it: its arguments under it would say it again. */
  whole: boolean;
}

/** A question as the daemon sends one: why it is asked, its class, the tool and what the preview is of. */
export interface AskedFor {
  reason?: string | undefined;
  hardlineClass?: string | undefined;
  tool: string;
  kind?: ApprovalPreview["kind"] | undefined;
}

/** A setting an agent asks to change by its key, said whole by its question. Anything else of that tool's comes with the command to show. */
export const asksSetting = ({ tool, hardlineClass, kind }: AskedFor): boolean => tool === "nouride" && kind !== "command" && (hardlineClass === "setting" || hardlineClass === "admin-setting");

/**
 * An agent asking for a folder, for a copy of what is another's or for a setting to be changed: its question is the
 * whole of it ("Nouva asks to read and write /home/peb/projects."), not a tool's use with the question under it. A
 * command that names another agent's private folder is asked as a copy is, and is shown as the command it is.
 *
 * A connector, a saved secret or a group of the machine's is asked for in a sentence too ("nova asks to add the
 * connector crm for itself."), and the command stays under it: which program, with which words, is only there.
 *
 * Its first sentence is the question, then what a yes would allow. A name in quotes is read past whole, since a file may
 * be called what reads as the end of one.
 */
export function askedAs({ reason, ...asked }: AskedFor): Asked {
  const { hardlineClass, tool } = asked;
  const whole = asksSetting(asked) || (hardlineClass === "agent-copy" && tool === "agent_copy") || (hardlineClass === "folder" && tool === "folder");
  const named = !whole && tool === "nouride" && /^\S+ asks\b/.test(reason ?? "");
  if (!reason || !(whole || named || hardlineClass === "folder")) return { ...(reason ? { more: reason } : {}), whole };
  // The daemon's sentence, whose names stand between backticks and which has no stop of its own.
  const said = named ? `${reason.replaceAll("`", "")}${/[.!?]$/.test(reason) ? "" : "."}` : reason;
  const question = /^(?:"[^"]*"|[^"])*?[.!?](?=\s+\p{Lu}|$)/su.exec(said)?.[0] ?? said;
  const more = said.slice(question.length).trim();
  return { question, ...(more ? { more } : {}), whole };
}

/**
 * What its yes is called, on the button and after it was given. A tool's use is allowed the once, and asked about again.
 * A question in words of its own gives something that stays: the folder is the agent's from then on, the setting changed.
 */
export const yesTo = (asked: AskedFor): { press: string; done: string } => (askedAs(asked).question ? { press: "Allow", done: "Allowed" } : { press: "Allow once", done: "Allowed once" });
