/**
 * Who a coding CLI is talking to, and what is remembered about them (0.8.5): the lines a model's prompt has as DYNAMIC
 * and RECALL, worded by the same functions. Before, a CLI was given the sender's name in a group and nothing in a DM —
 * where a platform's display name is withheld — so Nix, asked whether it knew who it was talking to, guessed from one
 * message a steer had labelled.
 *
 * A model is told these on every request, in a system prompt it does not keep. A CLI keeps its own context, so it is
 * told them where they changed since its session was last told: a session's first turn, a new person speaking, a fact
 * learned. The conversations of the last days, filed or waiting, are left out: they change with every conversation the
 * household has, the CLI keeps its own of this chat, and `memory` reaches the rest.
 *
 * And how to write where its words go (0.8.10): the platform's line a model's prompt has — Telegram's "usually read on a
 * phone, so do not use tables". A CLI wrote tables there, and the gateway flattened them into lines it did not choose.
 *
 * And the other agents (0.8.11, RFC Part C §C.3): the OTHER AGENTS lines a model's prompt has, by the same two functions.
 * A CLI had their names alone, after `ask_agent:` in its first line: in a room it did not know the token that tags one —
 * on Discord the id, not the name — so it handed work over through `ask_agent`, which nobody in the room saw, and it was
 * not told the hop limit.
 *
 * And how its commands run, where its CLI runs them in a sandbox of its own on the agent's level (`sandboxSaid`): what
 * the sandbox withholds and how one command is given it. A CLI knows its sandbox and not that asking is wanted of it:
 * Codex read that a command had no network and said the link could not be read, without asking, more often than it asked.
 *
 * And the front desk's lines, where the agent is the orchestrator: a room's untagged message is its, as it is a model
 * orchestrator's, in the same words. With one more for a coding CLI (`frontDeskOnCli`): left to itself it takes
 * every request as work for its own shell, and the room's front desk then sits in one long turn while the agent whose
 * work it was is never asked.
 *
 * And the credentials kept for its commands (`credentials.ts`): which of them its own shell has, and which only
 * Nouride's `exec` hands to the command each is kept for.
 */

import { renderRecall } from "@/modules/llm/prompt/recall.ts";
import { busConventionLines, mentionConventionLines } from "@/modules/router/agent-mentions.ts";
import { renderDynamic, writingLine } from "@/modules/llm/prompt/sections.ts";
import type { TurnRequest } from "@/modules/llm/executor/types.ts";
import { idFormsFor } from "@/modules/people/match.ts";

/**
 * What a session was told: who is speaking, what is remembered here, how to write here, and the other agents and how to
 * reach them. Empty where there is none.
 */
export interface Situation {
  who: string;
  recall: string;
  writing: string;
  agents: string;
  /**
   * What its CLI's own sandbox withholds from a command on this level, and how one command is given it
   * (`sandboxSaid`); empty where its commands run in none. Not in a session kept by a build before the line.
   */
  commands?: string;
  /**
   * The credentials kept for its commands, by where each is: its own shell, or Nouride's `exec` alone
   * (`credentialsSaid`); empty where the pack keeps none. Not in a session kept by a build before the line.
   */
  credentials?: string;
}

/**
 * What a front desk on a coding CLI is told beside the orchestrator's own lines: which requests are its to answer, and
 * that handing one over by a tag ends its turn. Said as what the role is, after the lines that name the other agents.
 *
 * The two ways to hand over are told apart, where the turn holds `ask_agent`: told only that "their answer comes from
 * them", an orchestrator on Codex asked the other agent with `ask_agent`, took the answer, and ended its turn with not
 * a word in the room (the e2e VM). A tag's answer is said by the agent tagged; `ask_agent`'s comes back to the asker.
 */
export function frontDeskOnCli(hasAskAgent: boolean): string[] {
  return [
    "- As the front desk you route more than you work: a short request you answer yourself. Work that is another",
    "  agent's goes to that one agent by its tag, in one line that says who has it, and your turn ends with that",
    "  line: its answer comes from it, in this chat.",
    ...(hasAskAgent ? ["- What you ask an agent with `ask_agent` instead comes back to you alone, and nobody here sees it: say it here."] : []),
  ];
}

/**
 * The other agents as a model's OTHER AGENTS section has them, from what the turn carries (`TurnRequest.otherAgents`):
 * in a room each one's tag and the hop limit, in a DM `ask_agent` — and, where the agent's switches leave it out, that
 * nothing reaches them. Both tools are lent (`lent-tools.ts`), so what the turn holds is what the CLI can call.
 */
