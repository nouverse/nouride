/**
 * An agent's coding CLI as the model of Nouride's own work around it: on an install set up on a subscription alone,
 * the agent names no model, and the person picked that CLI's model for everything it does. What asks a model in words
 * and reads words back (the learning pass, the weekly review of skills, a summary, a side question) is answered by one
 * helper prompt to the CLI (`helper-prompt.ts`): no tool of Nouride's, every question of the CLI's a no, a session of
 * its own. Without this each of them asked a provider that was not there, and was off.
 *
 * It answers in words only. A request's tools are not offered to the CLI and no tool call comes back, so what needs a
 * tool loop does not run on it: a helper's turn goes to the CLI as a turn (`pipeline/subagent.ts`).
 *
 * What the CLI says a prompt took is the call's usage, all of it counted as input, since a CLI says one number. A CLI
 * that says none gets this daemon's own estimate of the words, marked as one.
 */

import { estimateTokens } from "@nouride/llm";
import type { ChatParams, ChatResponse, CliTiers, LLMProvider, LoadedAgent } from "@nouride/shared";
import type { CliConnection } from "./connection.ts";
import { promptOnce, type HelperAnswer } from "./helper-prompt.ts";
import { OWN_MODEL } from "./rotation.ts";

const said = (content: ChatParams["messages"][number]["content"]): string =>
  typeof content === "string" ? content : content.map((part) => (part.type === "text" ? part.text : `[${part.type}]`)).join("\n");

/** A request's system prompt and messages as the one text a helper prompt is: the instructions, then what was said. */
export function helperText(params: Pick<ChatParams, "system" | "messages">): string {
  const system = typeof params.system === "string" ? params.system : (params.system ?? []).map((block) => block.text).join("\n\n");
  const turns = params.messages.map((message) => (params.messages.length === 1 && message.role === "user" ? said(message.content) : `${message.role}: ${said(message.content)}`));
  return [system, ...turns].filter((part) => part.trim().length > 0).join("\n\n");
}

/**
 * The model of its CLI a helper prompt runs on: the one its job asked for where that is the agent's own lighter or
 * stronger model of the CLI, else the one the agent runs on, which is what its page says its side work uses.
 *
 * Anything else a job carries is not asked of the CLI. A job with no tier falls back to the agent's `[llm]` model: a
 * name on another endpoint, or what was left of one when the install moved to a subscription alone.
 */
export function helperCliModel(external: CliTiers, asked: string | undefined): string | undefined {
  return asked && (asked === external.smallModel || asked === external.highModel) ? asked : external.model;
}

/**
 * One helper prompt to an agent's CLI, on the model its job names (`helperCliModel`). The night's memory pass and the
 * provider below both ask through this, so neither can leave the model out: the pass ran on the CLI's own default
 * whatever the agent's page had chosen.
 */
export const askThroughCli =
  (clis: { connection(agent: LoadedAgent, model?: string): Promise<CliConnection>; promptRuns?(cli: CliConnection, key: string, at: number, ended: boolean): void }) =>
  async (agent: LoadedAgent, text: string, model?: string, signal?: AbortSignal): Promise<HelperAnswer> => {
    const runs = helperCliModel(agent.config.external ?? {}, model);
    // With the model it runs on: an account's limit is by model, and with none named the CLI stays on the account it is on.
    const cli = await clis.connection(agent, runs ?? OWN_MODEL);
    return await promptOnce(cli, text, runs, (key, at, ended) => clis.promptRuns?.(cli, key, at, ended), signal);
  };

/** `named`: what answered, for the usage's record: the CLI as it is called. */
export function providerThroughCli(ask: (text: string, model?: string, signal?: AbortSignal) => Promise<HelperAnswer>, named: string): LLMProvider {
  const chat = async (params: ChatParams): Promise<ChatResponse> => {
    const text = helperText(params);
    // The request's model is the one its job resolved for the agent: its CLI's own for a tier (`tiersOf`), or a name
    // that is not the CLI's at all, which `helperCliModel` leaves unasked.
    const answer = await ask(text, params.model || undefined, params.signal);
    const usage = answer.tokens !== null ? { inputTokens: answer.tokens, outputTokens: 0 } : { inputTokens: estimateTokens(text), outputTokens: estimateTokens(answer.text), estimated: true as const };
    return { text: answer.text, toolCalls: [], stopReason: "stop", usage, model: named };
  };
  return {
    kind: "openai",
    baseUrl: "",
    chat,
    stream: async function* (params) {
      const answered = await chat(params);
      if (answered.text) yield { type: "text", delta: answered.text };
      yield { type: "usage", usage: answered.usage };
      yield { type: "done", stopReason: answered.stopReason };
    },
  };
}

/**
 * The provider of an agent a coding CLI answers, where it names no model of Nouride's: its CLI, started when first
 * asked. `loaded`: the agent as it is loaded now, by its id; one that is gone or no longer on a CLI has none.
 */
export function cliProviderOf(
  clis: { connection(agent: LoadedAgent, model?: string): Promise<CliConnection>; row(id: string): { name: string } | undefined },
  loaded: (agentId: string) => LoadedAgent | undefined,
): (agent: Pick<LoadedAgent, "config">) => LLMProvider | undefined {
  const ask = askThroughCli(clis);
  return (agent) => {
    const cli = agent.config.external?.cli;
    if (!cli) return undefined;
    return providerThroughCli(async (text, model, signal) => {
      const now = loaded(agent.config.id);
      if (!now?.config.external) throw new Error(`${agent.config.id} is no longer an agent a coding CLI answers`);
      return ask(now, text, model, signal);
    }, clis.row(cli)?.name ?? cli);
  };
}
