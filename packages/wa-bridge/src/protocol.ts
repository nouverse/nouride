/**
 * Wire protocol — a hand-maintained copy of
 * `packages/shared/src/types/bridge.ts`.
 *
 * Not an import from `@nouride/shared`: this package depends on `@nouride/runtime`
 * and nothing else in the repo (§6 of docs/ARCHITECTURE.md). The two copies are
 * held equal by `scripts/check-seams.ts`, which fails on a field one side has and
 * the other does not, or a version bumped on one side only. The `hello` handshake
 * compares the version alone.
 */

export const BRIDGE_PROTOCOL_VERSION = 6;

/**
 * What a person sends that is neither words nor a file: a place, people's contacts (`card`: the lines of their vCard
 * that say who it is of and how to reach them), a poll, a sticker that the phone draws as it plays and no picture is
 * behind. Handed up as WhatsApp said it: the daemon puts it in words, the same as on its other platforms.
 */
export type SentThing =
  | { kind: "location"; latitude: number; longitude: number; name?: string; address?: string; live?: true }
  | { kind: "contacts"; contacts: { name?: string; phone?: string; card?: string }[] }
  | { kind: "poll"; question: string; options: string[]; several?: true }
  | { kind: "sticker"; label?: string };

export type BridgeCommand =
  | { type: "hello"; version: number; sessionDir: string }
  | { type: "send"; id: string; chatId: string; timeoutMs: number; text: string; replyTo?: string; mentions?: string[] }
  /**
   * `voice` is what makes WhatsApp render a voice note rather than an audio file.
   *
   * Carried as its own field because the bridge decides the media kind from the **mime type**
   * (`audio/ogg` → audio), and `audio/ogg` is what both an audio file and a voice note are. The
   * engine knows which one the agent asked for and that intent had nowhere to travel, so a voice note
   * arrived as a plain audio message with no push-to-talk bubble.
   */
  | {
      type: "send_media";
      id: string;
      chatId: string;
      /** How long this send may take before it is given up: the engine waits longer, so one of the two always knows. */
      timeoutMs: number;
      path: string;
      /** What the recipient sees a document called. The path is a copy made for the send, under a name of its own. */
      fileName?: string;
      mimeType: string;
      caption?: string;
      mentions?: string[];
      voice?: boolean;
    }
  | { type: "typing"; chatId: string }
  /** Mark an inbound message read — sent only once the engine has accepted it. */
  | { type: "read"; chatId: string; messageId: string }
  | { type: "logout" }
  /**
   * (4) A file a message carried, fetched now: the daemon asks once it has let the sender in. Until then the message
   * names it (`media.held`) and nothing is downloaded, so a sender nobody answers costs no download and no disk.
   */
  | { type: "fetch_media"; id: string; ref: string }
  | { type: "shutdown" };

export type BridgeEvent =
  | { type: "ready"; version: number; jid: string }
  | { type: "qr"; qr: string }
  | { type: "status"; status: "connecting" | "connected" | "disconnected"; reason?: string }
  | { type: "session_expired" }
  | {
      type: "message";
      id: string;
      chatId: string;
      chatType: "dm" | "group";
      senderId: string;
      senderName: string;
      text: string;
      timestamp: number;
      replyTo?: string;
      /** Ids this message addressed, so a group bot can answer only when it was tagged. */
      mentions?: string[];
      /** The text of the message being replied to — the context a tag in a group refers to. */
      quotedText?: string;
      /** Who wrote the quoted message. */
      quotedSender?: string;
      /** (6) What was sent that is neither words nor a file; `text` is what was written with it. */
      thing?: SentThing;
      /** (6) The same of the message being replied to. */
      quotedThing?: SentThing;
      /**
       * The sender's other address, where WhatsApp gave one: the phone number's behind a hidden id (`…@lid`), or
       * the hidden id behind a number. Access is asked about each.
       */
      senderAlso?: string[];
      /** Our own address on this account, so the engine can tell whether the mention was for us. */
      selfIds?: string[];
      /**
       * `path` is where it was saved, or empty where it is `held`: not downloaded until the daemon asks for it by that
       * ref (`fetch_media`). `size` is what the message says it weighs, so a file too large is refused unfetched.
       * `fileName`: a document's name as it was sent. `recorded`: made in WhatsApp as it was sent, a voice note or a
       * round video one, and not a file picked: what is said in it is its sender speaking.
       */
      media?: { path: string; mimeType: string; kind: string; caption?: string; fileName?: string; held?: string; size?: number; recorded?: true };
      /**
       * (4) A person's edit: the id of the message it changes, and `text` what that message says now. `id` is the
       * edit's own, and an edit carries no media — it is words.
       */
      edits?: string;
      /** (4, 0.7.24) A group's subject, when the bridge knows it — its name on WhatsApp. Absent in a one-to-one. */
      chatTitle?: string;
      /**
       * (4) Sent by one of this daemon's own numbers (`sent-here.ts`): the daemon's words, not a person's on that
       * number's phone. Absent for everything else, a person typing on one of the install's phones included.
       */
      sentHere?: true;
      /**
       * (4) Marked forwarded by WhatsApp (`contextInfo.isForwarded`): words the sender passed on from another chat, not
       * wrote. WhatsApp does not say whose they were.
       */
      forwarded?: true;
    }
  | { type: "ack"; id: string }
  /**
   * WhatsApp took the message and then refused it.
   *
   * Separate from `error`, which is a command that failed. This one arrives *after* a successful
   * send: `sendMessage` returned a key, the ack came back, and the server rejected it afterwards.
   * Nothing above could tell the difference, which is how it stayed silent.
   */
  | { type: "delivery_refused"; chatId: string; messageId: string; code: string }
  /**
   * (4) Every group this number is in, whole, as WhatsApp says: sent once it is linked and after each join or
   * leave. With two numbers, what tells the daemon which of them a group's message can be answered on. Never sent
   * where the bridge could not ask: a number whose groups are not known is counted as before.
   */
  | { type: "groups"; ids: string[] }
  /**
   * (5) Other people added to a group this number is in, or gone from it, removed or by leaving: each by the address a
   * tag takes, with the name WhatsApp gave where it gave one. This number's own coming and going is `groups`; a
   * promotion or a demotion is not sent.
   */
  | { type: "participants"; chatId: string; action: "add" | "remove"; people: { id: string; name?: string }[] }
  /** (4) A held file, fetched: where it was saved, for the `fetch_media` of that id. The daemon reads it and removes it. */
  | { type: "media"; id: string; path: string }
  /** `underWay`: a file whose time ran out while it was on its way. It may still arrive, so it is not sent again. */
  | { type: "error"; id?: string; message: string; underWay?: true };
