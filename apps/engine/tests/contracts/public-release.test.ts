/**
 * The public half of a release (`.github/workflows/public-release.yml`): what it publishes, what a release waits on,
 * and the two scripts its jobs run.
 *
 * A public release stopped twice on things that had nothing wrong with them. Its image for amd64 failed on one
 * `docker push` of the free image under Router's old name, which the registry answered "unknown blob"; and its Mac
 * tarball's test sat in GitHub's queue for Mac runners to its time limit. Either held the whole release. Held here:
 * nothing is published under Router's names any more, a push is tried again, and the Mac test is a job the release
 * does not wait on.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const WORKFLOW = readFileSync(join(ROOT, ".github/workflows/public-release.yml"), "utf8");
/** A job of the workflow, from its key to the next job or the end. */
const job = (name: string) => {
  const at = WORKFLOW.indexOf(`\n  ${name}:\n`);
  const next = WORKFLOW.slice(at + 1).search(/\n  [a-z-]+:\n/);
  return at < 0 ? "" : WORKFLOW.slice(at, next < 0 ? undefined : at + 1 + next);
};
/** The lines of the workflow that run something, with no comment among them. */
const commands = WORKFLOW.split("\n").filter((line) => !line.trim().startsWith("#"));

describe("what the public half publishes", () => {
  test("nothing under Router's names: no image, no tarball row, and the scripts that made them are gone", () => {
    expect(commands.filter((line) => /router/i.test(line))).toEqual([]);
    expect(existsSync(join(ROOT, "scripts/release/router-image.Dockerfile"))).toBe(false);
    expect(existsSync(join(ROOT, "scripts/release/router-alias.ts"))).toBe(false);
    expect(readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8")).not.toContain("router-alias");
    // The one image, with the tags it always had.
    expect(job("manifest")).toContain('base="ghcr.io/nouverse/nouride"');
    expect(job("manifest")).toContain('tags="-t ${base}:${version} -t ${base}:${version%.*}"');
  });

  test("a push the registry refuses once is tried again: every push and every tag goes through the retry", () => {
    const pushes = commands.filter((line) => /\bdocker push\b|\bimagetools create\b/.test(line));
    expect(pushes.length).toBe(3);
    expect(pushes.filter((line) => !line.includes("sh scripts/release/gh-retry.sh docker "))).toEqual([]);
    // The job that only tags has the script too: it checks the repository out.
    expect(job("manifest")).toContain("- uses: actions/checkout@");
  });
});

describe("what a release waits on", () => {
  test("the Linux tarballs and the image, and not the Mac tarball's test, which is a job of its own", () => {
    expect(job("publish")).toContain("needs: [tarballs, manifest]");
    expect(job("manifest")).toContain("needs: images");
    const linux = job("tarballs");
    expect(linux).toContain("target: [linux-x64, linux-arm64, linux-x64-musl, linux-arm64-musl]");
    expect(linux).not.toContain("macos");
    expect(linux).toContain('run: sh scripts/release/tarball-test.sh "${{ matrix.target }}" "${{ matrix.alpine }}"');
    // Both Macs: Apple Silicon, and Intel on GitHub's Intel Mac runner.
    const mac = job("tarball-mac");
    expect(mac).toContain("- { target: darwin-arm64, os: macos-15 }");
    expect(mac).toContain("- { target: darwin-x64, os: macos-15-intel }");
    expect(mac).toContain('run: sh scripts/release/tarball-test.sh "${{ matrix.target }}"');
    // Nothing needs it, so a Mac runner that never comes holds nothing.
    expect([...WORKFLOW.matchAll(/^\s+needs: (.+)$/gm)].map((match) => match[1]).filter((needs) => needs!.includes("tarball-mac"))).toEqual([]);
  });

  // A rehearsal: no Mac runner came in the job's fifteen minutes, it was cancelled, and the run ended as failed with
  // everything a release publishes done fourteen minutes before.
  test("the Mac tarball's test does not decide the run's result, and it is the only job that does not", () => {
    expect(job("tarball-mac")).toContain("continue-on-error: true");
    expect(WORKFLOW.match(/^\s+continue-on-error:/gm)).toHaveLength(1);
  });
});

const NO_OPENSSL = "#!/bin/sh\nexit 1\n";

describe("tarball-test.sh", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "nr-tarball-test-"));
    mkdirSync(join(dir, "bin"));
    mkdirSync(join(dir, "scripts", "release"), { recursive: true });
    // The release's own scripts, as stand-ins that say what they were asked; the retry is the real one.
    const said = (name: string) => `#!/bin/sh\necho "${name} $*" >> "$CALLS"\n`;
    // The checker also notes which openssl it would run: Homebrew's, where the script asked Homebrew for it.
    writeFileSync(join(dir, "scripts/release/verify-sums.sh"), `${said("verify")}command -v openssl > "$CALLS.openssl"\n`);
    writeFileSync(join(dir, "scripts/release/smoke.sh"), said("smoke"));
    writeFileSync(join(dir, "scripts/release/gh-retry.sh"), readFileSync(join(ROOT, "scripts/release/gh-retry.sh"), "utf8"));
    // A `gh` that lists the draft's files and "downloads" the checksum file the test wrote; a `docker` that notes its call.
    writeFileSync(join(dir, "bin", "gh"), `#!/bin/sh\necho "gh $*" >> "$CALLS"\ncase "$2" in view) printf '%s\\n' CHECKSUMS CHECKSUMS.sig ;; download) mkdir -p assets && cp "$SUMS" assets/CHECKSUMS ;; esac\n`);
    writeFileSync(join(dir, "bin", "docker"), said("docker"));
    // A Homebrew with no OpenSSL: the Mac's real one takes seconds to answer, and every test here would wait on it.
    writeFileSync(join(dir, "bin", "brew"), NO_OPENSSL);
    for (const name of ["gh", "docker", "brew"]) chmodSync(join(dir, "bin", name), 0o755);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const run = (args: string[], listed: string[]) => {
    const calls = join(dir, `calls-${Math.random()}`);
    const sums = join(dir, `sums-${Math.random()}`);
    writeFileSync(calls, "");
    writeFileSync(sums, listed.map((name) => `${"a".repeat(64)}  ./${name}`).join("\n") + "\n");
    rmSync(join(dir, "assets"), { recursive: true, force: true });
    const done = spawnSync("sh", [join(ROOT, "scripts/release/tarball-test.sh"), ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: `${join(dir, "bin")}:${process.env.PATH ?? "/usr/bin:/bin"}`, CALLS: calls, SUMS: sums, TAG: "v0.8.52", GITHUB_REPOSITORY: "nouverse/nouride", GH_RETRY_WAITS: "" },
    });
    return { status: done.status, out: done.stdout, file: calls, calls: readFileSync(calls, "utf8").trim().split("\n") };
  };

  test("takes the target's tarball from the draft, holds it to the signed checksums, then starts it as the free build", () => {
    const done = run(["linux-x64"], ["nouride-linux-x64.tar.gz", "nouride-darwin-arm64.tar.gz"]);
    expect(done.status).toBe(0);
    const order = done.calls.map((line) => line.split(" ").slice(0, 3).join(" "));
    expect(order).toEqual(["gh release view", "gh release download", "gh release download", "verify assets", "smoke assets/nouride-linux-x64.tar.gz 0.8.52"]);
    expect(done.calls.at(-1)).toBe("smoke assets/nouride-linux-x64.tar.gz 0.8.52 basic");
    expect(done.calls[2]).toContain("--pattern nouride-linux-x64.tar.gz");
  });

  test("a musl build is started in Alpine, and the Mac's on the machine it runs on", () => {
    const musl = run(["linux-x64-musl", "true"], ["nouride-linux-x64-musl.tar.gz"]);
    expect(musl.calls.at(-1)).toContain("docker run --rm");
    expect(musl.calls.at(-1)).toContain("alpine:3.20");
    expect(musl.calls.at(-1)).toContain("smoke.sh 'assets/nouride-linux-x64-musl.tar.gz' '0.8.52' basic");
    expect(run(["darwin-arm64"], ["nouride-darwin-arm64.tar.gz"]).calls.at(-1)).toBe("smoke assets/nouride-darwin-arm64.tar.gz 0.8.52 basic");
  });

  test("on a Mac it checks the signature with the OpenSSL 3 Homebrew says it has, wherever its prefix is", () => {
    // Intel's Homebrew lives under /usr/local, Apple Silicon's under /opt/homebrew: a stand-in answers with neither.
    const ssl = join(dir, "brew-prefix", "openssl@3");
    mkdirSync(join(ssl, "bin"), { recursive: true });
    writeFileSync(join(ssl, "bin", "openssl"), "#!/bin/sh\n");
    writeFileSync(join(dir, "bin", "brew"), `#!/bin/sh\n[ "$1 $2" = "--prefix openssl@3" ] && echo "${ssl}"\n`);
    for (const name of ["brew", join("..", "brew-prefix", "openssl@3", "bin", "openssl")]) chmodSync(join(dir, "bin", name), 0o755);
    try {
      const done = run(["darwin-x64"], ["nouride-darwin-x64.tar.gz"]);
      expect(done.status).toBe(0);
      expect(readFileSync(`${done.file}.openssl`, "utf8").trim()).toBe(join(ssl, "bin", "openssl"));
    } finally {
      writeFileSync(join(dir, "bin", "brew"), NO_OPENSSL);
    }
  });

  test("a target the release does not build is said and passed: nothing is downloaded or started for it", () => {
    const done = run(["darwin-arm64"], ["nouride-linux-x64.tar.gz"]);
    expect(done.status).toBe(0);
    expect(done.out).toContain("::notice::nouride-darwin-arm64.tar.gz is not in CHECKSUMS");
    expect(done.calls.filter((line) => line.startsWith("smoke") || line.startsWith("verify"))).toEqual([]);
  });

  test("with no target it stops, saying how it is called", () => {
    expect(spawnSync("sh", [join(ROOT, "scripts/release/tarball-test.sh")], { encoding: "utf8", cwd: dir }).status).not.toBe(0);
  });
});

