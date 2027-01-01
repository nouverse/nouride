/**
 * The address a request came to, as its client wrote it: what a link back to here has to begin with for that client to
 * open it. This daemon knows itself by a port on a machine, and a client by whatever stands in front of that.
 *
 * A proxy says what it was asked for (`X-Forwarded-Host`, `X-Forwarded-Proto`). One that passes the host on and not the
 * scheme would have every link of a site on https begin with http, so an address that is `[dashboard] public_url`'s own
 * is written as that one is. A client that sends these headers itself misleads its own answer and nobody else's.
 */
export function askedAt(request: Request, publicUrl: string): string {
  // The first proxy's, when there is a chain: the one the client addressed.
  const passedOn = (name: string) => request.headers.get(name)?.split(",")[0]?.trim();
  const url = new URL(request.url);
  const host = passedOn("x-forwarded-host") || request.headers.get("host") || url.host;
  const known = URL.parse(publicUrl);
  const scheme = known?.host === host ? known.protocol : passedOn("x-forwarded-proto") === "https" ? "https:" : url.protocol;
  return `${scheme}//${host}${url.pathname}`;
}
