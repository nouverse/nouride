/**
 * How the image runs its bundle: with `--smol`, as the compiled binary does, and with `--no-install`.
 *
 * The release binary has `--smol` in its execArgv and the image started the bundle with plain `bun run`, so the
 * container — the shape most likely to run under a memory cap — ran the larger heap: about 29 % more at peak.
 *
 * And `/app` has no node_modules, where Bun installs from npm any package an import names that nothing resolves —
 * checked against `oven/bun:1.4-alpine`: `import("is-odd")` resolved there with no install step, and failed with
 * `--no-install`. Every plugin an edition leaves out is imported by a name nobody owns on npm (`nouride-oauth` on each
 * boot), so the free image would have run whatever someone published under it. A compiled binary does not do this.
 */

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");

test("the image starts the daemon with --smol and --no-install, before `run` where bun reads its own flags", () => {
  const dockerfile = readFileSync(join(ROOT, "Dockerfile"), "utf8");
  const cmd = /^CMD (\[.*\])$/m.exec(dockerfile)?.[1];
  expect(cmd).toBeDefined();
  expect(JSON.parse(cmd!)).toEqual(["bun", "--smol", "--no-install", "run", "nouride.bundle.js", "start"]);
});

test("and the CLI on its PATH runs the same bundle the same way, as root and as the daemon's account", () => {
  const wrapper = readFileSync(join(ROOT, "scripts/docker-nouride.sh"), "utf8");
  const runs = [...wrapper.matchAll(/^\s*exec .*\bbun\b.*$/gm)].map((match) => match[0].trim());
  expect(runs).toEqual([
    'exec su-exec bun bun --no-install /app/nouride.bundle.js -- "$@"',
    'exec bun --no-install /app/nouride.bundle.js -- "$@"',
  ]);
});

test.skipIf(process.platform === "win32")("and hands the CLI each word as it was typed, a first `--` too, which bun would take for its own", () => {
  const dir = mkdtempSync(join(tmpdir(), "image-cli-"));
  try {
    const bundle = join(dir, "bundle.js");
    writeFileSync(bundle, "console.log(JSON.stringify(process.argv.slice(2)));");
    writeFileSync(join(dir, "nouride"), readFileSync(join(ROOT, "scripts/docker-nouride.sh"), "utf8").replaceAll("/app/nouride.bundle.js", bundle));
    symlinkSync(process.execPath, join(dir, "bun"));
    writeFileSync(join(dir, "su-exec"), '#!/bin/sh\nshift\nexec "$@"\n');
    writeFileSync(join(dir, "id"), '#!/bin/sh\necho "$SOMEBODY"\n');
    for (const name of ["su-exec", "id"]) chmodSync(join(dir, name), 0o755);
    // As root, which `docker exec` is, and as the daemon's account, which an agent's call is.
    for (const SOMEBODY of ["0", "1000"]) {
      for (const words of [["--", "cron", "add"], ["--", "--", "cron"], ["--"], [], ["", "--", "cron"], ["--json", "--", "cron"], ["cron", "--", "add"], ["--help"], ["--smol", "a b", "$HOME", "*"]]) {
        const ran = spawnSync("sh", [join(dir, "nouride"), ...words], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, SOMEBODY } });
        expect({ SOMEBODY, words, got: ran.stdout.trim(), said: ran.stderr }).toEqual({ SOMEBODY, words, got: JSON.stringify(words), said: "" });
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
