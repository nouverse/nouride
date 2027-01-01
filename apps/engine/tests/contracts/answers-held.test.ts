/**
 * What a service answers is read to a length, wherever it is asked: `text()`, `json()` and the others hold the whole of an
 * answer before anything can look, and one that never ends took the daemon's memory. `wholeText`, `wholeJson`,
 * `readAtMost` and `readStart` (`packages/shared/src/read-at-most.ts`) read it, and what else reads something whole is
 * named here, with what that is.
 */

import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const READ_WHOLE = /\.(?:text|json|arrayBuffer|blob|bytes|formData)\(\)/g;

const THIS_INSTALL = "this install's own daemon answers";
const REQUEST = "a request's own body, which the server holds to a size";
const FILE = "a file, or a part of one, whose size is known";
const OWN = "a route's own answer, which is in memory whole already";
const RELEASES = "the channel this install takes its program from, by a package that imports the runtime alone";

const READERS: Record<string, readonly [count: number, what: string]> = {
  "apps/cli/src/acp/control.ts": [1, THIS_INSTALL],
  "apps/engine/src/cli/commands/doctor.ts": [1, THIS_INSTALL],
  "apps/engine/src/modules/external-agents/login.ts": [1, "a terminal's screen"],
  "apps/engine/src/modules/jobs/jobs.store.ts": [1, FILE],
  "apps/engine/src/modules/tools/builtins/read-image.ts": [2, FILE],
  "apps/engine/src/modules/web/control/marks.ts": [1, OWN],
  "apps/engine/src/modules/web/control/mission-sent.ts": [1, REQUEST],
  "apps/engine/src/modules/web/control/packed.ts": [1, OWN],
  "apps/engine/src/modules/web/control/payloads.ts": [1, REQUEST],
  "apps/engine/src/modules/web/control/routes/appliance.ts": [1, REQUEST],
  "apps/engine/src/modules/web/control/routes/chat-open.ts": [1, OWN],
  "apps/engine/src/modules/web/control/routes/chat.ts": [1, REQUEST],
  "apps/engine/src/modules/web/control/routes/knowledge.ts": [1, REQUEST],
  "apps/engine/src/modules/web/control/routes/mission-inputs.ts": [1, REQUEST],
  "apps/engine/src/modules/web/control/routes/preview.ts": [1, FILE],
  "apps/engine/src/modules/web/control/routes/system-files.ts": [1, FILE],
  "apps/engine/src/modules/web/control/routes/transfer.ts": [1, REQUEST],
  "apps/engine/src/modules/web/llm-gateway.ts": [1, REQUEST],
  "packages/cli-kit/src/client.ts": [3, THIS_INSTALL],
  "packages/cli-kit/src/wait-back.ts": [1, THIS_INSTALL],
  "packages/gateways/src/channels/whatsapp/media.ts": [1, "a file the bridge saved, by its path"],
  "packages/runtime/src/fs.ts": [4, FILE],
  "packages/runtime/src/process-read-under.ts": [2, "a program of this install's own"],
  "packages/runtime/src/process-write-under.ts": [1, "a program of this install's own"],
  "packages/runtime/src/process.ts": [2, "what is typed or piped into a command"],
  "packages/update/src/install.ts": [1, RELEASES],
  "packages/update/src/release.ts": [2, RELEASES],
};

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");

test("an answer is read whole only where that is named here, with what it is", () => {
  const members = ["apps/engine", "apps/cli", ...readdirSync(join(ROOT, "packages")).map((name) => `packages/${name}`)];
  const found: Record<string, number> = {};
  for (const file of members.map((member) => join(ROOT, member, "src")).filter(existsSync).flatMap(sources)) {
    const count = withoutComments(readFileSync(file, "utf8")).match(READ_WHOLE)?.length ?? 0;
    if (count > 0) found[relative(ROOT, file)] = count;
  }
  expect(found).toEqual(Object.fromEntries(Object.entries(READERS).map(([file, [count]]) => [file, count])));
});
