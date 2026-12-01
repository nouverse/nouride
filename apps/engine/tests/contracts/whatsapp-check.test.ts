/**
 * Whether WhatsApp still lets the bridge begin to link a number is asked once a day on GitHub's runner
 * (`.github/workflows/whatsapp.yml`, `scripts/whatsapp-pairs.ts`): the day WhatsApp retired the app version every
 * install named, it was first heard of from a person, three and a half hours in.
 *
 * What is held here is what makes that check worth its mail: it runs every day and where the machine that builds
 * releases being down cannot stop it, it is not part of what a push must pass, it holds no secret and prints no QR,
 * and the one way to make it fail on purpose reaches the command as a value, not as a line of shell.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const workflow = readFileSync(join(ROOT, ".github/workflows/whatsapp.yml"), "utf8");
const script = readFileSync(join(ROOT, "scripts/whatsapp-pairs.ts"), "utf8");
const scripts = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
/** The workflow's triggers: what stands under `on:` until the next top-level key. */
const triggers = /\non:\n((?: {2}.*\n)*)/.exec(workflow)?.[1] ?? "";

describe("the daily WhatsApp check", () => {
  test("runs once a day and by hand, and never on a pull request", () => {
    expect(triggers).toMatch(/^ {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \*"$/m);
    expect(triggers).toContain("workflow_dispatch:");
    expect(triggers).not.toMatch(/^ {2}pull_request/m);
  });

  test("a push runs it only on a release branch, and only where the push changes the bridge or the check itself", () => {
    const push = /^ {2}push:\n((?: {4}.*\n)*)/m.exec(triggers)?.[1] ?? "";
    expect(push).toContain('branches: ["releases/**"]');
    const paths = [...push.matchAll(/^ {6}- "([^"]+)"$/gm)].map((match) => match[1]);
    expect(paths).toEqual([".github/workflows/whatsapp.yml", "scripts/whatsapp-pairs.ts", "packages/wa-bridge/**"]);
  });

  test("is no part of `ci`, `verify`, the pull request's checks or the pre-commit checks: somebody else's service is not a change's fault", () => {
    expect(scripts.verify).not.toContain("whatsapp");
    expect(scripts["lint:check"]).not.toContain("whatsapp");
    for (const other of ["ci.yml", "pr.yml", "release.yml"]) expect(readFileSync(join(ROOT, ".github/workflows", other), "utf8")).not.toContain("whatsapp");
  });

  test("runs on GitHub's own runner, named outright, in nouverse's repository, with nothing but the right to read", () => {
    expect(workflow).toMatch(/^ {4}runs-on: ubuntu-24\.04$/m);
    // Never the variable that can name the machine that builds releases: the check must run while that one is down.
    expect(workflow).not.toContain("CI_RUNNER");
    expect(workflow).toContain("if: ${{ github.repository_owner == 'nouverse' }}");
    expect(/\npermissions:\n((?: {2}.*\n)*)/.exec(workflow)?.[1]).toBe("  contents: read\n");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).not.toMatch(/secrets\./);
  });

  test("the version it is made to fail with reaches the command through the environment, quoted", () => {
    expect(workflow).toContain("AS: ${{ inputs.as }}");
    expect(workflow).toMatch(/^ {8}run: bun run whatsapp:pairs \$\{AS:\+--as "\$AS"\}$/m);
    // Written into the command, what a person typed would run as shell.
    expect(workflow.replace("AS: ${{ inputs.as }}", "")).not.toContain("inputs.as");
    expect(scripts["whatsapp:pairs"]).toBe("bun run scripts/whatsapp-pairs.ts");
  });
});

describe("the check itself", () => {
  const run = (...args: string[]) => spawnSync("bun", ["run", "scripts/whatsapp-pairs.ts", ...args], { cwd: ROOT, encoding: "utf8", timeout: 20_000 });

  test("runs the bridge's own connection, and prints nothing of a QR", () => {
    expect(script).toContain('await import("../packages/wa-bridge/src/connection.ts")');
    // The event is read for its kind alone: what it holds pairs a phone to the socket.
    expect(script).toContain('if (event.type === "qr") {');
    expect(script).not.toMatch(/event\.(qr|code|data|value)\b/);
  });

  test("a command it does not understand ends at once with 2, before any socket is opened", () => {
    for (const args of [["--as", "nope"], ["--as"], ["--seconds", "0"], ["--seconds", "soon"], ["--what"]]) {
      const ended = run(...args);
      expect([args, ended.status]).toEqual([args, 2]);
      expect(ended.stderr).toStartWith("whatsapp-pairs: ");
      expect(ended.stdout).not.toContain("a socket opened");
    }
  });

  test("its exits are a QR offered, none offered, and a command not understood", () => {
    expect(script).toContain("const PAIRS = 0;");
    expect(script).toContain("const DOES_NOT_PAIR = 1;");
    expect(script).toContain("const MISUSE = 2;");
    // Giving up and running out of time are both "does not pair": the run must be red for either.
    expect(script.match(/end\(DOES_NOT_PAIR,/g)).toHaveLength(2);
  });
});
