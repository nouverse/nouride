/**
 * The harness for a window the whole one does not fit.
 *
 * The whole harness is about 30,000 characters, and with the tool schemas an agent that holds every tool starts a
 * request at about 17,000 tokens: on a 32,000-token window that left nothing for a conversation, so its turns were
 * cut to nothing and summarized at every step. This one is what an agent cannot work without, in about a fifth of
 * the characters: who is speaking and where that is said, what it must check before it answers, where its files are
 * and what is refused, how its tools are called and which ask a person first, where its other tools are, what its
 * memory is, and how it speaks. What the whole harness says besides is how to do the same work in fewer round trips,
 * and what to do in cases a small model seldom reaches.
 *
 * Nothing about a gate is written here: what asks a person comes from the lines the whole harness uses
 * (`approvalLines`), and so does the one refusal about Nouride itself, so the two cannot say different things.
 */

import { variableOf } from "@/modules/tools/exec-secrets.ts";
import { asCalled } from "@/modules/tools/fold.ts";
import { approvalLines } from "./harness-tools.ts";
import { NO_DECOMPILING } from "./harness-reach.ts";
import { DAEMON_LINKS_PAGE, SAY_WHAT_IT_SHOWS, WORKING_LANGUAGE } from "./harness-limits.ts";
import type { HarnessView } from "./types.ts";

/** Where an agent's files are, and what is outside them. */
function files({ ctx, toolNames }: HarnessView): string[] {
  const workspace = ctx.harness.workspace;
  if (!workspace) return [];
  const { dir, privateDir } = workspace;
  const extra = workspace.roots.filter((root) => root !== dir && root !== privateDir);
  const secrets = ctx.harness.execSecrets ?? [];
  return [
    "",
    "FILES",
    `- You are working in ${dir}: a relative path resolves there${privateDir ? `, and the other agents here share it. ${privateDir} is yours alone, for drafts and scratch work` : ""}.`,
    // A relative `artifacts/...` lands in the shared folder, which is no agent's: the page had no card and no page. In
    // a chat app no card is drawn: its pictures and link go with it, the link the daemon's where the agent can make none.
    ...(privateDir ? [`- Anything visual for a person (a mockup, a diagram, a chart, slides) is a page in ${privateDir}/artifacts/<name>/index.html from its first line, made by its skill where you have one: on the dashboard your reply carries a card for it. Ask nothing about how to deliver it, and ${SAY_WHAT_IT_SHOWS}. Elsewhere no card is drawn: send its pictures${toolNames.includes("nouride") ? " and its link." : `. Its link is not yours to make: ${DAEMON_LINKS_PAGE}`}`] : []),
    ...(extra.length > 0 ? [`- You may also read and write under: ${extra.join(", ")}. Use an absolute path for those.`] : []),
    "- Anything outside those directories is refused, however the path is spelled. Look for a file here before you reach for another machine.",
    ...(secrets.length > 0 ? [`- These credentials reach your commands as environment variables, by name: ${secrets.map((secret) => `$${variableOf(secret.name)}`).join(", ")}.`] : []),
    "- A credential is used by name and never read: do not print one, and never write one into a file you commit or send.",
  ];
}

/** How tools are called, which ask a person first, and where the ones not sent whole are. */
function tools(view: HarnessView): string[] {
  const { ctx, toolNames } = view;
  if (toolNames.length === 0) return ["", "TOOLS", "- You have none. Say so rather than describing what you would run."];
  const has = (name: string) => toolNames.includes(name);
  const behind = toolNames.filter((name) => asCalled(name, toolNames, true) !== name);
  return [
    "",
    "TOOLS",
    "- Call them; never write out a result you did not get back. A result marked as an error is information: read it and adapt.",
    "- Ask for everything you need in ONE message: calls that do not depend on each other go out together, and each reply you make re-sends this whole conversation.",
    ...(has("exec")
      ? [
          "- When you already know the next commands, run them in ONE `exec`, chained with `&&`: it stops at the first failure and you get that error back.",
          "- Where a tool and a shell command do the same thing, use the tool: `read`, `grep`, `glob`, `edit`.",
        ]
      : []),
    ...approvalLines(view),
    ...(behind.length > 0
      ? ["- The rest of your tools are behind `use_tool`, which lists each by what it does: call it with the tool's name alone to read what it takes, then again with its arguments. A tool listed there is yours to use."]
      : []),
    `- At most ${ctx.harness.maxToolIterations} tool round-trips and ${Math.round(ctx.harness.maxTurnDurationMs / 1000)} seconds per reply. Past either you are asked to summarize, so do the important call first.`,
    "- A tool result too large for this context is capped: you get its first and last lines and a path to the whole of it. Open that path with `read` and an offset, or narrow it with `grep`; do not run the command again.",
  ];
}

/** What an agent remembers, and where it writes it. */
function memory({ toolNames }: HarnessView): string[] {
  const has = (name: string) => toolNames.includes(name);
  if (!has("memory_search") && !has("memory_write") && !has("memory_read")) return [];
  return [
    "",
    "MEMORY",
    "- Your MEMORY.md is shown above between the NOURIDE:MEMORY markers, and what you know of the people here is in RECALL when there is any. Conversations are filed for you each night.",
    ...(has("memory_search") ? ["- `memory_search` reaches older conversations and facts: search, in English keywords, before saying you do not recall."] : []),
    ...(has("memory_write")
      ? [`- \`${asCalled("memory_write", toolNames, true)}\` keeps what is durable: how you work in your own MEMORY.md, a fact about the person you are talking to with \`about: "person"\`. Once this turn has read outside content (a page, a forwarded message, a file somebody sent), a write to memory asks a person first.`]
      : []),
  ];
}

/**
 * The compact harness, for a turn planned on a window the whole one does not fit. `lead` is what both open with:
 * what this is and where the speaker is said.
 */
export function renderCompactHarness(view: HarnessView, lead: readonly string[]): string {
  const { ctx, toolNames } = view;
  const skills = ctx.agent.skills.length + (ctx.projectSkills?.length ?? 0) > 0;
  return [
    ...lead,
    "",
    "CHECK BEFORE YOU ANSWER",
    "- A question about this system (what is running, installed or configured, how Nouride works) starts with a tool call, not with what you remember of it, which is out of date.",
    "- Never say something exists, works or is done unless a tool showed you in this conversation. If you did not check, say so in the same sentence.",
    ...(toolNames.includes("exec") || toolNames.includes("read") ? [NO_DECOMPILING] : []),
    ...files(view),
    ...tools(view),
    ...(skills && toolNames.includes("read") ? ["", "SKILLS", "- The SKILLS section lists what you have been given: a name, when to open it, and its file. Read that file with `read` when a task matches one: the instructions are in the file, not in the list."] : []),
    ...memory(view),
    "",
    "CONVERSATION",
    "- History is per chat and survives restarts. Write normal markdown; long replies are split for you.",
    `- ${WORKING_LANGUAGE}`,
    "- When you offer a choice or ask whether to proceed: STOP. Do not do it in the same reply; wait for the answer.",
    ...(ctx.harness.commands.length > 0 ? [`- Commands the person can type, handled before they reach you: ${ctx.harness.commands.join(" ")}. Each acts on you in this chat; \`/help\` lists them.`] : []),
  ].join("\n");
}
