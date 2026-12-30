/**
 * A page drawn from what was read stays when a later read of it fails (`commons/lib/held-read.ts`): the table of what
 * takes a page's place, the pages themselves with a read that fails under them, and the source, so a page written
 * tomorrow does not ask `query.error` alone again.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "../src/commons/lib/api.client.ts";
import { couldNotRead, showsError } from "../src/commons/lib/held-read.ts";

const SRC = join(import.meta.dir, "../src");
const failed = (status: number) => new ApiError(status, "no");

describe("what an error does to a page that was drawn", () => {
  test("no answer, or a server that failed, leaves it: a cut line, a restart, a busy server", () => {
    for (const error of [failed(0), failed(408), failed(429), failed(500), failed(502), failed(503), new TypeError("Failed to fetch")]) expect([error.message, showsError({ data: {}, error })]).toEqual([error.message, false]);
  });

  test("the daemon's own no takes its place: gone, not yours, not signed in, not on this server", () => {
    for (const status of [400, 401, 403, 404, 501]) expect([status, showsError({ data: {}, error: failed(status) })]).toEqual([status, true]);
  });

  test("with nothing read yet every error is shown, and without one nothing is", () => {
    for (const status of [0, 404, 500]) expect(showsError({ data: undefined, error: failed(status) })).toBe(true);
    expect([showsError({ data: undefined, error: null }), showsError({ data: {}, error: null })]).toEqual([false, false]);
    // A read that answered with nothing answered.
    expect(showsError({ data: null, error: failed(500) })).toBe(false);
  });
});

test("what could not be read is not known: no answer or a server that failed, with nothing held; a part that is not here or not yours is known to be none", () => {
  const of = (status: number, data?: unknown) => couldNotRead({ data, error: failed(status) });
  expect([0, 408, 429, 500, 503].map((status) => of(status))).toEqual([true, true, true, true, true]);
  expect([401, 403, 404, 501].map((status) => of(status))).toEqual([false, false, false, false]);
  expect([of(500, { missions: [] }), couldNotRead({ data: undefined, error: null })]).toEqual([false, false]);
});

describe("the source", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []));

  /** Where an error decides alone, on purpose: the file, the query, and why that is right there. */
  const ALONE: Record<string, string> = {
    "modules/home/index.page.tsx health": "the page's own answer to a Nouride that does not answer",
    "commons/components/floating-chat/FloatingPanel.tsx list": "drawn only before the list was read once",
    "commons/components/artifacts/use-preview-frame.ts query": "says the error above the page, and takes nothing away",
    "modules/system/index.page.tsx system": "drawn only where nothing was read",
    "modules/system/index.page.tsx sizes": "drawn only where nothing was read",
  };

  /** The queries a file holds: its own, and those a hook of the dashboard hands it, one or several (it reads their `data`). */
  function queriesOf(text: string): string[] {
    const own = [...text.matchAll(/const (\w+) = use(?:Infinite)?Query(?:<[^(]*>)?\(/g)].map((found) => found[1]!);
    const handed = [...text.matchAll(/const (\w+|\{[^}]*\}) = (use[A-Z]\w*)(?:<[^(]*>)?\(/g)].filter((found) => !/Mutation/.test(found[2]!)).flatMap((found) => found[1]!.match(/\w+/g) ?? []);
    return [...new Set([...own, ...handed.filter((name) => new RegExp(`\\b${name}\\.data\\b`).test(text) && !text.includes(`${name}.mutate`))])];
  }

  /** Lines where a query's error alone picks what is drawn: `if (x.error) return`, `x.error ? <This /> : <That />`. */
  function deciding(text: string, query: string): string[] {
    // Handed to a function that reads the error (`gone(read.error)`), it is not the error alone.
    const alone = new RegExp(`(?<![!\\w.]|\\w\\()${query}\\.(?:isError|error)\\s*(?:\\)|\\|\\||&&|\\?(?![.?]))`);
    // `x.error && !x.data` asks what is held first; `x.error || !x.data` does not.
    const either = new RegExp(`\\b${query}\\.(?:isError|error) \\|\\|`);
    const asksHeld = (line: string) => line.includes(`${query}.data`) && !either.test(line);
    return text.split("\n").filter((line) => alone.test(line) && !/^\s*(?:\/\/|\*|\/\*)/.test(line) && !asksHeld(line) && !/: null[,;})]*$/.test(line.trimEnd()));
  }

  test("no page is drawn away by a query's error alone", () => {
    const found = files(SRC).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      const at = file.slice(SRC.length + 1);
      return queriesOf(text).flatMap((query) => (`${at} ${query}` in ALONE ? [] : deciding(text, query).map((line) => `${at} ${query}: ${line.trim()}`)));
    });
    expect(found).toEqual([]);
  });

  test("the rule sees the forms it is for, and each exception still stands", () => {
    const page = (line: string) => `const read = useQuery({ queryKey: ["x"] });\n${line}\n`;
    for (const line of ["if (read.error) return <ErrorNote error={read.error} />;", "if (read.isError || other) {", "if (read.error || !read.data) return null;", "{read.error ? <ErrorNote error={read.error} /> : (", ") : read.isError ? ("]) expect([line, deciding(page(line), "read")]).toEqual([line, [line]]);
    for (const line of ["if (read.error && !read.data) {", "{read.error ? <ErrorNote error={read.error} /> : null}", "<ErrorNote error={read.error ?? save.error} />", "if (showsError(read)) return null;", "!read.error ? (", "if (gone(read.error)) {"]) expect([line, deciding(page(line), "read")]).toEqual([line, []]);
    for (const one of Object.keys(ALONE)) {
      const [at, query] = one.split(" ") as [string, string];
      const text = readFileSync(join(SRC, at), "utf8");
      expect([one, queriesOf(text).includes(query) && deciding(text, query).length > 0]).toEqual([one, true]);
    }
  });
});
