/**
 * Who a request is counted against (`web/client-address.ts`): the socket's peer, or behind a proxy named in
 * `[dashboard] trusted_proxies` the address that proxy wrote at the right end of `X-Forwarded-For`. Behind a proxy not
 * named, every request shared the proxy's address: a stranger's thirty wrong passwords made the owner wait.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { clientAddress, trustedSet } from "@/modules/web/client-address.ts";
import { bindWebServer, type WebServer } from "@/modules/web/server.ts";
import { parseConfig } from "@/modules/config/global/index.ts";
import { validate } from "@/modules/config/global/validate.ts";

const proxy = trustedSet(["192.168.0.111", "192.168.0.112"]);

describe("clientAddress", () => {
  test("from a trusted proxy, the address it wrote last", () => {
    expect(clientAddress("192.168.0.111", "203.0.113.5", proxy)).toBe("203.0.113.5");
  });

  test("what the client wrote itself is never read: only the right end, past the trusted proxies", () => {
    // The client sent "127.0.0.1"; the proxy appended the address it really came from.
    expect(clientAddress("192.168.0.111", "127.0.0.1, 203.0.113.5", proxy)).toBe("203.0.113.5");
    // Two trusted proxies in a row: the first address past them.
    expect(clientAddress("192.168.0.111", "198.51.100.9, 203.0.113.5, 192.168.0.112", proxy)).toBe("203.0.113.5");
  });

  test("a peer that is not a trusted proxy is the client, whatever its header says", () => {
    expect(clientAddress("203.0.113.5", "198.51.100.1", proxy)).toBe("203.0.113.5");
    expect(clientAddress("192.168.0.111", "198.51.100.1", trustedSet([]))).toBe("192.168.0.111");
  });

  test("a trusted proxy with no header, or one that is not addresses, is the proxy itself", () => {
    expect(clientAddress("192.168.0.111", null, proxy)).toBe("192.168.0.111");
    expect(clientAddress("192.168.0.111", "", proxy)).toBe("192.168.0.111");
    expect(clientAddress("192.168.0.111", "203.0.113.5, not-an-address", proxy)).toBe("192.168.0.111");
  });

  test("a dual-stack socket's form of an IPv4 address matches the proxy written plainly", () => {
    expect(clientAddress("::ffff:192.168.0.111", "203.0.113.5", proxy)).toBe("203.0.113.5");
    expect(clientAddress("192.168.0.111", "::ffff:203.0.113.5", proxy)).toBe("203.0.113.5");
  });

  test("a proxy is known however its address is written, in the settings, by the socket or by the proxy before it", () => {
    const forms = ["fd00::a1", "FD00::A1", "fd00:0:0:0:0:0:0:a1", "fd00:0000::00a1", "fd00::a1%eth0"];
    for (const named of forms) for (const peer of forms) expect([named, peer, clientAddress(peer, "203.0.113.5", trustedSet([named]))]).toEqual([named, peer, "203.0.113.5"]);
    for (const hop of forms) expect(clientAddress("192.168.0.111", `203.0.113.5, ${hop}`, trustedSet(["192.168.0.111", " fd00::a1 "]))).toBe("203.0.113.5");
    for (const named of ["192.168.0.111", "::ffff:192.168.0.111", "::FFFF:c0a8:6f", "0:0:0:0:0:ffff:192.168.0.111"]) {
      for (const peer of ["192.168.0.111", "::ffff:192.168.0.111", "::ffff:c0a8:6f"]) expect([named, peer, clientAddress(peer, "203.0.113.5", trustedSet([named]))]).toEqual([named, peer, "203.0.113.5"]);
    }
  });

  test("an address that is another's is no proxy, though it carries the proxy's in it", () => {
    for (const peer of ["2002:c0a8:6f::1", "64:ff9b::c0a8:6f", "::c0a8:6f", "::ffff:0:c0a8:6f", "192.168.0.11", "192.168.0.113"]) {
      expect([peer, clientAddress(peer, "203.0.113.5", proxy)]).not.toEqual([peer, "203.0.113.5"]);
    }
    expect(clientAddress("fd00::a2", "203.0.113.5", trustedSet(["fd00::a1"]))).not.toBe("203.0.113.5");
  });

  test("no peer is no address", () => {
    expect(clientAddress(null, "203.0.113.5", proxy)).toBeNull();
  });

  test("an IPv6 address is counted with its whole network: whoever has one there has all the others", () => {
    const counted = (address: string) => clientAddress(address, null, proxy);
    const theirs = counted("2001:db8:1:2::1");
    for (const another of ["2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:DB8:0001:2:a:b:c:d", "2001:db8:1:2:0:0:0:9%eth0"]) expect([another, counted(another)]).toEqual([another, theirs]);
    for (const other of ["2001:db8:1:3::1", "2001:db8:2:2::1", "2001:db8:1::2:1", "::1", "2001:db8::1:2:0:0:1"]) expect([other, counted(other)]).not.toEqual([other, theirs]);
    // Through a proxy too, whose own address is still the one it is named by.
    expect(clientAddress("fd00::1", "2001:db8:1:2::77", trustedSet(["fd00::1"]))).toBe(theirs);
    expect(clientAddress("fd00::2", "2001:db8:1:2::77", trustedSet(["fd00::1"]))).not.toBe(theirs);
  });

  test("an IPv4 address is counted alone, also where a socket for both kinds writes it as an IPv6 one", () => {
    const forms = ["203.0.113.5", "::ffff:203.0.113.5", "::ffff:cb00:7105"].map((address) => clientAddress(address, null, proxy));
    expect(forms).toEqual(["203.0.113.5", "203.0.113.5", "203.0.113.5"]);
    expect(clientAddress("::ffff:203.0.113.6", null, proxy)).toBe("203.0.113.6");
  });
});

describe("the server", () => {
  let web: WebServer | undefined;
  afterEach(async () => {
    await web?.server.stop(true);
    web = undefined;
  });

  async function seen(trusted: string[], forwardedFor: string): Promise<{ client: string | null; peer: string | null }> {
    const config = parseConfig({ dashboard: { trusted_proxies: trusted } });
    config.dashboard.host = "127.0.0.1";
    config.dashboard.port = 0;
    await web?.server.stop(true);
    web = bindWebServer(config, Date.now(), { phase: "ready" });
    web.serve(
      { config, db: { walSizeBytes: () => 0 }, gateways: new Map(), startedAt: Date.now(), configSource: null, status: "ready", agentCount: 0, providerErrors: new Map(), backgroundTimers: [] } as never,
      {
        mountControl: (app) =>
          app.get("/api/control/who", (c) => {
            const env = c.env as { clientAddress: string | null; peerAddress: string | null };
            return c.json({ client: env.clientAddress, peer: env.peerAddress });
          }),
      },
    );
    return (await (await fetch(`http://127.0.0.1:${web.server.port}/api/control/who`, { headers: { "x-forwarded-for": forwardedFor } })).json()) as { client: string | null; peer: string | null };
  }

  test("a request through a trusted proxy is the address the proxy names; the socket stays the peer", async () => {
    expect(await seen(["127.0.0.1"], "203.0.113.5")).toEqual({ client: "203.0.113.5", peer: "127.0.0.1" });
  });

  test("what is counted of an IPv6 address is its network", async () => {
    expect(await seen(["127.0.0.1"], "2001:db8:1:2::5")).toEqual(await seen(["127.0.0.1"], "2001:db8:1:2::6"));
    expect((await seen(["127.0.0.1"], "2001:db8:1:2::5")).client).not.toBe((await seen(["127.0.0.1"], "2001:db8:1:3::5")).client);
  });

  test("with no proxy trusted the header is not read", async () => {
    expect(await seen([], "203.0.113.5")).toEqual({ client: "127.0.0.1", peer: "127.0.0.1" });
  });
});

describe("[dashboard] trusted_proxies", () => {
  test("holds addresses: a name or a range is refused at load, naming the field", () => {
    const loaded = (proxies: string[]) => {
      const config = parseConfig({ dashboard: { trusted_proxies: proxies } });
      validate(config);
      return config.dashboard.trustedProxies;
    };
    expect(loaded(["192.168.0.111", "fd00::1"])).toEqual(["192.168.0.111", "fd00::1"]);
    expect(() => loaded(["proxy.lan"])).toThrow(/trusted_proxies/);
    expect(() => loaded(["10.0.0.0/8"])).toThrow(/trusted_proxies/);
  });
});
