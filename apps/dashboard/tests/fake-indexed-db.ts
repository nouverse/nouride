/**
 * IndexedDB in memory, as far as the dashboard uses it: happy-dom has none. Held to what the code is built on: one
 * transaction over the same tables at a time, in the order they were begun, by whichever page; a transaction that ends
 * by itself once nothing more is asked in it, and leaves nothing behind when it is given up; rows copied in and out; a
 * newer shape that asks the pages holding an older one to let go.
 */

interface Table {
  keyPath: string;
  indexes: Map<string, string>;
  rows: Map<string, unknown>;
}

interface Request {
  result?: unknown;
  error: Error | null;
  onsuccess?: (() => void) | null;
  onerror?: (() => void) | null;
  onupgradeneeded?: (() => void) | null;
}

interface Base {
  version: number;
  tables: Map<string, Table>;
  pages: Set<Page>;
  /** The last transaction begun: the next one waits for it. */
  last: Promise<void>;
}

interface Page {
  onversionchange?: (() => void) | null;
}

const named = (name: string) => Object.assign(new Error(name), { name });
/** After what was waiting on the last answer has run, which is when a browser sees whether more is asked. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const copied = <T>(value: T): T => structuredClone(value);

type KeptRow = { id: string } & Record<string, unknown>;

export interface FakeIndexedDb {
  indexedDB: IDBFactory;
  /** A browser that refuses: to open at all, by throwing or by an error, or to write (it is out of room). */
  refuses: { open?: "throws" | "fails"; write?: boolean; never?: boolean };
  /** Every row of every table, as text: what somebody who looks into the browser's storage finds. */
  found(): string;
  rows(table: string): KeptRow[];
  /** Once everything asked of it so far is done, and what that led to asking. */
  quiet(): Promise<void>;
  /** The connections ended under the pages, as a browser that put them away does, with or without a word of it. */
  cut(): void;
  /** All of it thrown away under the pages, as a browser that runs out of room does. */
  throwsAway(): void;
  /** What is read while this is set is handed to its page once it is done: a long conversation copied out, a page that is busy. */
  handsOver?: Promise<void> | undefined;
}

/** One table in a transaction: each thing asked of it is work for that transaction. */
function tableOf(table: Table, ask: (work: () => unknown, writes?: boolean) => Request) {
  return {
    createIndex: (name: string, keyPath: string) => void table.indexes.set(name, keyPath),
    get: (key: string) => ask(() => copied(table.rows.get(key))),
    put: (row: Record<string, unknown>) => {
      const kept = copied(row);
      return ask(() => void table.rows.set(String(kept[table.keyPath]), kept), true);
    },
    delete: (key: string) => ask(() => void table.rows.delete(key), true),
    clear: () => ask(() => table.rows.clear(), true),
    index: (name: string) => ({
      getAllKeys: () =>
        ask(() => {
          const by = table.indexes.get(name)!;
          return [...table.rows].sort(([, a], [, b]) => Number((a as Record<string, unknown>)[by]) - Number((b as Record<string, unknown>)[by])).map(([key]) => key);
        }),
    }),
  };
}

