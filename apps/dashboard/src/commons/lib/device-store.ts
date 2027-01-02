/**
 * What this browser keeps of the chats between openings, in IndexedDB: the frame of the page (the list of chats, the
 * agents, the counts) and the conversations opened last. `device-copy.ts` says which of the daemon's answers those are,
 * draws them before the daemon is asked, and writes them back. Here is only how they are held, and whose they are.
 *
 * A copy, never a record. What the daemon answers takes its place whole, nothing in it is merged or carried over to
 * another shape, and whatever is in doubt is thrown away: losing it costs one slow opening. So nothing here is an error
 * to anybody either: a browser that refuses storage, or is out of room, keeps nothing and the page reads as it always did.
 *
 * Whose it is. Everything in it is one account's. A page takes the store for the account signed in (`takeStore`), which
 * empties it of anybody else's, and is given the number it may read and write under. Signing out, a session that ended
 * and turning the keeping off empty it and move that number on (`emptyStore`). The number is compared inside the same
 * transaction as each read and write, and transactions of every tab run one after another: so what another tab asked
 * for while this one signed out is refused where it would be written, whether or not that tab has heard.
 *
 * IndexedDB and not the service worker's cache, since a Nouride on a home network is plain HTTP, where no worker runs;
 * and not `localStorage`, which is too small for a conversation and holds the page up while it is read.
 */

/** One of the daemon's answers as it came, and when this device read it. */
export interface KeptPart {
  data: unknown;
  at: number;
  /** The mark the daemon gave it (`answers.ts`): the next opening asks with it. */
  mark?: string;
}

/** Answers by the name `device-copy.ts` gives each. */
export type KeptParts = Record<string, KeptPart>;

/** What is read of the store at once: what every page of Chats is drawn with, and conversations by their id. */
export interface Wanted {
  frame: boolean;
  chats: readonly string[];
}

/** What it held of those; a conversation it has nothing of is left out. */
export interface Held {
  frame?: KeptParts;
  chats: Record<string, KeptParts>;
}

/** Whose the store is: one row, never absent once the store was used, so that an emptied one still says when it was. */
interface Whose {
  id: "whose";
  /** The account, or null while it is nobody's. */
  account: string | null;
  /** What a page reads and writes under: another one each time the store is emptied. */
  turn: number;
  /** When it was last emptied: what was asked before that says nothing of who is signed in now. */
  emptiedAt: number;
  /** The Nouride it was read from, and which life of its database, once one said (`keepOf`). */
  install?: string;
  epoch?: string;
}

interface FrameRow {
  id: "frame";
  at: number;
  parts: KeptParts;
}

interface ChatRow {
  id: string;
  openedAt: number;
  parts: KeptParts;
}

const NAME = "nouride";
/** The shape of what is kept. Another number, and what was kept under the last one is deleted, never converted. */
const SHAPE = 1;
/** The conversations kept: those opened last. */
export const CHATS_KEPT = 50;
/**
 * A store nothing was written to for longer than a session lasts (`SESSION_TTL_MS` in the engine's `users.store.ts`) is
 * of a session that is over, whatever the browser remembers.
 */
export const KEPT_MS = 7 * 24 * 60 * 60 * 1000;

let opening: Promise<IDBDatabase | null> | undefined;
/** The number this page may read and write under, or null while the store is not its to use. */
let mine: number | null = null;
/** Who this page took it for: another one each time it becomes somebody's, if only the same person's again after a sign-out. */
let holder: { account: string } | null = null;
/** What the last taking gives, or gave, as that number: what is to be kept while it is under way waits for it (`write`). */
let taking: Promise<number | null> | undefined;

const ask = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("the browser refused"));
  });

