/**
 * Community to Pro on the install it already is: the other edition's build, downloaded from where its license says,
 * verified as that edition's and swapped in (`modules/update/index.ts`).
 *
 * The package's own check and transfer run here, on a storage that is a fake. Its verifying and swapping are its own
 * tests' (`packages/update/tests`), so the last step is a fake that says what it was handed.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  changeEdition,
  downloadState,
  editionDownload,
  EditionChanging,
  installDownloaded,
  pauseDownload,
  resolveUpdateProvider,
  RestartPending,
  setReleaseSource,
  startDownload,
  takeEdition,
  type EditionChange,
  type TakeEditionDeps,
} from "@/modules/update/index.ts";
import { markPendingUpdate } from "@/modules/update/confirm.ts";
import * as plugin from "../../../../packages/update/src/index.ts";
import { eventually } from "../wait.ts";

// The plugin is linked into a build, not resolved from the engine's tests: its own source, as the track's test maps it.
mock.module("nouride-update", () => import(join(import.meta.dir, "../../../../packages/update/src/index.ts")));

const BUILD = new Uint8Array(4096).map((_, i) => i % 251);
const TAG = "v0.8.72";
const ARTIFACT = "nouride-pro-linux-x64";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nouride-edition-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Storage: `brings` says how much of what is left each request gets, all of it when not named; null refuses it. */
function storage(brings: (number | null)[] = []) {
  const asked: { url: string; range: string | null }[] = [];
  const fetchImpl = (async (url: string, init?: { headers?: Record<string, string> }) => {
    const range = init?.headers?.range ?? null;
    const brought = brings[asked.length];
    asked.push({ url, range });
    if (brought === null) return new Response("closed", { status: 403 });
    const start = Number(/^bytes=(\d+)-/.exec(range ?? "")?.[1] ?? 0);
    const rest = BUILD.slice(start);
    // A stream, so that the length stays what was promised when fewer bytes come.
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(rest.slice(0, brought ?? rest.length));
        controller.close();
      },
    });
    return new Response(body, { status: start ? 206 : 200, headers: { "content-length": String(rest.length) } });
  }) as unknown as typeof fetch;
  return { fetchImpl, asked };
}

/** Where Pro's build comes from: a new address each time it is asked, which opens once. */
function licensed(tags = [TAG]): EditionChange & { times: () => number; forced: () => boolean[] } {
  let times = 0;
  const forced: boolean[] = [];
  return {
    edition: "pro",
    times: () => times,
    forced: () => forced,
    source: {
      name: "license",
      releases: async (options) => {
        times += 1;
        forced.push(options?.force === true);
        return tags.map((tag) => ({ tag, publishedAt: null, notesUrl: null, assets: [`${ARTIFACT}.tar.gz`, "CHECKSUMS-pro", "CHECKSUMS-pro.sig"] }));
      },
      tarballUrl: (tag, artifact) => `https://storage.invalid/${tag}/${artifact}.tar.gz?opens=${times}`,
      checksumUrl: () => "",
      signatureUrl: () => "",
      staleness: () => null,
    },
  };
}

function deps(change: EditionChange, fetchImpl: typeof fetch, over: Partial<TakeEditionDeps["facts"]> = {}): TakeEditionDeps & { installed: Record<string, unknown>[] } {
  const installed: Record<string, unknown>[] = [];
  return {
    installed,
    mod: {
      checkForUpdate: plugin.checkForUpdate,
      checksumName: plugin.checksumName,
      requiresSignature: plugin.requiresSignature,
      VerificationFailed: plugin.VerificationFailed,
      installStaged: async (input) => {
        // Read here: the transfer throws its file away once it is installed.
        installed.push({ ...input, bytes: new Uint8Array(readFileSync(input.tarball)) });
        const backupDir = join(dir, ".nouride-previous");
        mkdirSync(backupDir, { recursive: true });
        return { replaced: ["nouride"], backupDir, bytes: 1, sha256: "ab" };
      },
    } as TakeEditionDeps["mod"],
    facts: {
      version: "0.8.72",
      edition: "basic",
      installDir: dir,
      installDirWritable: true,
      supervisor: "systemd",
      restartsOnExit: true,
      compiled: true,
      platform: "linux",
      arch: "x64",
      musl: false,
      ...over,
    },
    change,
    transfer: new plugin.ReleaseDownload(),
    fetchImpl,
    retryWaitsMs: [0],
  };
}

