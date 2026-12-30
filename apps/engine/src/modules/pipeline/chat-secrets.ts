/**
 * Credentials a person sends in a message, taken out before anything keeps or reads it.
 *
 * `arrive` calls `take` first, before the room's record, the inbox, a steer or a turn. What `findSecrets` sees in what a
 * person wrote — their words and what they quote — goes into `TransientSecrets` (`@nouride/secrets`), and its handle
 * into the text in its place. So what the daemon stores, what the dashboard shows and what a model reads say
 * `$TMP_SECRET_…`, and the value stays in memory for its hour, where a command is handed it (`exec`) and `secret_save`
 * keeps it. The platform's own copy of the message is the person's business; this is about the daemon's.
 *
 * The person is told as it happens, by the daemon rather than the agent: what was taken, and `/secret undo` for what
 * was not a secret — the message goes back as they wrote it, as an edit of itself (`edits.ts`), while an edit is still
 * answered.
 */

import type { AgentRegistry } from "@nouride/persona";
import { envNamesFor, findSecrets, holdsKey, type SecretMatch, type TransientSecrets } from "@nouride/secrets";
import { createLogger, type Gateway, type LoadedAgent, type MessageEnvelope, type TakenSecret } from "@nouride/shared";
import { afterAddress } from "@/modules/hooks/parse.ts";
import type { SecretsHookPort } from "@/modules/hooks/types.ts";
import { stripAddressPrefix } from "@/modules/router/index.ts";
import { secretScope, type SecretKeeping } from "@/modules/tools/held-secrets.ts";
import type { Admission } from "./admission.ts";
import { isSystemEvent, type PipelineDeps } from "./deps.ts";
import { EDIT_WINDOW_MS, quotedId } from "./edit-rules.ts";

const log = createLogger("pipeline.secrets");

/** What a person says for "keep this", and what asks for something else or begins a question. */
const PUTS = "set|replace|add|save|store|put|new|update|change|keep|create";
const ASKS = [
  "undo|help|list|ls|show|get|forget|delete|del|remove|rm|names?|info|tell|explain|about",
  "what|how|why|where|who|whose|which|when|can|could|will|would|should|may|is|are|am|was|were|do|does|did|has|have",
  "apa|apakah|siapa|gimana|bagaimana|kenapa|mengapa|mana|kapan|bisa|lihat|hapus|daftar",
].join("|");
/**
 * `/secret set <name> <value>`: the value is taken whatever it looks like — the person said it is a secret. So is that of
 * a word the command does not know, `/secret add wifi …` or `/secret wifi …`, and of `wifi=…` and `wifi: …`: refused, each
 * stayed in the record as typed. Not what follows one of `ASKS`, as a word of its own: `new-wifi` and `can/bus` are names.
 */
const KEEP = new RegExp(String.raw`^(/secrets?(?:@\S+)?\s+(?:(?:${PUTS})(?:\s+|:\s*)(?:\S+\s+|[^\s=:]+[=:](?=\S+\s*$))|(?!(?:${PUTS}|${ASKS})(?:[\s?!,;'’"]|:\s|$))[^\s=:]+(?:[=:]\s*|\s+)))(\S(?:[\s\S]*\S)?)\s*$`, "i");
/** A name written on to a value, before another word: what follows the first `=` or `:` of the last word there. */
const JOINED = /(?<=\s[^\s=:]+[=:])\S+(?=\s+$)/;
/** So many tags and names a message opens with are taken off. */
const MOST_ADDRESSED = 8;
const HANDLE = /^\$TMP_SECRET_[0-9A-F]{12}$/;
/** As far back as a provider's name is looked for. */
const LONGEST_PROVIDER = 100;

/** A message something was taken from, as it was written — for `/secret undo`, and only while an edit is answered. */
interface Taken {
  original: MessageEnvelope;
  /** The same message as our other bots in the room were handed it, each as its own connection has it. */
  copies: MessageEnvelope[];
  handles: string[];
  at: number;
}

export class ChatSecrets {
  /** By conversation and sender, newest last. */
  private readonly recent = new Map<string, Taken[]>();

  constructor(
    readonly held: TransientSecrets,
    private readonly now: () => number = Date.now,
    /** Whether a provider here is called so. */
    private readonly isProvider: (name: string) => boolean = () => false,
    /** The agents a message may open with the name of. */
    private readonly agents: () => readonly LoadedAgent[] = () => [],
  ) {}

