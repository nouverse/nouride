/**
 * No route of the dashboard's answers with a status that says Nouride itself is away.
 *
 * A proxy answers 502, 503 or 504 for a daemon that is down, and a daemon still starting answers 503, so the dashboard
 * reads those as Nouride gone (`notAnswering` in its `api.client.ts`): it says it is reconnecting, holds every query,
 * and asks for the whole page again once `/health` answers. Skills' Explore on a machine with no internet was answered
 * 502 for the list it could not fetch, so the page said Nouride was probably restarting, asked again two seconds later
 * and was told the same, for as long as it stayed open. Some proxies also put a page of their own in the place of a 502
 * or a 504, and the words of the route never arrive.
 *
 * What a route waits on that did not answer is a 424, and a part that is not there in this process a 501.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { withoutComments } from "../../../../scripts/comments.ts";

const WEB = join(import.meta.dir, "../../src/modules/web");
const CLIENT = join(import.meta.dir, "../../../dashboard/src/commons/lib/api.client.ts");

/** The control API's own files, and the gateway's page, which the dashboard asks the same way. */
const files = [...(readdirSync(join(WEB, "control"), { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => join(WEB, "control", name)), join(WEB, "llm-gateway.ts")];

const awayIn = (source: string): string[] =>
  withoutComments(source)
    .split("\n")
    .flatMap((line, at) => (/(?<![\w.])(?:50[234]|52[0-7])(?![\w.])/.test(line) ? [`${at + 1}: ${line.trim()}`] : []));

describe("what a route answers when something else is away", () => {
  test("is never what the dashboard reads as Nouride being away", () => {
    expect(files.length).toBeGreaterThan(80);
    expect(files.flatMap((file) => awayIn(readFileSync(file, "utf8")).map((line) => `${relative(WEB, file)}:${line}`))).toEqual([]);
  });

  test("and the reading here is the dashboard's, and finds one where it stands", () => {
    expect(readFileSync(CLIENT, "utf8")).toContain("const notAnswering = (status: number): boolean => status === 0 || (status >= 502 && status <= 504) || (status >= 520 && status <= 527);");
    expect(awayIn('// a 502 in a comment\nreturn c.json({ error }, 502);\nconst ms = 1_502;\nreturn { status: 503 };\nreturn c.json(body, 501);')).toEqual(["2: return c.json({ error }, 502);", "4: return { status: 503 };"]);
  });
});