describe("taking the other edition", () => {
  test("the same version of it is downloaded, handed on as that edition's, and marked as a change of edition", async () => {
    const d = deps(licensed(), storage().fetchImpl);
    const { plan } = await takeEdition(d);
    expect(plan).toMatchObject({ from: "0.8.72", to: TAG, artifact: ARTIFACT });
    expect(d.installed).toHaveLength(1);
    expect(d.installed[0]).toMatchObject({ edition: "pro", artifact: ARTIFACT, tag: TAG, installDir: dir });
    expect(d.installed[0]!.bytes).toEqual(BUILD);
    expect(JSON.parse(readFileSync(join(dir, ".nouride-pending-update"), "utf8"))).toMatchObject({ from: "0.8.72", to: "0.8.72", editions: { from: "basic", to: "pro" } });
  });

  test("an update that was still downloading makes way: what is installed is the other edition's build", async () => {
    const { fetchImpl } = storage();
    const d = deps(licensed(), fetchImpl);
    const never = ((_url: string, init?: { signal?: AbortSignal }) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("cut")), { once: true }))) as unknown as typeof fetch;
    await d.transfer.start({ installDir: dir, url: "https://storage.invalid/update", tag: TAG, artifact: "nouride-linux-x64", fetchImpl: never });
    expect(d.transfer.snapshot().status).toBe("downloading");
    await takeEdition(d);
    expect(d.installed[0]).toMatchObject({ edition: "pro", artifact: ARTIFACT });
    expect(d.installed[0]!.bytes).toEqual(BUILD);
  });

  test("a line slower than its address is open goes on from what it has, at a new address", async () => {
    // Each address brings a part and is closed when the transfer tries it again.
    const { fetchImpl, asked } = storage([1000, null, 1000, null]);
    const change = licensed();
    const d = deps(change, fetchImpl);
    await takeEdition(d);
    expect(asked.map((one) => one.range)).toEqual([null, "bytes=1000-", "bytes=1000-", "bytes=2000-", "bytes=2000-"]);
    expect(asked.map((one) => new URL(one.url).search)).toEqual(["?opens=1", "?opens=1", "?opens=2", "?opens=2", "?opens=3"]);
    // Every address was asked for afresh: a remembered answer is the address that has just closed.
    expect(change.forced().slice(0, 3)).toEqual([true, true, true]);
    expect(d.installed[0]!.bytes).toEqual(BUILD);
  });

  test("an address that brings nothing more is the last: it is said, and nothing is installed", async () => {
    const change = licensed();
    const d = deps(change, storage([null]).fetchImpl);
    await expect(takeEdition(d)).rejects.toThrow("the download did not finish: downloading https://storage.invalid/v0.8.72/nouride-pro-linux-x64.tar.gz answered 403");
    expect(change.times()).toBe(1);
    expect(d.installed).toEqual([]);
    expect(existsSync(join(dir, ".nouride-pending-update"))).toBe(false);
  });

  test("a build that fails its check is thrown away: the next try downloads its own, and an update meets nothing of it", async () => {
    const { fetchImpl, asked } = storage();
    const d = deps(licensed(), fetchImpl);
    const install = d.mod.installStaged;
    d.mod.installStaged = async () => {
      throw new Error("checksum mismatch");
    };
    await expect(takeEdition(d)).rejects.toThrow("checksum mismatch");
    expect(d.transfer.snapshot()).toMatchObject({ status: "idle", tag: null, artifact: null, error: null });
    expect(existsSync(join(dir, ".nouride-update"))).toBe(false);
    d.mod.installStaged = install;
    await takeEdition(d);
    expect(asked.map((one) => one.range)).toEqual([null, null]);
    expect(d.installed[0]!.bytes).toEqual(BUILD);
  });

  test("a storage that never brings the end is given up on after five addresses", async () => {
    const { fetchImpl, asked } = storage([1, null, 1, null, 1, null, 1, null, 1, null, 1, null]);
    const change = licensed();
    const d = deps(change, fetchImpl);
    await expect(takeEdition(d)).rejects.toThrow("the download did not finish");
    expect(change.times()).toBe(5);
    expect(asked).toHaveLength(10);
    expect(d.installed).toEqual([]);
    expect(d.transfer.snapshot().status).toBe("idle");
  });

  test("with an update waiting for its restart, no address is asked for and the update's transfer is left alone", async () => {
    markPendingUpdate(dir, { from: "0.8.72", to: "0.8.73" });
    const change = licensed();
    const { fetchImpl, asked } = storage();
    const d = deps(change, fetchImpl);
    await expect(takeEdition(d)).rejects.toThrow("v0.8.73 is installed already");
    expect({ addresses: change.times(), fetched: asked.length, installs: d.installed.length }).toEqual({ addresses: 0, fetched: 0, installs: 0 });
  });

  test("no build of it, or an install that could not take it: said before anything is downloaded", async () => {
    const { fetchImpl, asked } = storage();
    await expect(takeEdition(deps(licensed([]), fetchImpl))).rejects.toThrow("no pro build is offered to this install");
    await expect(takeEdition(deps(licensed(["v0.8.71"]), fetchImpl))).rejects.toThrow("no pro build is offered to this install");
    await expect(takeEdition(deps(licensed(), fetchImpl, { restartsOnExit: false, supervisor: "none" }))).rejects.toThrow(/Instead: /);
    expect(asked).toEqual([]);
  });
});

