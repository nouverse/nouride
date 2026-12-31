/**
 * Who may talk to the agents (`routes/access.ts`): who is asking, the answers, and what was answered before.
 */

/** An install asks a stranger to pair, or takes only who is listed. Open to everyone is one agent's (`AgentSummary.access`). */
export type AccessMode = "allowlist" | "pair";

export interface SenderRecord {
  gatewayId: string;
  senderId: string;
  senderName: string | null;
  /**
   * The username or the phone number they were let in or kept out by, once an account has written under it: `senderId` is
   * that account's own id by then. On WhatsApp also the number behind a hidden id. Null while `senderId` says it all, and
   * once another account has written under it.
   */
  knownAs: string | null;
  /** `denied` is "no, this time" — `expiresAt` says until when. `blocked` lasts until an unblock. */
  status: "pending" | "approved" | "denied" | "blocked";
  code: string | null;
  /** Pending: whether they were given the code. Not, where only who is let in is answered: they wrote, and heard nothing. */
  told: boolean;
  chatId: string | null;
  requestedAt: number;
  /** Pending: when the code stops working. Denied: when they may ask again. */
  expiresAt: number | null;
  resolvedAt: number | null;
  resolvedBy: string | null;
}

/** One line of the history, as the audit log keeps it. */
export interface AccessEvent {
  action:
    | "access_requested"
    | "access_approved"
    | "access_denied"
    | "access_blocked"
    | "access_revoked"
    | "access_reset"
    | "access_unblocked"
    | "access_expired"
    /** A list of senders let in ahead at once: one line for the list, its counts in `details`. */
    | "access_imported"
    /** An answer kept under an id as it was typed, which no message matched: it lets them in, or keeps them out, from now on. */
    | "access_matched"
    /** Somebody wrote under a username for the first time since an answer was given to it: the answer is their account's. */
    | "access_taken_up";
  /** A dashboard user, `cli`, `system` for an expiry — or the sender themselves, for a request. */
  actor?: string;
  gatewayId?: string;
  /**
   * `known_as`: what they were let in or kept out by, where `sender` is the account behind it. `overruled`: a yes revoked
   * for a no that was said after it, under another id of theirs.
   */
  details?: { sender?: string; sender_name?: string | null; known_as?: string; was?: string | null; now?: string; until?: number; added?: number; already?: number; blocked?: number; overruled?: boolean };
  timestamp: number;
}

/** What `GET /access` answers: the rule in force and who stands where. */
export interface AccessListing {
  mode: AccessMode;
  /** False when the daemon runs on built-in defaults: there is no file to write the mode to. */
  editable?: boolean;
  allowlist: string[];
  /** Everyone asking, denied or blocked, and the newest approved: at most 500 of those. */
  senders: SenderRecord[];
  /** How many are approved in all. More than `senders` holds where a list was let in from a file. Absent from a daemon before it. */
  approvedTotal?: number;
  /**
   * How many are approved on each connection, by its id: what a page that leaves some connections out counts the rest
   * from, past the newest it was sent. Absent from a daemon before it.
   */
  approvedOn?: Record<string, number>;
}

/**
 * What letting a list in answers (`POST /access/import`), or would answer (`dryRun`): of the lines read, how many are
 * new, how many were in already, how many are blocked and stay out, how many said the same sender twice, and which
 * could not be a sender on that connection.
 */
export interface AccessImported {
  gateway: string;
  dryRun: boolean;
  read: number;
  added: number;
  already: number;
  blocked: number;
  duplicates: number;
  invalid: { count: number; examples: string[] };
}

/**
 * What an answer about one sender says back (`POST /access/allow`, `/access/block`, …): who it was about, in the form a
 * person knows (`+62812…`, `@sam_lee (5550001111)`), and on `allow` the row, whose `senderId` is what a message of theirs is
 * matched by.
 */
export interface SenderAnswered {
  ok: true;
  who: string;
  sender?: SenderRecord;
}

/** The answers about one sender beside approving. None lets anybody in: reset and unblock let them ask. */
export type SenderAnswer = "deny" | "block" | "revoke" | "reset" | "unblock";
