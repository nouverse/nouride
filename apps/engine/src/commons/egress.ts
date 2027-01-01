/**
 * What leaves the daemon is masked of every credential it knows (0.7.17): each request a model is sent, each text it
 * embeds, each line a chat is sent, and what a connected app reads.
 *
 * By exact value, as `SecretMasker` (`@nouride/secrets`) reads them: the secret store's, and the credentials people
 * sent in chat, held under handles. The other guards keep a value out of a conversation — taken out of a message as
 * it arrives, masked out of a tool's result — and this is the one that holds when something got past them: a value
 * pasted into a chat before 0.7.17 and still in its history, one written into a memory file or a skill, one a path
 * nobody thought of handed back.
 *
 * Whole, or a piece of one a program made up. `exec`'s masker takes the start of any value, because a command printing
 * `${KEY:0:10}` is a leak; here the text is a conversation, where the start of a stored value is too often an ordinary
 * word. And not a value too short or too plain to be told from one: a stored `postgres` would take the word out of every
 * request.
 */

import { masking, maskSecrets, SecretMasker } from "@nouride/secrets";
import type { ChatParams, EmbedParams, Gateway, LLMProvider, MessageButton, MessageContent, PressAnswer } from "@nouride/shared";

export type Values = Record<string, string>;

/** The values worth masking in a conversation: eight characters or more, and not a plain word. A mail account's password for an app is sixteen letters. */
export function egressValues(known: Values): Values {
  return Object.fromEntries(Object.entries(known).filter(([, value]) => value.length >= 8 && !/^[A-Za-z]{8,15}$/.test(value)));
}

type Mask = (text: string) => string;
const maskOf = (values: Values): Mask => masking(values, { whole: true });

function maskContent(content: MessageContent, mask: Mask): MessageContent {
  if (typeof content === "string") return mask(content);
  return content.map((part) => (part.type === "text" ? { ...part, text: mask(part.text) } : part));
}

/** Every string in it, however deep: a call's arguments, or what a tool answers an app. */
export const maskAll = <T>(value: T, values: Values): T => (Object.keys(values).length === 0 ? value : maskIn(value, maskOf(values)));

function maskIn<T>(value: T, mask: Mask): T {
  const masked = (one: unknown): unknown => {
    if (typeof one === "string") return mask(one);
    if (Array.isArray(one)) return one.map(masked);
    if (one && typeof one === "object") return Object.fromEntries(Object.entries(one).map(([key, item]) => [key, masked(item)]));
    return one;
  };
  return masked(value) as T;
}

/** The same for a text that goes out in pieces: an end that may be the beginning of a value waits for the piece that says so. */
export const pieceMasker = (known: Values): Pick<SecretMasker, "push"> => new SecretMasker(egressValues(known), { whole: true });

/** A model's request with every value masked: its system prompt, its messages, the arguments of the calls in them, and what is said last. */
export function maskRequest(params: ChatParams, values: Values): ChatParams {
  if (Object.keys(values).length === 0) return params;
  const { system, tail } = params;
  const mask = maskOf(values);
  return {
    ...params,
    ...(system === undefined ? {} : { system: typeof system === "string" ? mask(system) : system.map((block) => ({ ...block, text: mask(block.text) })) }),
    messages: params.messages.map((message) => ({
      ...message,
      content: maskContent(message.content, mask),
      ...(message.toolCalls ? { toolCalls: message.toolCalls.map((call) => ({ ...call, arguments: maskIn(call.arguments, mask) })) } : {}),
    })),
    // The work notes and who is speaking (`request-tail.ts`): text an agent or a person wrote, as a message is.
    ...(tail === undefined ? {} : { tail: mask(tail) }),
  };
}

/** The same provider, every request and every text it embeds masked first. Read per call: a secret set a minute ago counts. */
export function withEgressMask(provider: LLMProvider, known: () => Values): LLMProvider {
  const masked: LLMProvider = Object.create(provider);
  return Object.assign(masked, {
    chat: (params: ChatParams) => provider.chat(maskRequest(params, egressValues(known()))),
    stream: (params: ChatParams) => provider.stream(maskRequest(params, egressValues(known()))),
    ...(provider.embed
      ? {
          embed: (params: EmbedParams) => provider.embed!({ ...params, input: params.input.map(maskOf(egressValues(known()))) }),
        }
      : {}),
  });
}

/**
 * Every line a gateway is handed, masked first — in place rather than wrapped, because an adapter is an instance the
 * daemon tells apart by its class (a WhatsApp connection is logged out before it is removed) and keeps state a copy
 * would not share.
 */
export function maskOutbound(gateway: Gateway, known: () => Values): void {
  const mask: Mask = (text) => maskSecrets(text, egressValues(known()), { whole: true });
  const labels = (buttons: readonly MessageButton[]): MessageButton[] => buttons.map((button) => ({ ...button, label: mask(button.label) }));
  const send = gateway.send.bind(gateway);
  gateway.send = (message) => send({ ...message, text: mask(message.text), ...(message.buttons ? { buttons: labels(message.buttons) } : {}) });
  const edit = gateway.editMessage?.bind(gateway);
  if (edit) gateway.editMessage = (chatId, messageId, text, options) => edit(chatId, messageId, mask(text), options);
  // A question answered is its message written again, with the command it asked about in it: masked as it was asked, a
  // password in that command stood in the chat from the answer on.
  const settle = gateway.settleButtons?.bind(gateway);
  if (settle) gateway.settleButtons = (chatId, messageId, text, keep, links) => settle(chatId, messageId, mask(text), keep && labels(keep), links);
  // Where the platform takes that as its answer to the press (Discord), it never goes through `settleButtons`.
  const presses = gateway.onPress?.bind(gateway);
  if (presses) gateway.onPress = (handler) => presses(async (press) => answerMasked(await handler(press), mask));
}

const answerMasked = (answer: PressAnswer, mask: Mask): PressAnswer => ({
  ...answer,
  ...(answer.notice === undefined ? {} : { notice: mask(answer.notice) }),
  ...(answer.settled === undefined ? {} : { settled: mask(answer.settled) }),
});
