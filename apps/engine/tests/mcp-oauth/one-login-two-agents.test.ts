/**
 * One login, several agents: the library's, which every agent without one of its own is reached with. Each connection
 * kept its own copy of the tokens and renewed that. A server gives a new refresh token with each renewal and takes the
 * last one back, so the first agent to renew left every other with a spent one: at their next call they were refused,
 * and the person was asked to log in again, once for every hour the access token lived.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { approve, challengeOf, loginBench, type LoginBench } from "./fixture.ts";

const benches: LoginBench[] = [];
afterEach(async () => {
  await Promise.all(benches.splice(0).map((bench) => bench.close()));
});

/** The library's server, logged in to and used by two agents, and the credential each one's connection holds. */
async function shared(...args: Parameters<typeof loginBench>) {
  const b = await loginBench(args[0], { nix: true, ...args[1] });
  benches.push(b);
  const login = async () => {
    b.logins.refused("nouva", "fake", await challengeOf(b.servers.mcpUrl));
    const started = await b.logins.start({ holder: "shared", server: "fake", by: "user:one" });
    if ("error" in started) throw new Error(started.error);
    const { code, state } = await approve(started.url);
    await b.logins.finish({ code, state }, "user:one", "one");
  };
  const held = (agent: string) => b.logins.credentialFor(agent, b.registry.get(agent)!.config.mcpServers[0]!)!;
  await login();
  return { b, login, held };
}

describe("a login that two agents use", () => {
  test("renewed for one, is renewed for the other: no spent refresh token is sent, and nobody has to log in again", async () => {
    const { b, held } = await shared();
    const [nouva, nix] = [held("nouva"), held("nix")];
    const [forNouva, forNix] = [await nouva.headers(), await nix.headers()];
    b.servers.revokeAll();

    expect(await nouva.unauthorized("Bearer", forNouva)).toBe(true);
    expect(await nix.unauthorized("Bearer", forNix)).toBe(true);
    expect(await nix.headers()).toEqual(await nouva.headers());
    expect(b.servers.refreshes()).toBe(1);
    expect(b.alerts).toEqual([]);
    expect(b.logins.waiting()).toEqual([]);
  });

  test("due for both at the same moment, is renewed once", async () => {
    let now = Date.now();
    const { b, held } = await shared({ expiresIn: 3600 }, { now: () => now });
    const [nouva, nix] = [held("nouva"), held("nix")];
    now += 3_595_000;
    const [forNouva, forNix] = await Promise.all([nouva.headers(), nix.headers()]);
    expect(forNix).toEqual(forNouva);
    expect(forNouva.authorization).toBe(`Bearer ${b.secrets.resolve("mcp-oauth-shared-fake-access")}`);
    expect(b.servers.refreshes()).toBe(1);
    expect(b.alerts).toEqual([]);
  });

  test("renewed but not written down, reaches a connection made since with the pair that was renewed", async () => {
    let full = false;
    const { b, held } = await shared({}, {
      secrets: (real) => ({
        resolve: (name) => real.resolve(name),
        setMany: async (values) => {
          if (full) throw new Error("no space left on device");
          await real.setMany(values);
        },
        deleteMany: (names) => real.deleteMany(names),
      }),
    });
    const nouva = held("nouva");
    full = true;
    for (let time = 0; time < 2; time += 1) {
      const sent = await nouva.headers();
      b.servers.revokeAll();
      expect(await nouva.unauthorized("Bearer", sent)).toBe(true);
    }
    expect(await held("nix").headers()).toEqual(await nouva.headers());
  });

  test("made anew, or ended, is what a connection made after it gets", async () => {
    const { b, login, held } = await shared();
    const before = await held("nouva").headers();
    await login();
    const after = await held("nouva").headers();
    expect(after).toEqual({ authorization: `Bearer ${b.secrets.resolve("mcp-oauth-shared-fake-access")}` });
    expect(after).not.toEqual(before);
    await b.logins.logout("shared", "fake", "one");
    expect(await held("nix").headers()).toEqual({});
  });

  test("once refused by the server, is tried again by a connection made after it", async () => {
    const script = { refusesRefresh: true };
    const { b, held } = await shared(script);
    const nouva = held("nouva");
    const sent = await nouva.headers();
    b.servers.revokeAll();
    expect(await nouva.unauthorized("Bearer", sent)).toBe(false);
    script.refusesRefresh = false;
    expect(await held("nouva").unauthorized("Bearer", sent)).toBe(true);
  });
});