export function fakeIndexedDb(): FakeIndexedDb {
  const bases = new Map<string, Base>();
  const refuses: FakeIndexedDb["refuses"] = {};

  function begin(base: Base, mode: IDBTransactionMode) {
    const asked: { request: Request; work: () => unknown; writes: boolean }[] = [];
    const transaction = {
      error: null as Error | null,
      oncomplete: null as (() => void) | null,
      onabort: null as (() => void) | null,
      over: false,
      abort() {
        if (transaction.over) throw named("InvalidStateError");
        transaction.over = true;
      },
      objectStore(name: string) {
        return tableOf(base.tables.get(name)!, (work, writes = false) => {
          if (transaction.over) throw named("TransactionInactiveError");
          const request: Request = { error: null };
          asked.push({ request, work, writes });
          return request;
        });
      },
    };
    const before = base.last;
    base.last = (async () => {
      await before;
      const was = new Map([...base.tables].map(([name, table]) => [name, new Map(table.rows)]));
      await turn();
      while (asked.length > 0 && !transaction.over) {
        const { request, work, writes } = asked.shift()!;
        if (writes && refuses.write) {
          request.error = transaction.error = named("QuotaExceededError");
          transaction.over = true;
          request.onerror?.();
        } else {
          request.result = work();
          request.onsuccess?.();
        }
        await turn();
      }
      if (!transaction.over) {
        transaction.over = true;
        // The next one waits for this one's end, not for its page to hear of it.
        if (mode === "readonly" && fake.handsOver) void fake.handsOver.then(() => transaction.oncomplete?.());
        else transaction.oncomplete?.();
        return;
      }
      for (const [name, rows] of was) base.tables.get(name)!.rows = rows;
      // What was still asked in it is answered too: with its end.
      for (const { request } of asked) {
        request.error = named("AbortError");
        request.onerror?.();
      }
      transaction.onabort?.();
    })();
    return transaction;
  }

  function pageOf(base: Base) {
    const page: Page & Record<string, unknown> = {
      get objectStoreNames() {
        return [...base.tables.keys()];
      },
      createObjectStore(name: string, { keyPath }: { keyPath: string }) {
        const table: Table = { keyPath, indexes: new Map(), rows: new Map() };
        base.tables.set(name, table);
        return tableOf(table, () => ({ error: null }));
      },
      deleteObjectStore: (name: string) => void base.tables.delete(name),
      transaction(_tables: string[], mode: IDBTransactionMode) {
        if (!base.pages.has(page)) throw named("InvalidStateError");
        return begin(base, mode);
      },
      close: () => void base.pages.delete(page),
    };
    return page;
  }

  /** The pages that hold a base asked to let go of it, and waited for. */
  async function letGo(base: Base): Promise<void> {
    for (const page of base.pages) page.onversionchange?.();
    while (base.pages.size > 0) await turn();
    await base.last;
  }

  const indexedDB = {
    open(name: string, version: number) {
      if (refuses.open === "throws") throw named("SecurityError");
      const request: Request = { error: null };
      void (async () => {
        await turn();
        if (refuses.never) return;
        let base = bases.get(name);
        if (refuses.open || (base && base.version > version)) {
          request.error = named(refuses.open ? "UnknownError" : "VersionError");
          return request.onerror?.();
        }
        if (!base || base.version < version) {
          if (base) await letGo(base);
          base ??= { version, tables: new Map(), pages: new Set(), last: Promise.resolve() };
          base.version = version;
          bases.set(name, base);
          request.result = pageOf(base);
          request.onupgradeneeded?.();
        }
        request.result ??= pageOf(base);
        base.pages.add(request.result as Page);
        request.onsuccess?.();
      })();
      return request;
    },
    deleteDatabase(name: string) {
      const request: Request = { error: null };
      void (async () => {
        await turn();
        const base = bases.get(name);
        if (base) await letGo(base);
        bases.delete(name);
        request.onsuccess?.();
      })();
      return request;
    },
  };

  const tables = () => [...bases.values()].flatMap((base) => [...base.tables]);
  const fake: FakeIndexedDb = {
    indexedDB: indexedDB as unknown as IDBFactory,
    refuses,
    found: () => JSON.stringify(tables().map(([name, table]) => [name, [...table.rows.values()]])),
    rows: (wanted) => tables().flatMap(([name, table]) => (name === wanted ? ([...table.rows.values()] as KeptRow[]) : [])),
    async quiet() {
      for (let times = 0; times < 10; times++) {
        await turn();
        await Promise.all([...bases.values()].map((base) => base.last));
      }
    },
    cut() {
      for (const base of bases.values()) base.pages.clear();
    },
    throwsAway() {
      fake.cut();
      bases.clear();
    },
  };
  return fake;
}