/** The whole of it, whoever it is of: every page that holds it open lets go (`onversionchange`). Whether it is gone. */
function deleteAll(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const gone = indexedDB.deleteDatabase(NAME);
      gone.onsuccess = () => resolve(true);
      gone.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function open(afresh = false): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(NAME, SHAPE);
    } catch {
      return resolve(null);
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
      db.createObjectStore("page", { keyPath: "id" });
      db.createObjectStore("chats", { keyPath: "id" }).createIndex("openedAt", "openedAt");
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab brings a newer shape: this one lets go at once and keeps nothing more, or that tab would wait for it.
      db.onversionchange = () => {
        db.close();
        disown();
        opening = Promise.resolve(null);
      };
      resolve(db);
    };
    request.onerror = () => {
      // Kept by a newer dashboard, before its Nouride went back to this one: deleted, and begun again once.
      if (afresh || request.error?.name !== "VersionError") return resolve(null);
      void deleteAll().then((gone) => resolve(gone ? open(true) : null));
    };
  });
}

interface Rows {
  page: IDBObjectStore;
  chats: IDBObjectStore;
}

/** The store is not this page's any more, and a taking still under way does not make it so again. */
function disown(): void {
  mine = null;
  holder = null;
  taking = undefined;
}

/** One transaction over both tables. Null where the browser refused any of it, and then none of it was done. */
async function within<T>(mode: IDBTransactionMode, work: (rows: Rows) => Promise<T>, again = true): Promise<T | null> {
  const db = await (opening ??= open());
  if (!db) return null;
  let begun: IDBTransaction;
  try {
    begun = db.transaction(["page", "chats"], mode);
  } catch {
    // A browser ends the connection of a page it put away, and does not always say so: opened again, once.
    opening = undefined;
    return again ? within(mode, work, false) : null;
  }
  const done = new Promise<boolean>((resolve) => {
    begun.oncomplete = () => resolve(true);
    begun.onabort = () => resolve(false);
  });
  try {
    const result = await work({ page: begun.objectStore("page"), chats: begun.objectStore("chats") });
    return (await done) ? result : null;
  } catch {
    return null;
  }
}

const whoseOf = async ({ page }: Rows) => (await ask(page.get("whose"))) as Whose | undefined;

/** Everything in it deleted, and the number moved on. */
function empty({ page, chats }: Rows, was: Whose | undefined, next: Omit<Whose, "id" | "turn">): number {
  // From anywhere where there is no row: a browser that threw the store away would begin at the number a tab still holds.
  const turn = (was?.turn ?? Math.floor(Math.random() * 2 ** 40)) + 1;
  page.clear();
  chats.clear();
  page.put({ id: "whose", turn, ...next } satisfies Whose);
  return turn;
}

async function read({ page, chats }: Rows, wanted: Wanted): Promise<Held> {
  const frame = wanted.frame ? ((await ask(page.get("frame"))) as FrameRow | undefined)?.parts : undefined;
  const held: Held = { ...(frame ? { frame } : {}), chats: {} };
  for (const id of wanted.chats) {
    const row = (await ask(chats.get(id))) as ChatRow | undefined;
    if (row) held.chats[id] = row.parts;
  }
  return held;
}

/**
 * The store for the account signed in, and what it holds of what is wanted. Emptied first where it was another
 * account's, or its last session's time is long over.
 *
 * `askedAt`: when the question was sent whose answer says that this account is signed in. One from before the store was
 * last emptied is refused, and null is the answer: whoever it names may have signed out in another tab since.
 */
export async function takeStore(account: string, askedAt: number, wanted: Wanted = { frame: false, chats: [] }): Promise<Held | null> {
  // Another's from this moment on, not once it is taken: what is being read for the last one is given to nobody then.
  if (account !== holder?.account) {
    mine = null;
    holder = { account };
  }
  const asker = holder;
  const taken = take(account, askedAt, wanted);
  // Nor what is being taken: once the page is another's, or nobody's, that gives neither its number nor what it held.
  const under = (taking = taken.then((got) => (got && holder === asker ? (mine = got.turn) : null)));
  return (await under) === null ? null : ((await taken)?.held ?? null);
}

const take = (account: string, askedAt: number, wanted: Wanted) =>
  within("readwrite", async (rows) => {
    const was = await whoseOf(rows);
    const now = Date.now();
    if (was && was.emptiedAt >= askedAt) {
      // A time still to come is a clock that was set back: said as now, or the store would be refused until then.
      if (was.emptiedAt > now) rows.page.put({ ...was, emptiedAt: now } satisfies Whose);
      return null;
    }
    const frame = (await ask(rows.page.get("frame"))) as FrameRow | undefined;
    if (!was || was.account !== account || (frame && now - frame.at > KEPT_MS)) {
      return { turn: empty(rows, was, { account, emptiedAt: was?.emptiedAt ?? 0 }), held: { chats: {} } as Held };
    }
    return { turn: was.turn, held: await read(rows, wanted) };
  });