  /**
   * Take every credential out of what a person wrote, in place: the handles go into `text` and `quotedText`, and onto
   * `secrets` for the model to be told what each one is. Says what this message gave that was not held already — what
   * the person is told about; nothing for `/secret set`, whose own reply says.
   */
  take(envelope: MessageEnvelope): TakenSecret[] {
    if (envelope.senderIsBot || envelope.asWritten || isSystemEvent(envelope)) return [];
    const scope = secretScope(envelope);
    const before = new Set(Object.keys(this.held.valuesFor(scope)));
    const original: MessageEnvelope = { ...envelope, raw: null };
    const byHandle = new Map<string, TakenSecret>();
    const hold = (value: string, label: string) => {
      const handle = this.held.hold(value, { scope, label, from: envelope.senderId });
      if (!byHandle.has(handle)) byHandle.set(handle, { handle, label });
      return handle;
    };
    const swap = (text: string) => {
      let out = "";
      let at = 0;
      for (const match of findSecrets(text, "ingress")) {
        if (this.isModel(text, match)) continue;
        out += text.slice(at, match.start) + hold(match.value, match.pattern.label);
        at = match.end;
      }
      return out + text.slice(at);
    };

    // The value of a `/secret set` the text is, taken whole and whatever it looks like. Null for any other text. Read
    // before anything is taken out of it: a password was, from inside an address, and the address was then kept with the
    // handle's name in its place.
    const keeping = (text: string): string | null => {
      const keep = this.toKeep(text);
      if (!keep) return null;
      if (HANDLE.test(keep.value)) return text;
      const whole = (value: string) => {
        const known = findSecrets(value, "ingress").find(({ start, end }) => start === 0 && end === value.length);
        return hold(value, known?.pattern.label ?? "a secret to keep");
      };
      // The two typed the wrong way round: the key stands where the name goes, and the name's refusal kept nothing of it
      // but left it in the inbox, the turn and memory.
      return swap(keep.before.replace(JOINED, (value) => (HANDLE.test(value) ? value : whole(value)))) + whole(keep.value);
    };

    const kept = keeping(envelope.text);
    envelope.text = kept ?? swap(envelope.text);
    // Answered with a "yes, do", or by another person: the command stands in the quote with its value.
    if (envelope.quotedText) envelope.quotedText = keeping(envelope.quotedText) ?? swap(envelope.quotedText);
    const taken = [...byHandle.values()];
    if (taken.length === 0) return [];

    const known = envelope.secrets ?? [];
    const had = new Set(known.map((secret) => secret.handle));
    envelope.secrets = [...known, ...taken.filter((secret) => !had.has(secret.handle))];
    // The platform's own object still says it. Nothing reads it past the adapter, and the inbox never kept it — but
    // nothing is left holding it either.
    envelope.raw = null;
    // `/secret set` says what it did itself, and is not put back: written out again it would be the value in the inbox
    // and the room's record. Telling the person it was taken, with an undo that does nothing, only confuses it.
    if (kept !== null) {
      log.info("credentials taken out of a message", { gateway: envelope.gatewayId, chat_id: envelope.chatId, taken: taken.map((secret) => secret.label) });
      return [];
    }
    // Another of our bots' copy of this very message, in a room — its credentials the room's, taken already: one line,
    // one way back, one notice.
    if (!this.remember(scope, envelope.senderId, original, taken)) return [];
    log.info("credentials taken out of a message", { gateway: envelope.gatewayId, chat_id: envelope.chatId, taken: taken.map((secret) => secret.label) });
    return taken.filter((secret) => !before.has(secret.handle.slice(1)));
  }

  /**
   * The value of a `/secret set` this text is, and what stands before it. In a room it may open with whom it is for:
   * a tag, or an agent's name as that agent is called, which routing takes off after this has been read.
   */
  private toKeep(text: string): { before: string; value: string } | null {
    if (!/\/secret/i.test(text)) return null;
    // Several, and in any order: "@NouvaHomeBot nouva, /secret set …", "nouva, nero, /secret set …".
    let said = text;
    for (let at = 0; at < MOST_ADDRESSED; at += 1) {
      const keep = KEEP.exec(said);
      if (keep) return { before: text.slice(0, text.length - said.length) + keep[1]!, value: keep[2]! };
      // A name first: "@Nero | Infra Agent" is one, whose first word alone reads as a tag.
      const named = this.agents().reduce((left, agent) => stripAddressPrefix(left, agent), said);
      const rest = named.length < said.length ? named : afterAddress(said);
      if (rest.length >= said.length) return null;
      said = rest;
    }
    return null;
  }

  /**
   * A model said with its provider, which may be called anything: the `glm-5.2` of `acme-token-plan:glm-5.2` is no secret.
   * Only what was taken for one by the word before it: a key known by its own shape is a key behind any word. A plain
   * password said so stays, since nothing tells it from a model's name.
   */
  private isModel(text: string, { start, value, pattern }: SecretMatch): boolean {
    if (pattern.tier !== "context") return false;
    const before = /(?<![\w.-])([\w.-]+):$/.exec(text.slice(Math.max(0, start - LONGEST_PROVIDER), start))?.[1];
    return before !== undefined && this.isProvider(before) && !holdsKey(value, { hex: true });
  }

