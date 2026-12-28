/**
 * Who sent a request, for what is counted per address (the sign-in's limit): the socket's peer, or, where the peer is
 * a proxy this install trusts (`[dashboard] trusted_proxies`), the address that proxy says it was asked by.
 *
 * `X-Forwarded-For` is a list each proxy appends its own peer to, so its right end was written by the proxy nearest
 * this daemon and its left end by whoever sent the request. Read from the right, past the proxies trusted: the first
 * address that is not one is the client. What lies left of it the client wrote itself, and is never read. A peer that is
 * not a trusted proxy is the client whatever the header says, so an empty list is the socket alone, as before there
 * was a list.
 *
 * Behind a proxy that is not trusted, every request comes from the proxy's address: everybody shares one allowance,
 * and a stranger's wrong guesses make the owner wait.
 *
 * Of an IPv6 address the network is counted, its first half (/64): whoever has one address there has all the others to
 * come from, so one by one no limit would ever be met.
 */

import { isIP } from "@nouride/runtime";
import { canonicalAddress } from "@/modules/tools/url-safety.ts";

export function clientAddress(peer: string | null, forwardedFor: string | null | undefined, trusted: ReadonlySet<string>): string | null {
  const asker = askedBy(peer, forwardedFor, trusted);
  if (asker === null) return null;
  const address = canonicalAddress(asker);
  return isIP(address) === 6 ? `${address.split(":").slice(0, 4).join(":")}::/64` : address;
}

function askedBy(peer: string | null, forwardedFor: string | null | undefined, trusted: ReadonlySet<string>): string | null {
  if (peer === null || trusted.size === 0 || !trusted.has(compared(peer)) || !forwardedFor) return peer;
  const hops = forwardedFor.split(",").map((hop) => hop.trim());
  for (let at = hops.length - 1; at >= 0; at -= 1) {
    const hop = hops[at]!;
    // Not an address: the proxy did not write it, so nothing past it can be read either.
    if (!isIP(hop)) return peer;
    if (!trusted.has(compared(hop))) return hop;
  }
  // Every hop a trusted proxy: the request began at one of them.
  return hops[0] ?? peer;
}

/** The addresses a list names, as `clientAddress` compares them. */
export function trustedSet(addresses: readonly string[]): ReadonlySet<string> {
  return new Set(addresses.map((address) => compared(address.trim())));
}

/**
 * An address in the one spelling it is compared by, for an IPv6 one has many. An IPv4 one is the IPv6 one that a socket
 * for both kinds reports it as, `::ffff:10.0.0.1`: no other that carries it is where the proxy asks from.
 */
function compared(address: string): string {
  const spelled = isIP(address) === 4 ? `::ffff:${address}` : address.replace(/%.*$/, "");
  return isIP(spelled) === 6 ? new URL(`http://[${spelled}]`).hostname : address;
}