/** What it holds of these, for what is opened after the page was. */
export async function readStore(wanted: Wanted): Promise<Held | null> {
  const under = mine;
  if (under === null) return null;
  const held = await within("readonly", async (rows) => ((await whoseOf(rows))?.turn === under ? read(rows, wanted) : null));
  // A browser hands it over a moment after it was read, and by then the page may be somebody else's, or nobody's.
  return mine === under ? held : null;
}

/**
 * A write by this page, refused where the store was emptied, or became another account's, since it was taken. One asked
 * for while it is being taken waits for that: a browser makes the store at a first opening, which takes it longer than
 * the first conversation takes to be read. It waits for the taking of its own moment, never for a later one.
 */
async function write(work: (rows: Rows, whose: Whose) => Promise<void> | void): Promise<void> {
  const under = mine ?? (await taking) ?? null;
  if (under === null) return;
  await within("readwrite", async (rows) => {
    const whose = await whoseOf(rows);
    if (whose?.turn === under) await work(rows, whose);
  });
}

/**
 * Which Nouride answers at this address, or which life of its database. Another one, or this one put back to an older
 * state, may have none of what was read before: all of it goes, and the account goes on with an empty store.
 */
export function keepOf(said: Pick<Whose, "install"> | Pick<Whose, "epoch">): Promise<void> {
  return write((rows, whose) => {
    const { id: _, turn: __, ...of } = { ...whose, ...said };
    const news = (["install", "epoch"] as const).filter((name) => of[name] !== whose[name]);
    if (news.some((name) => whose[name] !== undefined)) mine = empty(rows, whose, of);
    else if (news.length > 0) rows.page.put({ ...whose, ...said } satisfies Whose);
  });
}

/** What was kept with what was read since in its place. What was not read this time, or by another tab later, stays. */
const newest = (kept: KeptParts | undefined, read: KeptParts): KeptParts => ({ ...kept, ...Object.fromEntries(Object.entries(read).filter(([name, part]) => (kept?.[name]?.at ?? 0) < part.at)) });

export function keepFrame(read: KeptParts): Promise<void> {
  return write(async ({ page }) => {
    const was = (await ask(page.get("frame"))) as FrameRow | undefined;
    page.put({ id: "frame", at: Date.now(), parts: newest(was?.parts, read) } satisfies FrameRow);
  });
}

/** Keeps a conversation as the one opened last, and lets the oldest go past `CHATS_KEPT`. */
export function keepChat(id: string, read: KeptParts): Promise<void> {
  return write(async ({ chats }) => {
    const was = (await ask(chats.get(id))) as ChatRow | undefined;
    chats.put({ id, openedAt: Date.now(), parts: newest(was?.parts, read) } satisfies ChatRow);
    const oldestFirst = await ask(chats.index("openedAt").getAllKeys());
    for (const key of oldestFirst.slice(0, Math.max(0, oldestFirst.length - CHATS_KEPT))) chats.delete(key);
  });
}

export function dropChat(id: string): Promise<void> {
  return write(({ chats }) => void chats.delete(id));
}

/** This page is done with it: nothing more is read or written, and another page's newer shape waits for nothing here. */
export function letGoOfStore(): void {
  disown();
  void opening?.then((db) => db?.close());
  opening = undefined;
}

/** Nothing of anybody left in it, and nothing written to it until an account takes it again. */
export async function emptyStore(): Promise<void> {
  disown();
  const emptied = await within("readwrite", async (rows) => empty(rows, await whoseOf(rows), { account: null, emptiedAt: Date.now() }));
  if (emptied !== null) return;
  // A browser out of room refuses the row that says when it was emptied, and with it all of it: deleted whole then.
  letGoOfStore();
  await deleteAll();
}
