/**
 * The version a number's sockets connect as, who is asked for it, and what is done with one WhatsApp refuses
 * (`src/client-version.ts`).
 *
 * WhatsApp closed every socket that named the version the library's repository held, with "Connection Failure" and
 * 405: a linked number stopped connecting and a new one was offered no QR, on every install in the same hour, and
 * every retry named the same version again. The page WhatsApp's own web app is served from named a newer one all
 * along. The library's two asks are run for real here, over a stand-in for the network.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONNECTION_CONFIG } from "@whiskeysockets/baileys";
import { ClientVersions } from "../src/client-version.ts";

const PAGE = "https://web.whatsapp.com/sw.js";
const REPOSITORY = "https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/src/Defaults/index.ts";
/** WhatsApp's page as it is served: its version is a field deep in a line of script. */
const page = (revision: number) => () => new Response(`importScripts("x.js");self.config={\\"client_revision\\":${revision},\\"other\\":1};`);
/** The library's file as its repository holds it: the version on its seventh line. */
const repository = (revision: number) => () => new Response(["import a", "import b", "import c", "import d", "import e", "", `const version = [2, 3000, ${revision}]`, ""].join("\n"));
const OWN = DEFAULT_CONNECTION_CONFIG.version;
const REFUSED = new Error("Connection Failure");
const ANOTHER_NEXT = "WhatsApp no longer accepts the app version this connected as. The next try connects as another.";
const NONE_ACCEPTED = "WhatsApp accepts none of the app versions this install knows. It keeps trying; a newer Nouride may be needed.";

const real = globalThis.fetch;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wa-version-"));
});
afterEach(() => {
  globalThis.fetch = real;
  chmodSync(dir, 0o700);
  rmSync(dir, { recursive: true, force: true });
});

/** The network for one test: what each address answers, and the addresses asked, in order. */
function network(answers: Record<string, () => Response>): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    const answer = answers[url];
    if (!answer) throw new Error(`nothing answers at ${url}`);
    return answer();
  }) as typeof fetch;
  return asked;
}

/** A number's versions, with what it noted. */
function number() {
  const said: string[] = [];
  return { said, versions: new ClientVersions((message, detail) => void said.push(`${message} ${JSON.stringify(detail)}`)) };
}
const keptIn = (folder: string) => join(folder, "client-version.json");

describe("the version a socket connects as", () => {
  test("is the one WhatsApp's own page names, and nobody else is asked", async () => {
    const asked = network({ [PAGE]: page(1_056_653_580), [REPOSITORY]: repository(1_043_857_760) });
    writeFileSync(keptIn(dir), "[2,3000,5]");
    const { said, versions } = number();
    expect(await versions.next(dir)).toEqual({ version: [2, 3000, 1_056_653_580], from: "WhatsApp Web" });
    expect(asked).toEqual([PAGE]);
    expect(said).toEqual([]);
  });

  test("is the one this number last connected as where the page does not answer, names none or cannot be reached, and that is said", async () => {
    writeFileSync(keptIn(dir), "[2,3000,5]");
    const unanswered: Record<string, Record<string, () => Response>> = {
      "a refusal": { [PAGE]: () => new Response("no", { status: 403, statusText: "Forbidden" }) },
      "no version in it": { [PAGE]: () => new Response("importScripts('x.js');") },
      "not reached": {},
    };
    for (const [how, answers] of Object.entries(unanswered)) {
      const asked = network({ ...answers, [REPOSITORY]: repository(1_043_857_760) });
      const { said, versions } = number();
      expect([how, await versions.next(dir)]).toEqual([how, { version: [2, 3000, 5], from: "this number's last connection" }]);
      // The library's repository is behind WhatsApp more often than a version that worked: not asked while one is kept.
      expect(asked).toEqual([PAGE]);
      expect(said).toHaveLength(1);
      expect(said[0]).toContain('could not ask for the version to connect as {"of":"WhatsApp Web"');
    }
  });

  test("is the library's repository's for a number that has kept none, and the library's own where that does not answer either", async () => {
    // Kept, but not a version: a file damaged into other JSON, or into none, names nothing.
    for (const damaged of [undefined, "[2,3000]", '{"version":[2,3000,5]}', "[2,3000,-1]", "[2,3000,"]) {
      if (damaged === undefined) rmSync(keptIn(dir), { force: true });
      else writeFileSync(keptIn(dir), damaged);
      const asked = network({ [REPOSITORY]: repository(1_043_857_760) });
      expect([damaged, await number().versions.next(dir)]).toEqual([damaged, { version: [2, 3000, 1_043_857_760], from: "the library's repository" }]);
      expect(asked).toEqual([PAGE, REPOSITORY]);
    }
    const asked = network({});
    const { said, versions } = number();
    expect(await versions.next(dir)).toEqual({ version: OWN, from: "the library's own" });
    expect(asked).toEqual([PAGE, REPOSITORY]);
    expect(said.map((line) => /"of":"([^"]+)"/.exec(line)?.[1])).toEqual(["WhatsApp Web", "the library's repository"]);
  });
});

