/**
 * A request's body as text, held to a length while it comes: null for one that is longer, whatever it says of itself, and
 * for one that `goesOn` ends, which is shown each piece of it first. What is left of such a one is never read. Undefined
 * for one whose sender went away in the middle, and for one that `ends` ends while more of it is waited for: nothing is
 * done on half a request.
 */
export async function bodyOf(request: Request, longest: number, goesOn: (piece: Uint8Array) => boolean = () => true, ends?: AbortSignal): Promise<string | null | undefined> {
  if (Number(request.headers.get("content-length") ?? 0) > longest) return null;
  const reader = request.body?.getReader();
  const leave = async () => {
    try {
      await reader?.cancel();
    } catch {
      // Its sender is gone, and with it what there was to let go of.
    }
  };
  ends?.addEventListener("abort", leave, { once: true });
  const decoder = new TextDecoder();
  let text = "";
  let length = 0;
  try {
    for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
      length += next.value.length;
      if (length > longest || !goesOn(next.value)) {
        void leave();
        return null;
      }
      text += decoder.decode(next.value, { stream: true });
    }
  } catch {
    return undefined;
  } finally {
    ends?.removeEventListener("abort", leave);
  }
  return ends?.aborted ? undefined : text + decoder.decode();
}
