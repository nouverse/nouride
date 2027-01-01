/**
 * A conversation's name: a few words a model gives it once its first answer has gone out, in place of the first thing
 * asked, cut, which is what the chat list said before (a pasted address, half a sentence).
 *
 * - Every agent: one on a provider asks its small model (`tierModel`), one a coding CLI answers asks its CLI, on the
 *   CLI's small model where it names one (`providersOf`, `helper-provider.ts`).
 * - Once: after the first answer of a person's private conversation, and not again, whatever the answer. A call that
 *   fails leaves no name, and the list keeps saying the first thing asked.
 * - Short to ask: the first message and the start of the answer, each cut; short to answer: its first line, at most
 *   `NAME_CHARS` characters, cut at a word.
 * - In the turn's own slot once its answer is out, as the compaction after a reply: nobody waits on it but a message
 *   sent in those seconds, and never past `NAMING_MS` or the turn's own stop (a shutdown, `/stop`), whatever the
 *   provider does with the signal: a coding CLI's prompt is let go while it ends. Metered as `title` under the turn.
 *   Groups and rooms keep the names their platform or a person gave them.
 * - Not one an app holds: it opens one for each thing it asks, and the first thing asked says what it is about.
 */

import { createLogger, isAppChat, isOpenAgent, tierModel, tiersOf, type GlobalConfig, type LoadedAgent, type MessageEnvelope } from "@nouride/shared";
import { groupTurns } from "@/modules/llm/context.ts";
import { meter, metered } from "@/modules/llm/metered.ts";
import { withMoreRoom } from "@/modules/llm/more-room.ts";
import { forSideCalls, providersOf } from "@/modules/llm/providers.ts";
import { watched } from "@/modules/llm/side-trouble.ts";
import type { TurnResult } from "@/modules/llm/executor/types.ts";
import { isSystemEvent, type PipelineDeps } from "./deps.ts";
import type { TurnContext } from "./turn-context.ts";

const log = createLogger("pipeline.conversation-name");

/** How long a name may be: the list cuts at its width anyway, and a model that rambles is held to a line. */
export const NAME_CHARS = 60;
/** The longest the name is waited for: a coding CLI opens a session of its own for it, a model answers in a second. */
const NAMING_MS = 30_000;
/** How much of the first message and of the answer the model reads: enough to say what it is about, never a paste. */
const READ_CHARS = 1_200;
/** What it may write: a model that reasons first spends its thinking from the same allowance, and is asked again where it ran out. */
const NAMING_TOKENS = 512;

/** What the model is asked, as its system prompt: also how a test's provider tells this call from a turn's. */
export const NAMING_ASK = [
  "Name this conversation in 3 to 6 words, in the language the person wrote in.",
  "Say what it is about, not that it is a conversation. Answer with the name alone: no quotes, no full stop, no emoji.",
].join(" ");

/** The model's answer as a name: its first line, without quotes, marks or a closing stop, cut at a word. Empty for none. */
export function asName(text: string, max = NAME_CHARS): string {
  const line = text.split("\n").map((one) => one.trim()).find((one) => one.length > 0) ?? "";
  const marks = (text: string) => text.replace(/^[#>*_`"'“”‘’\s-]+|(?<![*_`"'“”‘’\s.!。])[*_`"'“”‘’\s.!。]+$/g, "");
  const bare = marks(marks(line.replace(/[\p{Cc}\p{Cf}]/gu, "")).replace(/^(?:name|title|judul|nama)\s*:\s*/i, "")).replace(/\s+/g, " ");
  if (bare.length <= max) return bare;
  const cut = bare.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : bare.slice(0, max)).replace(/(?<![\s,;:–-])[\s,;:–-]+$/, "");
}

/** Whether this answer is one to name its conversation after: the first of a person's private conversation. */
export function namesAfter(agent: LoadedAgent, envelope: MessageEnvelope, result: Pick<TurnResult, "messages">, mission: boolean): boolean {
  if (mission || isAppChat(envelope) || envelope.chatType !== "dm" || isSystemEvent(envelope) || envelope.senderIsBot || isOpenAgent(agent)) return false;
  return groupTurns(result.messages).length === 1;
}

/** Ask the agent's small model for the name, and keep it if the conversation has none yet. Never throws. */
export async function nameConversation(
  ctx: Pick<TurnContext, "deps">,
  at: { agent: LoadedAgent; sessionId: string; turnId?: string; asked: string; answer: string; signal: AbortSignal },
): Promise<void> {
  const { agent, sessionId, turnId, signal } = at;
  // The conversation as its answer left it: one `/new` starts while the name is asked for is another, and keeps none.
  const startedAt = ctx.deps.sessions.find(sessionId)?.startedAt;
  if (startedAt === undefined) return;
  const read = `The person:\n${at.asked.slice(0, READ_CHARS)}\n\nThe answer:\n${at.answer.slice(0, READ_CHARS)}`;
  const name = await askForName(ctx.deps, { agent, what: "conversation", ask: NAMING_ASK, read, sessionId, signal, ...(turnId ? { turnId } : {}) });
  if (!name) return;
  const kept = ctx.deps.sessions.nameOnce(sessionId, name, startedAt);
  log.info("conversation named", { agent_id: agent.config.id, session_id: sessionId, kept });
}

/** What a name is asked with. */
export interface NamingDeps {
  providers: PipelineDeps["providers"];
  usage?: PipelineDeps["usage"];
  config: Pick<GlobalConfig, "llm">;
}

/** One name to ask for: whose small model gives it, what it is asked and reads, and the conversation and turn it is metered under. */
interface NameAsked {
  agent: LoadedAgent;
  /** What gets the name, as the log says it. */
  what: "conversation" | "job";
  ask: string;
  read: string;
  /** The longest it may be, `NAME_CHARS` unsaid. */
  max?: number;
  sessionId: string;
  turnId?: string;
  /** Stops it before `NAMING_MS`. */
  signal?: AbortSignal;
  /** What else the log says of it. */
  about?: Record<string, unknown>;
}

/** Ask an agent's small model for a name. Never throws: null where none came, which the log says. */
export async function askForName(deps: NamingDeps, asked: NameAsked): Promise<string | null> {
  const { what, sessionId } = asked;
  const agent = forSideCalls(asked.agent, deps.config.llm.defaults);
  const profile = agent.config.llm.provider;
  const model = tierModel(tiersOf(agent.config), deps.config.llm.defaults, "small");
  const signal = AbortSignal.any([...(asked.signal ? [asked.signal] : []), AbortSignal.timeout(NAMING_MS)]);
  const about = { agent_id: agent.config.id, session_id: sessionId, model, ...asked.about };
  try {
    const provider = withMoreRoom(metered(
      watched(providersOf(deps.providers, agent).get(profile), "name", agent),
      meter(deps.usage, { agentId: agent.config.id, provider: profile, purpose: "title", sessionId, ...(asked.turnId ? { turnId: asked.turnId } : {}) }),
    ));
    const asking = provider.chat({ model, system: asked.ask, messages: [{ role: "user", content: asked.read }], maxTokens: NAMING_TOKENS, signal });
    asking.catch(() => {});
    const reply = await Promise.race([asking, stopped(signal)]);
    const name = asName(reply.text, asked.max);
    if (!name) log.warn(`${what} name came back empty`, about);
    return name || null;
  } catch (err) {
    log.warn(`${what} not named`, { ...about, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

/** Rejects when `signal` ends: what a provider that never reads its signal is raced against. */
function stopped(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}