  /**
   * The sender's message as they wrote it — the newest they sent here, or the one `handle` came from — as an edit of
   * itself, for `arrive` to deliver: answered as corrected, wherever it is (`edits.ts`). Its handles are let go. None
   * when nothing they sent here was taken in the last `EDIT_WINDOW_MS`, the time an edit is still answered.
   *
   * One for every one of our bots that was handed the message, each as its own connection has it: the way a platform
   * delivers an edit. Put back on the first bot's connection alone, it was read again by whoever answers the room in
   * a conversation under that bot (a conversation is kept by the connection a message came on), and what the agent
   * then said of it came from there; where each bot numbers a message its own way, it was read by nobody but that
   * bot's own agent.
   */
  putBack(command: Pick<MessageEnvelope, "gatewayId" | "chatId" | "senderId"> & Partial<Pick<MessageEnvelope, "gateway" | "chatType">>, handle?: string): MessageEnvelope[] {
    const key = `${secretScope(command)}\u0000${command.senderId}`;
    const list = (this.recent.get(key) ?? []).filter((taken) => this.now() - taken.at < EDIT_WINDOW_MS);
    const found = handle ? list.find((taken) => taken.handles.includes(handle)) : list.at(-1);
    if (!found) return [];
    this.recent.set(
      key,
      list.filter((taken) => taken !== found),
    );
    for (const held of found.handles) this.held.release(held);
    const at = this.now();
    return [found.original, ...found.copies].map(({ secrets: _secrets, ...original }) => ({
      ...original,
      id: `${original.id}:as-written`,
      timestamp: at,
      edit: { of: original.edit?.of ?? original.id, sentAt: original.edit?.sentAt ?? original.timestamp },
      asWritten: true,
    }));
  }

  /** Keep it for `/secret undo` — unless it is another copy of the newest one kept, which says false. */
  private remember(scope: string, sender: string, original: MessageEnvelope, taken: readonly TakenSecret[]): boolean {
    const key = `${scope}\u0000${sender}`;
    const at = this.now();
    const list = (this.recent.get(key) ?? []).filter((had) => at - had.at < EDIT_WINDOW_MS);
    const kept = list.at(-1);
    const newest = kept?.original;
    // The same message as each bot is handed it: the same sender, time and words; in a Telegram basic group not the id.
    if (kept && newest && newest.timestamp === original.timestamp && newest.text === original.text && newest.gatewayId !== original.gatewayId) {
      if (!kept.copies.some((copy) => copy.gatewayId === original.gatewayId)) kept.copies.push(original);
      return false;
    }
    list.push({ original, copies: [], handles: taken.map((secret) => secret.handle), at });
    // A handful per person per chat — undo reaches back to the newest, or names one — and set last, so the ceiling on
    // the conversations held, which every table kept in memory has, lets the quietest go first.
    this.recent.delete(key);
    this.recent.set(key, list.slice(-5));
    while (this.recent.size > 256) this.recent.delete(this.recent.keys().next().value!);
    return true;
  }
}

/**
 * What the person reads when something they sent was taken: what, the handle it is now, and the way back. Each handle
 * as code: two of them in one line read as a formula on the dashboard (`$…$`), which drew the text between as one.
 */
function takenNotice(taken: readonly TakenSecret[]): string {
  const what = taken.map((secret) => `${secret.label} (\`${secret.handle}\`)`).join(", ");
  const it = taken.length === 1 ? "it" : "them";
  return (
    `🔒 Taken out of your message before anything stored or read it: ${what}. The agent can use ${it} in commands for an hour without seeing ${it}.\n` +
    `Not a secret? /secret undo in the next ${Math.round(EDIT_WINDOW_MS / 60_000)} minutes puts your message back as you wrote it.`
  );
}

/**
 * What a stranger on an open agent's connection reads instead. Taken out all the same, so no stranger's password is
 * kept in this install's records; but an open agent runs no command to use one in, and a stranger has no `/secret`.
 */
function takenFromStranger(taken: readonly TakenSecret[]): string {
  const what = taken.map((secret) => secret.label).join(", ");
  return `🔒 Part of your message looked like a password or a key (${what}), so it was taken out before anything stored or read it. Nothing here can use one, so please do not send them. If it was not one, write it again in other words.`;
}

/**
 * Which bot says it. In a one-to-one chat, the one it was sent to. In a room, the orchestrator's — the room's front
 * desk — where it has a connection up on this platform: whichever bot's copy of the message came first takes the
 * credential (`secretScope`), and that was Nestor's in a group where Nouva leads (2026-10-21). Another bot's, or none
 * configured: the copy's own.
 */
