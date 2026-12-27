/**
 * The harness for a window the whole one does not fit.
 *
 * The whole harness is about 28,000 characters, and with the tool schemas an agent that holds every tool starts a
 * request at about 15,000 tokens: on a 32,000-token window that leaves too little for a conversation, so its turns
 * were cut to nothing and summarized at every step. This one is what an agent cannot work without, in about a
 * quarter of the characters: who is speaking and where that is said, what it must check before it answers, where
 * its files are and what is refused, how its tools are called and which ask a person first, where its other tools
 * are, what its memory is, and how it speaks. What the whole harness says besides is how to do the same work in
 * fewer round trips, and what to do in cases a small model seldom reaches.
 *
 * Nothing about a gate is written here: what asks a person comes from the lines the whole harness uses
 * (`approvalLines`), and so does the one refusal about Nouride itself, so the two cannot say different things.
 */

import { variableOf } from "@/modules/tools/exec-secrets.ts";
import { asCalled } from "@/modules/tools/fold.ts";
import { approvalLines } from "./harness-tools.ts";
import { NO_DECOMPILING } from "./harness-reach.ts";
import { FOLDER_ASK, WORKING_LANGUAGE } from "./harness-limits.ts";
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
    // A relative `artifacts/...` lands in the shared folder, which is no agent's: the page had no card and no page. The
    // rest is the `artifacts` skill's (`harness-files.ts` says what and why).
    ...(privateDir ? [`- Anything for a person to look at or read (a mockup, a diagram, a chart, slides, a document, a report) is a page in ${privateDir}/artifacts/<name>/index.html from its first line. Read the \`artifacts\` skill before you make or change one, and its kind's where you have it.`] : []),
    ...(extra.length > 0 ? [`- You may also read and write under: ${extra.join(", ")}. Use an absolute path for those.`] : []),
    ...(workspace.readOnly?.length ? [`- You may read, and never write, under: ${workspace.readOnly.join(", ")}.`] : []),
    "- Anything outside those directories is refused, however the path is spelled. Look for a file here before you reach for another machine.",
    ...(toolNames.includes("folder") ? [`- ${FOLDER_ASK}`] : []),
    ...(secrets.length > 0 ? [`- These credentials reach your commands as environment variables, by name: ${secrets.map((secret) => `$${variableOf(secret.name)}`).join(", ")}.`] : []),
    "- A credential is used by name and never read: do not print one, and never write one into a file you commit or send.",
  ];
}

/** How tools are called, which ask a person first, and where the ones not sent whole are. */
function tools(view: HarnessView): string[] {
  const { ctx, toolNames } = view;
  if (toolNames.length === 0) return ["", "TOOLS", "- You have none. Say so rather than describing what you would run."];
  const has = (name: string) => toolNames.includes(name);
  const behind = toolNames.filter((name) => asCalled(name, ctx.tools, true) !== name);
  const servers = ctx.tools.some((tool) => tool.origin && behind.includes(tool.name));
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
      ? [`- The rest of your tools are behind \`use_tool\`, which lists each by what it does${servers ? " and each MCP server by how many tools it holds" : ""}: call it with the tool's name alone to read what it takes${servers ? " (words for what you want done find a server's tool)" : ""}, then again with its arguments. A tool listed there is yours to use.`]
      : []),
    ctx.harness.longestMs === undefined
      ? `- At most ${ctx.harness.maxToolIterations} tool round-trips per reply, then you must summarize: do the important call first. ${Math.round(ctx.harness.maxTurnDurationMs / 1000)} seconds without a step stop it.`
      : `- At most ${ctx.harness.maxToolIterations} tool round-trips and ${Math.max(1, Math.round(ctx.harness.longestMs / 60_000))} minutes in all. Past either you are asked to summarize, so do the important call first.`,
    "- A tool result too large for this context is capped: you get its first and last lines and a path to the whole of it. Open that path with `read` and an offset, or narrow it with `grep`; do not run the command again.",
  ];
}

/** What an agent remembers, and where it writes it. */
function memory({ ctx, toolNames }: HarnessView): string[] {
  const has = (name: string) => toolNames.includes(name);
  if (!has("memory") && !has("memory_write")) return [];
  return [
    "",
    "MEMORY",
    "- Your MEMORY.md is shown above between the NOURIDE:MEMORY markers, and what you know of the people here is in RECALL when there is any. Conversations are filed for you each night.",
    ...(has("memory") ? ["- `memory` reaches older conversations and facts: search, in English keywords, before saying you do not recall."] : []),
    ...(has("memory_write")
      ? [`- \`${asCalled("memory_write", ctx.tools, true)}\` keeps what is durable: how you work in your own MEMORY.md${has("person") ? ", a fact about the person you are talking to with `person`" : ""}. Once this turn has read outside content (a page, a forwarded message, a file somebody sent), a write to memory asks a person first.`]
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
