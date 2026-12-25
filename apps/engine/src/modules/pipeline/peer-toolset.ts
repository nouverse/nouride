/**
 * The tools an asked agent works with in its turn (`peer-turn.ts`): its own, less what an asked agent may not hold, plus
 * the one lent to it there.
 */

import type { Tool } from "@nouride/shared";
import { planOnly } from "@/modules/tools/builtins/notes.ts";
import type { resolveToolset } from "@/modules/tools/registry.ts";

/**
 * A tool as an asked agent calls it: told who asked (`ToolContext.askedBy`), so `exec` keeps its commands in the
 * foreground and says where a job it was asked to start reports — to the agent that asked, never to this one.
 */
function askedBy(tool: Tool | undefined, asker: string): Tool | undefined {
  return tool ? { ...tool, execute: (args, ctx) => tool.execute(args, { ...ctx, askedBy: asker }) } : undefined;
}

/**
 * Its own tools an asked agent is not given in such a turn: `ask_agent`, for the reason below, and `ask_choice`. That one
 * puts a question to the person and ends the turn, and their pick is their next message to the agent that put it: the agent
 * that asked was handed an empty answer, and the pick went to this one, in a chat of its own. What it needs from the person
 * it says in its answer.
 */
const NOT_FOR_PEERS: ReadonlySet<string> = new Set(["ask_agent", "ask_choice"]);

/**
 * What an asked agent works with: its own tools, told who asked (`askedBy`), less those, plus one lent to this turn.
 *
 * One level, the same rule `delegate` follows and for the same reason: an agent that can ask an agent that can ask back
 * is a chain of paid provider calls with no ceiling, started by a model. A peer that needs somebody else says so in its
 * answer, and the caller decides. It holds for a peer working in the background too: it has no `ask_agent` at
 * all, so it can neither wait on another agent nor move one behind itself — no ping-pong of agents asking each other in
 * the background. Of `notes` it holds the plan alone: the conversation's notes are the asker's, and it is handed a copy
 * of the task (`workNotesCopy`). And `tell_asker`, a later word to the agent that asked (`ask-update.ts`): it sends words between two
 * agents of this install and nothing outside it, so there is nothing to ask a person about.
 */
export function peerToolset(toolset: ReturnType<typeof resolveToolset>, asker: string, tellAsker: Tool): ReturnType<typeof resolveToolset> {
  const notForPeers = (name: string) => NOT_FOR_PEERS.has(name);
  const lent = tellAsker.definition.name;
  return {
    ...toolset,
    definitions: [...toolset.definitions.filter((d) => !notForPeers(d.name)).map((d) => (d.name === "notes" ? planOnly(d) : d)), tellAsker.definition],
    get: (name) => (name === lent ? tellAsker : notForPeers(name) ? undefined : askedBy(toolset.get(name), asker)),
    gate: (name, args, at) => (name === lent ? { action: "run", via: "ceiling" } : toolset.gate(name, args, at)),
    parallelSafe: (name) => name !== lent && toolset.parallelSafe(name),
  };
}
