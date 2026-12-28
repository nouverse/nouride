/**
 * A request's body as text, held to a length while it comes: null for one that is longer, whatever it says of itself, and
 * for one that `goesOn` ends, which is shown each piece of it first. What is left of such a one is never read. Undefined
 * for one whose sender went away in the middle: nothing is done on half a request.
 */
export async function bodyOf(request: Request, longest: number, goesOn: (piece: Uint8Array) => boolean = () => true): Promise<string | null | undefined> {
  if (Number(request.headers.get("content-length") ?? 0) > longest) return null;
  const decoder = new TextDecoder();
  let text = "";
  let length = 0;
  try {
    for await (const piece of request.body ?? []) {
      length += piece.length;
      if (length > longest || !goesOn(piece)) return null;
      text += decoder.decode(piece, { stream: true });
    }
  } catch {
    return undefined;
  }
  return text + decoder.decode();
}