describe("smoke.sh, the tarball started and stopped", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "nr-smoke-"));
    // A stand-in for the binary: its version, a daemon that answers /health and says where it runs, a status.
    const fake = [
      `#!${process.execPath}`,
      'const [command] = process.argv.slice(2);',
      'if (command === "--version") { console.log("nouride 0.8.52"); process.exit(0); }',
      'if (command === "status") { console.log("nouride ready"); process.exit(0); }',
      'import { writeFileSync } from "node:fs";',
      'import { createServer } from "node:http";',
      'writeFileSync(process.env.FAKE_PID_FILE, String(process.pid));',
      'createServer((_request, answer) => answer.end(JSON.stringify({ status: "ok", version: "0.8.52", edition: "basic" }))).listen(Number(process.env.PORT), "127.0.0.1");',
      'process.on("SIGTERM", () => process.exit(0));',
      "",
    ].join("\n");
    mkdirSync(join(dir, "tree", "dashboard"), { recursive: true });
    mkdirSync(join(dir, "tree", "skills"));
    writeFileSync(join(dir, "tree", "config.example.toml"), "");
    writeFileSync(join(dir, "tree", "nouride"), fake, { mode: 0o755 });
    expect(spawnSync("tar", ["-czf", join(dir, "nouride-test.tar.gz"), "-C", join(dir, "tree"), "."], { encoding: "utf8" }).status).toBe(0);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  // The daemon was started inside a subshell and the subshell's pid was the one stopped: the daemon stayed up on the
  // smoke's port after the script said "ok", and "gone within the drain" was said of the shell, never of the daemon.
  test("the daemon it started is the process it stops: none is left when it says ok", () => {
    const pidFile = join(dir, "daemon.pid");
    const port = 18700 + Math.floor(Math.random() * 200);
    const run = spawnSync("sh", [join(ROOT, "scripts/release/smoke.sh"), join(dir, "nouride-test.tar.gz"), "0.8.52", "basic"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", SMOKE_PORT: String(port), FAKE_PID_FILE: pidFile, TMPDIR: dir },
      timeout: 60_000,
    });
    const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
    const left = pid > 0 && alive(pid);
    if (left) process.kill(pid, "SIGKILL");
    expect([run.status, run.stdout.includes("smoke: "), pid > 0, left]).toEqual([0, true, true, false]);
  });
});