function agentsOf(req: TurnRequest): string {
  const others = req.otherAgents;
  if (!others || others.names.length === 0) return "";
  const has = (name: string) => req.toolset.definitions.some((definition) => definition.name === name);
  // By its own name: a CLI listed its lent tools folded is told where one its list does not show is (`instruction.ts`).
  const more = { total: others.total ?? 0, ...(has("agent_search") ? { search: "agent_search" } : {}) };
  const lines =
    others.channel === "bus"
      ? busConventionLines({ others: others.names, ...(others.about ? { about: others.about } : {}), ...(others.orchestrator ? { orchestrator: others.orchestrator } : {}), hasTool: has("ask_agent"), hasDelegate: has("delegate"), more })
      : [
          ...mentionConventionLines({ others: others.names, ...(others.about ? { about: others.about } : {}), ...(others.orchestrator ? { orchestrator: others.orchestrator } : {}), ...(others.mentions ? { mentions: others.mentions } : {}), ...(others.frontDesk ? { frontDesk: true } : {}), maxHops: others.maxHops, more }).filter(Boolean),
          ...(others.frontDesk ? frontDeskOnCli(has("ask_agent")) : []),
        ];
  return lines.join("\n").trim();
}

/**
 * This turn's situation. In a turn the daemon started nobody is speaking: who is here and what is remembered stand as the
 * session was told them. How to write does not — a scheduled job's words go to Telegram as a person's do, and a job's
 * session, which no person opened, was told nothing and wrote the tables the line is there to stop.
 */
export function situationOf(req: TurnRequest, told?: Situation, commands = "", credentials = ""): Situation {
  // Who else is here is the room's, not the speaker's: a job's turn is told it as a person's is, and keeps what was told.
  // How its commands run is the level's, whoever started the turn: a job's command meets the same sandbox. And its
  // credentials are the pack's: a job's command is handed the same ones.
  if (req.systemEvent) return { who: told?.who ?? "", recall: told?.recall ?? "", writing: writingLine(req.formatting), agents: agentsOf(req) || (told?.agents ?? ""), commands, credentials };
  const [personRef, personRefPlatform] = req.gatewayId && req.senderId ? idFormsFor({ gatewayId: req.gatewayId, senderId: req.senderId }) : [];
  const who = renderDynamic({
    tools: req.toolset.definitions,
    gateway: req.gateway,
    ...(req.fromPeer ? { fromPeer: req.fromPeer } : {}),
    ...(req.person ? { person: req.person } : {}),
    ...(req.app ? { app: req.app } : {}),
    ...(req.senderName ? { senderName: req.senderName } : {}),
    ...(req.senderVerified ? { senderVerified: true } : {}),
    ...(req.peopleConfigured ? { peopleConfigured: true } : {}),
    ...(personRef ? { personRef } : {}),
    ...(personRefPlatform ? { personRefPlatform } : {}),
  });
  // What the one speaking brings into a group (`Recall.own`) is not told to a CLI: its session keeps every prompt it
  // was given, so the next person's turn would hold what was only the last one's. `who` above is built without it.
  const recall = req.recall ? (renderRecall({ recall: { ...req.recall, recent: [], waiting: [] } }) ?? "") : "";
  return { who, recall, writing: writingLine(req.formatting), agents: agentsOf(req), commands, credentials };
}

/**
 * What of `now` the session was not told yet, as the first prompt's opening; empty where it was told all of it. The
 * other agents are said again when the room's agents change — a third one added — not on every turn.
 */
export function untold(now: Situation, told: Situation | undefined): string {
  const parts = [now.who !== told?.who ? now.who : "", now.recall !== told?.recall ? now.recall : "", now.writing !== told?.writing ? now.writing : "", now.agents !== told?.agents ? now.agents : ""].filter(Boolean);
  const here = parts.length ? `[Nouride: who is here, the other agents and how to write here, said again only when it changes]\n${parts.join("\n\n")}\n\n` : "";
  // A note of its own: it is the level's, changed on the agent's page, and not the room's.
  const commands = now.commands && now.commands !== told?.commands ? `[Nouride: how your commands run on this level, said again only when it changes]\n${now.commands}\n\n` : "";
  // And one for its credentials, the pack's: a credential kept or bound since is said at the session's next turn.
  const credentials = now.credentials && now.credentials !== told?.credentials ? `[Nouride: the credentials kept for your commands, said again only when it changes]\n${now.credentials}\n\n` : "";
  return here + commands + credentials;
}
