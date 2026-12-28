/**
 * The addresses the manual tells people to open for an app somewhere else, and its rule for a tunnel: every one the daemon
 * serves an app at, and nothing else, however it is written. A rule by how an address begins would open the dashboard.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type AppBench, appBench } from "./app-bench.ts";

const page = (language: string) => readFileSync(join(import.meta.dir, `../../../site/src/content/docs/${language}/docs/manual/connected-apps.md`), "utf8");
/** What a fence of the page holds. */
const fenced = (text: string, kind: string): string[] => [...text.matchAll(new RegExp(`^\`\`\`${kind}\n([\\s\\S]*?)^\`\`\`$`, "gm"))].map(([, inside]) => inside!);

const LANGUAGES = ["en", "id"];
const listed = (language: string): string[] => fenced(page(language), "text").flatMap((block) => block.split("\n").filter((line) => line.startsWith("/")));
const rule = (language: string): RegExp => new RegExp(/^\s+path: '(.+)'$/m.exec(fenced(page(language), "yaml").join("\n"))![1]!);

const open: AppBench[] = [];
afterEach(async () => {
  for (const b of open.splice(0)) await b.close();
});

describe("what the manual opens to an app somewhere else", () => {
  test("is what the daemon serves one at", async () => {
    const b = await appBench();
    open.push(b);
    // Without what only looks at a request on its way (`/oauth/*`).
    const served = [...new Set(b.door.routes.map((route) => route.path))].filter((path) => !path.endsWith("*")).sort();
    for (const language of LANGUAGES) expect([language, [...listed(language)].sort()]).toEqual([language, served]);
  });

  test("the rule for a tunnel lets each of them through, and nothing that only begins with one", () => {
    for (const language of LANGUAGES) {
      for (const address of listed(language)) expect([address, rule(language).test(address)]).toEqual([address, true]);
      // As the tunnel looks at them: decoded, and with every `..` as it was sent.
      for (const other of ["/", "/dashboard", "/api/control/status", "/mcp/", "/mcp/../dashboard", "/mcp/..\\dashboard", "/mcp/agent", "/mcpx", "/x/mcp", "/oauth/", "/oauth/../api/control/status", "/oauth/token/../../dashboard", "/.well-known/oauth-protected-resource/other", "/well-known/oauth-authorization-server"]) {
        expect([language, other, rule(language).test(other)]).toEqual([language, other, false]);
      }
    }
  });
});
