/**
 * `secret_save` — keep a credential somebody sent in chat under a name, for good (0.7.17).
 *
 * A credential sent in chat reaches the agent as a handle (`pipeline/chat-secrets.ts`) and lasts an hour. Asked to keep
 * one — "simpan ini sebagai github_token" — the agent names the handle and the name, and the value goes from the
 * daemon's memory to its secret store without passing through the model. The same write the dashboard's Secrets page
 * and `/secret set` make, audited by name and length, never the value.
 *
 * A call that would be refused whoever says yes to it (a handle not held here, a name that is taken) is refused before
 * anybody is asked.
 *
 * Kept, it is handed to every command of the agent that kept it — `[security.exec_secrets] <name> = ["*"]` in its pack,
 * unless the pack already names it — so it works at once; `nouride secret give` and the Secrets page narrow it to some
 * commands, or give it to another agent's.
 *
 * A new name asks as any tool that changes something does, at the agent's approval level. Replacing a stored value
 * always asks a person, whatever the level — it is the credential a provider, a bot or another agent's commands use
 * now, and a turn talked into swapping it for one somebody else sent would leave nothing to see until it was used.
 *
 * A connected app that keeps one (`ToolContext.app`) sent the value itself, and is no chat: its question says so, and is
 * asked as a secret is, a new name too, since every command of the agent is handed it from then on.
 *
 * What is said about it, its fields (0.8.19: `site`, `username`, `used for`, any name), is given with the value, so a
 * token a person sent is kept with what it is for. Given alone, without `from`, the fields change and the value stays:
 * nothing is revealed, so nothing asks, except after the turn read outside content, since every later prompt reads
 * the fields.
 */

import { given } from "@/modules/tools/arguments.ts";
import { auditableArgs, NOT_RECORDED } from "@/modules/tools/audited.ts";
import { assertSecretName, envNamesFor, type TransientSecrets } from "@nouride/secrets";
import type { GateDecision, Tool, ToolContext } from "@nouride/shared";
import { secretScope, type SecretKeeping } from "@/modules/tools/held-secrets.ts";