describe("image-smoke.sh", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "nr-image-smoke-"));
    mkdirSync(join(dir, "bin"));
    // A `docker` that remembers what it was asked, and a `curl` that answers /health with what the test sets.
    writeFileSync(join(dir, "bin", "docker"), `#!/bin/sh\necho "$*" >> "$CALLS"\ncase "$1" in run) echo cid ;; exec) echo "daemon running" ;; esac\n`, { mode: 0o755 });
    writeFileSync(join(dir, "bin", "curl"), '#!/bin/sh\nprintf %s "$HEALTH"\n', { mode: 0o755 });
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const smoke = (health: string) => {
    const calls = join(dir, `calls-${Math.random()}`);
    writeFileSync(calls, "");
    const run = spawnSync("sh", [join(ROOT, "scripts/release/image-smoke.sh"), "img:0.8.28-amd64", "0.8.28", "basic"], {
      encoding: "utf8",
      env: { PATH: `${join(dir, "bin")}:${process.env.PATH ?? "/usr/bin:/bin"}`, HEALTH: health, CALLS: calls },
    });
    return { status: run.status, out: run.stdout, calls: readFileSync(calls, "utf8") };
  };

  test("passes an image that answers as the version and edition it is held to, and asks its CLI too", () => {
    const run = smoke('{"status":"ok","version":"0.8.28","edition":"basic"}');
    expect(run.status).toBe(0);
    expect(run.out).toContain("smoke: img:0.8.28-amd64 ok (basic 0.8.28)");
    expect(run.calls).toMatch(/^exec smoke-\d+ nouride status$/m);
    // And the container is gone after, whatever happened.
    expect(run.calls).toMatch(/^rm -f smoke-\d+$/m);
  });

  test("fails an image that answers as another edition — a Router build where the free one should be", () => {
    const run = smoke('{"status":"ok","version":"0.8.28","edition":"router"}');
    expect(run.status).toBe(1);
    expect(run.out).toContain("::error::img:0.8.28-amd64 did not answer as basic 0.8.28");
    expect(run.calls).toMatch(/^rm -f smoke-\d+$/m);
  });

  test("fails an image of another version", () => {
    expect(smoke('{"status":"ok","version":"0.8.27","edition":"basic"}').status).toBe(1);
  });
});
