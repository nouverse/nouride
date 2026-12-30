/**
 * `agent_copy` — a sign-in or a file of one agent's private folder, given to another as a copy (`setup/agent-copies.ts`).
 * An agent that lacks a sign-in looks here who has it and puts the question itself; the one that has it may give it to
 * several with one question. A person answers: at every level, an admin alone, with no "always"
 * (`HardlineClass` `agent-copy`). A yes makes exactly the copies its question named, and a no is not asked again in that
 * conversation, whichever agent the copy would have come from.
 *
 * A sign-in a person has just made is written down here too, with no question: those allowed it before get the new one.
 */

import { localTime } from "@/commons/clock.ts";
import type { ApprovalRequest, GateDecision, Tool, ToolContext, ToolResult } from "@nouride/shared";
import { signInNamed, listed } from "@/modules/setup/copy-words.ts";
import type { AgentCopies, Brought, CopyPlan, CopyWant, Refused } from "@/modules/setup/agent-copies.ts";
import type { SignIn } from "@/modules/setup/sign-ins.store.ts";

/** How long a person's no stands in a chat: a conversation's day. */
const DENIAL_HOLDS_MS = 24 * 60 * 60_000;
/** How long what was looked up before the gate is kept for it. */
const PLAN_HOLDS_MS = 30_000;
const PLANS_KEPT = 64;
/** The most sign-ins one answer lists, and the most names of what of a folder stayed behind. */
const LISTED = 60;
const LEFT_NAMED = 5;