export function createSecretSaveTool(options: { held: TransientSecrets; keeping: Pick<SecretKeeping, "has" | "keep" | "bind" | "changeFields"> }): Tool {
  /** Why nothing would come of this call, whatever anybody answers; null where something would. */
  const refusal = (args: Record<string, unknown>, ctx: ToolContext): string | null => {
    const { name, from } = asked(args);
    try {
      assertSecretName(name, "`name`");
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
    const fields = fieldsOf(args.fields);
    if (fields === "bad") return "`fields` is an object of names and texts, e.g. {\"domain\": \"github.com\"}.";
    if (!from) return fields ? null : "Give `from` to keep a credential, or `fields` to change what is said about one.";
    // Named only where it is a handle: a value sent in its place is not said again, here or in the record of the refusal.
    if (!options.held.get(from, secretScope(ctx))) {
      if (ctx.app) return "That value is not held any more. Send it again.";
      return `${HANDLE.test(from) ? from : "What `from` says"} is not held in this conversation: it lasts an hour, in the chat it was sent in. Ask for it again.`;
    }
    if (options.keeping.has(name) && args.replace !== true) return `\`${name}\` is already set. Pick another name, or say \`replace: true\`, which asks the person first.`;
    return null;
  };

  return {
    requiresApproval: true,
    definition: {
      name: "secret_save",
      description:
        "Keep a credential somebody sent in this chat under a name, for good, when they ask you to. `from` is its handle ($TMP_SECRET_…); " +
        "`name` is what the secret store will call it; your commands get it from then on as $NAME (upper-case). " +
        "The value never passes through you. A name already set is refused unless `replace` is " +
        "true, and replacing one always asks a person. " +
        "Give `fields` with what you know of it: its site (`site`), its account (`username` or `email`), what it is `used for`, any other name you need. " +
        "Fields are shown to people and to you, so never put a key or a password in one. " +
        "Without `from`, `fields` changes what is said about a stored secret and leaves its value as it is; an empty text removes a field.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Letters, digits, dashes and underscores, e.g. github_token." },
          from: { type: "string", description: "The handle the message gave it, e.g. $TMP_SECRET_3F9A1C2B7D4E." },
          replace: { type: "boolean", description: "Replace the value already stored under this name. Always asks a person." },
          fields: {
            type: "object",
            description: "What is said about it, a name and a text each, e.g. {\"site\": \"github.com\", \"username\": \"nouva-bot\"}. Never a secret.",
            additionalProperties: { type: "string" },
          },
        },
        required: ["name"],
      },
    },

    // What its record keeps: its own fields, and of what it keeps only a handle. A model that sends the value itself, in
    // `from` or in a field of its own making, is refused, and the value is not in the record of the refusal.
    auditArgs: (args) => auditableArgs(Object.fromEntries(Object.entries(args).map(([field, value]) => [field, recorded(field, value) ? value : NOT_RECORDED]))),

    gate(args, ctx): GateDecision {
      const no = refusal(args, ctx);
      // The gate puts the full stop.
      if (no) return { action: "refuse", reason: no.replace(/\.$/, "") };
      const { name, from } = asked(args);
      if (!from) {
        // Only what is said about it: nothing revealed, so nothing asks, unless this turn read outside content first,
        // for every later prompt reads the fields.
        if (ctx.untrustedRead?.length) {
          return { action: "ask", grantable: false, hardline: true, hardlineClass: "config", reason: `it changes what is said about the secret \`${name}\`, which every later prompt reads, and this turn read outside content first (${ctx.untrustedRead.join(", ")})` };
        }
        return { action: "run", via: "ceiling" };
      }
      const sent = ctx.app ? `a value ${ctx.app.name} sent` : `${from} sent in this chat`;
      const keeps = `it keeps ${sent} as the secret \`${name}\`${ctx.app ? `, which every command of ${ctx.agentId} gets from then on` : ""}`;
      if (args.replace === true || ctx.app) {
        return {
          action: "ask",
          grantable: false,
          hardline: true,
          hardlineClass: "secret",
          reason: options.keeping.has(name) ? `it replaces the stored secret \`${name}\` with ${sent}` : keeps,
        };
      }
      return { action: "ask", grantable: true, reason: keeps };
    },

    async execute(args, ctx) {
      // Asked again: the hour may have ended, or the name been taken, while a person was deciding.
      const no = refusal(args, ctx);
      if (no) return { content: no, isError: true };
      const { name, from } = asked(args);
      const said = fieldsOf(args.fields);
      const fields = said === "bad" ? null : said;
      if (!from) {
        const changed = await options.keeping.changeFields({ name, change: { set: fields ?? {} }, actor: `agent:${ctx.agentId}` });
        if (!changed.ok) return { content: `Not changed: ${changed.error}`, isError: true };
        const now = Object.entries(changed.fields ?? {}).map(([field, text]) => `${field}: ${text}`).join(", ");
        return { content: `\`${name}\` now says ${now || "nothing about itself"}. Its value is as it was.`, isError: false };
      }
      const exists = options.keeping.has(name);
      const saved = await options.keeping.keep({ name, value: options.held.get(from, secretScope(ctx))!.value, actor: `agent:${ctx.agentId}`, ...(fields ? { fields: { set: fields } } : {}) });
      if (!saved.ok) return { content: `Not kept: ${saved.error}`, isError: true };
      const kept = exists ? `Replaced ${ctx.app ? `\`${name}\`` : `${from} as \`${name}\``}.` : `Kept ${ctx.app ? "it" : from} as \`${name}\`.`;
      const bound = await options.keeping.bind(ctx.agentId, name);
      const variable = `$${envNamesFor(name)[0]}`;
      if (ctx.app) {
        const handed = !bound.ok ? `No command of ${ctx.agentId} is handed it: ${bound.error}` : bound.changed ? `Every command of ${ctx.agentId} gets it as ${variable}` : `${ctx.agentId}'s settings say which of its commands get it, as ${variable}`;
        return { content: `${kept} ${handed}.`, isError: false };
      }
      if (!bound.ok) {
        return { content: `${kept} Not handed to your commands: ${bound.error}; ${from} still works until its hour is up.`, isError: false };
      }
      // A coding CLI's shell has what its process started with (0.8.11): it is started again with the secret at the
      // agent's next turn (`ExternalAgents.connection`), not this one.
      const when = ctx.lent ? " from your next turn, when your CLI starts again with it" : "";
      return {
        content: bound.changed ? `${kept} Your commands get it as ${variable}${when}.` : `${kept} Your pack already says which commands get it, as ${variable}${when}.`,
        isError: false,
      };
    },
  };
}

const HANDLE = /^\$TMP_SECRET_[0-9A-Z]+$/;
const recorded = (field: string, value: unknown): boolean => (field === "from" ? !given(value) || HANDLE.test(String(value).trim()) : field === "name" || field === "replace" || field === "fields");

/** The name and the handle a call gives, each empty where it gives none. */
function asked(args: Record<string, unknown>): { name: string; from: string } {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return { name: text(args.name), from: text(args.from) };
}

/** `fields` as names and texts, null when not given, "bad" when it is not that shape. */
function fieldsOf(raw: unknown): Record<string, string> | null | "bad" {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw) || Object.values(raw).some((text) => typeof text !== "string")) return "bad";
  return raw as Record<string, string>;
}
