/**
 * The WhatsApp Web version each of a number's sockets says it is, and what a socket closed for naming an old one is
 * called.
 *
 * WhatsApp stops accepting its web app's older versions, and a socket that names one of them is closed at once, for a
 * number already linked and for one about to be: "Connection Failure", with 405. The version was asked of the
 * library's repository alone, which holds the one its authors last wrote down. When that one was retired before they
 * wrote the next, every install was refused in the same hour and stayed refused: each retry asked the same repository
 * and was handed the same version.
 *
 * So WhatsApp is asked first: the page its web app is served from names the version it runs now. Where that page does
 * not answer, the version this number last connected as is next, kept in its folder each time WhatsApp accepts one;
 * then the library's repository, then the version the library was built with. Asked again at every connect, and a
 * version WhatsApp has just refused is not named again while another is known: the next socket names the next one.
 */

import { DEFAULT_CONNECTION_CONFIG, fetchLatestBaileysVersion, fetchLatestWaWebVersion, type WAVersion } from "@whiskeysockets/baileys";
import { join, readTextFileSync, writeBytesSync } from "@nouride/runtime";

/** The status WhatsApp closes a socket with for a version it accepts no more. */
const VERSION_REFUSED = 405;
/** Where a number's folder keeps the version it last connected as. Not a secret, and not part of its login. */
const KEPT_IN = "client-version.json";

type Note = (message: string, detail?: unknown) => void;

/** A version, and who named it: said in the bridge's note of each connect. */
interface Named {
  version: WAVersion;
  from: string;
}

/** One place a version is known from, for the number whose folder is `dir`: null where it has none to name. */
type Source = (dir: string, note: Note) => Promise<Named | null>;

/** The library's own asks: one that failed hands back the library's version marked not the latest, which is no answer. */
const asked =
  (from: string, ask: () => Promise<{ version: WAVersion; isLatest: boolean; error?: unknown }>): Source =>
  async (_dir, note) => {
    const got = await ask();
    if (got.isLatest) return { version: got.version, from };
    note("could not ask for the version to connect as", { of: from, error: String((got.error as { message?: unknown } | undefined)?.message ?? got.error) });
    return null;
  };

/** The version kept in a number's folder, or null: a file that is absent, or holds anything else, names none. */
function kept(dir: string): WAVersion | null {
  try {
    const read: unknown = JSON.parse(readTextFileSync(join(dir, KEPT_IN)));
    return Array.isArray(read) && read.length === 3 && read.every((part) => Number.isSafeInteger(part) && part >= 0) ? (read as WAVersion) : null;
  } catch {
    return null;
  }
}

const SOURCES: readonly Source[] = [
  asked("WhatsApp Web", () => fetchLatestWaWebVersion()),
  async (dir) => {
    const version = kept(dir);
    return version ? { version, from: "this number's last connection" } : null;
  },
  asked("the library's repository", () => fetchLatestBaileysVersion()),
  async () => ({ version: DEFAULT_CONNECTION_CONFIG.version, from: "the library's own" }),
];

/** One number's versions: the one its next socket names, and those WhatsApp has refused it. */
export class ClientVersions {
  /** The versions WhatsApp closed a socket for, as `2.3000.1`, since it last accepted one. */
  private readonly refused = new Set<string>();
  /** Every version known was refused in turn: said on the row from then on, until one is accepted. */
  private noneAccepted = false;

  constructor(private readonly note: Note) {}

  /** The version for the next socket: the first source's that WhatsApp has not refused; later sources are not asked. */
  async next(dir: string): Promise<Named> {
    let first: Named | null = null;
    for (const source of SOURCES) {
      const named = await source(dir, this.note);
      if (!named) continue;
      if (!this.refused.has(named.version.join("."))) return named;
      first ??= named;
    }
    // Every one known has been refused. Gone round again from the first, for the day WhatsApp accepts one of them:
    // staying on the last would leave a number down that a version retired by mistake, then restored, would bring back.
    this.refused.clear();
    this.noneAccepted = true;
    return first ?? { version: DEFAULT_CONNECTION_CONFIG.version, from: "the library's own" };
  }

  /**
   * WhatsApp accepted `version`: kept in the number's folder for the day its page cannot be read, and what it refused
   * before is forgotten. A folder that cannot be written is said and costs the connection nothing.
   */
  accepted(version: WAVersion, dir: string): void {
    this.refused.clear();
    this.noneAccepted = false;
    if (kept(dir)?.join(".") === version.join(".")) return;
    try {
      writeBytesSync(join(dir, KEPT_IN), new TextEncoder().encode(JSON.stringify(version)), 0o600);
    } catch (err) {
      this.note("could not keep the version this connected as", String(err));
    }
  }

  /**
   * A socket that named `version` closed: what the close is called on its way up, which a person reads on the
   * connection's row. One closed for its version is remembered, so the next socket names another; WhatsApp's own
   * words for it are "Connection Failure", which named nothing that was wrong and nothing to do.
   */
  closed(version: WAVersion, error: unknown, status: number | undefined): string {
    if (status !== VERSION_REFUSED) return error ? String(error) : "connection closed";
    this.refused.add(version.join("."));
    return this.noneAccepted
      ? "WhatsApp accepts none of the app versions this install knows. It keeps trying; a newer Nouride may be needed."
      : "WhatsApp no longer accepts the app version this connected as. The next try connects as another.";
  }
}