export interface AgentCopyDeps {
  copies: Pick<AgentCopies, "plan" | "give" | "keep" | "signIns" | "nameOf">;
  /** The questions of this class a person said no to in a chat since then, by their sentence. */
  denied: (gatewayId: string, chatId: string, sinceMs: number) => readonly string[];
  /** The install's time zone, which a sign-in's day is said in. */
  timezone: () => string;
  /** A question as it stands, by its id: what a yes is checked against. */
  approval: (id: string) => Pick<ApprovalRequest, "agentId" | "status" | "hardlineClass" | "reason"> | null;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const said = (content: string): ToolResult => ({ content, isError: false });
const refusal = (content: string): ToolResult => ({ content, isError: true });

/** The copy a call asks for, or why it names none. */
function wanted(args: Record<string, unknown>, by: string): CopyWant | Refused {
  const [site, account, path] = [text(args.site), text(args.account), text(args.path)];
  const to = Array.isArray(args.to) ? args.to.map(text).filter(Boolean) : text(args.to) ? [text(args.to)] : [];
  const from = text(args.from);
  const rest = { by, to, ...(from ? { from } : {}) };
  if (path && !site && !account) return { ...rest, thing: { path } };
  if (site && account && !path) return { ...rest, thing: { site, account } };
  return { refused: "`copy` takes `site` and `account` for a sign-in, or `path` for a file or folder of a private folder." };
}

export function createAgentCopyTool({ copies, denied, approval, timezone }: AgentCopyDeps): Tool {
  const plans = new Map<string, { at: number; plan: CopyPlan | Refused }>();
  const keyOf = (args: Record<string, unknown>, ctx: ToolContext) => `${ctx.agentId}\u0000${ctx.sessionId}\u0000${JSON.stringify(args)}`;
  const planOf = async (args: Record<string, unknown>, ctx: ToolContext): Promise<CopyPlan | Refused> => {
    const want = wanted(args, ctx.agentId);
    return "refused" in want ? want : await copies.plan(want);
  };

  /** What came of a copy, a line for each: the caller's own first, with where it is. */
  const outcome = (plan: CopyPlan, brought: readonly Brought[], ctx: ToolContext): ToolResult => {
    const { signIn } = plan.from;
    const what = signIn ? signInNamed(signIn.site, signIn.account) : plan.from.place;
    const given = brought.filter((one) => one.state === "given");
    const others = given.filter((one) => one.agentId !== ctx.agentId).map((one) => copies.nameOf(one.agentId));
    // A sign-in lands where its agent keeps it, which that agent alone is told; a file at one place for all of them.
    const where = signIn ? "" : `at ${given[0]?.place} `;
    const left = given[0]?.left ?? [];
    const lines = [
      ...given.filter((one) => one.agentId === ctx.agentId).map((one) => (signIn ? `You have the ${what} now, at ${one.place} in your private folder: open it as any login you keep, and go on with what you were doing.` : `You have your own copy now, at ${one.place} in your private folder. Go on with what you were doing.`)),
      ...(others.length > 0 ? [`${listed(others)} ${others.length === 1 ? "has" : "have"} a copy of your ${what} now, ${where}in ${others.length === 1 ? "its" : "their"} own private folder.`] : []),
      ...brought.flatMap((one) =>
        one.state === "waiting"
          ? [`Allowed, and not copied yet: ${one.on === ctx.agentId ? "your browser" : `${copies.nameOf(one.on)}'s browser`} is open on it. It is copied for ${one.agentId === ctx.agentId ? "you" : copies.nameOf(one.agentId)} once that is closed, and this same call says whether it is there, with nobody asked again.`]
          : one.state === "failed"
            ? [`It was not copied for ${one.agentId === ctx.agentId ? "you" : copies.nameOf(one.agentId)}: ${one.why}.${signIn ? "" : " What agents work on together goes in the shared folder."}`]
            : [],
      ),
      ...(left.length > 0 ? [`Not copied, since it is hidden or would run or be obeyed by itself: ${listed(left.length > LEFT_NAMED ? [...left.slice(0, LEFT_NAMED), `${left.length - LEFT_NAMED} more`] : left)}.`] : []),
    ];
    return { content: lines.join("\n"), isError: given.length === 0 };
  };

  const copy = async (args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> => {
    const plan = await planOf(args, ctx);
    if ("refused" in plan) return refusal(plan.refused);
    if (plan.question !== null) {
      const answered = ctx.approved ? approval(ctx.approved.id) : null;
      const theirs = answered?.status === "approved" && answered.agentId === ctx.agentId && answered.hardlineClass === "agent-copy" && answered.reason === plan.question;
      if (!theirs) return refusal("Nothing was copied: no admin's yes to this very question was found. Ask again.");
    }
    return outcome(plan, await copies.give(plan, ctx.agentId, ctx.approved?.id), ctx);
  };

  const keep = async (args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> => {
    const kept = await copies.keep(ctx.agentId, { site: text(args.site), account: text(args.account) }, text(args.path));
    if ("refused" in kept) return refusal(kept.refused);
    const has = [...new Set(kept.others.filter((one) => one.state === "given").map((one) => copies.nameOf(one.agentId)))];
    const lines = [
      `Written down: ${kept.place} is your sign-in to ${kept.site} as ${kept.account}.`,
      ...(has.length > 0 ? [`${listed(has)} ${has.length === 1 ? "has" : "have"} the new one too: tell the person that nobody signs in there again for ${has.length === 1 ? "it" : "them"}.`] : []),
      ...kept.others.flatMap((one) => (one.state === "waiting" ? [`${copies.nameOf(one.agentId)} gets it once ${one.on === ctx.agentId ? "your browser" : `${copies.nameOf(one.on)}'s browser`} there is closed.`] : one.state === "failed" ? [`${copies.nameOf(one.agentId)} did not get it: ${one.why}.`] : [])),
      ...(kept.others.length === 0 && !kept.again && kept.canGive ? ["Tell the person in one line that your other agents can have this sign-in too if they say so, and ask nothing."] : []),
    ];
    return said(lines.join("\n"));
  };

  /** Nobody has that site written down: who is asked before the person is. */
  const nobody = (site: string, unwritten: readonly string[]): string =>
    `No agent has a sign-in to ${site} written down. ${
      unwritten.length > 0
        ? `${listed(unwritten.map((id) => `${copies.nameOf(id)} (${id})`))} ${unwritten.length === 1 ? "keeps a login that is" : "keep logins that are"} not written down: before you ask the person to sign in, ask ${unwritten.length === 1 ? "it whether that is" : "each whether one of them is"} for ${site}, and to write it down with \`keep_sign_in\` if so.`
        : "Where a person says one is signed in there, ask that agent to write it down with `keep_sign_in`."
    }`;

  const signIns = async (args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> => {
    const site = text(args.site);
    const found = await copies.signIns(ctx.agentId, site || undefined);
    if ("refused" in found) return refusal(found.refused);
    const groups = new Map<string, SignIn[]>();
    // Each place of its own; of another agent, which may have it in two browsers, the newest alone.
    const newest = [...found.rows].sort((a, b) => b.signedInAt - a.signedInAt);
    const rows = found.rows.filter((row) => row.agentId === ctx.agentId || row === newest.find((one) => one.agentId === row.agentId && one.site === row.site && one.account === row.account));
    for (const row of rows.slice(0, LISTED)) groups.set(`${row.site} as ${row.account}`, [...(groups.get(`${row.site} as ${row.account}`) ?? []), row]);
    const one = (row: SignIn) => {
      const mine = row.agentId === ctx.agentId;
      const since = row.signedInAt > 0 ? `signed in ${localTime(row.signedInAt, timezone()).day}` : "a new one is on its way, once the browser there is closed";
      return `${mine ? "you" : `${copies.nameOf(row.agentId)} (${row.agentId})`}, ${mine ? `at ${row.place} in your private folder, ` : ""}${since}`;
    };
    const lines = [...groups].map(([name, those]) => `- ${name}: ${[...those].sort((a, b) => Number(b.agentId === ctx.agentId) - Number(a.agentId === ctx.agentId)).map(one).join("; ")}`);
    const newer = found.brought.filter((row) => row.state === "given").map((row) => row.place);
    const behind = found.brought.flatMap((row) => (row.state === "waiting" ? [`A newer sign-in for ${row.place} is copied once ${row.on === ctx.agentId ? "your browser" : `${copies.nameOf(row.on)}'s browser`} there is closed.`] : row.state === "failed" ? [`A newer sign-in was not put at ${row.place}: ${row.why}.`] : []));
    return said(
      [
        ...(site && !found.atSite ? [`${nobody(site, found.unwritten)}${lines.length > 0 ? " Others there are:" : ""}`] : []),
        ...(lines.length > 0 ? lines : site ? [] : ["No sign-in is written down yet."]),
        ...(newer.length > 0 ? [`A newer sign-in was just put at ${newer.join(" and ")}: use that one.`] : []),
        ...behind,
        // Walked with a small model: it knew who had the account, and asked in words whether to ask.
        ...(found.atSite && [...groups.values()].some((those) => those.every((row) => row.agentId !== ctx.agentId)) ? ["One you need and do not have: `copy` it now. That call is the question, so ask the person nothing in words before it."] : []),
      ].join("\n"),
    );
  };

  return {
    requiresApproval: true,
    definition: {
      name: "agent_copy",
      description:
        "A sign-in at a website that another agent has, as a copy of your own: use this before you ask a person anything. " +
        "Also a file of another agent's private folder, and yours given to others. " +
        "`sign_ins`: which agents are signed in where, and where yours are kept. " +
        "`copy`: ask for one, or give yours (`to`); a person answers once, and a sign-in then stays up to date for every agent that has it. " +
        "`keep_sign_in`: write down one a person has just made or made again, its browser closed. " +
        "Files agents work on together go in the shared folder, not through this.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["sign_ins", "copy", "keep_sign_in"] },
          site: { type: "string", description: "The website, by its host name: x.com." },
          account: { type: "string", description: "The account there, as a person knows it: a handle or an address." },
          path: { type: "string", description: "`keep_sign_in`: where it is in your private folder (the browser's profile, the saved login). `copy`: a file or folder of a private folder, for what is no sign-in." },
          from: { type: "string", description: "`copy`: the agent whose it is. Left out for a sign-in, whichever has it." },
          to: { type: "array", items: { type: "string" }, description: "`copy`: the agents that get it. Left out: you." },
        },
        required: ["action"],
      },
    },

    // Looked up first, without holding anything up: the gate asks at once with what was found.
    async beforeGate(args, ctx) {
      if (args.action !== "copy") return;
      const plan = await planOf(args, ctx);
      const key = keyOf(args, ctx);
      plans.delete(key);
      plans.set(key, { at: Date.now(), plan });
      if (plans.size > PLANS_KEPT) plans.delete(plans.keys().next().value!);
    },

    gate(args, ctx): GateDecision {
      if (args.action !== "copy") return { action: "run", via: "ceiling" };
      const kept = plans.get(keyOf(args, ctx));
      if (!kept || Date.now() - kept.at > PLAN_HOLDS_MS) return { action: "refuse", reason: "That copy was not looked up yet: make the same call again." };
      const { plan } = kept;
      if ("refused" in plan) return { action: "refuse", reason: plan.refused };
      if (plan.question === null) return { action: "run", via: "ceiling" };
      const noes = denied(ctx.gatewayId, ctx.chatId, Date.now() - DENIAL_HOLDS_MS);
      if (noes.some((reason) => plan.openings.some((opening) => reason.startsWith(opening)))) {
        return { action: "refuse", reason: "A person said no to this copy earlier in this conversation. Do not ask for it again here: say plainly what you cannot do without it. Where they want it after all, they tell the agent that has it to give it to you." };
      }
      return { action: "ask", grantable: false, hardline: true, hardlineClass: "agent-copy", reason: plan.question };
    },

    async execute(args, ctx): Promise<ToolResult> {
      if (args.action === "copy") return await copy(args, ctx);
      if (args.action === "keep_sign_in") return await keep(args, ctx);
      if (args.action === "sign_ins") return await signIns(args, ctx);
      return refusal("`action` is sign_ins, copy or keep_sign_in.");
    },
  };
}