describe("a version WhatsApp refuses", () => {
  test("is not named again while another is known: each socket names the next, and after the last it goes round from the first", async () => {
    network({ [PAGE]: page(40), [REPOSITORY]: repository(20) });
    writeFileSync(keptIn(dir), "[2,3000,30]");
    const { versions } = number();
    const tried: string[] = [];
    const rows: string[] = [];
    for (let socket = 0; socket < 6; socket++) {
      const { version, from } = await versions.next(dir);
      tried.push(`${version.join(".")} from ${from}`);
      rows.push(versions.closed(version, REFUSED, 405));
    }
    const own = `${OWN.join(".")} from the library's own`;
    expect(tried).toEqual(["2.3000.40 from WhatsApp Web", "2.3000.30 from this number's last connection", "2.3000.20 from the library's repository", own, "2.3000.40 from WhatsApp Web", "2.3000.30 from this number's last connection"]);
    // Told another is next while there is one to try; once each was refused in turn, told that none is accepted.
    expect(rows).toEqual([ANOTHER_NEXT, ANOTHER_NEXT, ANOTHER_NEXT, ANOTHER_NEXT, NONE_ACCEPTED, NONE_ACCEPTED]);
  });

  test("the same version from two places is one version: refused once, it is offered by neither", async () => {
    // The page and the number's folder name the same one, as on any day the page answered at the last connect.
    network({ [PAGE]: page(40), [REPOSITORY]: repository(20) });
    writeFileSync(keptIn(dir), "[2,3000,40]");
    const { versions } = number();
    const first = await versions.next(dir);
    versions.closed(first.version, REFUSED, 405);
    expect(await versions.next(dir)).toEqual({ version: [2, 3000, 20], from: "the library's repository" });
  });

  test("is forgotten once WhatsApp accepts one, and a close for anything else refuses nothing and keeps its own words", async () => {
    network({ [PAGE]: page(40), [REPOSITORY]: repository(20) });
    const { versions } = number();
    const first = await versions.next(dir);
    // Closed for another reason, with WhatsApp's same words or others: the version is named again.
    expect(versions.closed(first.version, REFUSED, 403)).toBe("Error: Connection Failure");
    expect(versions.closed(first.version, new Error("Stream Errored (conflict)"), 440)).toBe("Error: Stream Errored (conflict)");
    expect(versions.closed(first.version, undefined, undefined)).toBe("connection closed");
    expect((await versions.next(dir)).version).toEqual([2, 3000, 40]);

    // Refused, so the next socket names the repository's; that one is accepted, and the page's is named again after it.
    versions.closed(first.version, REFUSED, 405);
    const second = await versions.next(dir);
    expect(second.version).toEqual([2, 3000, 20]);
    versions.accepted(second.version, dir);
    expect((await versions.next(dir)).version).toEqual([2, 3000, 40]);

    // Gone round once with none accepted, then one accepted: the row is told another is next again, not that none is.
    for (let socket = 0; socket < 4; socket++) versions.closed((await versions.next(dir)).version, REFUSED, 405);
    expect(versions.closed((await versions.next(dir)).version, REFUSED, 405)).toBe(NONE_ACCEPTED);
    versions.accepted([2, 3000, 40], dir);
    expect(versions.closed([2, 3000, 40], REFUSED, 405)).toBe(ANOTHER_NEXT);
  });
});

describe("the version WhatsApp accepted", () => {
  test("is kept in the number's folder, for itself alone to read, and replaced by the next one accepted", () => {
    const { said, versions } = number();
    versions.accepted([2, 3000, 40], dir);
    expect(readFileSync(keptIn(dir), "utf8")).toBe("[2,3000,40]");
    expect(statSync(keptIn(dir)).mode & 0o777).toBe(0o600);
    versions.accepted([2, 3000, 41], dir);
    expect(readFileSync(keptIn(dir), "utf8")).toBe("[2,3000,41]");
    expect(said).toEqual([]);
  });

  test("a folder that cannot be written is said and stops nothing; the same version accepted again writes nothing", () => {
    const { said, versions } = number();
    versions.accepted([2, 3000, 40], dir);
    chmodSync(dir, 0o500);
    chmodSync(keptIn(dir), 0o400);
    // The same one: nothing to write, so nothing fails.
    versions.accepted([2, 3000, 40], dir);
    expect(said).toEqual([]);
    // A new one cannot replace it: said, and no throw into the connection that just opened.
    versions.accepted([2, 3000, 41], dir);
    expect(said).toHaveLength(1);
    expect(said[0]).toStartWith("could not keep the version this connected as");
    expect(existsSync(keptIn(dir))).toBe(true);
  });
});