function speakerFor(deps: Pick<PipelineDeps, "config" | "gateways">, gateway: Gateway, envelope: MessageEnvelope): Gateway {
  const desk = envelope.chatType === "dm" ? undefined : deps.config.daemon.orchestrator;
  if (!desk) return gateway;
  const own = deps.config.gateways.find((instance) => instance.enabled && instance.platform === envelope.gateway && instance.agent === desk);
  const live = own ? deps.gateways.get(own.id) : undefined;
  return live && live.status === "connected" ? live : gateway;
}

/**
 * How a sender is told what was taken out: as a stranger of an agent open to everyone, as anybody else, or not at all —
 * a stranger in a group who addressed nobody, whom the agent does not answer either. Told there, every such message in
 * a busy group had the daemon's notice under it, from the room's front desk.
 */
export function strangerTold(admission: Pick<Admission, "strangerOf" | "addressedHere">, envelope: MessageEnvelope): boolean | "not told" {
  if (admission.strangerOf(envelope) === undefined) return false;
  return envelope.chatType === "dm" || admission.addressedHere(envelope) ? true : "not told";
}

/**
 * Tell the person what was taken: in the chat, from the daemon, and on the dashboard's timeline — where its own
 * connection hands a line only to a request still waiting for it.
 */
export function tellTaken(deps: Pick<PipelineDeps, "chatEvents" | "config" | "gateways">, gateway: Gateway, envelope: MessageEnvelope, taken: readonly TakenSecret[], stranger: boolean | "not told" = false): void {
  if (taken.length === 0 || stranger === "not told") return;
  const text = stranger ? takenFromStranger(taken) : takenNotice(taken);
  deps.chatEvents?.record({
    gatewayId: envelope.gatewayId,
    chatId: envelope.chatId,
    audience: "ui",
    kind: "secret",
    text,
    ...(envelope.senderId ? { actor: envelope.senderId } : {}),
    details: { handles: taken.map((secret) => secret.handle) },
  });
  // A stranger is answered by the open agent's own connection, never the household's front desk.
  const speaker = stranger ? gateway : speakerFor(deps, gateway, envelope);
  // Quoted where that bot knows the message by this id — not in a Telegram basic group, which numbers it per bot.
  const quote = envelope.chatType === "dm" || (speaker !== gateway && envelope.idsPerConnection) ? {} : { replyTo: quotedId(envelope) };
  const say = (by: Gateway, quoted: object) => by.send({ gatewayId: by.id, chatId: envelope.chatId, text, ...quoted });
  void say(speaker, quote)
    // The orchestrator's bot may not be in this room: the copy's own then says it.
    .catch((err: unknown) => (speaker === gateway ? Promise.reject(err) : say(gateway, envelope.chatType === "dm" ? {} : { replyTo: quotedId(envelope) })))
    .catch((err: unknown) => log.warn("could not say what was taken out of a message", { chat_id: envelope.chatId, error: String(err) }));
}

/**
 * What `/secret` reaches (`hooks/builtins/secrets.ts`): the conversation's handles, the store and the packs through
 * `keeping` — `index.ts` holds those — and `deliver`, which hands a message put back to `arrive` as it would one from
 * the platform.
 */
export function secretsHookPort(o: {
  secrets: ChatSecrets;
  keeping: SecretKeeping | undefined;
  registry: AgentRegistry;
  mayManage: (envelope: MessageEnvelope) => boolean;
  deliver: (envelope: MessageEnvelope) => void;
  now?: () => number;
}): SecretsHookPort {
  const now = o.now ?? Date.now;
  return {
    held: (where) =>
      o.secrets.held.heldIn(secretScope(where)).map((secret) => ({ handle: secret.handle, label: secret.label, minutesLeft: Math.max(1, Math.ceil((secret.expiresAt - now()) / 60_000)) })),
    mayManage: o.mayManage,
    keep: async ({ name, handle, where, replace, actor, agentId }) => {
      if (!o.keeping) return { status: "invalid", error: "Keeping a secret is not available on this daemon." };
      const held = o.secrets.held.get(handle, secretScope(where));
      if (!held) return { status: "gone" };
      const exists = o.keeping.has(name);
      if (exists && !replace) return { status: "exists" };
      const saved = await o.keeping.keep({ name, value: held.value, actor }).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
      if (!saved.ok) return { status: "invalid", error: saved.error };
      const bound = await o.keeping.bind(agentId, name).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
      return { status: exists ? "replaced" : "kept", handed: bound.ok ? { variable: `$${envNamesFor(name)[0]}`, already: !bound.changed } : { error: bound.error } };
    },
    putBack: (envelope, handle) => {
      const back = o.secrets.putBack(envelope, handle);
      for (const copy of back) o.deliver(copy);
      return back.length > 0;
    },
  };
}
