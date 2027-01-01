/** What an install says of itself to the updater (`modules/update/facts.ts`), where that is not read off the machine: who runs it. */

import { afterEach, describe, expect, mock, test } from "bun:test";
import * as runtime from "@nouride/runtime";
import * as build from "@/commons/build.ts";
import { hostedByNouverse } from "@/service/supervisor.ts";

const REAL = { ...build };
const inPod = process.env.KUBERNETES_SERVICE_HOST;

/** The facts of a build of `edition`, on Kubernetes or not. */
async function facts(edition: "basic" | "pro", pod: boolean) {
  mock.module("@/commons/build.ts", () => ({ ...REAL, EDITION: edition, COMPILED: true }));
  if (pod) process.env.KUBERNETES_SERVICE_HOST = "192.0.2.1";
  else delete process.env.KUBERNETES_SERVICE_HOST;
  return (await import("@/modules/update/facts.ts")).gatherInstallFacts("/nowhere/nouride/.nouride/data");
}

describe("the build it takes", () => {
  const REAL_RUNTIME = { ...runtime };
  afterEach(() => {
    mock.module("@nouride/runtime", () => REAL_RUNTIME);
    mock.module("@/commons/build.ts", () => REAL);
  });

  test("is for the C library the running process is on, not for whichever loader is installed", async () => {
    for (const libc of ["musl", "glibc"] as const) {
      mock.module("@nouride/runtime", () => ({ ...REAL_RUNTIME, runningPlatform: () => ({ platform: "linux", arch: "x64" }), runningLibc: () => libc }));
      expect(await facts("basic", false)).toMatchObject({ musl: libc === "musl" });
    }
  });
});

describe("who runs it", () => {
  afterEach(() => {
    mock.module("@/commons/build.ts", () => REAL);
    if (inPod === undefined) delete process.env.KUBERNETES_SERVICE_HOST;
    else process.env.KUBERNETES_SERVICE_HOST = inPod;
  });

  test("Nouverse, where it is a Pro in a pod; whoever installed it, everywhere else", async () => {
    expect(await facts("pro", true)).toMatchObject({ edition: "pro", hosted: true });
    expect(await facts("pro", false)).not.toHaveProperty("hosted");
    // Community's image is anybody's to run, on a cluster of their own too.
    expect(await facts("basic", true)).not.toHaveProperty("hosted");
  });

  test("a build that does not say what it is is nobody's pod", () => {
    expect(hostedByNouverse("unknown", { KUBERNETES_SERVICE_HOST: "192.0.2.1" })).toBe(false);
    expect(hostedByNouverse("pro", { KUBERNETES_SERVICE_HOST: "" })).toBe(false);
  });
});