describe("with an update waiting for its restart", () => {
  test("no download is started and the channel is not asked", async () => {
    expect(await resolveUpdateProvider()).toBe(true);
    let asked = 0;
    const held = licensed();
    setReleaseSource({ ...held.source, releases: async () => ((asked += 1), []) });
    try {
      // The install folder is two above the data folder.
      markPendingUpdate(dir, { from: "0.0.1", to: "999.0.0" });
      await expect(startDownload(join(dir, "home", "data"))).rejects.toBeInstanceOf(RestartPending);
      expect(asked).toBe(0);
    } finally {
      setReleaseSource(null);
    }
  });
});

describe("while it is under way", () => {
  test("an update waits: neither started, installed, paused nor shown, until the change has failed", async () => {
    expect(await resolveUpdateProvider()).toBe(true);
    const dataDir = join(dir, "data");
    let offer: ((error: Error) => void) | undefined;
    const held = licensed();
    held.source.releases = () => new Promise((_, reject) => (offer = reject));
    const change = changeEdition(dataDir, held);
    const failed = expect(change).rejects.toThrow("the license service is away");
    // Two asked for at the same instant are one.
    await expect(changeEdition(dataDir, licensed())).rejects.toBeInstanceOf(EditionChanging);
    await expect(startDownload(dataDir)).rejects.toBeInstanceOf(EditionChanging);
    await expect(installDownloaded(dataDir)).rejects.toBeInstanceOf(EditionChanging);
    expect(downloadState().status).toBe("idle");
    expect(pauseDownload().status).toBe("idle");
    expect(editionDownload().status).toBe("idle");

    await eventually(() => offer !== undefined);
    offer!(new Error("the license service is away"));
    await failed;
    // Let go: what an update answers now is its own.
    await expect(installDownloaded(dataDir)).rejects.toThrow("nothing has been downloaded yet");
  });
});
